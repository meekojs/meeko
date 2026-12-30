import type { DevEnvironment, Rolldown } from 'vite'

import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isAbsolute, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { createIdResolver, normalizePath } from 'vite'

/** The Rolldown plugin of `dependencyScanPlugin`, which Vite runs in every build of the optimizer. */
export const dependencyScanName = 'meeko:dependency-scan'

/** Whether Vite can bundle a package for the browser. */
interface DependencyBundle {
	readonly bundles: boolean
	/** The first error; absent when only a build that reads `.js` as JSX works, which Vite decides by itself. */
	readonly reason?: string
}

/** An import of a package, which may also be an alias. */
export const packageImport = /^[\w@][^:]/
/** A module of a package, the only thing that the optimizer takes by itself. */
const optimizable = /[\\/]node_modules[\\/].*\.[cm]?[jt]s$/
export const inNodeModules = /[\\/]node_modules[\\/]/
/** The runtime: every package shares the copy of the application, even one that nests its own. */
const runtimeImport = /^@meekojs\/meeko(?:\/|$)/
/**
 * What the optimizer leaves out of the bundle: the `externalTypes` and `KNOWN_ASSET_TYPES` of Vite,
 * which it does not export, and URLs. It reads any other file as JavaScript, such as a `.glsl`.
 */
const leftOut = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|wasm|vue|svelte|marko|astro|imba|jsx|tsx|apng|bmp|png|jpe?g|jfif|pjpeg|pjp|gif|svg|ico|webp|avif|cur|jxl|mp4|webm|ogg|mp3|wav|flac|aac|opus|mov|m4a|vtt|woff2?|eot|ttf|otf|webmanifest|pdf|txt)(?:\?.*)?$|^(?:[a-z]+:)?\/\//
const emptyModule = '\0meeko:empty'

/** The Rolldown of the Vite in use, which Vite does not export. */
async function viteRolldown(): Promise<typeof Rolldown.rolldown> {
	const file = createRequire(fileURLToPath(import.meta.resolve('vite'))).resolve('rolldown')
	return ((await import(pathToFileURL(file).href)) as { rolldown: typeof Rolldown.rolldown }).rolldown
}

function firstError(error: unknown): string {
	const errors = (error as { errors?: readonly Error[] }).errors
	const { message } = errors?.[0] ?? (error as Error)
	return stripVTControlCharacters(message).trim().split('\n', 1)[0]!
}

/** As Vite reads `optimizeDeps.exclude`: a package and its subpaths. */
export const isExcluded = ({ config }: DevEnvironment, id: string): boolean => config.optimizeDeps.exclude?.some((name) => id === name || id.startsWith(`${name}/`)) ?? false

/** What the optimizer has under the name of an import. */
export const knownDependency = ({ depsOptimizer }: DevEnvironment, id: string) => depsOptimizer?.metadata.optimized[id] ?? depsOptimizer?.metadata.discovered[id]

/**
 * The module from which to resolve an import of the runtime when bundling a package: the runtime of
 * the application, which resolves its own name. A package that nests another copy would bundle it.
 */
export const runtimeImporter = (environment: DevEnvironment, id: string): string | undefined => (runtimeImport.test(id) ? knownDependency(environment, '@meekojs/meeko')?.src : undefined)

