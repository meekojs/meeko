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
	/** Every file of the bundle. */
	readonly files?: readonly string[]
}

/** An import of a package, which may also be an alias. */
export const packageImport = /^[\w@][^:]/
/** A module of a package, the only thing that the optimizer takes by itself. */
export const optimizable = /[\\/]node_modules[\\/].*\.[cm]?[jt]s$/
export const inNodeModules = /[\\/]node_modules[\\/]/
/** An import of the runtime, of which a page can only have one copy: that of the application. */
export const runtimeImport = /^@meekojs\/meeko(?:\/|$)/
/** The folder of a copy of the runtime, from the path of one of its files. */
const runtimeCopy = /^.*\/node_modules\/@meekojs\/meeko(?=\/)/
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
const isExcluded = ({ config }: DevEnvironment, id: string): boolean => config.optimizeDeps.exclude?.some((name) => id === name || id.startsWith(`${name}/`)) ?? false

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
				const resolved = await (kind === 'require-call' ? resolveRequire : resolveImport)(environment, id, importer)
				if (resolved === undefined) return undefined
				// A module of Node or an optional peer that is not installed.
				if (resolved.startsWith('__vite-')) return { id: emptyModule }
				// A `.jsx` named with its extension does go into the bundle.
				return { id: resolved, external: leftOut.test(resolved) && !/\.[jt]sx$/.test(id) }
			},
		},
		load: { filter: { id: /^\0meeko:empty$/ }, handler: () => 'module.exports = {}' },
	}
	const bundle = async (build: typeof Rolldown.rolldown, input: string, moduleTypes: Rolldown.InputOptions['moduleTypes']): Promise<{ readonly files: readonly string[] } | { readonly error: unknown }> => {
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
				return { files: await bundled.watchFiles }
			} finally {
				await bundled.close()
			}
		} catch (error) {
			return { error }
		}
	}
	return async (file) => {
		const build = await rolldown
		// Without Rolldown there is nothing to check with: Vite decides, as it does for a package that bundles.
		if (!build) return { bundles: true }
		const result = await bundle(build, file, {})
		if ('files' in result) return { bundles: true, files: result.files }
		return 'files' in (await bundle(build, file, { '.js': 'jsx' })) ? { bundles: false } : { bundles: false, reason: firstError(result.error) }
	}
}

interface CheckedDependencies {
	readonly bundle: ReturnType<typeof dependencyBundler>
	readonly results: Map<string, Promise<DependencyBundle>>
}

const checkedDependencies = new WeakMap<DevEnvironment, CheckedDependencies>()

/** Bundles the dependency `name` once, and says in the terminal what `problem` finds in the result. */
function bundleOnce(environment: DevEnvironment, name: string, file: string, problem: (found: DependencyBundle) => string | undefined): Promise<DependencyBundle> {
	let checked = checkedDependencies.get(environment)
	if (!checked) checkedDependencies.set(environment, (checked = { bundle: dependencyBundler(environment), results: new Map() }))
	let result = checked.results.get(name)
	if (!result) {
		result = checked.bundle(file).then((found) => {
			const message = problem(found)
			if (message !== undefined) environment.config.logger.warn(`[meeko] ${message}`)
			return found
		})
		checked.results.set(name, result)
	}
	return result
}

/**
 * Whether the optimizer can take the package that `id` names, whose module is `file`. It bundles every
 * package together: one that it cannot bundle leaves the application without any of them, the runtime
 * included. The first time that one cannot, the terminal says it.
 */
export function checkDependency(environment: DevEnvironment, id: string, file: string): Promise<DependencyBundle> {
	// Vite takes what the project includes without asking, and leaves the rest out by itself.
	if (!optimizable.test(file) || environment.config.optimizeDeps.include?.includes(id) || isExcluded(environment, id)) return Promise.resolve({ bundles: true })
	return bundleOnce(environment, id, file, ({ reason }) => (reason === undefined ? undefined : `Vite no puede empaquetar "${id}" para el navegador y se sirve sin optimizar: si falla, sólo falla la página que lo importa. Añádelo a optimizeDeps.exclude si funciona así, o impórtalo sólo en el servidor. ${reason}`))
}

/** What the optimizer has under the name of an import: the dependency of the application. */
export const knownDependency = ({ depsOptimizer }: DevEnvironment, id: string) => depsOptimizer?.metadata.optimized[id] ?? depsOptimizer?.metadata.discovered[id]

