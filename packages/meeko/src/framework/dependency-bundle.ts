import type { DevEnvironment, Rolldown } from 'vite'

import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { createIdResolver } from 'vite'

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
/** What the optimizer bundles; it leaves any other file, such as a style sheet or an image, out of the bundle. */
const bundledFile = /\.(?:[cm]?[jt]s|json|node|meeko)(?:\?.*)?$/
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
const isExcluded = ({ config }: DevEnvironment, id: string): boolean => config.optimizeDeps.exclude?.some((name) => id === name || id.startsWith(`${name}/`)) ?? false

/** Bundles a file by itself as the optimizer would, to know if it can. */
function dependencyBundler(environment: DevEnvironment): (file: string) => Promise<DependencyBundle> {
	const config = environment.getTopLevelConfig()
	const { rolldownOptions = {} } = environment.config.optimizeDeps
	const resolveImport = createIdResolver(config, { asSrc: false, scan: true })
	const resolveRequire = createIdResolver(config, { asSrc: false, scan: true, isRequire: true })
	const rolldown = viteRolldown()
	const resolver: Rolldown.Plugin = {
		name: 'meeko:dependency-bundle',
		resolveId: {
			// Packages, and the files that may stay out of the bundle; Rolldown resolves the rest as in Vite.
			filter: { id: [/^[#\w@][^:]/, /\.(?![cm]?[jt]sx?$|json$)\w+(?:\?.*)?$/] },
			async handler(id, importer, { kind }) {
				if (!importer) return undefined
				if (isExcluded(environment, id)) return { id, external: true }
				const resolved = await (kind === 'require-call' ? resolveRequire : resolveImport)(environment, id, importer)
				if (resolved === undefined) return undefined
				// A module of Node or an optional peer that is not installed.
				if (resolved.startsWith('__vite-')) return { id: emptyModule }
				return { id: resolved, external: !bundledFile.test(resolved) }
			},
		},
		load: { filter: { id: /^\0meeko:empty$/ }, handler: () => 'module.exports = {}' },
	}
	const bundle = async (input: string, moduleTypes: Rolldown.InputOptions['moduleTypes']): Promise<unknown> => {
		const plugins = ([rolldownOptions.plugins] as unknown[]).flat(Infinity) as Rolldown.RolldownPluginOption[]
		try {
			const build = await (
				await rolldown
			)({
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
				await build.generate({ format: 'esm' })
			} finally {
				await build.close()
			}
			return undefined
		} catch (error) {
			return error
		}
	}
	return async (file) => {
		const error = await bundle(file, {})
		if (error === undefined) return { bundles: true }
		return (await bundle(file, { '.js': 'jsx' })) === undefined ? { bundles: false } : { bundles: false, reason: firstError(error) }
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

/**
 * The URL of a package that the optimizer cannot bundle, for the module that imports it: it is served
 * file by file, as those of `optimizeDeps.exclude`. `undefined` leaves the import to Vite. It also
 * covers what the scan does not see: a start with Vite's cache and an import added later. `options`
 * are those of the `resolveId` hook that asks.
 */
export async function unoptimizedDependency(environment: DevEnvironment, id: string, importer: string, options: object | undefined): Promise<string | undefined> {
	// The scan resolves with the same hook, and waiting for it here would never end.
	if ((options as { readonly scan?: boolean } | undefined)?.scan) return undefined
	const optimizer = environment.depsOptimizer
	// Vite never optimizes what a package imports by itself.
	if (!optimizer || !packageImport.test(id) || inNodeModules.test(importer) || isExcluded(environment, id)) return undefined
	await optimizer.scanProcessing
	const { optimized, discovered, browserHash } = optimizer.metadata
	if (optimized[id] || discovered[id]) return undefined
	const file = (await resolveWithoutOptimizer(environment, id, importer))?.id
	if (file === undefined || (await checkDependency(environment, id, file)).reason === undefined) return undefined
	return `${file}?v=${browserHash}`
}

/** Vite's resolution during its scan, which does not register the package in the optimizer. */
export const resolveWithoutOptimizer = (environment: DevEnvironment, id: string, importer: string): ReturnType<DevEnvironment['pluginContainer']['resolveId']> => environment.pluginContainer.resolveId(id, importer, { scan: true } as object)
