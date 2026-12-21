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
