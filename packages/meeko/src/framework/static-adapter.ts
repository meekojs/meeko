import type { Server } from 'node:http'

import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'

import type { RouteRecord } from '../app/runtime/router'
import type { CompileDiagnostic } from '../compiler/parser/sfc'
import type { MeekoServerConfig } from '../modules/define-meeko-config'
import type { AppManifest, InternalServerApp } from '../server/runtime/app'
import type { PrerenderIndex } from './prerender'

import { createRouteManifest, matchRoute } from '../app/runtime/router'
import { routeBlockQuery, routeBlockSource } from '../compiler/transforms/route-block'
import { renderClientShell, renderNotFound } from '../server/runtime/app'
import { contentSecurityPolicy } from '../server/runtime/csp'
import { meekoEnv, requestTargetUrl } from '../server/runtime/env'
import { documentShell } from '../server/runtime/inline-sources'
import { listeningMessage } from '../server/runtime/listen-address'
import { POWERED_BY_HEADER, POWERED_BY_NAME } from '../shared/powered-by'
import { discoverAppManifest } from './app-manifest'
import { discoverConfiguredRouteMiddleware } from './config'
import { contentTypes } from './content-types'
import { inlineScriptProblems } from './external-scripts'
import { importNodeOutput } from './prerender'
import { declaresPageHeaders } from './routes-discovery'
import { inlineScriptHashes, inlineStyleHashes } from './script-hashes'

type StaticConfig = Extract<MeekoServerConfig, { adapter: 'static' }>

/** Headers of every response of a static build, as `meeko preview` applies them. */
export const staticHeadersFile = '.meeko/build/static-headers.json'
/** The nginx include written for `headerFiles: ["nginx"]`, under the web root. */
export const nginxHeadersPath = '_meeko/headers.conf'
/** The rewrite rules of the dynamic client routes for nginx, with `headerFiles: ["nginx"]`. */
export const nginxFallbackPath = '_meeko/fallback.conf'
/** The rewrite rules of a static build, as `meeko preview` applies them. */
export const staticFallbackFile = '.meeko/build/static-fallback.json'

/** Something a static build cannot serve without a server: what it is, which one and its source file. */
export interface StaticAppProblem {
	/** What needs a server, as the error lists it: `endpoints de API`. */
	readonly kind: string
	/** The page, endpoint or file: `GET /api/time (server/api/time.get.ts)`. */
	readonly item: string
	/** The absolute source file, when there is one in the project. */
	readonly file: string | undefined
}

/** The diagnostic code of what the static adapter rejects because it needs a server. */
export const staticAppDiagnostic = 'MEEK143'

const staticAppHint = 'Usa render: "prerender" (con prerenderEntries en las rutas dinámicas) o render: "client", quita lo que se ejecuta en el servidor, o elige otro adaptador.'

/**
 * What needs a server in the application, which `meeko build --adapter static` rejects (`MEEK143`):
 * a page that is neither `render: "prerender"` nor `render: "client"`, API or RPC endpoints, Socket
 * channels, server middleware or the server handlers of modules.
 */
export async function staticAppProblems(projectRoot: string): Promise<StaticAppProblem[]> {
	const root = resolve(projectRoot)
	return [...manifestProblems(root, (await discoverAppManifest(root, { entry: '/', css: [], preload: [] })).manifest), ...(await sessionProblems(root))]
}

