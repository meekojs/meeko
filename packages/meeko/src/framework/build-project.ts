import type { InlineConfig, Plugin } from 'vite'

import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'

import type { MeekoAdapterName, MeekoConfig } from '../modules/define-meeko-config'
import type { BuildAppData } from './app-manifest'
import type { PrerenderIndex } from './prerender'

import { realProjectRoot } from '../compiler/project-root'
import { envString } from '../server/runtime/env'
import { documentModules } from '../server/runtime/module-preload'
import { documentHeadInput } from '../shared/head'
import { cloudflareEntrySource } from './adapter-templates'
import { buildDataFile, findRuntimeFile, frameworkClientEntry, frameworkNodeEntry, portableErrorPage, portableRoutes } from './app-manifest'
import { assetKey } from './asset-key'
import { assetManifest, clientAssets, importedStylesheets, readViteManifest } from './build-assets'
import { adapterOutput, assertBuildAdapter, bundledAdapters, clientOutput, cloudflareAdapter, nodeOutput, prerenderServer, prerenderStaging, staticClientEntry } from './build-outputs'
import { clientCodeSplitting } from './client-chunks'
import { cloudflareAssetsDirectory, cloudflarePrerenderDirectory, cloudflareTaskTrigger, wranglerConfig, wranglerSource } from './cloudflare-build'
import { codeIdentifier, pendingCodeId } from './code-id'
import { configuredListen, discoverConfiguredRoutes, loadConfiguredModules, resolveConfigSources } from './config'
import { configuredContentSecurityPolicy, configuredSite, warnBlockedResources } from './csp-build-warnings'
import { dependencyFiles } from './dependency-files'
import { externalizeDocumentScripts } from './external-scripts'
import { resolvedDocument, resolveSiteOrigin } from './module-loader'
import { knownPublicFiles, writeModulePublicFiles } from './module-public-files'
import { prepareProject } from './prepare-project'
import { prerenderForBuild } from './prerender'
import { scriptlessClientEntrySource, staticClientEntrySource } from './project-templates'
import { publicCacheControl } from './public-cache'
import { discoverErrorPage } from './routes-discovery'
import { assertNoLegacySessionFile } from './runtime-migration'
import { configuredResponseSecurity } from './secure-defaults'
import { robotsTxt, siteFilesOptions, sitemapEntryRoutes, sitemapUrls, sitemapXml } from './site-files'
import { assertStaticApp, writeStaticOutput } from './static-adapter'
import { hasFrameworkTsconfigs, prepareFrameworkTypeDeclarations } from './type-declarations'
import { usedComponents } from './used-components'
import { withModules } from './vite-config'

/** Bit de `light-dark()` en `lightningcss.Features`; debe conservarse para seguir el `color-scheme` del elemento. */
const lightningCssLightDark = 1 << 20

/**
 * Opciones de CSS del build del cliente. La bajada de Lightning CSS convierte `light-dark()` en variables
 * que sólo siguen `prefers-color-scheme`, pero el tema explícito de Meeko y las superficies invertidas de UI
 * cambian `color-scheme` en el propio elemento. Se excluye siempre, con o sin `theme`: la función nativa sí
 * lo sigue y, sin `theme`, el resultado en producción coincide con el de `meeko dev`.
 */
export const clientCssOptions = (): { lightningcss: { exclude: number } } => ({ lightningcss: { exclude: lightningCssLightDark } })

/** The module that replaces Meeko's HTML parser for CSP hashes in a Worker without `contentSecurityPolicy`. */
const documentHashesStub = '\0meeko:document-hashes'

/**
 * Leaves the HTML parser of the CSP hashes (parse5) out of a Worker whose configuration has no
 * `contentSecurityPolicy`: Meeko's page handler only loads it to hash a document for its own CSP, and
 * a Worker is one module, where a dynamic import is bundled too.
 */
