import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

import type { TypeScriptScope } from '../autoimports/typescript'
import type { CompileDiagnostic } from '../compiler/parser/sfc'
import type { MeekoAdapterName } from '../modules/define-meeko-config'
import type { MeekoConfig } from './config'

import { checkedByAnotherProject } from '../autoimports/typescript'
import { mapRouteBlockPaths, routeBlockTypeFiles } from '../compiler/codegen/route-block-types'
import { formatDiagnostic, hasErrors } from '../compiler/parser/sfc'
import { tscCommand, tscMemoryFlags } from '../typescript-cli'
import { checkApp } from './check-app'
import { discoverConfiguredRoutes, loadMeekoConfig, resolveConfigSources } from './config'
import { configTypesPath, moduleTemplatesIndexPath, writeConfigTypesSync } from './config-types'
import { refreshMeekoModules } from './module-loader'
import { prepareProject } from './project'
import { assertNoLegacySessionFile } from './runtime-migration'
import { staticAppDiagnostics } from './static-adapter'
import { testsProjectReferenceDiagnostics } from './tests-reference'
import { frameworkProjectNames, prepareFrameworkTypeDeclarations } from './type-declarations'

const execute = promisify(execFile)

/** The scope of the modules that each generated project checks; the tests see what the server sees. */
const projectScopes = { app: 'client', server: 'server', shared: 'shared', tests: 'server' } as const satisfies Record<string, TypeScriptScope>

/**
 * The output of a generated project without the diagnostics of the modules that another one checks.
 * Those modules reach the program only for their types, through `typeof import(...)` in the autoimport
 * declarations or a `.d.ts` of the project, and there the autoimports of their own side (`useHead` in
 * `app/`, `useDb` in `server/`) do not exist. Their own project reports their errors.
 */
function withoutOtherProjects(output: string, root: string, scope: TypeScriptScope, sourceRoots: readonly string[]): string {
	const kept: string[] = []
	let skipping = false
	for (const line of output.split(/\r?\n/)) {
		// The indented lines detail the diagnostic above them.
		if (/^\s+\S/.test(line)) {
			if (!skipping) kept.push(line)
			continue
		}
		if (!line.trim() || /^Found \d+ errors?/.test(line)) continue
		const file = /^(.+?)\(\d+,\d+\): /.exec(line)?.[1]
		skipping = file !== undefined && checkedByAnotherProject(root, resolve(file), scope, sourceRoots)
		if (!skipping) kept.push(line)
	}
	return kept.join('\n')
}

/**
 * Runs `tsc` over the app, server, shared and (when `tests/` exists) tests projects at once, or one by one when the memory flags
 * of `tscMemoryFlags` are set: they are independent processes, and the first failing project in that order is still the one reported.
 */