/** The files of the nested dependencies by their name in the optimizer, for its scan. */
const nestedFiles = new WeakMap<DevEnvironment, Map<string, string>>()

/**
 * The name with which to optimize the version of `id` that the package of `importer` nests. The
 * optimizer knows each dependency by its name alone, and would serve to both `applicationFile`, that
 * of the application. `undefined` leaves it so: there is no other version, or it cannot be bundled,
 * or it brings a second copy of the runtime to pages that work without it.
 */
export async function nestedDependency(environment: DevEnvironment, id: string, importer: string, applicationFile: string): Promise<string | undefined> {
	if (runtimeImport.test(id) || isExcluded(environment, id)) return undefined
	const file = (await resolveWithoutOptimizer(environment, id, importer).catch(() => null))?.id
	if (file === undefined || file === applicationFile || !isAbsolute(file) || !optimizable.test(file)) return undefined
	// Vite gives the real path of each file, except with this option.
	if (environment.config.resolve.preserveSymlinks && realpathSync(file) === realpathSync(applicationFile)) return undefined
	const path = normalizePath(relative(environment.config.root, file))
	const runtime = runtimeCopy.exec(knownDependency(environment, '@meekojs/meeko')?.src ?? '')?.[0]
	const problem = ({ bundles, reason = '', files = [] }: DependencyBundle): string | undefined => {
		if (!bundles) return `Vite no puede empaquetar "${path}" para el navegador: el paquete que lo trae recibe la versión de "${id}" de la aplicación. ${reason}`.trimEnd()
		const copies = files.flatMap((bundled) => runtimeCopy.exec(normalizePath(bundled))?.[0] ?? [])
		return copies.some((copy) => copy !== runtime) ? `"${path}" usa otra copia de @meekojs/meeko: el paquete que lo trae recibe la versión de "${id}" de la aplicación.` : undefined
	}
	// Vite reads as a package a name that starts with a letter and has no `:` after it.
	const name = `${path.replaceAll('../', '_/').replace(':', '_')} > ${id}`
	if (problem(await bundleOnce(environment, name, file, problem)) !== undefined) return undefined
	let files = nestedFiles.get(environment)
	if (!files) nestedFiles.set(environment, (files = new Map()))
	files.set(name, file)
	return name
}

/**
 * The URL of a package that Vite would not serve well by itself, for the module that imports it:
 *
 * - One that the optimizer cannot bundle is served file by file, as those of `optimizeDeps.exclude`.
 *   It also covers what the scan does not see: a start with Vite's cache and an import added later.
 * - The version that a package nests, if the scan found it. One found later stays as that of the
 *   application: optimizing it then would reload the page.
 *
 * `undefined` leaves the import to Vite. `options` are those of the `resolveId` hook that asks.
 */
export async function dependencyUrl(environment: DevEnvironment, id: string, importer: string, options: object | undefined): Promise<string | undefined> {
	// The scan resolves with the same hook, and waiting for it here would never end.
	if ((options as { readonly scan?: boolean } | undefined)?.scan) return nestedFiles.get(environment)?.get(id)
	const optimizer = environment.depsOptimizer
	if (!optimizer || !packageImport.test(id) || isExcluded(environment, id)) return undefined
	await optimizer.scanProcessing
	const { depInfoList, browserHash } = optimizer.metadata
	if (inNodeModules.test(importer)) {
		// Vite never optimizes by itself what a package imports.
		const nested = depInfoList.filter((dependency) => dependency.id.endsWith(` > ${id}`))
		if (!nested.length) return undefined
		const file = (await resolveWithoutOptimizer(environment, id, importer).catch(() => null))?.id
		const own = nested.find(({ src }) => src === file)
		return own && optimizer.getOptimizedDepId(own)
	}
	if (knownDependency(environment, id)) return undefined
	const file = (await resolveWithoutOptimizer(environment, id, importer))?.id
	if (file === undefined || (await checkDependency(environment, id, file)).reason === undefined) return undefined
	return `${file}?v=${browserHash}`
}

/** Vite's resolution during its scan, which does not register the package in the optimizer. */
export const resolveWithoutOptimizer = (environment: DevEnvironment, id: string, importer: string): ReturnType<DevEnvironment['pluginContainer']['resolveId']> => environment.pluginContainer.resolveId(id, importer, { scan: true } as object)