/** Bundles a file by itself as the optimizer would, to know if it can. */
function dependencyBundler(environment: DevEnvironment): (file: string) => Promise<DependencyBundle> {
	const config = environment.getTopLevelConfig()
	const { rolldownOptions = {} } = environment.config.optimizeDeps
	const resolveImport = createIdResolver(config, { asSrc: false, scan: true })
	const resolveRequire = createIdResolver(config, { asSrc: false, scan: true, isRequire: true })
	const rolldown = viteRolldown().catch(() => undefined)
	const resolver: Rolldown.Plugin = {
		name: 'meeko:dependency-bundle',
		resolveId: {
			// Packages, and the files that stay out of the bundle; Rolldown resolves the rest as in Vite.
			filter: { id: [/^[#\w@][^:]/, leftOut] },
			async handler(id, importer, { kind }) {
				if (!importer) return undefined
				if (isExcluded(environment, id)) return { id, external: true }
				const resolved = await (kind === 'require-call' ? resolveRequire : resolveImport)(environment, id, runtimeImporter(environment, id) ?? importer)
				if (resolved === undefined) return undefined
				// A module of Node or an optional peer that is not installed.
				if (resolved.startsWith('__vite-')) return { id: emptyModule }
				// A `.jsx` named with its extension does go into the bundle.
				return { id: resolved, external: leftOut.test(resolved) && !/\.[jt]sx$/.test(id) }
			},
		},
		load: { filter: { id: /^\0meeko:empty$/ }, handler: () => 'module.exports = {}' },
	}
	const bundle = async (build: typeof Rolldown.rolldown, input: string, moduleTypes: Rolldown.InputOptions['moduleTypes']): Promise<unknown> => {
		const plugins = ([rolldownOptions.plugins] as unknown[]).flat(Infinity) as Rolldown.RolldownPluginOption[]
		try {
			const bundled = await build({
				...rolldownOptions,
				input,
				logLevel: 'silent',
				platform: rolldownOptions.platform ?? 'browser',
				plugins: [...plugins.filter((plugin) => !(plugin && 'name' in plugin && plugin.name === dependencyScanName)), resolver],
				transform: { ...rolldownOptions.transform, define: { 'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? config.mode), ...rolldownOptions.transform?.define } },
				resolve: { extensions: ['.tsx', '.ts', '.jsx', '.js', '.css', '.json'], ...rolldownOptions.resolve },
				moduleTypes: { '.css': 'js', ...rolldownOptions.moduleTypes, ...moduleTypes },
			})
			try {
				await bundled.generate({ format: 'esm' })
			} finally {
				await bundled.close()
			}
			return undefined
		} catch (error) {
			return error
		}
	}
	return async (file) => {
		const build = await rolldown
		// Without Rolldown there is nothing to check with: Vite decides, as it does for a package that bundles.
		if (!build) return { bundles: true }
		const error = await bundle(build, file, {})
		if (error === undefined) return { bundles: true }
		return (await bundle(build, file, { '.js': 'jsx' })) === undefined ? { bundles: false } : { bundles: false, reason: firstError(error) }
	}
}

interface CheckedDependencies {
	readonly bundle: ReturnType<typeof dependencyBundler>
	readonly results: Map<string, Promise<DependencyBundle>>
}

const checkedDependencies = new WeakMap<DevEnvironment, CheckedDependencies>()

/**
 * Whether the optimizer can take the package that `id` names, whose module is `file`. It bundles every
 * package together: one that it cannot bundle leaves the application without any of them, the runtime
 * included. The first time that one cannot, the terminal says it.
 */
export function checkDependency(environment: DevEnvironment, id: string, file: string): Promise<DependencyBundle> {
	const { optimizeDeps, logger } = environment.config
	// Vite takes what the project includes without asking, and leaves the rest out by itself.
	if (!optimizable.test(file) || optimizeDeps.include?.includes(id) || isExcluded(environment, id)) return Promise.resolve({ bundles: true })
	let checked = checkedDependencies.get(environment)
	if (!checked) checkedDependencies.set(environment, (checked = { bundle: dependencyBundler(environment), results: new Map() }))
	let result = checked.results.get(id)
	if (!result) {
		result = checked.bundle(file).then((found) => {
			if (found.reason !== undefined) {
				logger.warn(`[meeko] Vite no puede empaquetar "${id}" para el navegador y se sirve sin optimizar: si falla, sólo falla la página que lo importa. Añádelo a optimizeDeps.exclude si funciona así, o impórtalo sólo en el servidor. ${found.reason}`)
			}
			return found
		})
		checked.results.set(id, result)
	}
	return result
}

/** A dependency that a package of `node_modules` nests in another version than the application. */
interface NestedDependency {
	/** Its name in the optimizer, which knows each dependency by its name alone; `undefined` if it is not optimizable. */
	readonly name?: string
	readonly file: string
}

/** The files of the nested dependencies by their name in the optimizer, for its scan. */
const nestedFiles = new WeakMap<DevEnvironment, Map<string, string>>()

/**
 * The dependency that `importer`, a module of `node_modules`, gets by itself, if it is not
 * `applicationFile`, the one that the application gets with the same `id`. `undefined` leaves the
 * import to Vite, which serves that of the application: also when the package has none of its own.
 */
export async function nestedDependency(environment: DevEnvironment, id: string, importer: string, applicationFile: string): Promise<NestedDependency | undefined> {
	if (runtimeImport.test(id) || isExcluded(environment, id)) return undefined
	const file = (await resolveWithoutOptimizer(environment, id, importer).catch(() => null))?.id
	// A module of Node or an optional peer that is not installed is not a file.
	if (file === undefined || !isAbsolute(file) || file === applicationFile) return undefined
	if (!optimizable.test(file)) return { file }
	// Vite gives the real path of each file, except with this option.
	if (environment.config.resolve.preserveSymlinks && realpathSync(file) === realpathSync(applicationFile)) return undefined
	// Vite takes as a package a name that starts with a letter and has no `:` after it.
	const path = normalizePath(relative(environment.config.root, file)).replaceAll('../', '_/').replace(':', '_')
	const name = `${path} > ${id}`
	let files = nestedFiles.get(environment)
	if (!files) nestedFiles.set(environment, (files = new Map()))
	files.set(name, file)
	return { name, file }
}

/**
 * The URL of a package that Vite would not serve well by itself, for the module that imports it:
 *
 * - One that the optimizer cannot bundle is served file by file, as those of `optimizeDeps.exclude`.
 * - One that a package nests in another version is optimized under its own name. Vite looks for an
 *   optimized dependency by the name of the import, and would serve that of the application.
 *
 * `undefined` leaves the import to Vite. It also covers what the scan does not see: a start with
 * Vite's cache and an import added later. `options` are those of the `resolveId` hook that asks.
 */
export async function dependencyUrl(environment: DevEnvironment, id: string, importer: string, options: object | undefined): Promise<string | undefined> {
	// The scan resolves with the same hook, and waiting for it here would never end.
	if ((options as { readonly scan?: boolean } | undefined)?.scan) return nestedFiles.get(environment)?.get(id)
	const optimizer = environment.depsOptimizer
	if (!optimizer || !packageImport.test(id) || isExcluded(environment, id)) return undefined
	await optimizer.scanProcessing
	const { browserHash } = optimizer.metadata
	const known = knownDependency(environment, id)
	if (inNodeModules.test(importer)) {
		// Vite never optimizes by itself what a package imports.
		const nested = known?.src && (await nestedDependency(environment, id, importer, known.src))
		if (!nested) return undefined
		const { name, file } = nested
		if (name === undefined) return file
		const found = optimizer.metadata.depInfoList.find(({ src }) => src === file)
		if (found) return optimizer.getOptimizedDepId(found)
		if (optimizer.options.noDiscovery) return undefined
		if (isExcluded(environment, name) || (await checkDependency(environment, name, file)).reason !== undefined) return `${file}?v=${browserHash}`
		return optimizer.getOptimizedDepId(optimizer.registerMissingImport(name, file))
	}
	if (known) return undefined
	const file = (await resolveWithoutOptimizer(environment, id, importer))?.id
	if (file === undefined || (await checkDependency(environment, id, file)).reason === undefined) return undefined
	return `${file}?v=${browserHash}`
}

/** Vite's resolution during its scan, which does not register the package in the optimizer. */
export const resolveWithoutOptimizer = (environment: DevEnvironment, id: string, importer: string): ReturnType<DevEnvironment['pluginContainer']['resolveId']> => environment.pluginContainer.resolveId(id, importer, { scan: true } as object)