async function checkTypeScript(root: string, routeBlocks: ReadonlyMap<string, string>): Promise<void> {
	const sourceRoots = (await resolveConfigSources(root)).map((source) => source.root)
	const names = frameworkProjectNames(root)
	const configs = names.map((name) => join(root, '.meeko', `tsconfig.${name}.json`))
	const run = async (config: string): Promise<void> => {
		const tsc = tscCommand(['-p', config, '--noEmit', '--pretty', 'false'])
		await execute(tsc.file, tsc.args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
	}
	// With MEEKO_TSC_CHECKERS or MEEKO_TSC_SINGLE_THREADED the project asked for less memory: one tsc at a time, since
	// four native processes at once add up their memory. Every project is still checked and the order of the report holds.
	let results: PromiseSettledResult<void>[]
	if (tscMemoryFlags().length) {
		results = []
		for (const config of configs)
			results.push(
				await run(config).then(
					() => ({ status: 'fulfilled' as const, value: undefined }),
					(reason: unknown) => ({ status: 'rejected' as const, reason }),
				),
			)
	} else results = await Promise.allSettled(configs.map(run))
	for (const [index, name] of names.entries()) {
		const result = results[index]!
		if (result.status === 'fulfilled') continue
		const config = configs[index]!
		const failure = result.reason as Error & { code?: unknown; stdout?: string; stderr?: string }
		let output = `${failure.stdout ?? ''}${failure.stderr ?? ''}`
		// A numeric code is tsc reporting diagnostics; anything else (it did not run) always fails.
		if (typeof failure.code === 'number') {
			output = withoutOtherProjects(output, root, projectScopes[name], sourceRoots)
			if (!output) continue
		}
		// Diagnostics in a `<script server>` copy point at the page, on the same line and column.
		throw new Error(mapRouteBlockPaths(`Falló la comprobación con TypeScript (${config}):\n${output}`, routeBlocks), { cause: failure })
	}
}

/**
 * TypeScript errors of `meeko.config.ts` (or `.mts`) itself, as `file:line:column TSxxxx: message`.
 * The app, server and shared projects do not include the configuration, so it is checked on its
 * own, with `.meeko/types/config.d.ts` when it exists: the modules of `modules` type their keys.
 */
/** Whether @types/node resolves from the project, for `process` in the configuration. */
function nodeTypes(root: string): boolean {
	try {
		createRequire(join(root, 'package.json')).resolve('@types/node/package.json')
		return true
	} catch {
		return false
	}
}

async function configTypeErrors(root: string): Promise<string[]> {
	const file = ['meeko.config.ts', 'meeko.config.mts'].map((name) => join(root, name)).find((candidate) => existsSync(candidate))
	if (!file) return []
	const moduleTypes = join(root, ...configTypesPath.split('/'))
	// The declarations that modules generate (addTypeTemplate) can type their own options too.
	const generatedTypes = join(root, ...moduleTemplatesIndexPath.split('/'))
	const tsc = tscCommand([
		'--noEmit',
		'--pretty',
		'false',
		'--ignoreConfig',
		'--strict',
		'--skipLibCheck',
		'--allowImportingTsExtensions',
		'--module',
		'esnext',
		'--moduleResolution',
		'bundler',
		'--target',
		'es2022',
		'--lib',
		'es2022,dom',
		// TypeScript 6 no longer loads every @types package: process.env needs @types/node, as in .meeko/tsconfig.*.json.
		...(nodeTypes(root) ? ['--types', 'node'] : []),
		file,
		...(existsSync(moduleTypes) ? [moduleTypes] : []),
		...(existsSync(generatedTypes) ? [generatedTypes] : []),
	])
	let output: string
	try {
		await execute(tsc.file, tsc.args, { cwd: root, windowsHide: true, maxBuffer: 8 * 1024 * 1024 })
		return []
	} catch (error) {
		const failure = error as Error & { stdout?: string; stderr?: string }
		output = `${failure.stdout ?? ''}${failure.stderr ?? ''}`
	}
	const same = (path: string): boolean => (process.platform === 'win32' ? resolve(root, path).toLowerCase() === file.toLowerCase() : resolve(root, path) === file)
	const errors: string[] = []
	let own = false
	for (const line of output.split(/\r?\n/)) {
		const match = /^(.*)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(line)
		if (match) {
			own = same(match[1]!)
			if (own) errors.push(`${file}:${match[2]}:${match[3]} ${match[4]}: ${match[5]}`)
		} else if (own && line.trim()) {
			errors[errors.length - 1] += `\n${line}`
		}
	}
	return errors
}

/**
 * Carga `meeko.config.*` para `meeko check` y `meeko build`. Si su validación falla, el error
 * empieza por los errores de TypeScript del archivo, con su línea y columna: una función en
 * `document.head.titleTemplate`, por ejemplo, es un error de tipos antes que de ejecución.
 */
export async function loadCheckedMeekoConfig(projectRoot: string): Promise<MeekoConfig> {
	try {
		return await loadMeekoConfig(projectRoot)
	} catch (error) {
		const typed = await configTypeErrors(resolve(projectRoot)).catch((): string[] => [])
		if (!typed.length) throw error
		throw new Error(`${typed.join('\n')}\n${error instanceof Error ? error.message : String(error)}`, { cause: error })
	}
}

/** The configuration file of the project, where a diagnostic without a source file of its own goes. */
function staticConfigFile(root: string): string {
	return ['meeko.config.ts', 'meeko.config.mts', 'meeko.config.js', 'meeko.config.mjs'].map((name) => join(root, name)).find((file) => existsSync(file)) ?? join(root, 'meeko.config.ts')
}

/**
 * Prepares generated entries, declarations and editor projects without checking sources. The
 * modules run again from the files as they are now, not as an earlier preparation of the same
 * process read them: their type templates (the keys of the i18n catalogs) are current before
 * TypeScript reads them.
 */
export async function prepareFrameworkTypes(projectRoot: string): Promise<void> {
	const root = resolve(projectRoot)
	refreshMeekoModules(root)
	await prepareProject(root)
	await prepareFrameworkTypeDeclarations(root)
}

/**
 * Generates declarations, checks `meeko.config.ts` with the types of its modules and the .meeko
 * sources, then checks app/server/shared TS separately. Throws on errors; returns the warnings of
 * the .meeko sources. `adapter` is the one `meeko build --adapter` asks for, instead of the
 * configuration's: with `static`, what needs a server is `MEEK143`.
 */
export async function checkFrameworkProject(projectRoot: string, options: { readonly adapter?: MeekoAdapterName | undefined } = {}): Promise<CompileDiagnostic[]> {
	const root = resolve(projectRoot)
	assertNoLegacySessionFile(root)
	try {
		await prepareFrameworkTypes(root)
	} catch (error) {
		// A module that rejects its options in setup: the type error of the option says more. The
		// types of the modules are written first, in case the failure came before them.
		const typed = await loadMeekoConfig(root)
			.then((config) => {
				writeConfigTypesSync(root, config)
				return configTypeErrors(root)
			})
			.catch((): string[] => [])
		if (!typed.length) throw error
		throw new Error(`${typed.join('\n')}\n${error instanceof Error ? error.message : String(error)}`, { cause: error })
	}
	// Since 1.8 the configuration is checked with the types of its modules (their configKey).
	const configErrors = await configTypeErrors(root)
	if (configErrors.length) throw new Error(`Falló la comprobación con TypeScript de la configuración:\n${configErrors.join('\n')}`)
	const sourceDiagnostics = await checkApp(root)
	// MEEK152: tests/ that the editor would see without its project (a warning).
	sourceDiagnostics.push(...(await testsProjectReferenceDiagnostics(root)))
	// MEEK143: with the static adapter, what needs a server, which `meeko build` would reject.
	if ((options.adapter ?? (await loadMeekoConfig(root)).server?.adapter) === 'static') sourceDiagnostics.push(...(await staticAppDiagnostics(root, staticConfigFile(root))))
	// The error lists the warnings too, so none is lost behind the errors.
	if (hasErrors(sourceDiagnostics)) throw new Error(sourceDiagnostics.map(formatDiagnostic).join('\n'))
	await checkTypeScript(root, await routeBlockTypeFiles(root, await discoverConfiguredRoutes(root)))
	return sourceDiagnostics
}
