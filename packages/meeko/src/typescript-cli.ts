import type { ChildProcess } from 'node:child_process'

import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const typescriptPackage = require.resolve('typescript/package.json')
const launcher = join(dirname(typescriptPackage), 'bin', 'tsc')

/**
 * The native `tsc.exe` on Windows. The JS launcher spawns it without `windowsHide`, so running
 * the launcher from the language server flashes a console window on every check.
 */
const nativeTsc = process.platform === 'win32' ? join(dirname(createRequire(typescriptPackage).resolve(`@typescript/typescript-win32-${process.arch}/package.json`)), 'lib', 'tsc.exe') : undefined

/** `\\?\` lifts the 260-character limit of a Windows path. */
const nativeExecutable = nativeTsc && nativeTsc.length >= 248 ? `\\\\?\\${nativeTsc}` : nativeTsc

/**
 * The flags that make the native `tsc` use less memory at the cost of time, from `MEEKO_TSC_CHECKERS=<n>` (checkers per
 * project) and `MEEKO_TSC_SINGLE_THREADED=1`. An absent or invalid value adds nothing: the default of `tsc` is kept.
 */
export function tscMemoryFlags(env: NodeJS.ProcessEnv = process.env): string[] {
	const flags: string[] = []
	const checkers = env.MEEKO_TSC_CHECKERS?.trim()
	if (checkers && /^[1-9]\d*$/.test(checkers)) flags.push('--checkers', checkers)
	const single = env.MEEKO_TSC_SINGLE_THREADED?.trim().toLowerCase()
	if (single === '1' || single === 'true') flags.push('--singleThreaded')
	return flags
}

/**
 * The command that runs the TypeScript compiler with `args`, without an intermediate process:
 * `tsc.exe` directly on Windows, the launcher through the current Node elsewhere, with the memory flags of `tscMemoryFlags`. Spawn it with
 * `windowsHide: true`.
 */
export function tscCommand(args: readonly string[]): { readonly file: string; readonly args: readonly string[] } {
	const all = [...args, ...tscMemoryFlags()]
	return nativeExecutable ? { file: nativeExecutable, args: all } : { file: process.execPath, args: [launcher, ...all] }
}

/** The native compiler, without the launcher: the TypeScript API starts it by its path. */
function nativeCompiler(): string {
	return nativeExecutable ?? join(dirname(createRequire(typescriptPackage).resolve(`@typescript/typescript-${process.platform}-${process.arch}/package.json`)), 'lib', 'tsc')
}

/**
 * Checks the project of `tsconfig`, like `tsc --project` without writing anything: `files`, by their
 * absolute path, take the place of those on disk, and the rest are read from there. Returns the output of
 * `tsc --pretty false`, with the paths relative to `cwd`.
 */
export async function checkInMemory(tsconfig: string, files: ReadonlyMap<string, string>, cwd: string): Promise<string> {
	const [{ API, formatDiagnostics }, { createFileSystemLayer }] = await Promise.all([import('typescript/async'), import('typescript/fs')])
	const api = new API({ tsserverPath: nativeCompiler(), cwd })
	// The requests of a compiler that dies, out of memory for example, only settle if its client is closed:
	// the API does not watch the process, and its own `close` asks it first to release what it holds.
	const { client } = api as unknown as { readonly client: { connect(): Promise<void>; close(): Promise<void>; readonly process?: ChildProcess } }
	try {
		await client.connect()
		client.process?.once('exit', () => void client.close())
		const snapshot = await api.createSnapshot({ fileSystem: createFileSystemLayer([...files]), openProjects: [tsconfig] })
		const program = snapshot.getProjects()[0]!.program
		// As `tsc`: each kind of error is only looked for in a program without the previous one.
		let diagnostics = [...(await program.getConfigFileParsingDiagnostics()), ...(await program.getSyntacticDiagnostics())]
		if (!diagnostics.length) diagnostics = [...(await program.getProgramDiagnostics()), ...(await program.getGlobalDiagnostics())]
		if (!diagnostics.length) diagnostics = [...(await program.getSemanticDiagnostics())]
		diagnostics.sort((left, right) => (left.fileName ?? '').localeCompare(right.fileName ?? '') || left.pos - right.pos || left.end - right.end || left.code - right.code)
		return formatDiagnostics(diagnostics, api)
	} finally {
		await client.close()
	}
}
