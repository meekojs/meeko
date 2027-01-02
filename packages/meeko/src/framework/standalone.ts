import type { InlineConfig, Plugin } from 'vite'

import { randomUUID } from 'node:crypto'
import { existsSync, realpathSync, statSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import type { ResolvedThemeConfig } from '../shared/theme'
import type { MeekoConfig } from './config'
import type { SyntaxNode } from './inline-code'
import type { ResolvedModules } from './module-loader'

import { linkComponentSpecifier } from '../autoimports/components'
import { escapeHtml, serializeJson } from '../core/server'
import { themeScript } from '../shared/theme'
import { clientCssOptions } from './build-project'
import { loadConfiguredModules, resolveConfigSources } from './config'
import { contentTypes } from './content-types'
import { dependencyFiles, within } from './dependency-files'
import { inlineModuleScript, inlineModuleUrls, inlineStylesheet, inlineStylesheetUrls, moduleReferences, stylesheetReferences, visitNodes } from './inline-code'
import { resolvedDocument } from './module-loader'
import { knownPublicFiles, publicFileContents } from './module-public-files'
import { prepareProject } from './prepare-project'
import { globalStylesheetsModule } from './styles'
import { hasFrameworkTsconfigs, prepareFrameworkTypeDeclarations } from './type-declarations'
import { withModules } from './vite-config'

/**
 * Opciones de {@link buildStandalone}.
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { BuildStandaloneOptions } from "@meekojs/meeko/build";
 *
 * const options: BuildStandaloneOptions = { entry: "app/views/Panel.meeko", ui: true };
 * ```
 */
export interface BuildStandaloneOptions {
	/** El componente `.meeko`, desde `root`. */
	readonly entry: string
	/** Carpeta del proyecto; por defecto, la actual. */
	readonly root?: string
	/** Props del componente, en JSON. Se pinta con ellas al construir y se hidrata con las mismas. */
	readonly props?: Readonly<Record<string, unknown>>
	/**
	 * Incluye las hojas globales, la de los módulos (como `@meekojs/ui`) y `app/styles/main.css`, y
	 * aplica `theme` del proyecto. Sus fuentes también van dentro. Por defecto, `false`: sólo los estilos de los componentes.
	 */
	readonly ui?: boolean
	/** `<title>` del documento; por defecto, el nombre del componente. `useHead` no lo cambia. */
	readonly title?: string
	/** Reduce el código; por defecto, `true`. */
	readonly minify?: boolean
}

/**
 * Resultado de {@link buildStandalone}.
 *
 * @since 2.18.0
 * @example
 * ```ts
 * import type { StandaloneBuild } from "@meekojs/meeko/build";
 *
 * const size = ({ html }: StandaloneBuild): number => html.length;
 * ```
 */
export interface StandaloneBuild {
	/** El documento entero, sin `<script src>` ni `<link>` a otros archivos. */
	readonly html: string
}

/** What `@meekojs/meeko/framework` exports that needs the server or the router of the application. */
const unavailable: ReadonlySet<string> = new Set(['useState', 'useTheme', 'useApi', 'useRpcQuery', 'useApiMutation', 'useRpcMutation', 'useSocket', 'useRoute', 'useNavigation', 'navigate', 'useSearchParam', 'useLinkHref', 'useLayout', 'useAuth', 'invalidate'])

interface ImportNode extends SyntaxNode {
	readonly source?: { readonly value?: unknown } | null
	readonly specifiers?: readonly { readonly type: string; readonly imported?: { readonly name?: string }; readonly local?: { readonly name?: string } }[]
}

/** The file of a module inside the project, from `root`; `undefined` for the packages and what Meeko generates. */
function projectSource(root: string, id: string): string | undefined {
	const file = relative(root, id.replace(/\?.*$/, '')).replaceAll('\\', '/')
	return !/\.(?:meeko|[cm]?[jt]s)$/.test(file) || isAbsolute(file) || /(?:^|\/)node_modules\/|^\.\.\/|^\.meeko\//.test(file) ? undefined : file
}

/** Refuses the project's modules that ask for data or navigate: there is no server and no router. */
function withoutServer(root: string): Plugin {
	return {
		name: 'meeko:standalone-boundary',
		transform: {
			// After the plugin that compiles `.meeko` files and writes the auto-imports.
			order: 'post',
			handler(code, id) {
				const file = projectSource(root, id)
				if (!file) return null
				const refused = new Set<string>()
				visitNodes(this.parse(code), (visited) => {
					const node = visited as ImportNode
					if (!/^(?:Import|ExportNamed|ExportAll)(?:Declaration|Expression)$/.test(node.type) || typeof node.source?.value !== 'string') return
					const source = node.source.value.replaceAll('\\', '/')
					const generated = /\/\.meeko\/generated\/clients\.client(?:\.[jt]s)?$/.test(source)
					if (source !== linkComponentSpecifier && source !== '@meekojs/meeko/framework' && !generated) return
					// Which of its names the module uses is not known: a call would fail in the browser.
					if (!node.specifiers || node.specifiers.some(({ type }) => type === 'ImportNamespaceSpecifier')) {
						if (source !== linkComponentSpecifier) throw new Error(`buildStandalone: ${file} importa ${source} entero; importa por su nombre lo que usa, para comprobar que no necesita la aplicación`)
					}
					for (const { imported, local } of node.specifiers ?? [{ type: '' }]) {
						const name = imported?.name ?? local?.name ?? ''
						// What the compiler imports for a link that the template writes.
						if (source === linkComponentSpecifier || (name === 'useRoute' && local?.name?.startsWith('__meeko'))) refused.add('<MeekoLink>')
						else if (name === 'defineLazyComponents') throw new Error(`buildStandalone: ${file} usa defineLazyComponents, que carga cada componente aparte y no cabe en un único archivo HTML; importa los componentes con import * as y elige uno con <component is>`)
						else if (generated || unavailable.has(name)) refused.add(name)
					}
				})
				if (refused.size) throw new Error(`buildStandalone: ${file} usa ${[...refused].join(', ')}, que necesita el servidor, el router o el estado de la aplicación; pasa los datos por props o por postMessage`)
				return null
			},
		},
	}
}

/** Whether a file is the server's: in `server/` of the project or a layer, or an `.env*`, also through a link. */
type IsPrivate = (file: string) => boolean

async function privateFiles(root: string, config: MeekoConfig, modules: ResolvedModules): Promise<IsPrivate> {
	const written = [...(await resolveConfigSources(root, config)).map((source) => join(source.root, 'server')), ...modules.autoImportsDirs.filter(({ scope }) => scope === 'server').map(({ dir }) => resolve(root, dir))]
	const directories = written.flatMap((directory) => (existsSync(directory) ? [directory, realpathSync(directory)] : []))
	return (file) => [file, existsSync(file) ? realpathSync(file) : file].some((path) => /^\.env/i.test(basename(path)) || directories.some((directory) => within(directory, path)))
}

const refusePrivate = (name: string): never => {
	throw new Error(`buildStandalone: ${name} es del servidor (server/ o .env) y no puede ir en el HTML`)
}

/** The project of a build. */
interface StandaloneProject {
	readonly root: string
	readonly modules: ResolvedModules
	readonly isPrivate: IsPrivate
}

/** A file of `public/` by its path in it; `undefined` if there is none. One that leaves the folder, also through a link, is refused with its `url`. */
function publicFile({ root, isPrivate }: StandaloneProject, path: string, url: string): string | undefined {
	const directory = join(root, 'public')
	const file = join(directory, path)
	const refuse = (): never => {
		throw new Error(`buildStandalone: ${url} sale de la carpeta public/`)
	}
	if (!within(directory, file)) refuse()
	if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return undefined
	if (!within(realpathSync(directory), realpathSync(file))) refuse()
	if (isPrivate(file)) refusePrivate(url)
	return file
}

const dataUrl = (name: string, bytes: string | Uint8Array): string => `data:${contentTypes[extname(name).toLowerCase()] ?? 'application/octet-stream'};base64,${Buffer.from(bytes).toString('base64')}`

/** The content of a URL of `public/` or of a module as `data:`; `undefined` if nobody has it. */
async function publicDataUrl(project: StandaloneProject, url: string): Promise<string | undefined> {
	let name: string
	try {
		name = decodeURIComponent(url.replace(/[?#].*$/s, '').slice(1))
	} catch {
		throw new Error(`buildStandalone: ${url} no es una dirección válida; escribe % como %25`)
	}
	const contents = project.modules.publicFiles.get(name)
	if (contents !== undefined) return dataUrl(name, await publicFileContents(contents))
	const file = publicFile(project, name, url)
	return file && dataUrl(name, await readFile(file))
}

/**
 * The files that the project names by address: an import such as `/logo.png`, which Vite leaves as it
 * is, and `new URL("./logo.png", import.meta.url)`, which has no base in the document and which the
 * server would resolve from its own bundle. Both builds inline them, so that they paint the same.
 */
function fileUrls(project: StandaloneProject): Plugin {
	const { root, isPrivate } = project
	return {
		name: 'meeko:standalone-file-urls',
		enforce: 'pre',
		resolveId(source) {
			const [, path, query] = /^(\/[^?]+)(\?.*)?$/.exec(source) ?? []
			const file = path && publicFile(project, path, source)
			return file ? `${file.replaceAll('\\', '/')}${query ?? ''}` : null
		},
		async transform(code, id) {
			const path = id.replace(/\?.*$/, '')
			if (isAbsolute(path) && isPrivate(path)) {
				// The server build may load the server's own modules: their code is not in the document.
				if (this.environment.config.consumer === 'client') refusePrivate(relative(root, path))
				return null
			}
			const besides = (url: string): string => resolve(dirname(path), url.replace(/[?#].*$/s, ''))
			// `?inline` skips `assetsInlineLimit`, which refuses the rest of what Vite inlines.
			if (/\.css$|[?&]lang\.css/.test(id)) for (const url of stylesheetReferences(code)) if (!url.startsWith('/') && isPrivate(besides(url))) refusePrivate(url)
			const file = projectSource(root, id)
			if (!file || !code.includes('import.meta.url')) return null
			const inlined = await inlineModuleUrls(file.replace(/\.meeko$/, '.ts'), code, async (url) => {
				if (/^\/(?!\/)/.test(url)) return publicDataUrl(project, url)
				const asset = besides(url)
				if (!statSync(asset, { throwIfNoEntry: false })?.isFile()) return undefined
				if (isPrivate(asset)) refusePrivate(url)
				if (/\.(?:[cm]?[jt]sx?|css|meeko)$/i.test(asset)) throw new Error(`buildStandalone: ${file} pide la dirección de ${url}, que necesita su propia compilación y no cabe en un único archivo HTML`)
				return dataUrl(asset, await readFile(asset))
			})
			return inlined === code ? null : { code: inlined, map: null }
		},
	}
}

interface ClientOutput {
	readonly script: string
	readonly css: string
}

/** The only script and the styles of a client build; anything else that it wrote or left outside is refused by its name. */
async function singleOutput(result: unknown, entry: string, publicUrl: (url: string) => Promise<string | undefined>): Promise<ClientOutput> {
	const { output } = (Array.isArray(result) ? result[0] : result) as { readonly output: readonly { readonly type: string; readonly fileName: string; readonly isEntry?: boolean; readonly code?: string; readonly source?: string | Uint8Array; readonly imports?: readonly string[]; readonly dynamicImports?: readonly string[]; readonly originalFileNames?: readonly string[] }[] }
	const chunk = output.find((file) => file.type === 'chunk' && file.isEntry)!
	const sheets = output.filter((file) => file.fileName.endsWith('.css')).map((file) => (typeof file.source === 'string' ? file.source : new TextDecoder().decode(file.source)))
	const css = await inlineStylesheetUrls(sheets.join('\n'), publicUrl)
	const outside = [
		...output.filter((file) => file !== chunk && !file.fileName.endsWith('.css')).map((file) => file.originalFileNames?.[0] ?? file.fileName),
		// A lazy module of the project is in the same chunk, which then names itself.
		...[...(chunk.imports ?? []), ...(chunk.dynamicImports ?? [])].filter((name) => name !== chunk.fileName),
		...stylesheetReferences(css),
		// The address of a file of this build is already in the list, by its source.
		...moduleReferences(chunk.code!).filter((url) => !output.some(({ fileName }) => url.endsWith(fileName))),
	]
	if (outside.length) throw new Error(`buildStandalone: ${entry} necesita recursos que no caben en un único archivo HTML:\n${[...new Set(outside)].map((name) => `- ${name}`).join('\n')}`)
	return { script: chunk.code!, css }
}

/**
 * Construye un componente `.meeko` como un único documento HTML: lo pinta con sus props y lleva
 * dentro los estilos, el código que lo hidrata y sus imágenes y fuentes. Sirve donde la interfaz
 * viaja como texto, como la vista de una MCP App (`defineMcpResource`) o un `<iframe srcdoc>`.
 *
 * El componente no tiene servidor ni router: recibe los datos por props o, ya en el navegador, por
 * `postMessage`. Una dirección escrita en la plantilla, como `<img src="/logo.png">`, no se toca:
 * importa el archivo para que vaya dentro. Usa Vite: llámala al construir, no en cada petición.
 *
 * Lo que el componente lea de `process.env` al pintarse queda escrito en el HTML: no leas ahí secretos.
 * Un archivo de `server/` o un `.env` no puede ir dentro: la construcción falla y lo nombra.
 * El código va escapado para el `<script>`: `.source` de una expresión regular puede salir con ese escape.
 *
 * @param options Componente, props y estilos.
 * @returns El documento.
 * @throws {TypeError} Si las props no son JSON.
 * @throws {Error} Si no existe el componente, usa algo que necesita la aplicación (`useApi`, `rpc`,
 * `useState`, `navigate`, `<MeekoLink>`…), carga componentes aparte (`defineLazyComponents`) o importa algo
 * que no cabe en el archivo, que el mensaje nombra.
 * @since 2.18.0
 * @example
 * ```ts
 * // scripts/build-views.ts
 * import { writeFile } from "node:fs/promises";
 * import { buildStandalone } from "@meekojs/meeko/build";
 *
 * const { html } = await buildStandalone({ entry: "app/views/Panel.meeko", props: { demo: true }, ui: true });
 * await writeFile("server/views/panel.html", html);
 * ```
 */
export async function buildStandalone(options: BuildStandaloneOptions): Promise<StandaloneBuild> {
	const root = resolve(options.root ?? '.')
	const file = resolve(root, options.entry)
	if (!file.endsWith('.meeko') || !existsSync(file)) throw new Error(`buildStandalone: no existe el componente ${options.entry}`)
	const props = serializeJson(options.props ?? {})
	const { config, modules } = await loadConfiguredModules(root)
	const document = resolvedDocument(config, modules)
	await prepareProject(root)
	// As `buildProject`: Vite fails on the references of a tsconfig.json whose files nothing has written.
	if (!(await hasFrameworkTsconfigs(root))) await prepareFrameworkTypeDeclarations(root)
	// Under .meeko, so that the packages of the project resolve from it.
	const work = join(root, '.meeko', 'build', `standalone-${randomUUID()}`)
	await mkdir(work, { recursive: true })
	try {
		const component = JSON.stringify(file.replaceAll('\\', '/'))
		await writeFile(join(work, 'server.js'), `import { renderWithState } from ${component};\nexport const render = (props) => renderWithState(props);\n`, 'utf8')
		await writeFile(join(work, 'client.js'), `${options.ui ? `import ${JSON.stringify(globalStylesheetsModule)};\n` : ''}import { hydrate } from ${component};\nconst { props, state } = JSON.parse(document.getElementById("meeko-payload").textContent);\nhydrate(document.getElementById("app"), props, state);\n`, 'utf8')
		const vite = await import('vite')
		const { meeko } = await import('../vite')
		const build = (base: InlineConfig): ReturnType<typeof vite.build> => vite.build(withModules(modules, { root, configFile: false, logLevel: 'warn', ...base }, 'build'))
		const project: StandaloneProject = { root, modules, isPrivate: await privateFiles(root, config, modules) }
		const client = await singleOutput(
			await build({
				css: clientCssOptions(),
				plugins: [meeko(), fileUrls(project), withoutServer(root), knownPublicFiles(modules)],
				build: {
					write: false,
					copyPublicDir: false,
					modulePreload: false,
					cssCodeSplit: false,
					minify: options.minify !== false,
					assetsInlineLimit: (asset) => !project.isPrivate(asset) || refusePrivate(relative(root, asset)),
					rollupOptions: { input: join(work, 'client.js'), output: { codeSplitting: false } },
				},
			}),
			options.entry,
			(url) => publicDataUrl(project, url),
		)
		await build({
			plugins: [meeko(), fileUrls(project), dependencyFiles(root)],
			ssr: { external: ['@meekojs/meeko'] },
			build: { ssr: join(work, 'server.js'), outDir: join(work, 'out'), copyPublicDir: false, assetsInlineLimit: () => true, rollupOptions: { output: { entryFileNames: 'index.mjs' } } },
		})
		const { render } = (await import(pathToFileURL(join(work, 'out', 'index.mjs')).href)) as { render(props: unknown): { readonly html: string; readonly state: unknown } }
		const { html, state } = render(JSON.parse(props))
		// A computed `new URL(…, import.meta.url)`, or one of a package, gives here a file of this machine.
		const local = [html, JSON.stringify(state)].flatMap((text) => text.split(pathToFileURL(root).href).slice(1))[0]
		if (local !== undefined) throw new Error(`buildStandalone: ${options.entry} pinta la dirección de un archivo local, …${/^[^\s"'<>&)\\]*/.exec(local)![0]}; importa el archivo para que vaya en el HTML`)
		const theme = options.ui ? (document?.theme as ResolvedThemeConfig | undefined) : undefined
		return {
			html: [
				`<!doctype html><html${document?.lang ? ` lang="${escapeHtml(document.lang)}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`,
				`<title>${escapeHtml(options.title ?? basename(file, '.meeko'))}</title>`,
				theme ? `<script>${themeScript(theme)}</script>` : '',
				client.css ? `<style>${inlineStylesheet(client.css)}</style>` : '',
				`</head><body><div id="app">${html}</div>`,
				`<script id="meeko-payload" type="application/json">{"props":${props},"state":${serializeJson(state)}}</script>`,
				`<script type="module">${inlineModuleScript(client.script)}</script></body></html>`,
			].join(''),
		}
	} finally {
		await rm(work, { recursive: true, force: true })
	}
}
