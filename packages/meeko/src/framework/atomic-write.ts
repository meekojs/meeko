import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/**
 * Codes with which Windows reports a destination that another process holds open: a reader without
 * `FILE_SHARE_DELETE` (an editor, an indexer, another `meeko dev` reading the same file) makes a
 * rename over it fail with `EPERM`, `EBUSY` or `EACCES` until it closes.
 */
const busyCodes = new Set(['EPERM', 'EACCES', 'EBUSY'])

/** Options of {@link writeFileAtomically}. */
export interface WriteFileAtomicallyOptions {
	/** Renames after the first one that finds the destination busy. Default: 5, waiting 25 ms, 50 ms, 100 ms… */
	readonly retries?: number
	/** Replacement of `fs.rename`, only so a test can simulate the errors of Windows. */
	readonly rename?: typeof rename
}

/** Whether `file` has `contents` right now; `false` when it does not exist or cannot be read. */
async function hasContents(file: string, contents: Buffer): Promise<boolean> {
	try {
		return contents.equals(await readFile(file))
	} catch {
		return false
	}
}

/**
 * Replaces `file` with `contents` through a temporary file beside it, so a reader never sees half
 * of it. Several processes may write the same generated file at once (two `meeko dev` of a
 * workspace sharing a component library), so:
 *
 * - it does nothing when `file` already has `contents`, which is the usual case and the one that
 *   avoids renaming over a file another process is reading;
 * - a rename that finds the destination busy (`EPERM`, `EBUSY`, `EACCES`, Windows) is retried a few
 *   times with a growing wait, and accepted as soon as the destination holds `contents`, because
 *   the process that held it wrote the same text;
 * - any other error, or a destination that stays busy with different text, is thrown.
 *
 * The temporary file never outlives the call.
 */
export async function writeFileAtomically(file: string, contents: string | Uint8Array, options: WriteFileAtomicallyOptions = {}): Promise<void> {
	const wanted = typeof contents === 'string' ? Buffer.from(contents) : Buffer.from(contents.buffer, contents.byteOffset, contents.byteLength)
	if (await hasContents(file, wanted)) return
	const { retries = 5, rename: move = rename } = options
	await mkdir(dirname(file), { recursive: true })
	const temporary = `${file}.${randomUUID()}.tmp`
	try {
		await writeFile(temporary, wanted)
		for (let attempt = 0; ; attempt++) {
			try {
				await move(temporary, file)
				return
			} catch (error) {
				if (!busyCodes.has((error as NodeJS.ErrnoException).code ?? '')) throw error
				if (await hasContents(file, wanted)) return
				if (attempt >= retries) throw error
				await new Promise((done) => setTimeout(done, 25 * 2 ** attempt))
			}
		}
	} finally {
		await rm(temporary, { force: true })
	}
}