const withoutDocumentHashes: Plugin = {
	name: 'meeko:without-document-hashes',
	enforce: 'pre',
	resolveId(source, importer) {
		if (source !== './inline-sources.js' || !importer) return null
		return /[\\/]server[\\/]runtime[\\/]framework-render\.[jt]s$/.test(importer.split('?')[0]!) ? documentHashesStub : null
	},
	load(id) {
		if (id !== documentHashesStub) return null
		return 'export function documentHashes() { throw new Error("This Worker was built without server.contentSecurityPolicy; rebuild it to hash documents"); }\n'
	},
}

/**
 * Opciones de {@link buildProject}.
 *
 * @example
 * ```ts
 * import { buildProject } from "@meekojs/meeko/build";
 * import type { BuildProjectOptions } from "@meekojs/meeko/build";
 *
 * const options: BuildProjectOptions = { adapter: "deno" };
 * await buildProject(process.cwd(), options);
 * ```
 */
export interface BuildProjectOptions {
	/** Sustituye a `MeekoConfig.server.adapter`. */
	readonly adapter?: MeekoAdapterName
}

/**
 * Resultado de {@link buildProject}.
 *
 * @example
 * ```ts
 * import { buildProject } from "@meekojs/meeko/build";
 *
 * const { adapter, output } = await buildProject(process.cwd());
 * console.log(`build ${adapter} en ${output}`);
 * ```
 */
export interface BuildProjectResult {
	/** Adaptador usado. */
	readonly adapter: MeekoAdapterName
	/** Carpeta de salida, ejecutable sin las fuentes de la aplicación. */
	readonly output: string
}

/** `server.shutdownTimeout` of the configuration as the field of `nodeServer`; its validation rejects it outside the node, bun and deno adapters. */
function configuredShutdownTimeout(config: MeekoConfig): { readonly shutdownTimeout?: number } {
	const timeout = config.server && 'shutdownTimeout' in config.server ? config.server.shutdownTimeout : undefined
	return timeout === undefined ? {} : { shutdownTimeout: timeout }
}

/** `server.idleTimeout` of the configuration as the field of `nodeServer`; its validation rejects it outside the bun adapter. */
function configuredIdleTimeout(config: MeekoConfig): { readonly idleTimeout?: number } {
	const timeout = config.server && 'idleTimeout' in config.server ? config.server.idleTimeout : undefined
	return timeout === undefined ? {} : { idleTimeout: timeout }
}

/** `server.maxRequestBodySize` of the configuration as the field of `nodeServer`; its validation rejects it outside the bun adapter. */
function configuredMaxRequestBodySize(config: MeekoConfig): { readonly maxRequestBodySize?: number } {
	const bytes = config.server && 'maxRequestBodySize' in config.server ? config.server.maxRequestBodySize : undefined
	return bytes === undefined ? {} : { maxRequestBodySize: bytes }
}

/** `server.workers` of the configuration, whatever adapter declares it; its validation rejects it in the others. */
function configuredWorkers(config: MeekoConfig): number | 'auto' | undefined {
	return config.server && 'workers' in config.server ? config.server.workers : undefined
}

/**
 * Warns when `--adapter` replaces the adapter of the configuration while `server.workers` is set and
 * the new output does not start its own processes, so it ignores it.
 */
export function warnIgnoredWorkers(config: MeekoConfig, adapter: MeekoAdapterName, write: (text: string) => void = (text) => process.stderr.write(text)): void {
	const workers = configuredWorkers(config)
	if (workers === undefined || (adapter !== 'cloudflare' && adapter !== 'static')) return
	write(`[meeko] Aviso: server.workers (${String(workers)}) sólo se aplica a las salidas node, bun y deno, pero este build usa el adaptador ${adapter}: se ignora. Quítalo de meeko.config.ts o construye con otro adaptador.\n`)
}

/**
 * Warns when the output starts its own server but the project has no `server/runtime.ts` and the
 * environment does not set `MEEKO_REDIS_URL`: in production Meeko then refuses to start, because it
 * has no persistent session store, even if the application never uses sessions.
 */
