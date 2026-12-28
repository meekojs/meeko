import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Second line of a generated component declaration, beside its component or in `.meeko/types`: the digest of what
 * it was generated from and the components it imports, so the next `meeko dev`, `meeko check` or save in the editor
 * knows that it is up to date without compiling the component.
 */
const stampPrefix = '// @meeko-inputs '

const digest = (parts: readonly string[]): string => {
	const hash = createHash('sha256')
	for (const part of parts) hash.update(`${part.length}:`).update(part)
	return hash.digest('hex').slice(0, 32)
}

let compiler: Promise<string> | undefined

/**
 * Digest of Meeko itself, once per process. By its contents and not by its version, which does not change while
 * the compiler is edited in its own repository, the place where these declarations are generated.
 */
export function compilerDigest(): Promise<string> {
	compiler ??= (async () => {
		const extension = extname(fileURLToPath(import.meta.url))
		const root = fileURLToPath(new URL('..', import.meta.url))
		const files = (await readdir(root, { recursive: true })).filter((file) => file.endsWith(extension)).sort()
		return digest((await Promise.all(files.map(async (file) => [file, await readFile(join(root, file), 'utf8')]))).flat())
	})()
	return compiler
}

/** Digest of everything the declaration of a component is generated from. */
export function declarationInputs(parts: readonly string[]): string {
	return digest(parts)
}

/** Writes the stamp after the first line of `declaration`, its ownership marker. */
export function stampDeclaration(declaration: string, inputs: string, components: readonly string[]): string {
	const body = declaration.indexOf('\n') + 1
	const stamp = JSON.stringify({ digest: digest([inputs, declaration]), components })
	return `${declaration.slice(0, body)}${stampPrefix}${stamp}\n${declaration.slice(body)}`
}

/** A declaration without its stamp, to publish it: the stamp depends on the path where it was generated. */
export function withoutDeclarationStamp(stamped: string): string {
	const start = stamped.indexOf('\n') + 1
	return stamped.startsWith(stampPrefix, start) ? stamped.slice(0, start) + stamped.slice(stamped.indexOf('\n', start) + 1) : stamped
}

/**
 * The components that a stamped declaration imports, when it was generated from `inputs` and nobody edited it since;
 * `undefined` when it has to be generated again.
 */
export function upToDateComponents(stamped: string, inputs: string): readonly string[] | undefined {
	const start = stamped.indexOf('\n') + 1
	const end = stamped.indexOf('\n', start)
	if (!stamped.startsWith(stampPrefix, start) || end < 0) return undefined
	try {
		const stamp = JSON.parse(stamped.slice(start + stampPrefix.length, end)) as { readonly digest?: unknown; readonly components?: unknown }
		if (stamp.digest !== digest([inputs, stamped.slice(0, start) + stamped.slice(end + 1)]) || !Array.isArray(stamp.components)) return undefined
		return stamp.components.filter((component) => typeof component === 'string')
	} catch {
		return undefined
	}
}