/** The calls that read the session of a request, which a static site never has. */
const sessionCalls = /\b(useAuth|getAuth|requireUser|hasPermission|requirePermission)\s*\(/

/** The source files of `app/`, without `node_modules` nor hidden folders. */
async function appSources(directory: string): Promise<string[]> {
	let entries
	try {
		entries = await readdir(directory, { withFileTypes: true })
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
		throw error
	}
	const files: string[] = []
	for (const entry of entries) {
		if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
		const path = join(directory, entry.name)
		if (entry.isDirectory()) files.push(...(await appSources(path)))
		else if (entry.isFile() && /\.(?:meeko|[cm]?[jt]sx?)$/.test(entry.name) && !/\.(?:test|spec|d)\.[cm]?ts$/.test(entry.name)) files.push(path)
	}
	return files
}

/**
 * `useAuth()`, `getAuth()` and `requireUser()` in `app/`: they read the session of a request
 * (`GET /_meeko/session`, `POST /_meeko/session/logout`), which a static site does not serve.
 * Comments do not count.
 */
async function sessionProblems(root: string): Promise<StaticAppProblem[]> {
	const problems: StaticAppProblem[] = []
	for (const file of (await appSources(join(root, 'app'))).sort()) {
		const source = (await readFile(file, 'utf8'))
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replace(/<!--[\s\S]*?-->/g, '')
			.replace(/(^|[^:\\])\/\/.*$/gm, '$1')
		const call = sessionCalls.exec(source)
		if (call) problems.push({ kind: 'la sesión del usuario (useAuth, getAuth, requireUser)', item: `${call[1]}() en ${relative(root, file).split(sep).join('/')}`, file })
	}
	return problems
}

function manifestProblems(root: string, manifest: AppManifest): StaticAppProblem[] {
	const source = (key: string): string | undefined => {
		if (!key.startsWith('/')) return undefined
		const file = resolve(root, key.slice(1))
		return existsSync(file) ? file : undefined
	}
	const problems: StaticAppProblem[] = []
	for (const route of manifest.routes) {
		const render = route.render ?? 'ssr'
		if (render !== 'prerender' && render !== 'client') problems.push({ kind: 'páginas que no usan render: "prerender" ni "client"', item: `${route.id} (${route.file.slice(1)}, "${render}")`, file: source(route.file) })
	}
	for (const endpoint of manifest.server.api) problems.push({ kind: 'endpoints de API', item: `${endpoint.method.toUpperCase()} ${endpoint.pathname} (${endpoint.file.slice(1)})`, file: source(endpoint.file) })
	for (const endpoint of manifest.server.rpc) problems.push({ kind: 'procedimientos RPC', item: `${endpoint.id} (${endpoint.file.slice(1)})`, file: source(endpoint.file) })
	for (const endpoint of manifest.server.socket ?? []) problems.push({ kind: 'canales Socket', item: `${endpoint.name} (${endpoint.file.slice(1)})`, file: source(endpoint.file) })
	for (const task of manifest.server.tasks ?? []) problems.push({ kind: 'tareas periódicas', item: `${task.name} (${task.file.slice(1)})`, file: source(task.file) })
	for (const file of manifest.serverMiddleware) problems.push({ kind: 'middleware de servidor', item: file.replace(/^\//, ''), file: source(file) })
	for (const handler of manifest.serverHandlers ?? []) problems.push({ kind: 'handlers de servidor de módulos', item: handler.route, file: source(handler.file) })
	return problems
}

/**
 * `MEEK143` of `meeko check` with `server.adapter: "static"`: one error for each thing that needs a
 * server, on its file or, without one in the project, on `configFile`.
 */
export async function staticAppDiagnostics(projectRoot: string, configFile: string): Promise<CompileDiagnostic[]> {
	const root = resolve(projectRoot)
	const { manifest } = await discoverAppManifest(root, { entry: '/', css: [], preload: [] })
	const problems = [...manifestProblems(root, manifest), ...(await sessionProblems(root))]
	return [
		...problems.map((problem) => ({
			code: staticAppDiagnostic,
			message: `El adaptador static genera un sitio sin servidor, pero la aplicación necesita uno: ${problem.kind}: ${problem.item}. ${staticAppHint}`,
			filename: problem.file ?? configFile,
			location: { offset: 0, line: 1, column: 1 },
		})),
		...(await pageHeadersDiagnostics(root, manifest)),
	]
}

/** The error of the static adapter for the pages (`/ (app/pages/index.meeko)`) that declare `headers`. */
function pageHeadersMessage(declaring: readonly string[]): string {
	return `El adaptador static escribe las mismas cabeceras para todas las rutas, así que no puede aplicar definePage({ headers }) de ${declaring.join(', ')}; usa un adaptador con servidor, o quita headers y declara la política en server.contentSecurityPolicy y server.headers`
}

/**
 * `MEEK143` of `meeko check` with `server.adapter: "static"`: a page whose route options (sidecar
 * or `<script server>` block) declare `headers`, read without executing them. On the file that
 * holds the options.
 */
async function pageHeadersDiagnostics(root: string, manifest: AppManifest): Promise<CompileDiagnostic[]> {
	const diagnostics: CompileDiagnostic[] = []
	for (const route of manifest.routes) {
		if (!route.sidecar) continue
		const block = route.sidecar.endsWith(routeBlockQuery)
		const file = resolve(root, (block ? route.file : route.sidecar).slice(1))
		const source = await readFile(file, 'utf8')
		if (!declaresPageHeaders(file, block ? (routeBlockSource(source, file) ?? '') : source)) continue
		diagnostics.push({
			code: staticAppDiagnostic,
			message: pageHeadersMessage([`${route.id} (${route.file.slice(1)})`]),
			filename: file,
			location: { offset: 0, line: 1, column: 1 },
		})
	}
	return diagnostics
}

/**
 * Fails, before anything is built, with `MEEK143` when the application needs a server (see
 * {@link staticAppProblems}). Route middleware only warns when there are prerendered pages: it runs
 * while prerendering and on client navigation, never on the first load of such a page; a client
 * shell runs it in the browser. Global server route middleware warns too: it never runs on a
 * prerendered page nor on a client page.
 */
export async function assertStaticApp(projectRoot: string): Promise<void> {
	const root = resolve(projectRoot)
	const { manifest } = await discoverAppManifest(root, { entry: '/', css: [], preload: [] })
	const problems = [...manifestProblems(root, manifest), ...(await sessionProblems(root))]
	if (problems.length) {
		const kinds = new Map<string, string[]>()
		for (const problem of problems) kinds.set(problem.kind, [...(kinds.get(problem.kind) ?? []), problem.item])
		const error = new Error(`${staticAppDiagnostic}: El adaptador static genera un sitio sin servidor, pero la aplicación necesita uno:\n${[...kinds].map(([kind, items]) => `- ${kind}: ${items.join(', ')}`).join('\n')}\n${staticAppHint}`)
		throw Object.assign(error, { code: staticAppDiagnostic })
	}
	// The global route middleware and the named middleware that some prerendered route declares.
	const prerendered = manifest.routes.filter((route) => route.render === 'prerender')
	const routeMiddleware = prerendered.length ? [...new Set([...manifest.routeMiddleware, ...prerendered.flatMap((route) => route.middleware ?? [])])] : []
	if (routeMiddleware.length) {
		process.stderr.write(`[meeko] Con el adaptador static, el middleware de ruta (${routeMiddleware.map((file) => file.slice(1)).join(', ')}) ` + 'se ejecuta al prerenderizar y al navegar en el cliente, pero no en la primera carga de una página prerenderizada.\n')
	}
	// Server route middleware never runs on prerendered nor client pages; a route that asks for one fails discovery.
	const serverRouteMiddleware = (await discoverConfiguredRouteMiddleware(root)).serverGlobal.map((file) => relative(root, file).split(sep).join('/'))
	if (serverRouteMiddleware.length) {
		process.stderr.write(`[meeko] Con el adaptador static, el middleware de ruta de servidor (${serverRouteMiddleware.join(', ')}) ` + 'no se ejecuta: un sitio estático no tiene una petición en la que comprobar la sesión.\n')
	}
}

async function htmlFiles(directory: string): Promise<string[]> {
	const found: string[] = []
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = join(directory, entry.name)
		if (entry.isDirectory()) found.push(...(await htmlFiles(path)))
		else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) found.push(path)
	}
	return found
}

/** The folders of a page's pathname, decoded as a static host decodes the request path. */
function pageFolders(pathname: string): string[] {
	return pathname
		.split('/')
		.filter(Boolean)
		.map((segment) => {
			let decoded: string
			try {
				decoded = decodeURIComponent(segment)
			} catch {
				throw new Error(`La URL prerenderizada ${pathname} no se puede escribir como carpeta: ${segment} no es una codificación válida`)
			}
			if (!decoded || decoded === '.' || decoded === '..' || /[\\/\u0000]/.test(decoded)) {
				throw new Error(`La URL prerenderizada ${pathname} no se puede escribir como carpeta: ${JSON.stringify(decoded)}`)
			}
			return decoded
		})
}

async function writeNew(target: string, contents: string | Uint8Array, conflict: string): Promise<void> {
	if (existsSync(target)) throw new Error(conflict)
	await mkdir(dirname(target), { recursive: true })
	await writeFile(target, contents)
}

/** Fails when a page still has a script that `script-src 'self'` blocks, with `server.inlineScripts: false`. */
async function assertNoInlineScripts(output: string): Promise<void> {
	const problems: string[] = []
	for (const file of await htmlFiles(output)) {
		for (const problem of inlineScriptProblems(await readFile(file, 'utf8'))) problems.push(`${relative(output, file).replaceAll('\\', '/')}: ${problem}`)
	}
	if (problems.length) throw new Error(`server.inlineScripts: false no admite JavaScript en línea en las páginas; muévelo a un archivo de public/, a document.head.script o a on: del componente:\n${problems.map((problem) => `- ${problem}`).join('\n')}`)
}

/** Headers of every response: the one of `poweredBy`, the CSP with the hashes of the pages' inline scripts and styles, then `headers`. */
async function staticHeaders(output: string, config: StaticConfig | undefined, poweredBy: boolean): Promise<Record<string, string>> {
	const headers: Record<string, string> = {}
	const declared = Object.keys(config?.headers ?? {}).some((name) => name.toLowerCase() === POWERED_BY_HEADER.toLowerCase())
	if (poweredBy && !declared) headers[POWERED_BY_HEADER] = POWERED_BY_NAME
	if (config?.contentSecurityPolicy) {
		const hashes = new Set<string>()
		const styleHashes = new Set<string>()
		const problems: string[] = []
		for (const file of await htmlFiles(output)) {
			const html = await readFile(file, 'utf8')
			// The page and its teleports may carry user content: only what Meeko writes around them is
			// hashed. JavaScript no hash can allow is still reported from the whole document.
			const shell = documentShell(html)
			const report = inlineScriptHashes(html)
			for (const hash of inlineScriptHashes(shell).hashes) hashes.add(hash)
			for (const hash of inlineStyleHashes(shell)) styleHashes.add(hash)
			for (const item of report.unhashable) problems.push(`${relative(output, file).replaceAll('\\', '/')}: ${item}`)
		}
		if (problems.length) {
			throw new Error(`server.contentSecurityPolicy no puede permitir JavaScript en atributos on* ni en URL javascript: con hashes; muévelo a un script o a on: del componente:\n${problems.map((problem) => `- ${problem}`).join('\n')}`)
		}
		headers['Content-Security-Policy'] = contentSecurityPolicy(config.contentSecurityPolicy, [...hashes].sort(), [...styleHashes].sort())
	}
	return { ...headers, ...config?.headers }
}

/**
 * A rewrite rule of a static build, in the order of the router: the URLs of a dynamic `render:
 * "client"` route serve its shell, and those of a dynamic route that comes before one, without a
 * file of their own, answer `404.html` with status 404 instead of a shell of another route.
 */
export interface StaticFallbackRule {
	/** ID of the route: `/users/[id]`. */
	readonly route: string
	/** The shell under the output folder (`users/[id]/index.html`), or none for a 404. */
	readonly shell?: string
}

/** The folders of a route ID, as written: `/users/[id]` is `users/[id]`. */
function routeFolders(id: string): string[] {
	return id
		.split('/')
		.filter(Boolean)
		.map((segment) => {
			if (segment === '.' || segment === '..' || /[\\/\u0000]/.test(segment)) throw new Error(`La ruta ${id} no se puede escribir como carpeta: ${JSON.stringify(segment)}`)
			return segment
		})
}

function dynamicRoute(id: string): boolean {
	return /\[(?:\.\.\.)?[A-Za-z_$][\w$]*\]/.test(id)
}

/** The rewrite rules of the dynamic client routes, in the order the router matches them. */
export function staticFallbackRules(routes: readonly RouteRecord[]): StaticFallbackRule[] {
	const dynamic = createRouteManifest(routes).filter((route) => dynamicRoute(route.id))
	const last = dynamic.map((route) => route.render).lastIndexOf('client')
	return dynamic.slice(0, last + 1).map((route) => (route.render === 'client' ? { route: route.id, shell: [...routeFolders(route.id), 'index.html'].join('/') } : { route: route.id }))
}

type RoutePart = { readonly kind: 'static' | 'param' | 'rest'; readonly value: string }

function routeParts(id: string): RoutePart[] {
	return id
		.split('/')
		.filter(Boolean)
		.map((part) => (part.startsWith('[...') ? { kind: 'rest', value: part.slice(4, -1) } : part.startsWith('[') ? { kind: 'param', value: part.slice(1, -1) } : { kind: 'static', value: part }))
}

/**
 * `_redirects` of Netlify and Cloudflare Pages: a `200` rewrite to the shell of each dynamic client
 * route, in the order of the router. The `404` rules of the dynamic routes before a client route are
 * not written: Cloudflare Pages does not support rewrites with a status other than `200` (its
 * documentation lists `/blog/* /blog/404.html 404` as unsupported) and applies redirects whether or
 * not an asset matches, so such a rule cannot be relied on there. Without it, a URL that the
 * router would answer with the 404 of a prerendered dynamic route, and that a later client rule
 * also matches, gets the shell of that client route, which shows the 404 in the browser. nginx and
 * `meeko preview` keep the exact 404.
 */
function netlifyRedirects(rules: readonly StaticFallbackRule[]): string {
	const lines = rules.flatMap((rule) => {
		if (rule.shell === undefined) return []
		const from = routeParts(rule.route)
			.map((part, index) => (part.kind === 'static' ? encodeURIComponent(part.value) : part.kind === 'rest' ? '*' : `:${/^[A-Za-z_]\w*$/.test(part.value) ? part.value : `p${index}`}`))
			.join('/')
		return [`/${from}  /${rule.shell.split('/').map(encodeURIComponent).join('/')}  200`]
	})
	return ['# Generado por meeko build --adapter static: las URL de las rutas dinámicas render: "client" sirven su shell.', ...lines, ''].join('\n')
}

/** nginx rules for the named location of the fallback, after `try_files` found no file. */
function nginxFallback(rules: readonly StaticFallbackRule[]): string {
	const lines = rules.map((rule) => {
		// Neither the quoted regex nor the target, where nginx reads variables, may hold these.
		if (/["\\$\s;{}]/.test(rule.route)) throw new Error(`La ruta ${rule.route} no se puede escribir como regla de nginx: contiene ", \\, $, ;, llaves o espacios`)
		const pattern = `^${routeParts(rule.route)
			.map((part) => (part.kind === 'static' ? `/${part.value.replace(/[.*+?^()|[\]]/g, '\\$&')}` : part.kind === 'param' ? '/[^/]+' : '(?:/[^/]+)+'))
			.join('')}/?$`
		const target = rule.shell === undefined ? undefined : `/${rule.shell}`
		return target === undefined ? `if ($uri ~ "${pattern}") { return 404; }` : `rewrite "${pattern}" "${target}" break;`
	})
	return ['# Generado por meeko build --adapter static; inclúyelo en la location con nombre a la que salta try_files (véase la documentación).', ...lines, ''].join('\n')
}

/** `_headers` of Netlify and Cloudflare Pages: every path gets the headers. */
function netlifyHeaders(headers: Readonly<Record<string, string>>): string {
	return ['# Generado por meeko build --adapter static.', '/*', ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`), ''].join('\n')
}

/** nginx `add_header` lines; `always` also covers 404 and other errors. */
function nginxHeaders(headers: Readonly<Record<string, string>>): string {
	return [
		'# Generado por meeko build --adapter static; inclúyelo en cada location (un add_header de una location anula los del server).',
		...Object.entries(headers).map(([name, value]) => {
			if (/["\\$]/.test(value)) throw new Error(`La cabecera ${name} no se puede escribir como cadena de nginx: contiene ", \\ o $`)
			return `add_header ${name} "${value}" always;`
		}),
		'',
	].join('\n')
}

export interface StaticOutputOptions {
	readonly root: string
	/** `.meeko/output/static`, replaced as a whole. */
	readonly output: string
	/** The client build with `public/` and the generated public files. */
	readonly clientDirectory: string
	/** Where the prerender wrote its HTML, payloads and `manifest.json`. */
	readonly prerenderDirectory: string
	/** The Node server that rendered the pages, relative to the project. */
	readonly nodeServer: string
	readonly config: StaticConfig | undefined
	/** `poweredBy` of the configuration: adds its header to those of every response. */
	readonly poweredBy: boolean
	/**
	 * Whether the app has app/error.meeko, the source of 404.html. Without it the default error page
	 * writes 404.html unless public/ already has one.
	 */
	readonly errorPage: boolean
}

/**
 * Fails when a route declares `definePage({ headers })`: a static host serves the same headers on
 * every path, so the page's framing and policy would be lost without a word.
 */
async function assertNoPageHeaders(routes: readonly RouteRecord[], load: (key: string) => Promise<unknown>): Promise<void> {
	const declaring: string[] = []
	for (const route of routes) {
		if (!route.sidecar) continue
		const module = (await load(route.sidecar)) as Record<string, unknown> | undefined
		const options = (module?.route ?? module?.default ?? module) as { readonly headers?: unknown } | undefined
		if (options?.headers !== undefined) declaring.push(`${route.id} (${route.file.slice(1)})`)
	}
	if (declaring.length) {
		throw new Error(pageHeadersMessage(declaring))
	}
}

/**
 * Writes the static site: the client build (assets and `public/`), each prerendered page as
 * `<path>/index.html` with its navigation payload `<path>/index.meeko.json`, the shell of each
 * `render: "client"` route as `<route ID>/index.html` (`users/[id]/index.html`), `404.html` from
 * app/error.meeko or the default error page, and the header and rewrite files that `headerFiles`
 * asks for.
 */
export async function writeStaticOutput(options: StaticOutputOptions): Promise<{ readonly pages: number; readonly shells: number; readonly headers: Readonly<Record<string, string>>; readonly fallback: readonly StaticFallbackRule[] }> {
	const { output } = options
	await rm(output, { recursive: true, force: true })
	await mkdir(output, { recursive: true })
	await cp(options.clientDirectory, output, {
		recursive: true,
		filter: (source) => relative(options.clientDirectory, source).split(sep)[0] !== '.vite',
	})
	const index = JSON.parse(await readFile(join(options.prerenderDirectory, 'manifest.json'), 'utf8')) as PrerenderIndex
	for (const [pathname, page] of Object.entries(index.pages)) {
		const folder = join(output, ...pageFolders(pathname))
		const conflict = (file: string): string => `La página prerenderizada ${pathname} choca con public/${relative(output, join(folder, file)).replaceAll('\\', '/')}`
		await writeNew(join(folder, 'index.html'), await readFile(join(options.prerenderDirectory, ...page.file.split('/'))), conflict('index.html'))
		if (page.payload !== undefined) {
			await writeNew(join(folder, 'index.meeko.json'), await readFile(join(options.prerenderDirectory, ...page.payload.split('/'))), conflict('index.meeko.json'))
		}
	}
	const notFoundFile = join(output, '404.html')
	const server = await importNodeOutput(options.root, options.nodeServer)
	const app = (await server.createNodeApp({ prerendering: true })) as InternalServerApp
	let shells: RouteRecord[]
	let fallback: StaticFallbackRule[]
	try {
		await assertNoPageHeaders(app.manifest.routes, server.load)
		// A client route has one shell for all its URLs: its layouts around the empty outlet.
		shells = app.manifest.routes.filter((route) => route.render === 'client')
		fallback = staticFallbackRules(app.manifest.routes)
		for (const route of shells) {
			const response = await app[renderClientShell](new Request(requestTargetUrl(route.id, 'http://meeko.local'), { headers: { accept: 'text/html' } }))
			if (response.status !== 200 || !(response.headers.get('content-type') ?? '').includes('text/html')) {
				await response.body?.cancel()
				throw new Error(`El shell de la página client ${route.id} respondió HTTP ${response.status} en lugar de HTML 200`)
			}
			const file = join(output, ...routeFolders(route.id), 'index.html')
			await writeNew(file, await response.text(), `El shell de la página client ${route.id} choca con public/${relative(output, file).replaceAll('\\', '/')} o con una página prerenderizada`)
		}
		if (options.errorPage || !existsSync(notFoundFile)) {
			const response = await app[renderNotFound](new Request('http://meeko.local/404.html', { headers: { accept: 'text/html' } }))
			if (response.status !== 404 || !(response.headers.get('content-type') ?? '').includes('text/html')) {
				await response.body?.cancel()
				throw new Error(`La página de error respondió HTTP ${response.status} en lugar de la página 404`)
			}
			await writeNew(notFoundFile, await response.text(), 'public/404.html choca con la página 404 que genera el adaptador static desde app/error.meeko; quita uno de los dos')
		}
	} finally {
		await app.close()
	}
	if (options.config?.inlineScripts === false) await assertNoInlineScripts(output)
	const headers = await staticHeaders(output, options.config, options.poweredBy)
	for (const format of new Set(options.config?.headerFiles ?? [])) {
		if (format === '_headers') {
			await writeNew(join(output, '_headers'), netlifyHeaders(headers), 'public/_headers choca con el archivo de cabeceras de server.headerFiles')
			if (fallback.length) await writeNew(join(output, '_redirects'), netlifyRedirects(fallback), 'public/_redirects choca con las reglas de las páginas client que escribe server.headerFiles')
		} else {
			await writeNew(join(output, ...nginxHeadersPath.split('/')), nginxHeaders(headers), `public/${nginxHeadersPath} choca con el archivo de cabeceras de server.headerFiles`)
			if (fallback.length) await writeNew(join(output, ...nginxFallbackPath.split('/')), nginxFallback(fallback), `public/${nginxFallbackPath} choca con las reglas de las páginas client que escribe server.headerFiles`)
		}
	}
	await mkdir(dirname(resolve(options.root, staticHeadersFile)), { recursive: true })
	await writeFile(resolve(options.root, staticHeadersFile), `${JSON.stringify(headers, null, 2)}\n`, 'utf8')
	await writeFile(resolve(options.root, staticFallbackFile), `${JSON.stringify(fallback, null, 2)}\n`, 'utf8')
	return { pages: Object.keys(index.pages).length, shells: shells.length, headers, fallback }
}

async function fileAt(path: string): Promise<string | undefined> {
	try {
		const info = await stat(path)
		if (info.isFile()) return path
		if (info.isDirectory()) {
			const page = join(path, 'index.html')
			if ((await stat(page).catch(() => undefined))?.isFile()) return page
		}
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && (error as NodeJS.ErrnoException).code !== 'ENOTDIR') throw error
	}
	return undefined
}

/**
 * Serves `.meeko/output/static` as a static host would: a file, or the `index.html` of a folder,
 * the shell of a dynamic client route for its URLs (the rules of `_redirects`) and `404.html` with
 * status 404 for anything else, with the headers of the build. The header and rewrite files and
 * `_meeko/` are not public.
 */
export async function previewStatic(projectRoot: string): Promise<Server> {
	const root = resolve(projectRoot)
	const output = resolve(root, '.meeko/output/static')
	if (!existsSync(join(output))) throw new Error(`No hay build estático en ${output}; ejecuta meeko build --adapter static`)
	let headers: Record<string, string> = {}
	try {
		headers = JSON.parse(await readFile(resolve(root, staticHeadersFile), 'utf8')) as Record<string, string>
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
	}
	let fallback: readonly StaticFallbackRule[] = []
	try {
		fallback = JSON.parse(await readFile(resolve(root, staticFallbackFile), 'utf8')) as StaticFallbackRule[]
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
	}
	// The rules match like the router: the shell of the first dynamic route that matches, or a 404.
	const fallbackRoutes = createRouteManifest(fallback.map((rule) => ({ id: rule.route, file: rule.shell ?? '', layouts: [] })))
	const server = createServer((request, response) => {
		void (async () => {
			const send = async (status: number, file: string | undefined): Promise<void> => {
				const body = file ? await readFile(file) : Buffer.from('Not Found')
				response.writeHead(status, {
					...headers,
					'content-type': file ? (contentTypes[extname(file).toLowerCase()] ?? 'application/octet-stream') : 'text/plain; charset=utf-8',
					'content-length': String(body.byteLength),
					'cache-control': 'no-cache',
				})
				response.end(request.method === 'HEAD' ? undefined : body)
			}
			if (request.method !== 'GET' && request.method !== 'HEAD') {
				response.writeHead(405, { ...headers, allow: 'GET, HEAD' })
				response.end()
				return
			}
			let segments: string[]
			try {
				segments = new URL(request.url ?? '/', 'http://localhost').pathname.split('/').filter(Boolean).map(decodeURIComponent)
			} catch {
				segments = ['\u0000']
			}
			const path = resolve(output, ...segments)
			const hidden = segments[0] === '_headers' || segments[0] === '_redirects' || segments[0] === '_meeko'
			const inside = path === output || path.startsWith(`${output}${sep}`)
			const valid = inside && !segments.some((segment) => /[\\/\u0000]/.test(segment))
			const file = valid && !hidden ? await fileAt(path) : undefined
			if (file) return send(200, file)
			const shell = valid ? matchRoute(fallbackRoutes, `/${segments.map(encodeURIComponent).join('/')}`)?.route.file : undefined
			if (shell) return send(200, join(output, ...shell.split('/')))
			const notFound = join(output, '404.html')
			return send(404, existsSync(notFound) ? notFound : undefined)
		})().catch((error: unknown) => {
			console.error(error)
			if (!response.headersSent) response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
			response.end('Internal Server Error')
		})
	})
	const host = meekoEnv(process.env, 'HOST') || '127.0.0.1'
	const port = Number(meekoEnv(process.env, 'PORT') || 4173)
	await new Promise<void>((done, fail) => {
		server.once('error', fail)
		server.listen(port, host, () => {
			server.off('error', fail)
			done()
		})
	})
	const address = server.address()
	process.stdout.write(listeningMessage(host, address && typeof address !== 'string' ? address.port : port, networkInterfaces))
	const stop = (): void => {
		server.close()
	}
	process.once('SIGINT', stop)
	process.once('SIGTERM', stop)
	server.once('close', () => {
		process.off('SIGINT', stop)
		process.off('SIGTERM', stop)
	})
	return server
}