export function warnMissingSessionStore(root: string, adapter: MeekoAdapterName, env: unknown = process.env, write: (text: string) => void = (text) => process.stderr.write(text)): void {
	if (adapter !== 'node' && adapter !== 'bun' && adapter !== 'deno') return
	if (findRuntimeFile(root) !== undefined || envString(env, 'MEEKO_REDIS_URL') !== undefined) return
	write('[meeko] Aviso: sin server/runtime.ts, esta salida no arranca en producción hasta que defina MEEKO_REDIS_URL (sesiones en Redis). Si la aplicación no usa sesiones, crea server/runtime.ts con `export default defineServerRuntime(() => ({ sessions: false }))`.\n')
}

/**
 * Construye el proyecto como `meeko build`: el cliente, el bundle de servidor del adaptador y sus
 * páginas prerenderizadas, bajo `.meeko/output/<adapter>/`. El adaptador sale de `options`, de
 * `meeko.config.ts` o, por defecto, `node`. Necesita `vite` instalado. No comprueba tipos; desde
 * `1.7`, en un proyecto limpio (sin `meeko check` ni `meeko dev` previos) genera antes los tipos y
 * los `tsconfig.*.json` de `.meeko/`, como `meeko check`.
 *
 * @param projectRoot Carpeta del proyecto.
 * @param options Adaptador que sustituye al de la configuración.
 * @returns El adaptador y la carpeta de salida.
 * @throws {Error} Si el adaptador no existe, el proyecto conserva `server/session.ts` o falla el build.
 * @example
 * ```ts
 * import { buildProject } from "@meekojs/meeko/build";
 *
 * const result = await buildProject(process.cwd(), { adapter: "cloudflare" });
 * // result.output: <proyecto>/.meeko/output/cloudflare
 * ```
 * @see https://meekojs.com/docs/framework#build-despliegue-y-verificación
 */
export async function buildProject(projectRoot: string, options: BuildProjectOptions = {}): Promise<BuildProjectResult> {
	const root = realProjectRoot(projectRoot)
	const { config, modules } = await loadConfiguredModules(root)
	const adapter = assertBuildAdapter(options.adapter ?? config.server?.adapter ?? 'node')
	warnIgnoredWorkers(config, adapter)
	warnMissingSessionStore(root, adapter)
	assertNoLegacySessionFile(root)
	const outputDirectory = adapterOutput(adapter)
	const output = resolve(root, outputDirectory)
	// The caller gets the folder under the path it asked for.
	const result: BuildProjectResult = { adapter, output: resolve(projectRoot, outputDirectory) }
	// Absolute URLs need the public origin; without it the build fails before building anything.
	// Only what writes one resolves it: an origin nothing uses is never read nor validated.
	const siteFiles = siteFilesOptions(config)
	const origin = siteFiles.sitemap ? resolveSiteOrigin(config) : undefined
	const seo = resolvedDocument(config, modules)?.seo
	const needsOrigin = [
		...(siteFiles.sitemap && origin === undefined ? ['sitemap'] : []),
		...(typeof seo === 'object' && (seo.canonical || seo.ogUrl) && seo.origin === undefined ? ['document.seo (canonical y og:url)'] : []),
	]
	if (needsOrigin.length) {
		throw new Error(`${needsOrigin.join(' y ')} ${needsOrigin.length > 1 ? 'necesitan' : 'necesita'} la URL pública del sitio: declara site en meeko.config.ts (site: "https://example.com") o define MEEKO_PUBLIC_ORIGIN al construir`)
	}
	if (adapter === 'static') await assertStaticApp(root)
	await modules.callHook('build:before', { adapter, output })
	await prepareProject(root)
	// `meeko build` checks the project first, which writes them; a clean project called from a
	// script has none, and Vite fails on the references of its tsconfig.json.
	if (!(await hasFrameworkTsconfigs(root))) await prepareFrameworkTypeDeclarations(root)
	// On a static host navigation reads each page's payload file instead of negotiating Accept. That
	// entry has its own file: the shared one in .meeko/generated stays the server-negotiating entry.
	const clientEntry = adapter === 'static' ? staticClientEntry : frameworkClientEntry
	const scriptless = adapter === 'static' && config.server?.adapter === 'static' && config.server.inlineScripts === false ? externalizeDocumentScripts(resolvedDocument(config, modules)) : undefined
	if (adapter === 'static') {
		await mkdir(resolve(root, dirname(staticClientEntry)), { recursive: true })
		await writeFile(resolve(root, staticClientEntry), scriptless ? scriptlessClientEntrySource(scriptless.document) : staticClientEntrySource, 'utf8')
	}
	await modules.callHook('routes:resolved', { routes: await discoverConfiguredRoutes(root) })
	const vite = await import('vite')
	const { meeko } = await import('../vite')
	const build = (base: InlineConfig): ReturnType<typeof vite.build> => vite.build(withModules(modules, { ...base, plugins: [...(base.plugins ?? []), knownPublicFiles(modules)] }, 'build'))
	const componentsInUse = usedComponents({
		entry: resolve(root, clientEntry),
		registry: resolve(root, '.meeko', 'generated', 'components.ts'),
		sourceRoots: (await resolveConfigSources(root, config)).map((source) => source.root),
		moduleDirectories: modules.componentsDirs.map(({ dir }) => dir),
	})
	const importedStyles = new Set<string>()
	const lazyComponents = new Set<string>()
	await build({
		root,
		configFile: false,
		css: clientCssOptions(),
		plugins: [componentsInUse, importedStylesheets(importedStyles), meeko({ lazyComponents })],
		logLevel: 'warn',
		build: {
			outDir: clientOutput,
			manifest: true,
			emptyOutDir: true,
			// The same modules per route in fewer chunks; see clientCodeSplitting.
			rollupOptions: { input: clientEntry, output: { codeSplitting: clientCodeSplitting(root) } },
		},
	})
	const clientDirectory = resolve(root, clientOutput)
	// Module public files join the client build before its asset manifest is computed.
	await writeModulePublicFiles(clientDirectory, modules)
	for (const [file, code] of scriptless?.files ?? []) {
		await mkdir(dirname(join(clientDirectory, file)), { recursive: true })
		await writeFile(join(clientDirectory, file), code, 'utf8')
	}
	const sitemapUrl = siteFiles.sitemap && origin ? new URL('/sitemap.xml', origin).href : undefined
	if (siteFiles.sitemap && existsSync(join(clientDirectory, 'sitemap.xml'))) {
		throw new Error('El archivo público sitemap.xml (de public/ o de un módulo) choca con el que genera la opción sitemap de meeko.config.ts; quita uno de los dos')
	}
	// robots.txt only needs the configuration: it joins the client build like a public file.
	if (siteFiles.robots) {
		const target = join(clientDirectory, 'robots.txt')
		if (existsSync(target)) throw new Error('El archivo público robots.txt (de public/ o de un módulo) choca con el que genera la opción robots de meeko.config.ts; quita uno de los dos')
		await writeFile(target, robotsTxt(siteFiles.robots, sitemapUrl), 'utf8')
	}
	const listen = configuredListen(config)
	const viteManifest = await readViteManifest(root)
	// The modules each document hydrates with: their static imports are preloaded by route, and their stylesheets
	// linked. Those of defineLazyComponents, only in the documents that render them.
	const hydrated = [...documentModules(portableRoutes(root, await discoverConfiguredRoutes(root), { sidecars: 'client' }), await portableErrorPage(root)), ...lazyComponents]
	// One id for the whole build, also when the Node server is built twice (with a sitemap).
	const buildId = randomUUID()
	// The first server bundle gives the one of its code, before it renders any page; every later one carries it.
	let codeId = pendingCodeId
	const publicCache = await publicCacheControl(resolve(root, 'public'), config.server && config.server.adapter !== 'static' ? config.server.publicCache : undefined)
	// An asset carries its own policy, which `publicFileHeaders` does not replace: it goes in the manifest.
	for (const [path, headers] of modules.publicFileHeaders) {
		const policy = Object.entries(headers).find(([name]) => name.toLowerCase() === 'cache-control')?.[1]
		if (policy !== undefined) publicCache.set(assetKey(path.split('/')), policy)
	}
	const writeData = async (): Promise<void> => {
		const data: BuildAppData = {
			client: clientAssets(viteManifest, clientEntry, hydrated, importedStyles),
			assets: await assetManifest(clientDirectory, viteManifest, modules.publicFileImmutable, publicCache),
			node: { host: listen.host ?? '127.0.0.1', port: listen.port ?? 4173, workers: configuredWorkers(config) ?? 1, ...configuredShutdownTimeout(config), ...configuredIdleTimeout(config), ...configuredMaxRequestBodySize(config) },
			buildId,
			codeId,
			...(scriptless ? { scriptless: { ...(scriptless.document ? { document: scriptless.document } : {}) } } : {}),
		}
		await mkdir(resolve(root, '.meeko/build'), { recursive: true })
		await writeFile(resolve(root, buildDataFile), JSON.stringify(data, null, 2) + '\n', 'utf8')
	}
	await writeData()
	const buildNodeServer = (outDir: string): ReturnType<typeof vite.build> =>
		build({
			root,
			configFile: false,
			plugins: [meeko(), dependencyFiles(root, { report: outDir === nodeOutput || adapter === 'static' }), ...(codeId === pendingCodeId ? [codeIdentifier(root, buildId, (id) => (codeId = id))] : [])],
			logLevel: 'warn',
			ssr: { external: ['@meekojs/meeko'] },
			build: {
				ssr: frameworkNodeEntry,
				// public/ belongs to the client build, which the server reads from client/.
				outDir,
				emptyOutDir: true,
				copyPublicDir: false,
				// Without the comments that name each module: their paths depend on the folder of the build, and so would its id.
				rollupOptions: { experimental: { attachDebugInfo: 'none' }, output: { entryFileNames: 'index.mjs', chunkFileNames: 'chunks/[name]-[hash].mjs' } },
			},
		})
	// A Node server renders the prerendered pages for every adapter. The sitemap lists those pages
	// and the Node output serves only the files of the asset manifest baked into its bundle, so with
	// a sitemap Node renders them with an intermediate server and builds its own afterwards.
	const nodeTarget = adapter === 'node' && !siteFiles.sitemap ? nodeOutput : prerenderServer
	await buildNodeServer(nodeTarget)
	await writeData()
	// The routes whose options name sitemapEntries: only their modules are loaded to evaluate it.
	const sitemapRoutes = siteFiles.sitemap ? await sitemapEntryRoutes(await discoverConfiguredRoutes(root)) : new Set<string>()
	const { sitemap: declared } = await prerenderForBuild(root, `${nodeTarget}/index.mjs`, prerenderStaging, { sitemapRoutes })
	await warnBlockedResources({
		policy: configuredContentSecurityPolicy(config, adapter),
		site: configuredSite(config),
		prerenderDirectory: resolve(root, prerenderStaging),
		clientDirectory,
		head: documentHeadInput(resolvedDocument(config, modules)),
	})
	if (siteFiles.sitemap && origin) {
		const index = JSON.parse(await readFile(resolve(root, prerenderStaging, 'manifest.json'), 'utf8')) as PrerenderIndex
		const urls = await sitemapUrls({
			index,
			prerenderDirectory: resolve(root, prerenderStaging),
			routes: await discoverConfiguredRoutes(root),
			declared,
			...(siteFiles.sitemap.exclude ? { exclude: siteFiles.sitemap.exclude } : {}),
		})
		// Modules may change the URLs or annotate them, such as with the language versions of i18n.
		await modules.callHook('sitemap:resolved', { urls })
		await writeFile(join(clientDirectory, 'sitemap.xml'), sitemapXml(origin, urls), 'utf8')
		await writeData()
		if (adapter === 'node') await buildNodeServer(nodeOutput)
	}
	if (adapter === 'static') {
		await writeStaticOutput({
			root,
			output,
			clientDirectory,
			prerenderDirectory: resolve(root, prerenderStaging),
			nodeServer: `${nodeTarget}/index.mjs`,
			config: config.server?.adapter === 'static' ? config.server : undefined,
			poweredBy: config.poweredBy !== false,
			errorPage: (await discoverErrorPage(root)) !== undefined,
		})
		await modules.callHook('build:done', { adapter, output })
		return result
	}
	if (adapter === 'bun' || adapter === 'deno') {
		const target = bundledAdapters[adapter]
		for (const [file, source] of Object.entries({ ...target.modules, [target.entry]: target.source })) await writeFile(resolve(root, file), source, 'utf8')
		await build({
			root,
			configFile: false,
			plugins: [meeko(), dependencyFiles(root)],
			logLevel: 'warn',
			// Bundle every dependency, including Meeko itself; only runtime built-ins stay external.
			ssr: {
				noExternal: true,
				resolve: { conditions: [adapter, 'module', 'node', 'development|production'], externalConditions: [adapter, 'node', 'module-sync'] },
			},
			build: {
				ssr: target.entry,
				outDir: outputDirectory,
				emptyOutDir: true,
				copyPublicDir: false,
				rollupOptions: { output: { entryFileNames: target.file, chunkFileNames: 'chunks/[name]-[hash].js' } },
			},
		})
	}
	const cloudflare = config.server?.adapter === 'cloudflare' ? config.server : undefined
	if (adapter === 'cloudflare') {
		// The prerendered pages share the assets directory under a reserved prefix.
		if (existsSync(resolve(root, clientOutput, '_meeko'))) throw new Error('public/_meeko está reservado para la salida de Cloudflare de Meeko; cámbiale el nombre')
		// The tasks of server/tasks run from one Cron Trigger, whose period comes from their `every`.
		const tasks = await cloudflareTaskTrigger(root, `${nodeTarget}/index.mjs`)
		const wrangler = await wranglerConfig(root, cloudflare, tasks)
		const className = (wrangler.durable_objects as { bindings: Array<{ class_name: string }> }).bindings[0]!.class_name
		await writeFile(resolve(root, cloudflareAdapter.entry), cloudflareEntrySource(className, tasks), 'utf8')
		await build({
			root,
			configFile: false,
			plugins: [meeko(), dependencyFiles(root, { fileSystem: false }), ...(configuredResponseSecurity(config).contentSecurityPolicy ? [] : [withoutDocumentHashes])],
			logLevel: 'warn',
			// One self-contained module for workerd; only runtime modules stay external.
			ssr: {
				target: 'webworker',
				noExternal: true,
				resolve: { conditions: ['workerd', 'worker', 'browser', 'module', 'development|production'], externalConditions: ['workerd', 'worker'] },
			},
			build: {
				ssr: cloudflareAdapter.entry,
				// public/ is served from assets/ only; a copy next to worker.js would be uploaded with it.
				outDir: outputDirectory,
				emptyOutDir: true,
				copyPublicDir: false,
				rollupOptions: {
					external: [/^cloudflare:/, 'node:async_hooks'],
					output: { entryFileNames: cloudflareAdapter.file, codeSplitting: false },
				},
			},
		})
		await writeFile(join(output, cloudflareAdapter.config), wranglerSource(wrangler), 'utf8')
	}
	const publicFiles = adapter === 'cloudflare' ? cloudflareAssetsDirectory : 'client'
	await cp(resolve(root, clientOutput), join(output, publicFiles), {
		recursive: true,
		filter: (source) => relative(resolve(root, clientOutput), source).split(sep)[0] !== '.vite',
	})
	const prerenderOutput = adapter === 'cloudflare' ? cloudflarePrerenderDirectory : 'prerender'
	await rm(join(output, ...prerenderOutput.split('/')), { recursive: true, force: true })
	await cp(resolve(root, prerenderStaging), join(output, ...prerenderOutput.split('/')), { recursive: true })
	await modules.callHook('build:done', { adapter, output })
	return result
}
