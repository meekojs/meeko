import { AsyncLocalStorage } from 'node:async_hooks'

import type { ResourceFailures } from '../../app/composables/resources/engine'
import type { PageCache, ResolvedPageCache } from '../../app/definitions/define-page'
import type { PageHead, PageRender, PageSchema } from '../../app/definitions/define-page'
import type { PluginRegistration, PluginState } from '../../app/definitions/define-plugin'
import type { RouteMiddleware } from '../../app/middleware/runtime'
import type { DeferredInternals, DeferredOutcome } from '../../app/runtime/deferred'
import type { LayoutWriter, ServerLayoutWriter } from '../../app/runtime/layout'
import type { RouteSnapshot } from '../../app/runtime/navigation'
import type { ErrorPageRecord, RouteMatch, RouteRecord } from '../../app/runtime/router'
import type { TeleportEntry } from '../../app/runtime/teleport'
import type { DocumentConfig, HeadEntry, HeadInput } from '../../shared/head'
import type { ResolvedThemeConfig, ServerTheme } from '../../shared/theme'
import type { PageRequest } from '../composables/usePage'
import type { ServerRouteMiddleware, ServerRouteMiddlewareContext } from '../middleware/runtime'
import type { ContentSecurityPolicy, PageHeaders } from './csp'
import type { HeadDocument } from './head'
import type { ModulePreloadLinks } from './module-preload'
import type { PageMemoryLimits, StoredPage } from './page-memory'
import type { RequestContext } from './request-context'
import type { ServerFetch } from './request-context'
import type { RouteStylesheets } from './route-stylesheets'

import { ResourceScope, withResourceScope } from '../../app/composables/resources/engine'
import { ERROR_PAGE_TITLE, PageInputError, pageSearchObject, PAYLOAD_VERSION, payloadHead, resolvePageCache, validatePageInputs } from '../../app/definitions/define-page'
import { emptyPluginState, notifyPluginErrorHandlers, runPlugins } from '../../app/definitions/define-plugin'
import { hasRouteMiddleware, routeMiddlewareChain, runRouteMiddleware } from '../../app/middleware/runtime'
import { anonymousServerAuth, currentServerAuth } from '../../app/runtime/auth-context'
import { deferredSettle, deferredSource, extractDeferred } from '../../app/runtime/deferred'
import { provideHead, withHeadLevel } from '../../app/runtime/head'
import { withIdRoot } from '../../app/runtime/ids'
import { definedLayoutProps, resolveLayoutProps, serverLayoutWriter, withLayoutWriter } from '../../app/runtime/layout'
import { collectLazyComponents } from '../../app/runtime/lazy-components'
import { fixedRoute, provideRoute, routeSnapshot } from '../../app/runtime/navigation'
import { provideDocumentLang } from '../../app/runtime/relative-time-clock'
import { collectStyles } from '../../app/runtime/renderer'
import { matchRoute, provideServerRouteManifest } from '../../app/runtime/router'
import { StateStore, withStateStore } from '../../app/runtime/state'
import { styleModuleId } from '../../app/runtime/style-modules'
import { renderWithSuspense } from '../../app/runtime/suspense'
import { collectTeleports, TeleportCollector } from '../../app/runtime/teleport'
import { assertJson, collectRenderedHtml, escapeHtml, serializeJson } from '../../core/server'
import { isAbortOf } from '../../shared/abort'
import { isClientError } from '../../shared/clients'
import { documentHeadInput, errorTitleEntry, resolveHead, resolveSeo, routeHeadInput } from '../../shared/head'
import { checkDataKey } from '../../shared/invalidation'
import { pinnedTheme, resolveThemeConfig, THEME_ENDPOINT, withThemeAttributes } from '../../shared/theme'
import { providePageScope } from '../composables/usePage'
import { errorResponse } from '../contract-runtime'
import { ApiError, normalizeServerError, observeServerError } from '../errors'
import { hasFormFlash } from '../forms/index'
import { runServerRouteMiddleware, serverRouteMiddlewareChain } from '../middleware/runtime'
import { etagMatches } from './assets'
import { authResponsePersonal } from './auth'
import { encodeBase64Url } from './base64url'
import { cookieNamed, hasOtherCookies, keepFromSharedCaches } from './cookies'
import { createCspNonce, documentContentSecurityPolicy, pageContentSecurityPolicy, resolvePageHeaders } from './csp'
import { provideDocumentHtmlMarks, withMarkedHtml, withoutDocumentHtml } from './document-html'
import { documentHeadEntries, HeadCollector, renderHeadDocument } from './head'
import { routePreloadScript } from './module-preload'
import { isNavigationRequest } from './navigation-request'
import { PageMemory, sharedPages } from './page-memory'
import { applyResponseState, responseStateOf, sessionOf, withRequestContext } from './request-context'
import { requestStore, withRequestStore } from './request-store'
import { stylesheetLinks, stylesheetPreloads } from './route-stylesheets'
import { lockSessionCookie } from './sessions'
import { placeTeleports } from './teleports'
import { addThemeHeaders, pinServerTheme, provideServerTheme, requestTheme } from './theme'
import { themeEndpoint } from './theme-endpoint'

/** Route manifest of the application handling the current request, for `href(id)`. */
provideServerRouteManifest(() => requestStore().routes)

/** What the current request marked with `documentHtml`. */
provideDocumentHtmlMarks(() => requestStore().htmlMarks)

/**
 * Page whose top-level `<script server>` code (or, since 1.6, server route middleware) is running,
 * for `usePage()`, `redirect()` and `notFound()`.
 */
const runningPage = new AsyncLocalStorage<PageRequest<unknown, unknown>>()
providePageScope({ run: (page, body) => runningPage.run(page, body), current: () => runningPage.getStore() })

/**
 * Forma de un módulo `.meeko` compilado que el handler del servidor renderiza como página, layout o
 * página de error.
 *
 * @example
 * ```ts
 * import type { PageModule } from "@meekojs/meeko/server";
 *
 * const pages = import.meta.glob<PageModule>("/app/pages/*.meeko");
 * const loadPage = async (file: string): Promise<PageModule> => pages[file]!();
 * ```
 */
export interface PageModule {
	/** CSS con ámbito del componente. */
	css?: string
	/** Renderiza el HTML y captura el estado que se transfiere al navegador. */
	renderWithState(props: Record<string, unknown>): { html: string; state: Record<string, unknown> }
	/** Renderiza sólo el HTML. */
	renderToString?(props: Record<string, unknown>): string
}

/**
 * Opciones de ruta tal como las carga el servidor desde `<script server>` o un sidecar: la forma sin
 * tipos genéricos de `definePage`.
 *
 * @example
 * ```ts
 * import type { PageRoute } from "@meekojs/meeko/server";
 *
 * const loadRoute = async (file: string): Promise<PageRoute> => {
 *   const module = await import(file) as { route?: PageRoute; default?: PageRoute };
 *   return module.route ?? module.default ?? {};
 * };
 * ```
 */
export interface PageRoute {
	/** Schema de los parámetros de la ruta. */
	params?: PageSchema
	/** Schema de los parámetros de búsqueda. */
	search?: PageSchema
	/** Loader del servidor. */
	load?: (context: PageRequestContext) => Promise<unknown> | unknown
	/** Calcula el `title` con los datos del loader. */
	head?: (context: PageRequestContext & { data: unknown }) => PageHead
	/** Modo de render. */
	render?: PageRender
	/** Parámetros de cada URL que se prerenderiza. */
	prerenderEntries?: readonly Readonly<Record<string, string>>[] | (() => Promise<readonly Readonly<Record<string, string>>[]>)
	/**
	 * Layout con nombre de la página, o `false`; `meeko build` lo lee del archivo y lo deja en el manifiesto.
	 * @since 1.5.0
	 */
	layout?: unknown
	/**
	 * Props del layout: un objeto o una función del contexto de `head`.
	 * @since 1.5.0
	 */
	layoutProps?: unknown
	/**
	 * Middleware con nombre de la página, o `false`; `meeko build` lo lee del archivo y lo deja en el
	 * manifiesto. Un nombre que el manifiesto de la ruta no lista hace fallar la petición.
	 * @since 1.6.0
	 */
	middleware?: unknown
	/**
	 * Caché HTTP de la página (`ETag`, `304`, `max-age` y caché en memoria), que el servidor lee al
	 * ejecutar la ruta. Sólo se aplica en producción y a peticiones sin sesión.
	 * @since 1.7.0
	 */
	cache?: PageCache<undefined, undefined, RequestContext>
	/**
	 * Con `render: "stream"`, envía el inicio del documento (`<html>`, `<meta charset>`, hojas de
	 * estilo, `head` del host y precarga de módulos) antes de ejecutar el loader. Véase
	 * `PageDefinition.earlyHead`.
	 * @since 1.15.0
	 */
	earlyHead?: boolean
	/**
	 * Tema de la configuración que muestra la página, sea cual sea la elección de la persona. Véase
	 * `PageDefinition.theme`.
	 * @since 2.11.0
	 */
	theme?: string
	/**
	 * Cabeceras de seguridad de la página: `frame-ancestors` con `X-Frame-Options` y directivas que
	 * amplían la CSP global. Véase `PageDefinition.headers`.
	 * @since 1.18.0
	 */
	headers?: PageHeaders
}

/**
 * Contexto que reciben `load` y `head` de una {@link PageRoute} en el servidor.
 *
 * @example
 * ```ts
 * import type { PageRequestContext } from "@meekojs/meeko/server";
 *
 * async function load({ params, searchParams, signal }: PageRequestContext) {
 *   const page = searchParams.get("page") ?? "1";
 *   return (await fetch(`https://api.example.com/posts/${String(params.id)}?page=${page}`, { signal })).json();
 * }
 * ```
 */
export interface PageRequestContext {
	/** Petición HTTP. */
	readonly request: Request
	/** Parámetros de la ruta, validados por su schema. */
	readonly params: Readonly<Record<string, unknown>>
	/** Parámetros de búsqueda, validados por su schema. */
	readonly search: Readonly<Record<string, unknown>>
	/** Query string sin procesar. */
	readonly searchParams: URLSearchParams
	/** Se aborta si el cliente se desconecta, se revoca la sesión o se cancela la respuesta. */
	readonly signal: AbortSignal
	/** Estado público que se transfiere de esta petición a la aplicación del navegador. */
	readonly state: StateStore
	/** Existe cuando el host proporciona un contexto por petición. */
	readonly context?: RequestContext
	/**
	 * Declara las claves de datos de las que depende el loader (desde `1.10`), como
	 * `` depends("orders", `orders.${params.id}`) ``. Cuando una mutación o `invalidate()` invalida una
	 * que coincide, el navegador vuelve a ejecutar el loader de la página visible y actualiza sus
	 * datos sin volver a montar sus componentes.
	 * @since 1.10.0
	 */
	readonly depends: (...keys: string[]) => void
}

/**
 * Opciones de {@link createFrameworkHandler}.
 *
 * @typeParam Route Tipo de las opciones de ruta que devuelve `loadRoute`.
 * @example
 * ```ts
 * import type { FrameworkHandlerOptions } from "@meekojs/meeko/server";
 *
 * const options: FrameworkHandlerOptions = {
 *   routes,
 *   errorPage,
 *   loadPage,
 *   loadRoute,
 *   clientEntry: "/assets/entry-client.js",
 *   onError: (error, requestId) => console.error(requestId, error),
 * };
 * ```
 */
export interface FrameworkHandlerOptions<Route = PageRoute> {
	/** Manifiesto de rutas. */
	readonly routes: readonly RouteRecord[]
	/**
	 * Página de error de la aplicación (`app/error.meeko`) y sus layouts raíz. Una petición de página
	 * sin ruta la renderiza con estado `404` y payload de hidratación; una ruta sin `error` que falla
	 * la usa como página de error, dentro de los layouts de la ruta. Recibe `status`, `message` y,
	 * desde `2.11`, `requestId`, el de la cabecera `x-request-id`.
	 * @since 1.1.0
	 */
	readonly errorPage?: ErrorPageRecord | undefined
	/** Carga el módulo compilado de una página, un layout o una página de error. */
	readonly loadPage: (file: string) => Promise<PageModule>
	/** Carga las opciones de ruta de un sidecar o un bloque `<script server>`. */
	readonly loadRoute?: (file: string) => Promise<Route>
	/** Middleware de ruta isomórfico global, que se evalúa antes del loader en todas las rutas. */
	readonly loadMiddleware?: () => Promise<readonly RouteMiddleware[]>
	/**
	 * Carga un middleware con nombre de {@link RouteRecord.middleware} por su archivo. Se ejecuta
	 * después de los globales en las rutas que lo declaran; una ruta con middleware con nombre y sin
	 * este cargador falla en lugar de saltárselo.
	 * @since 1.6.0
	 */
	readonly loadNamedMiddleware?: (file: string) => Promise<RouteMiddleware>
	/**
	 * Carga un middleware de ruta de servidor (`app/middleware/*.server.ts`) de
	 * {@link RouteRecord.serverMiddleware} por su archivo. Esa lista es la cadena completa de la ruta,
	 * los globales y después los con nombre, y se ejecuta después del middleware isomórfico y antes del
	 * sidecar y el loader. Una ruta que lista alguno y no tiene este cargador falla en lugar de
	 * saltárselo.
	 * @since 1.6.0
	 */
	readonly loadServerMiddleware?: (file: string) => Promise<ServerRouteMiddleware>
	/** Crea el contexto de cada petición: sesión, servicios y plataforma. */
	readonly createContext?: (request: Request) => RequestContext | Promise<RequestContext>
	/** Despachador local opcional para las llamadas automáticas a API y RPC durante SSR. */
	readonly serverFetch?: ServerFetch
	/** Recibe los fallos internos de las páginas con el ID de la petición; nunca llegan al navegador. */
	readonly onError?: (error: unknown, requestId: string) => void
	/** URL de la entrada del cliente que enlaza el documento. */
	readonly clientEntry?: string
	/** Añadidos del host a cada documento HTML que renderiza el handler. */
	readonly document?: DocumentOptions
	/**
	 * Plugins de aplicación (`definePlugin`) que se ejecutan, en orden, una vez por petición de página
	 * antes del render. Sus valores de `provide` llegan a la página, sus layouts y la página de error.
	 * @since 1.2.0
	 */
	readonly plugins?: readonly PluginRegistration[]
}

/**
 * HTML de confianza del host: fijo o derivado de la petición y su nonce CSP. No se escapa.
 *
 * @example
 * ```ts
 * import type { DocumentMarkup } from "@meekojs/meeko/server";
 *
 * const analytics: DocumentMarkup = ({ nonce }) =>
 *   `<script${nonce ? ` nonce="${nonce}"` : ""} src="/analytics.js" defer></script>`;
 * ```
 */
export type DocumentMarkup = string | ((context: { readonly request: Request; readonly nonce: string | undefined }) => string)

/**
 * Añadidos del host al documento HTML que renderiza Meeko.
 *
 * @example
 * ```ts
 * import type { DocumentOptions } from "@meekojs/meeko/server";
 *
 * const document: DocumentOptions = {
 *   head: '<link rel="stylesheet" href="/fonts.css">',
 *   bodyEnd: ({ nonce }) => `<script nonce="${nonce ?? ""}">console.log("listo")</script>`,
 *   nonce: (request) => request.headers.get("x-csp-nonce") ?? undefined,
 * };
 * ```
 */
export interface DocumentOptions {
	/** HTML de confianza que se añade a `<head>`, como hojas de estilo y enlaces `modulepreload`. */
	readonly head?: DocumentMarkup
	/** HTML de confianza que se añade antes de `</body>`, tras la entrada del cliente. */
	readonly bodyEnd?: DocumentMarkup
	/**
	 * Nonce CSP por petición, que se aplica a las etiquetas `<style>` de Meeko, a la entrada del
	 * cliente y, desde `1.2`, a los `<script>` y `<style>` de `useHead` y `document`.
	 */
	readonly nonce?: (request: Request) => string | undefined
	/**
	 * Documento de la aplicación: `lang`, atributos de `<html>` y `<body>` y etiquetas de `<head>`,
	 * con la menor prioridad frente a `useHead` y al `head` de las páginas. `createServerApp` lo toma
	 * de `document` de `meeko.config.ts`; un host propio debe pasar el mismo valor a
	 * `mountClientApp({ document })`.
	 * @since 1.2.0
	 */
	readonly config?: DocumentConfig
}

/**
 * The host's markup of one document, with the nonce of its response (none in a document read by
 * hashes). `head` ends with the entry's `modulepreload` links (with `'strict-dynamic'` only a nonce
 * lets them load). `routePreload` is the script that announces the modules of the route, which goes
 * right after the client entry, inside what the hashes cover: its requests start once the
 * stylesheets have arrived, so they never take bandwidth from the first paint.
 */
function documentParts(options: DocumentOptions | undefined, request: Request, nonce: string | undefined, preload?: ModulePreloadLinks): { head: string; bodyEnd: string; nonce: string | undefined; nonceAttribute: string; routePreload: string } {
	const markup = (value: DocumentMarkup | undefined): string => (typeof value === 'function' ? value({ request, nonce }) : (value ?? ''))
	const nonceAttribute = nonce ? ` nonce="${escapeHtml(nonce)}"` : ''
	const links = (preload?.entry ?? []).map((href) => `<link rel="modulepreload"${nonceAttribute} href="${escapeHtml(href)}">`).join('')
	return { head: markup(options?.head) + links, bodyEnd: markup(options?.bodyEnd), nonce, nonceAttribute, routePreload: routePreloadScript(preload?.route ?? [], nonceAttribute, preload?.inlineScripts) }
}

/**
 * Every Meeko document without `lang`, HTML attributes or a replaced viewport or icon starts with
 * this markup; the CSRF meta tag follows it.
 */
export const DOCUMENT_HEAD_PREFIX = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">'

/**
 * The head of a document: `document` of the configuration, the components' `useHead` and the route
 * head. `pathname` names the page for `document.seo`; an error document has none.
 */
function headDocument(options: DocumentOptions | undefined, nonce: string | undefined, collected: HeadCollector | undefined, route: HeadInput, pathname: string | undefined, theme: ServerTheme | undefined, errorTitle?: HeadEntry): HeadDocument {
	const page = { seo: resolveSeo(options?.config?.seo, 'document.seo'), pathname }
	const head = resolveHead([...documentHeadEntries(options?.config, route), ...(errorTitle ? [errorTitle] : []), ...(collected?.entries() ?? [])], page)
	// `<html>` carries the theme of the request from the first byte, when the server knows it.
	return renderHeadDocument(theme ? { ...head, htmlAttrs: withThemeAttributes(head.htmlAttrs, theme) } : head, nonce)
}

/** The `lang` of `<html>` that the configuration writes. */
function documentLang(config: DocumentConfig | undefined): string | undefined {
	const lang = documentHeadInput(config)?.htmlAttrs?.lang
	return typeof lang === 'string' ? lang : undefined
}

/** The resolved theme of each document configuration, validated once. */
const documentThemes = new WeakMap<DocumentConfig, ResolvedThemeConfig | undefined>()

/** The resolved theme of a document configuration, when it has one. */
function documentTheme(options: DocumentOptions | undefined): ResolvedThemeConfig | undefined {
	const config = options?.config
	if (!config?.theme) return undefined
	let theme = documentThemes.get(config)
	if (!documentThemes.has(config)) documentThemes.set(config, (theme = resolveThemeConfig(config.theme, 'document.theme')))
	return theme
}

/** The theme of a request when the document configuration has one. */
function themeOf(options: DocumentOptions | undefined, request: Request): ServerTheme | undefined {
	const theme = documentTheme(options)
	return theme ? requestTheme(theme, request) : undefined
}

/**
 * HTML generado en el build para una URL prerenderizada.
 *
 * @example
 * ```ts
 * import { readFile } from "node:fs/promises";
 * import type { PrerenderedPage } from "@meekojs/meeko/server";
 *
 * const entry = index.pages["/"]!;
 * const page: PrerenderedPage = {
 *   html: await readFile(`prerender/${entry.file}`, "utf8"),
 *   headOffset: entry.headOffset,
 *   etag: entry.etag,
 * };
 * ```
 */
export interface PrerenderedPage {
	/** Documento completo. */
	readonly html: string
	/**
	 * Posición dentro de `<head>` donde se inserta la meta CSRF de cada petición, en unidades de
	 * código UTF-16 de `html` (un índice de cadena de JavaScript), nunca en bytes.
	 */
	readonly headOffset: number
	/** `ETag` del documento. */
	readonly etag: string
	/** Payload de navegación que reciben las navegaciones de cliente a la misma URL. */
	readonly payload?: string
	/**
	 * Fuentes CSP `'sha256-…'` de sus scripts en línea, como `scriptHashes` del índice de prerender.
	 * Con `server.contentSecurityPolicy`, la página se sirve con ellas; si faltan, se calculan del HTML.
	 * @since 1.7.0
	 */
	readonly scriptHashes?: readonly string[]
	/**
	 * Fuentes CSP `'sha256-…'` de sus `<style>` en línea, como `styleHashes` del índice de prerender.
	 * @since 1.7.0
	 */
	readonly styleHashes?: readonly string[]
	/**
	 * `definePage({ headers })` de su ruta, como `headers` del índice de prerender: la página se sirve
	 * con ellas sin importar las opciones de la ruta. Sin ellas, con las cabeceras globales.
	 * @since 1.18.0
	 */
	readonly headers?: PageHeaders
}

/**
 * Salida del build que el host lee por ruta; las páginas que faltan se renderizan con SSR. Cada
 * adaptador tiene la suya, como `createCloudflarePrerenderSource`.
 *
 * @example
 * ```ts
 * import type { PrerenderSource } from "@meekojs/meeko/server";
 *
 * const prerender: PrerenderSource = {
 *   async get(pathname) {
 *     const entry = index.pages[pathname];
 *     if (!entry) return undefined;
 *     return { html: await read(entry.file), headOffset: entry.headOffset, etag: entry.etag };
 *   },
 * };
 * ```
 */
export interface PrerenderSource {
	/** Devuelve la página prerenderizada de una ruta, o `undefined` para renderizarla con SSR. */
	get(pathname: string): Promise<PrerenderedPage | undefined>
}

/** Internal handler options used by `createServerApp`. */
export interface PageHandlerOptions extends FrameworkHandlerOptions<unknown> {
	readonly prerendered?: PrerenderSource
	/**
	 * Every page request renders app/error.meeko with 404, as for a URL without a route: the
	 * `404.html` of a static build, whatever routes (a catch-all included) the app has.
	 */
	readonly notFoundOnly?: boolean
	/**
	 * Every page request renders the shell of the `render: "client"` route whose ID is the decoded
	 * pathname (`/users/[id]`), for a static build: its layouts around the empty outlet, without route
	 * middleware nor validation, with no parameters and a payload marked `shell`. The browser runs the
	 * route middleware and validates the URL it is served under.
	 */
	readonly clientShell?: boolean
	/**
	 * A `<MeekoTeleport>` whose target the page does not render fails the render with `false`
	 * (development); otherwise its content renders in its place with a warning.
	 */
	readonly production?: boolean
	/**
	 * Meeko's own CSP (`server.contentSecurityPolicy`): every document gets the header, with a nonce
	 * per response or the hashes of the document; prerendered pages are served from their file.
	 */
	readonly contentSecurityPolicy?: ContentSecurityPolicy
	/** Part of the ETag of a cached page: a new deploy invalidates the browser's copies. */
	readonly buildId?: string
	/** What the payload says of the build, so an open tab knows whether its code is that of the server; `buildId` without it. */
	readonly codeId?: string
	/** A request with this cookie belongs to a session, even an expired one, and is never cached. */
	readonly sessionCookieName?: string
	/**
	 * The URLs a document announces with `modulepreload`, with the nonce of its response: the entry's
	 * static imports, in the `<head>`, and, for the route or error page it hydrates, those of its
	 * modules and of the `defineLazyComponents` components it rendered, from a script after the client entry.
	 */
	readonly modulePreload?: (record?: RouteRecord | ErrorPageRecord, lazy?: readonly string[]) => ModulePreloadLinks
	/** The stylesheets that a document links after its `<style>` tags, for the route or error page it shows. */
	readonly routeStylesheets?: RouteStylesheets
}

/** A typed sidecar may narrow callback arguments after its schemas validate them. */
type TypedPageRoute = Omit<PageRoute, 'load' | 'head' | 'cache'> & {
	load?: (context: never) => Promise<unknown> | unknown
	head?: (context: never) => PageHead
	cache?: { readonly etag?: (context: never) => unknown; readonly maxAge?: number; readonly staleWhileRevalidate?: number; readonly memory?: unknown }
}

/** The route of a client shell request: the one whose ID is the decoded pathname, with no parameters. */
function clientShellMatch(routes: readonly RouteRecord[], pathname: string): RouteMatch | undefined {
	let id: string
	try {
		id = decodeURIComponent(pathname)
	} catch {
		return undefined
	}
	const route = routes.find((candidate) => candidate.id === id)
	return route ? { route, params: {} } : undefined
}

function wantsPayload(request: Request): boolean {
	return isNavigationRequest(request)
}

/**
 * A document or navigation payload request. API and internal endpoints, and
 * subresources such as scripts or images, keep the plain 404 of a URL without a route.
 */
function wantsPage(request: Request, pathname: string): boolean {
	if (/^\/(?:api|_meeko)(?:\/|$)/.test(pathname)) return false
	if (wantsPayload(request)) return true
	return (
		request.headers
			.get('accept')
			?.split(',')
			.some((value) => value.trim().toLowerCase().startsWith('text/html')) ?? false
	)
}

/** The named layout of a server render: its record, the props it renders with and the page's writer. */
interface ServerNamedLayout {
	readonly file: string | undefined
	readonly props: Record<string, unknown>
	readonly writer: LayoutWriter
}

/** What the data awaits of a render read: the loaded values and the error answers of the optional ones. */
interface RenderedData {
	readonly resources: Record<string, unknown>
	readonly failures: ResourceFailures
}

/** The fields of a {@link RenderedData} in the hydration payload, only those with content. */
function payloadData({ resources, failures }: RenderedData): Record<string, unknown> {
	const errors = Object.entries(failures).map(([key, { code, status, requestId, issues, details }]) => [key, { code, status, ...(requestId === undefined ? {} : { requestId }), ...(issues === undefined ? {} : { issues }), ...(details === undefined ? {} : { details }) }])
	return { ...(Object.keys(resources).length ? { resources } : {}), ...(errors.length ? { resourceErrors: Object.fromEntries(errors) } : {}) }
}

type RenderedTree = { rendered: { html: string; state: Record<string, unknown> }; store: StateStore; data: RenderedData; styles: string[]; lazy: string[]; head: HeadCollector; teleports: readonly TeleportEntry[]; renderedHtml: ReadonlyMap<string, boolean> }

/** Renders written by the page with `useLayout()` that a request repeats at most. */
const layoutRenderAttempts = 3

/**
 * Renders a page tree whose named layout receives `declared`. The layout renders before the page,
 * so what the page writes with `useLayout()` during its render reaches the HTML in a second render
 * with those props, from the same request state and data; the browser then hydrates the same props.
 */
async function renderWithLayoutProps(name: string | undefined, declared: Record<string, unknown>, initial: StateStore, render: (named: ServerNamedLayout & { readonly writer: ServerLayoutWriter }, store: StateStore, seed: RenderedData | undefined) => Promise<RenderedTree & { readonly treeStyles: readonly string[] }>, file: string | undefined, page: string): Promise<{ tree: RenderedTree & { readonly treeStyles: readonly string[] }; layoutProps: Record<string, unknown> }> {
	const baseline = initial.snapshot()
	let props = checkLayoutProps(definedLayoutProps(declared), page, name)
	let seed: RenderedData | undefined
	for (let attempt = 1; ; attempt++) {
		const writer = serverLayoutWriter(name, props)
		const tree = await render({ file, props, writer }, attempt === 1 ? initial : new StateStore(baseline), seed)
		// An `undefined` written by the page removes the prop: the layout takes its default, as in the browser.
		const next = checkLayoutProps(definedLayoutProps({ ...props, ...writer.written }), page, name)
		if (name === undefined || attempt >= layoutRenderAttempts || serializeJson(next) === serializeJson(props)) return { tree, layoutProps: props }
		props = next
		seed = tree.data
	}
}

/** Layout props travel in the payload: one that JSON cannot carry fails naming the page, the layout and the prop. */
function checkLayoutProps(props: Record<string, unknown>, page: string, layout: string | undefined): Record<string, unknown> {
	for (const [key, value] of Object.entries(props)) {
		try {
			assertJson(value)
		} catch (error) {
			throw new TypeError(`layoutProps of ${page} for the layout "${layout ?? '(none)'}": the prop "${key}" cannot travel in the payload as JSON (${error instanceof Error ? error.message : String(error)}). Pass a string, number, boolean, null, array or plain object, or omit the prop.`, { cause: error })
		}
	}
	return props
}

/**
 * Wraps a page in its layouts (outermost first) and collects their CSS in document order.
 * `pageFailed` receives what the page throws while it renders, which its layouts then rethrow.
 */
async function wrapInLayouts(loadPage: (file: string) => Promise<PageModule>, page: PageModule, props: Record<string, unknown>, layouts: readonly string[], styles: string[], named: ServerNamedLayout = { file: undefined, props: {}, writer: serverLayoutWriter(undefined, {}) }, pageFailed?: (error: unknown) => void): Promise<{ module: PageModule; input: Record<string, unknown> }> {
	const namedIndex = named.file === undefined ? -1 : layouts.indexOf(named.file)
	// useHead of the page and its components outranks its layouts', and a layout's outranks app.meeko's.
	let module = withHeadLevel(page, layouts.length)
	// useLayout() in the page (and in what the named layout wraps) reaches the writer.
	if (namedIndex < 0) module = withLayoutWriter(module, named.writer)
	let input = props
	for (const [index, layout] of [...layouts.entries()].reverse()) {
		const child = index === namedIndex ? withLayoutWriter(module, named.writer) : module
		const childInput = input
		const observed = <T>(render: () => T): T => {
			try {
				return render()
			} catch (error) {
				if (index === layouts.length - 1) pageFailed?.(error)
				throw error
			}
		}
		const outlet = {
			renderWithState: () => observed(() => child.renderWithState(childInput)),
			renderToString: () => observed(() => child.renderToString?.(childInput) ?? child.renderWithState(childInput).html),
			hydrateScope: () => {
				throw new Error('Server outlet cannot hydrate')
			},
		}
		const loaded = await loadPage(layout)
		if (loaded.css) styles.unshift(loaded.css)
		module = withHeadLevel(loaded, index)
		input = index === namedIndex ? { ...named.props, outlet } : { outlet }
	}
	return { module, input }
}

/**
 * Renders a page tree until its top-level data awaits have loaded. Each pass that suspends is
 * discarded with its roots and a fresh copy of the request state, so a retried setup starts from
 * the state the loader left. Returns the state of the pass that completed and the data it read.
 */
async function renderPageTree(
	module: PageModule,
	input: Record<string, unknown>,
	initial: StateStore,
	route: RouteSnapshot,
	plugins: PluginState,
	signal?: AbortSignal,
	theme?: ServerTheme,
	documentConfig?: DocumentConfig,
	/** Data an earlier render of the same request already loaded. */
	seed?: RenderedData,
): Promise<RenderedTree> {
	const scope = new ResourceScope('collect', seed?.resources, signal, seed?.failures)
	// The content of the `<MeekoTeleport>` tags of the last pass, which the document places in their targets.
	const teleports = new TeleportCollector()
	// useRoute() in the page, its layouts and app.meeko reads the route of this request.
	const routeState = fixedRoute(route, () => plugins.resolveLink)
	let baseline: Record<string, unknown> | undefined
	let store = initial
	// The CSS of the child components of the last pass, the one whose HTML the document sends.
	const styles = new Set<string>()
	// Its `defineLazyComponents` components, which the browser loads before hydrating.
	const lazy = new Set<string>()
	// Like the CSS, the useHead entries of the last pass.
	const head = new HeadCollector()
	// And the values of `html` of the last pass, with whether its HTML shows them everywhere.
	const renderedHtml = new Map<string, boolean>()
	const rendered = await renderWithSuspense(
		(pass) => {
			if (pass > 1) store = new StateStore(baseline)
			else baseline = initial.snapshot()
			scope.beginPass()
			styles.clear()
			lazy.clear()
			head.clear()
			teleports.clear()
			renderedHtml.clear()
			return collectRenderedHtml(renderedHtml, () =>
				collectTeleports(teleports, () =>
					collectStyles(styles, () =>
						collectLazyComponents(lazy, () =>
							withResourceScope(scope, () =>
								withStateStore(store, () => {
									provideRoute(routeState)
									provideHead(head)
									if (theme) provideServerTheme(theme)
									provideDocumentLang(documentLang(documentConfig))
									// Values of the app plugins, which ran for this request.
									plugins.apply()
									return withIdRoot(documentConfig?.idPrefix, () => module.renderWithState(input))
								}),
							),
						),
					),
				),
			)
		},
		signal ? { signal } : {},
	)
	return { rendered, store, data: { resources: scope.usedData(), failures: scope.usedFailures() }, styles: [...styles], lazy: [...lazy], head, teleports: teleports.entries, renderedHtml }
}

/** Production warnings already printed, so a missing teleport target is reported once per message. */
const teleportWarnings = new Set<string>()

/**
 * The application HTML with the content of its `<MeekoTeleport>` tags in their targets, and the
 * content for `body`, which goes after the application and before Meeko's scripts.
 */
function documentBody(html: string, teleports: readonly TeleportEntry[], production: boolean): { app: string; body: string } {
	if (!teleports.length) return { app: html, body: '' }
	const placed = placeTeleports(html, teleports, {
		production,
		warn: (message) => {
			if (teleportWarnings.has(message)) return
			teleportWarnings.add(message)
			console.warn(message)
		},
	})
	return { app: placed.html, body: placed.body }
}

/**
 * The `<style>` tags of the rendered components. Only the sequence that would close the element
 * (`</style`, in any case) is escaped: `\/` is a valid escape inside a CSS string or a comment
 * keeps it as text, and the sequence cannot appear elsewhere in valid CSS. Every other `<`, such as
 * the one of a range media query (`@media (width < 40rem)`), reaches the browser as written.
 *
 * The document places them last in `<head>`, after the global stylesheets: the client bundle adds
 * the components' CSS there too (Vite's `<style>` in development, the CSS of the route chunks in
 * production), so the hydrated page keeps the cascade of the first paint. The links of
 * `stylesheets` follow them, where the client would add them. In development each tag
 * also names its Vite module (`data-vite-dev-id`), and Vite's client adopts it instead of adding a
 * copy; see {@link styleModuleId}.
 */
function documentStyleTags(styles: readonly string[], nonceAttribute: string, stylesheets: readonly string[] = []): string {
	const tags = [...new Set(styles)]
		.map((css) => {
			const moduleId = styleModuleId(css)
			const viteAttribute = moduleId === undefined ? '' : ` data-vite-dev-id="${escapeHtml(moduleId)}"`
			return `<style${viteAttribute}${nonceAttribute}>${css.replace(/<\/(style)/gi, '<\\/$1')}</style>`
		})
		.join('')
	return tags + stylesheetLinks(stylesheets)
}

/** The error a page answers with. A 4xx `ClientError` of a query keeps its status, as the browser does when it navigates. */
function pageError(error: unknown): ApiError {
	if (error instanceof PageInputError) return new ApiError(error.code, 400)
	return isClientError(error) && error.status >= 400 && error.status < 500 ? new ApiError(error.code, error.status) : normalizeServerError(error)
}

/** What an error page says of its failure. */
interface ErrorPageFailure {
	readonly status: number
	readonly message: string
}

/** The failure of a URL without a route, or of a page that is not found. */
const notFoundFailure: ErrorPageFailure = { status: 404, message: 'NOT_FOUND' }

/**
 * The manifest render is read from the sidecar at build time. A different
 * runtime value means the server runs a stale build, and a client page served
 * as SSR (or the reverse) would hydrate the wrong tree.
 */
/** The name of a route middleware from its file: `/app/middleware/10-auth.server.ts` is `auth`. */
function middlewareFileName(file: string): string {
	const path = file.replaceAll('\\', '/')
	const at = path.lastIndexOf('app/middleware/')
	const inside = at === -1 ? path.slice(path.lastIndexOf('/') + 1) : path.slice(at + 'app/middleware/'.length)
	return inside
		.replace(/(?:\.server)?\.[cm]?[jt]s$/, '')
		.split('/')
		.map((part) => part.replace(/^\d+[-_.]/, ''))
		.join('/')
}

/** The names that a page's options declare in `middleware` and its manifest does not list. */
function staleMiddleware(route: RouteRecord, sidecar: PageRoute | undefined): readonly string[] {
	const declared = sidecar?.middleware
	if (!Array.isArray(declared) || !declared.length) return []
	const listed = new Set([...(route.middleware ?? []), ...(route.serverMiddleware ?? [])].map(middlewareFileName))
	return declared.filter((name) => typeof name !== 'string' || !listed.has(name)).map(String)
}

function routeRender(route: RouteRecord, sidecar: PageRoute | undefined): PageRender {
	const declared = sidecar?.render
	const stale = sidecar !== undefined && (route.render !== undefined ? (declared ?? 'ssr') !== route.render : declared === 'client')
	if (stale) {
		throw new Error(`Route ${route.id} declares render "${declared ?? 'ssr'}" but its manifest says "${route.render ?? 'ssr'}"; rebuild the application`)
	}
	return route.render ?? declared ?? 'ssr'
}

/**
 * Stream responses must reach the browser as written, never cached or buffered
 * by a proxy. `no-transform` also turns off CDN compression and body rewriting,
 * such as Cloudflare's, which may hold part of the body before forwarding it.
 */
const streamHeaders = { 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' } as const

/** Server outcome of a deferred value; `failure` is the private cause of a rejection. */
type ServerOutcome = { readonly status: 'resolved'; readonly value?: unknown } | { readonly status: 'rejected'; readonly error: { readonly code: string; readonly status: number }; readonly failure: unknown }

function rejectedOutcome(failure: unknown): ServerOutcome {
	const known = normalizeServerError(failure)
	return { status: 'rejected', error: { code: known.code, status: known.status }, failure }
}

/** A resolved value must survive the payload serializer, or it becomes a 500. */
function resolvedOutcome(value: unknown): ServerOutcome {
	if (value === undefined) return { status: 'resolved' }
	try {
		assertJson(value)
	} catch (error) {
		return rejectedOutcome(error)
	}
	return { status: 'resolved', value }
}

/** Public fields of an outcome, as sent in the payload and in deferred chunks. */
function publicOutcome(outcome: ServerOutcome): DeferredOutcome {
	if (outcome.status === 'rejected') return { status: 'rejected', error: outcome.error }
	return 'value' in outcome ? { status: 'resolved', value: outcome.value } : { status: 'resolved' }
}

/** Wire form of a settled value: `{ value }`, `{}` for undefined, or `{ error: { code, status } }`. */
function wireOutcome(outcome: ServerOutcome): Record<string, unknown> {
	if (outcome.status === 'rejected') return { error: outcome.error }
	return 'value' in outcome ? { value: outcome.value } : {}
}

/**
 * Races a deferred value against its timeout and the request signal (client
 * disconnect, session revocation or an aborted response). A factory's signal
 * aborts with the same reason when either wins. Never rejects.
 */
function settleOnServer(deferred: DeferredInternals, signal: AbortSignal): Promise<ServerOutcome> {
	const source = deferred[deferredSource]
	if (!source) {
		if (deferred.status === 'resolved') return Promise.resolve(resolvedOutcome(deferred.value))
		if (deferred.status === 'rejected') return Promise.resolve({ status: 'rejected', error: deferred.error!, failure: new ApiError(deferred.error!.code, deferred.error!.status) })
		return Promise.resolve(rejectedOutcome(new Error('A deferred value without a source cannot settle on the server; create it with defer()')))
	}
	return new Promise((resolve) => {
		let settled = false
		const work = new AbortController()
		const finish = (outcome: ServerOutcome, abandoned?: { readonly reason: unknown }): void => {
			if (settled) return
			settled = true
			clearTimeout(timer)
			signal.removeEventListener('abort', onAbort)
			if (abandoned) work.abort(abandoned.reason)
			resolve(outcome)
		}
		const onAbort = (): void => finish(rejectedOutcome(signal.reason), { reason: signal.reason })
		const timer = setTimeout(() => {
			const timeout = new ApiError('DEFERRED_TIMEOUT', 504, `Deferred value did not settle within ${source.timeoutMs} ms`)
			finish(rejectedOutcome(timeout), { reason: timeout })
		}, source.timeoutMs)
		// Work that would never be sent is not started.
		if (signal.aborted) return onAbort()
		signal.addEventListener('abort', onAbort, { once: true })
		source.start(work.signal).then(
			(value) => finish(resolvedOutcome(value)),
			(error: unknown) => finish(rejectedOutcome(error)),
		)
	})
}

/**
 * Sends `first` at once, each piece as soon as it settles, then `last`. A
 * cancelled body (client gone, write failure in the adapter) or a failed piece
 * calls `abort`, which stops the remaining deferred work.
 */
function streamBody(first: string, pieces: readonly Promise<string>[], last: string, abort: (reason: unknown, failed: boolean) => void): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder()
	let open = true
	return new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(encoder.encode(first))
			void (async () => {
				try {
					await Promise.all(
						pieces.map(async (piece) => {
							const text = await piece
							if (open) controller.enqueue(encoder.encode(text))
						}),
					)
					if (!open) return
					controller.enqueue(encoder.encode(last))
					open = false
					controller.close()
				} catch (error) {
					if (!open) return
					open = false
					abort(error, true)
					try {
						controller.error(error)
					} catch {
						/* The consumer already released the stream. */
					}
				}
			})()
		},
		cancel(reason) {
			if (!open) return
			open = false
			abort(reason, false)
		},
	})
}

/**
 * A stream document whose start went out before its loader (`earlyHead`). Every later outcome of
 * the request, the page, a redirect or an error page, ends `response` with {@link EarlyDocument.end}.
 */
interface EarlyDocument {
	/** The response the host received when the start went out: status `200` and final headers. */
	readonly response: Response
	/** Sends the rest of the document after its start and ends the body. Returns {@link response}. */
	end(rest: string | ReadableStream<Uint8Array>): Response
	/** Ends the body with an error: a failure that left no document to send. */
	fail(error: unknown): void
	/** Whether the client cancelled the body. */
	readonly cancelled: boolean
}

/**
 * The body of an {@link EarlyDocument}: `first` at once, then what `end` receives, a string or the
 * stream of the rest. A cancelled body (client gone, write failure in the adapter) calls `abort`,
 * which stops the loader and the deferred work, and cancels the rest if it already came.
 */
function earlyBody(first: string, abort: (reason: unknown) => void): { readonly body: ReadableStream<Uint8Array>; end(rest: string | ReadableStream<Uint8Array>): void; fail(error: unknown): void; readonly cancelled: boolean } {
	const encoder = new TextEncoder()
	let controller!: ReadableStreamDefaultController<Uint8Array>
	let open = true
	let cancelled = false
	let rest: ReadableStreamDefaultReader<Uint8Array> | undefined
	const fail = (error: unknown): void => {
		if (!open) return
		open = false
		try {
			controller.error(error)
		} catch {
			/* The consumer already released the stream. */
		}
	}
	const body = new ReadableStream<Uint8Array>({
		start(created) {
			controller = created
			controller.enqueue(encoder.encode(first))
		},
		cancel(reason) {
			if (!open) return
			open = false
			cancelled = true
			abort(reason)
			rest?.cancel(reason).catch(() => {})
		},
	})
	return {
		body,
		get cancelled() {
			return cancelled
		},
		end(next) {
			if (!open) {
				if (typeof next !== 'string') next.cancel(new DOMException('The response was cancelled', 'AbortError')).catch(() => {})
				return
			}
			if (typeof next === 'string') {
				controller.enqueue(encoder.encode(next))
				open = false
				controller.close()
				return
			}
			const reader = (rest = next.getReader())
			void (async () => {
				try {
					while (true) {
						const { done, value } = await reader.read()
						if (!open) return
						if (done) break
						controller.enqueue(value)
					}
					open = false
					controller.close()
				} catch (error) {
					fail(error)
				}
			})()
		},
		fail,
	}
}

/** Tells search engines not to index an error or a redirect that went out with status `200`. */
const NOINDEX_META = '<meta name="robots" content="noindex">'

const redirectStatuses = new Set([301, 302, 303, 307, 308])

/**
 * The URL of a `<meta http-equiv="refresh">` that replaces a redirect: a relative reference or an
 * `http:` or `https:` URL. Anything else (`javascript:`, `data:`) is an error, not a navigation.
 * Browsers drop tabs and line breaks and leading control characters before reading the scheme.
 */
function earlyRedirectTarget(location: string): string {
	const normalized = location.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+/, '')
	const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(normalized)?.[1]?.toLowerCase()
	if (scheme !== undefined && scheme !== 'http' && scheme !== 'https') {
		throw new ApiError('INTERNAL_ERROR', 500, `The loader of a page with earlyHead redirected to a "${scheme}:" URL after its document started; only relative, http: and https: URLs can follow a refresh`)
	}
	return location
}

/** Headers of a redirect `Response` that the status and headers of the early document already cover. */
const earlyRedirectHeaders = new Set(['location', 'cache-control', 'content-length', 'content-type'])

/**
 * The end of an early document whose loader redirected: the status is already `200`, so the
 * browser follows a `<meta http-equiv="refresh">` in the `<head>` that is still open. Quotes and
 * whitespace are percent-encoded: the refresh parser would read them as the end of the URL. A
 * redirect with any other header (a `set-cookie` that logs out) cannot be honoured, so it fails
 * like `context.cookies` instead of losing them.
 */
function earlyRedirect(response: Response): string {
	for (const name of response.headers.keys()) {
		if (!earlyRedirectHeaders.has(name)) {
			throw new ApiError('RESPONSE_LOCKED', 500, `RESPONSE_LOCKED: the redirect of the loader of a page with earlyHead sets the "${name}" header, but its response started before the loader; set cookies and headers in a middleware`)
		}
	}
	const url = earlyRedirectTarget(response.headers.get('location')!).replace(/["'\s]/g, (character) => encodeURIComponent(character))
	return `${NOINDEX_META}<meta http-equiv="refresh" content="0;url=${escapeHtml(url)}"></head><body></body></html>`
}

/**
 * Splits the `<title>` tags out of the markup of the host's head. Comments, scripts, styles and
 * templates stay whole, so a `<title>` inside them is not one.
 */
function splitHostTitles(markup: string): { readonly rest: string; readonly titles: string } {
	let titles = ''
	const rest = markup.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>|<title\b[\s\S]*?<\/title\s*>/gi, (tag) => {
		if (!/^<title/i.test(tag)) return tag
		titles += tag
		return ''
	})
	return { rest, titles }
}

/** A `Response` other than a redirect, from a loader whose document already started, as an error. */
function earlyResponseError(response: Response): ApiError {
	if (response.status === 404) return new ApiError('NOT_FOUND', 404)
	if (response.status >= 400 && response.status < 600) return new ApiError(`HTTP_${response.status}`, response.status)
	return new ApiError('INTERNAL_ERROR', 500, `The loader of a page with earlyHead returned a ${response.status} response after its document started; use redirect() or throw an error instead`)
}

/** Development warnings of `earlyHead` already printed, once per message. */
const earlyWarnings = new Set<string>()

/** Outlet of a `render: "client"` page during SSR: its region stays empty until the browser commits the page. */
const emptyOutlet: PageModule = {
	renderWithState: () => ({ html: '', state: {} }),
	renderToString: () => '',
}

/** What makes the HTML of one URL differ besides its page: the theme the server renders. */
function themeVariant(theme: ServerTheme | undefined): string {
	return theme ? [theme.choice, theme.known ? 'known' : 'default', theme.resolved ?? ''].join('\u0001') : ''
}

/** A weak ETag from the parts that make a cached response differ, without exposing them. */
async function weakEtag(parts: readonly string[]): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parts.join('\u0000')))
	return `W/"${encodeBase64Url(new Uint8Array(digest).subarray(0, 18))}"`
}

/** `Cache-Control` of a cacheable page response. */
function pageCacheControl(cache: ResolvedPageCache): string {
	return [
		'public',
		`max-age=${cache.maxAge}`,
		...(cache.maxAge === 0 ? ['must-revalidate'] : []),
		...(cache.staleWhileRevalidate ? [`stale-while-revalidate=${cache.staleWhileRevalidate}`] : []),
	].join(', ')
}

/**
 * Whether the failure of an optional resource or a deferred value may be gone on the next request or belongs to one
 * visitor, such as the rate limit that only they reached: a cached page would show it to the rest.
 */
function isPassingFailure({ status }: { readonly status: number }): boolean {
	return status >= 500 || status === 408 || status === 425 || status === 429
}

/** The copy that another process of `server.workers` rendered, kept in this one's `memory` too. */
async function sharedPage(memory: PageMemory, route: string, slot: string, etag: string): Promise<StoredPage | undefined> {
	const page = await sharedPages()?.get(route, slot, etag)
	if (!page) return undefined
	const stored = { ...page, body: new TextEncoder().encode(page.body) }
	memory.set(slot, stored)
	return stored
}

/** Development warnings already printed, once per message. */
const cacheWarnings = new Set<string>()

function warnCache(message: string): void {
	if (cacheWarnings.has(message)) return
	cacheWarnings.add(message)
	console.warn(message)
}

function prerenderedResponse(page: PrerenderedPage, request: Request, context: RequestContext | undefined): Response {
	const session = context ? sessionOf(context) : undefined
	const head = request.method === 'HEAD'
	if (session?.current || session?.cookieHeader) {
		if (!Number.isSafeInteger(page.headOffset) || page.headOffset < 0 || page.headOffset > page.html.length) throw new Error('Invalid prerender head offset')
		const csrfMeta = session.current ? `<meta name="meeko-csrf-token" content="${escapeHtml(session.current.csrfToken)}">` : ''
		const html = page.html.slice(0, page.headOffset) + csrfMeta + page.html.slice(page.headOffset)
		return new Response(head ? null : html, {
			status: 200,
			headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' },
		})
	}
	const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate', etag: page.etag, vary: 'cookie' }
	if (etagMatches(request.headers.get('if-none-match'), page.etag)) return new Response(null, { status: 304, headers })
	return new Response(head ? null : page.html, { status: 200, headers })
}

/**
 * Crea un handler Fetch portable que renderiza las páginas: middleware de ruta, validación, loader,
 * SSR (también `"stream"` y `"client"`), payload de navegación y páginas de error. Es la pieza de
 * páginas de `createServerApp` para hosts propios; no atiende API, RPC ni archivos.
 *
 * @param options Rutas, cargadores, contexto y documento.
 * @returns Un handler `(request) => Promise<Response>`.
 * @example
 * ```ts
 * import { createFrameworkHandler } from "@meekojs/meeko/server";
 *
 * const handlePage = createFrameworkHandler({
 *   routes,
 *   errorPage,
 *   loadPage: async (file) => pages[file]!(),
 *   loadRoute,
 *   createContext: async (request) => createRequestContext(request, {}, await sessions.load(request)),
 *   clientEntry: "/assets/entry-client.js",
 * });
 * const response = await handlePage(new Request("http://localhost/users/42", { headers: { accept: "text/html" } }));
 * ```
 * @see https://meekojs.com/docs/framework#routing-layouts-y-ssr
 */
export function createFrameworkHandler(options: FrameworkHandlerOptions): (request: Request) => Promise<Response>
/**
 * Igual que la forma anterior, con opciones de ruta tipadas cuyos callbacks reciben los argumentos
 * ya validados por sus schemas.
 */
export function createFrameworkHandler<Route extends TypedPageRoute>(options: FrameworkHandlerOptions<Route>): (request: Request) => Promise<Response>
export function createFrameworkHandler(options: FrameworkHandlerOptions<unknown>): (request: Request) => Promise<Response> {
	return createPageHandler(options)
}

/**
 * The hashes of the inline code Meeko writes in a document. The HTML parser loads on the first use,
 * which only Meeko's own CSP needs: without `contentSecurityPolicy` it never loads (and the
 * Cloudflare build leaves it out of the Worker).
 */
async function documentHashes(html: string): Promise<{ readonly scripts: readonly string[]; readonly styles: readonly string[] }> {
	return (await import('./inline-sources')).documentHashes(html)
}

/**
 * The query of a `cache.memory` copy: with a `search` schema, its validated value, so a parameter
 * the route does not declare (`?utm_source=…`, a random cache buster) shares the copy instead of
 * filling the LRU; without one, the raw query, which the page receives as it came.
 */
function memorySearch(sidecar: PageRoute | undefined, url: URL, search: Readonly<Record<string, unknown>>): string {
	if (!sidecar?.search) return url.search
	try {
		return `?${JSON.stringify(search)}`
	} catch {
		return url.search
	}
}

/**
 * Runs server route middleware with the context of `usePage()`, inside the page scope so that
 * `redirect()` and `notFound()` stop the route as they do in `<script server>`.
 */
function runServerMiddleware(middlewares: readonly ServerRouteMiddleware[], url: URL, match: RouteMatch, request: Request, requestContext: RequestContext | undefined): Promise<Response | undefined> {
	const requireContext = (): RequestContext => {
		if (!requestContext) throw new Error('Server route middleware needs a request context; createServerApp provides it, createFrameworkHandler needs createContext')
		return requestContext
	}
	const search = pageSearchObject(url.searchParams)
	const signal = requestContext?.signal ?? request.signal
	const context: ServerRouteMiddlewareContext = {
		url,
		match,
		params: match.params,
		search,
		request,
		navigation: isNavigationRequest(request),
		signal,
		get context() {
			return requireContext()
		},
		get session() {
			return requireContext().session
		},
		get cookies() {
			return requireContext().cookies
		},
		get responseHeaders() {
			return requireContext().responseHeaders
		},
		get services() {
			return requireContext().services
		},
		get platform() {
			return requireContext().platform
		},
		get requestId() {
			return requireContext().requestId
		},
	}
	const page: PageRequest<unknown, unknown> = {
		url,
		params: match.params,
		search,
		request,
		navigation: isNavigationRequest(request),
		signal,
		// A middleware loads no page data: there is nothing for the browser to rerun.
		depends: () => {},
		get context() {
			return requireContext()
		},
	}
	return runningPage.run(page, () => runServerRouteMiddleware(middlewares, context))
}

/** The policy of a route's documents, widened by its `headers`, and the `X-Frame-Options` they set. */
interface PageSecurity {
	readonly policy: ContentSecurityPolicy | undefined
	readonly frameOptions?: 'DENY' | 'SAMEORIGIN'
}

/** The CSRF meta tag of a document whose request has a Meeko session. */
function csrfMetaOf(requestContext: RequestContext | undefined): string {
	const current = requestContext ? sessionOf(requestContext).current : undefined
	return current ? `<meta name="meeko-csrf-token" content="${escapeHtml(current.csrfToken)}">` : ''
}

export function createPageHandler(options: PageHandlerOptions): (request: Request) => Promise<Response> {
	const policy = options.contentSecurityPolicy
	// A host without a build id still invalidates the browser's copies when the process restarts.
	const buildId = options.buildId ?? `${options.clientEntry ?? ''}\u0000${crypto.randomUUID()}`
	// Only an id of the build goes to the browser: in development every restart would look like a new build.
	const payloadId = options.codeId ?? options.buildId
	const payloadBuild = payloadId === undefined ? {} : { build: payloadId }
	/**
	 * The CSP of each prerendered page, from the hashes of its index or, without them, of the part of
	 * its HTML that Meeko writes (never of the page and its teleports).
	 */
	const prerenderPolicies = new WeakMap<PrerenderedPage, Promise<string | undefined>>()
	const prerenderPolicy = (page: PrerenderedPage, security: PageSecurity): Promise<string | undefined> => {
		let header = prerenderPolicies.get(page)
		if (!header) {
			const effective = security.policy
			// Without Meeko's CSP, only the page's frame-ancestors goes out: there is no hash to add.
			if (!effective || !policy) header = Promise.resolve(effective && documentContentSecurityPolicy(effective, [], []))
			else if (page.scriptHashes && page.styleHashes) header = Promise.resolve(documentContentSecurityPolicy(effective, page.scriptHashes, page.styleHashes))
			else header = documentHashes(page.html).then((hashes) => documentContentSecurityPolicy(effective, hashes.scripts, hashes.styles))
			prerenderPolicies.set(page, header)
		}
		return header
	}
	/** `headers` of each route options object or prerendered page, validated and merged with the global policy once. */
	const pageSecurity = new WeakMap<object, PageSecurity>()
	const globalSecurity: PageSecurity = { policy }
	const pageSecurityOf = (sidecar: Pick<PageRoute, 'headers'> | undefined, routeId: string): PageSecurity => {
		if (!sidecar || sidecar.headers === undefined) return globalSecurity
		let security = pageSecurity.get(sidecar)
		if (!security) {
			const headers = resolvePageHeaders(sidecar.headers, `Route ${routeId}`)
			security = { policy: pageContentSecurityPolicy(policy, headers), ...(headers?.frameOptions ? { frameOptions: headers.frameOptions } : {}) }
			pageSecurity.set(sidecar, security)
		}
		return security
	}
	/** `cache` of each route options object, validated once. */
	const pageCaches = new WeakMap<object, ResolvedPageCache | undefined>()
	const pageCacheOf = (sidecar: PageRoute | undefined, routeId: string): ResolvedPageCache | undefined => {
		if (!sidecar || sidecar.cache === undefined) return undefined
		if (!pageCaches.has(sidecar)) pageCaches.set(sidecar, resolvePageCache(sidecar.cache, `Route ${routeId}`))
		return pageCaches.get(sidecar)
	}
	/** The `cache.memory` LRU of each route. */
	const memories = new Map<string, PageMemory>()
	const memoryOf = (routeId: string, limits: PageMemoryLimits): PageMemory => {
		let memory = memories.get(routeId)
		if (!memory) memories.set(routeId, (memory = new PageMemory(limits)))
		return memory
	}
	/** The error page of each route inside its layouts: one record per route, since `modulePreload` caches by record. */
	const routeErrorPages = new WeakMap<RouteRecord, ErrorPageRecord>()
	const routeErrorPage = (route: RouteRecord, file: string): ErrorPageRecord => {
		let record = routeErrorPages.get(route)
		if (!record) routeErrorPages.set(route, (record = { file, layouts: route.layouts, ...(route.layout ? { layout: route.layout } : {}) }))
		return record
	}
	/** `sent` receives the start of a stream document that goes out before its loader (`earlyHead`). */
	const handle = async (request: Request, sent: (document: EarlyDocument) => void): Promise<Response> => {
		const fallbackRequestId = crypto.randomUUID()
		// `<UIThemeToggle>` without JavaScript posts its form here, with `theme` in the configuration.
		const themeConfig = documentTheme(options.document)
		if (themeConfig && new URL(request.url).pathname === THEME_ENDPOINT) {
			const response = await themeEndpoint(themeConfig, request)
			response.headers.set('x-request-id', fallbackRequestId)
			return response
		}
		if (request.method !== 'GET' && request.method !== 'HEAD')
			return new Response(null, {
				status: 405,
				headers: { Allow: 'GET, HEAD', 'x-request-id': fallbackRequestId, 'cache-control': 'no-store' },
			})
		const stateStore = new StateStore()
		// Aborts timers and listeners of deferred values that will never be sent.
		const deferredWork = new AbortController()
		let errorRoute: string | undefined
		/** The route of this request, for the layouts of its error page. */
		let matched: RouteMatch | undefined
		/** Whether the render failed outside its page: a layout that failed is not rendered again around the error page. */
		let layoutFailed = false
		let requestContext: RequestContext | undefined
		/** The request state of the render that completed; a suspended pass replaces it. */
		let pageStore = stateStore
		/** The route of `useRoute()`; validation replaces the raw parameters with the page's. */
		let route: RouteSnapshot | undefined
		/** The app plugins run once per request, right before its first render, with the route known then. */
		let pluginRun: Promise<PluginState> | undefined
		let plugins: PluginState = emptyPluginState
		const startPlugins = async (): Promise<PluginState> => {
			pluginRun ??= runPlugins(options.plugins, { side: 'server', route: fixedRoute(route!, () => plugins.resolveLink), request, auth: () => (currentServerAuth() ?? anonymousServerAuth).read() })
			plugins = await pluginRun
			return plugins
		}
		/** The host observer and the observers the plugins of this request registered. */
		const observe = (failure: unknown, requestId: string): void => {
			if (isAbortOf(failure, request.signal)) return
			observeServerError(failure, requestId, options.onError)
			notifyPluginErrorHandlers(plugins.errorHandlers, failure, { side: 'server', requestId })
		}
		// The theme of this request: the cookie and, in "system" mode, the client hint.
		const visitorTheme = themeOf(options.document, request)
		/** `visitorTheme`, or the one that the matched page fixes once its route options load. */
		let theme = visitorTheme
		/**
		 * The document whose start already went out (`earlyHead`): its status and headers are final,
		 * and every later outcome ends its body instead of answering with its own response.
		 */
		let early: EarlyDocument | undefined
		/** The `<!doctype html><html …><head><meta charset>` that the early start sent. */
		let earlyOpen = ''
		/** The `<title>` tags of the host's head, which the early start held back. */
		let earlyHostTitles = ''
		let nonce: { readonly value: string | undefined } | undefined
		/** The nonce of this response's documents: the host's or, with Meeko's CSP, a fresh one. */
		const requestNonce = (): string | undefined => {
			nonce ??= { value: options.document?.nonce?.(request) ?? (policy ? createCspNonce() : undefined) }
			return nonce.value
		}
		/** The policy and framing of this request's documents: the global ones until its route options load. */
		let security = globalSecurity
		/** The CSP of a document that carries the nonce of this response. */
		const noncePolicy = (): string | undefined => {
			if (!security.policy) return undefined
			const sources = policy ? [`'nonce-${requestNonce()}'`] : []
			return documentContentSecurityPolicy(security.policy, sources, sources)
		}
		/** Whether the response in course shows its visitor, or a deferred value may still do it. */
		let personal = false
		/** `authResponsePersonal`, where a deferred value of a request with cookies may also read its own. */
		const showsVisitor = (unfinished: boolean): boolean => requestContext !== undefined && (authResponsePersonal(requestContext, unfinished) || (unfinished && hasOtherCookies(request.headers.get('cookie'), visitorTheme?.config.cookie)))
		/**
		 * `document` marks an HTML document rendered for this request, which depends on the theme, and
		 * `csp` is the policy of that body, which goes out with the page's `X-Frame-Options`.
		 */
		const finish = (response: Response, document = false, csp?: string): Response => {
			const headers = new Headers(response.headers)
			if (document && theme) addThemeHeaders(headers, theme)
			if (csp !== undefined && response.status !== 304) {
				headers.set('content-security-policy', csp)
				if (security.frameOptions) headers.set('x-frame-options', security.frameOptions)
			}
			headers.set('x-request-id', requestContext?.requestId ?? fallbackRequestId)
			if (requestContext) {
				// The cookies and headers the request wrote join those of the response, which keeps its own.
				applyResponseState(headers, response.status, requestContext)
				const session = sessionOf(requestContext)
				headers.set('x-meeko-csrf-token', session.current?.csrfToken ?? '')
				if (session.cookieHeader) headers.append('set-cookie', session.cookieHeader)
				// Whoever wrote the policy (a middleware, the loader), the page of a user is for that user alone.
				if (personal || session.current || session.cookieHeader || showsVisitor(false)) keepFromSharedCaches(headers)
			}
			if (response.status >= 400 && !headers.has('cache-control')) headers.set('cache-control', 'no-store')
			return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
		}
		/** The props of an error page. The `404.html` of a static build answers any request, so it names none. */
		const errorPageProps = (failure: ErrorPageFailure): Record<string, unknown> => ({ ...failure, ...(options.notFoundOnly ? {} : { requestId: requestContext?.requestId ?? fallbackRequestId }) })
		/**
		 * An error page inside its layouts, hydrated like a page: app/error.meeko in the root layouts for a
		 * URL without a route or a page that is not found, or the error page of the route `routeId` in
		 * those of the route. The payload has the state of `initial` and what this render reads.
		 */
		const renderErrorPage = async (record: ErrorPageRecord, failure: ErrorPageFailure, initial: StateStore, routeId?: string): Promise<Response> => {
			const page = await options.loadPage(record.file)
			const props = errorPageProps(failure)
			const plugins = await startPlugins()
			const { tree, layoutProps } = await renderWithLayoutProps(
				record.layout?.name,
				{},
				initial,
				async (named, store, seed) => {
					const treeStyles: string[] = page.css ? [page.css] : []
					const { module, input } = await wrapInLayouts(options.loadPage, page, props, record.layouts, treeStyles, named)
					return { ...(await renderPageTree(module, input, store, route!, plugins, request.signal, theme, options.document?.config, seed)), treeStyles }
				},
				record.layout?.file,
				record.file,
			)
			const { rendered, store, data: readData, head: collected, teleports } = tree
			const styles = [...tree.treeStyles, ...tree.styles]
			store.seal()
			const payload = serializeJson({
				v: PAYLOAD_VERSION,
				...payloadBuild,
				error: true,
				...(routeId === undefined ? {} : { route: routeId }),
				render: 'ssr',
				url: route!.url,
				props,
				state: rendered.state,
				sharedState: store.snapshot(),
				head: {},
				...payloadData(readData),
				...(record.layout ? { layoutProps } : {}),
				...(tree.lazy.length ? { lazy: tree.lazy } : {}),
				...(theme?.pinned === undefined ? {} : { theme: theme.pinned }),
			})
			const headRequest = request.method === 'HEAD'
			if (wantsPayload(request)) {
				return finish(
					new Response(headRequest ? null : payload, {
						status: failure.status,
						headers: { 'content-type': 'application/meeko+json; charset=utf-8', 'cache-control': 'no-store' },
					}),
				)
			}
			const host = documentParts(options.document, request, requestNonce(), options.modulePreload?.(record, tree.lazy))
			const styleTags = documentStyleTags(styles, host.nonceAttribute, options.routeStylesheets?.(record, tree.lazy))
			const script = options.clientEntry ? `<script type="module"${host.nonceAttribute} src="${escapeHtml(options.clientEntry)}"></script>` : ''
			const csrfMeta = csrfMetaOf(requestContext)
			// Titled like the error document of a matched route; hydration resolves the same title, so
			// it still finds the host <title> after the managed head.
			const head = headDocument(options.document, host.nonce, collected, {}, undefined, theme, errorTitleEntry(ERROR_PAGE_TITLE, record.layouts.length))
			const placed = documentBody(rendered.html, teleports, options.production ?? true)
			const rest = `${styleTags}</head>${head.bodyOpen}<div id="app">${placed.app}</div>${placed.body}<script id="meeko-payload" type="application/json">${payload}</script>${script}${host.routePreload}${host.bodyEnd}</body></html>`
			// The start of an early document already carries `<html>` and the host's head: the error page
			// completes it, with status 200.
			if (early) return early.end(`${head.fallback}${NOINDEX_META}${csrfMeta}${head.head}${earlyHostTitles}${rest}`)
			const document = `${head.prefix}${csrfMeta}${head.head}${host.head}${rest}`
			return finish(
				new Response(headRequest ? null : document, {
					status: failure.status,
					headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
				}),
				true,
				noncePolicy(),
			)
		}
		try {
			const url = new URL(request.url)
			const match = options.notFoundOnly ? undefined : options.clientShell ? clientShellMatch(options.routes, url.pathname) : matchRoute(options.routes, url.pathname)
			matched = match
			route = routeSnapshot(url, match?.route.id ?? null, match ? match.params : {}, pageSearchObject(url.searchParams), false)
			const errorPage = options.errorPage
			if (!match && !(errorPage && wantsPage(request, url.pathname)))
				return finish(
					new Response('Not Found', {
						status: 404,
						headers: { 'cache-control': 'no-store' },
					}),
				)
			// The nearest +error.meeko wins; app/error.meeko backs every other failure.
			errorRoute = match?.route.error ?? errorPage?.file
			requestContext = await options.createContext?.(request)
			if (requestContext && requestContext.request !== request) throw new TypeError('Request context belongs to another request')
			if (!match) {
				// A URL without a route: app/error.meeko inside the root layouts, hydrated like a page.
				const renderNotFound = (): Promise<Response> => renderErrorPage(errorPage!, notFoundFailure, stateStore)
				return requestContext ? await withRequestContext(requestContext, options.serverFetch, renderNotFound) : await renderNotFound()
			}
			const render = async (): Promise<Response> => {
				// A client shell serves any URL of its route: the browser runs the route middleware.
				const middlewareResponse =
					!options.clientShell && hasRouteMiddleware(match.route, options)
						? await runRouteMiddleware(await routeMiddlewareChain(match.route, options), {
								url,
								match,
								signal: request.signal,
								phase: 'server',
								request,
							})
						: undefined
				if (middlewareResponse) return finish(middlewareResponse)
				// Server route middleware runs next, on the server only, with the request context of the page.
				const serverMiddleware = options.clientShell ? [] : await serverRouteMiddlewareChain(match.route, options)
				if (serverMiddleware.length) {
					const serverResponse = await runServerMiddleware(serverMiddleware, url, match, request, requestContext)
					if (serverResponse) return finish(serverResponse)
				}
				// A host nonce changes in every response, so the stored HTML cannot carry it; Meeko's own CSP
				// allows the stored HTML by the hashes of its scripts and styles instead.
				// The result of a form submission renders for this request alone, also on a prerendered page.
				const formFlash = hasFormFlash(request)
				if (options.prerendered && match.route.render === 'prerender' && url.search === '' && (policy || !options.document?.nonce) && !formFlash) {
					const page = await options.prerendered.get(url.pathname)
					if (page && !wantsPayload(request)) {
						// The build index carries the route's headers: its options module is never imported here.
						security = pageSecurityOf(page, match.route.id)
						return finish(prerenderedResponse(page, request, requestContext), false, await prerenderPolicy(page, security))
					}
					if (page?.payload !== undefined)
						return finish(
							new Response(request.method === 'HEAD' ? null : page.payload, {
								status: 200,
								headers: { 'content-type': 'application/meeko+json; charset=utf-8', 'cache-control': 'no-store' },
							}),
						)
				}
				const sidecar = match.route.sidecar && options.loadRoute ? ((await options.loadRoute(match.route.sidecar)) as PageRoute) : undefined
				security = pageSecurityOf(sidecar, match.route.id)
				const pinned = pinnedTheme(visitorTheme?.config, sidecar?.theme, `Route ${match.route.id}`)
				if (visitorTheme && pinned !== undefined) theme = pinServerTheme(visitorTheme, pinned)
				const renderMode = routeRender(match.route, sidecar)
				const clientPage = renderMode === 'client'
				// Like render, the layout comes from the manifest that the build read from the file.
				if (sidecar?.layout !== undefined && sidecar.layout !== (match.route.layout?.name ?? false)) {
					throw new Error(`Route ${match.route.id} declares layout ${JSON.stringify(sidecar.layout)} but its manifest says ${JSON.stringify(match.route.layout?.name ?? false)}; rebuild the application`)
				}
				// So does its middleware: a name the manifest lacks was skipped, so the route must not go on.
				const unlisted = staleMiddleware(match.route, sidecar)
				if (unlisted.length) {
					throw new Error(`Route ${match.route.id} declares middleware ${JSON.stringify(unlisted)} that its manifest does not list, so it did not run; rebuild the application`)
				}
				if (options.clientShell && !clientPage) throw new Error(`Route ${match.route.id} does not use render: "client" and has no client shell`)
				// A shell has no parameters nor search of its own: the browser validates those of its URL.
				const validated = options.clientShell ? { params: {}, search: {} } : await validatePageInputs(sidecar, match.params, pageSearchObject(url.searchParams))
				route = routeSnapshot(url, match.route.id, validated.params, validated.search, false)
				// Client disconnect, session revocation, a cancelled stream or a HEAD
				// response: the loader and its deferred work stop being awaited.
				const driverSignal = AbortSignal.any([requestContext?.signal ?? request.signal, deferredWork.signal])
				// Page cache: production only (development serves what it just compiled), never a session's
				// response (its HTML carries the CSRF token), and never with a host nonce that Meeko's CSP does
				// not replace by hashes. Every middleware above already ran: a guard is never skipped.
				const cache = clientPage ? undefined : pageCacheOf(sidecar, match.route.id)
				const session = requestContext ? sessionOf(requestContext) : undefined
				const responseState = requestContext ? responseStateOf(requestContext) : undefined
				const sessionRequest = Boolean(session?.current || session?.cookieHeader || (options.sessionCookieName && cookieNamed(request.headers.get('cookie'), options.sessionCookieName)))
				// A form result is one response's: no 304, no stored copy read or written (Vary: Cookie covers shared caches).
				// A request with Authorization may be answered for its credentials: it is never cached either.
				const caching = cache !== undefined && (options.production ?? true) && !sessionRequest && !formFlash && !request.headers.has('authorization') && !responseState?.restrictsCaching && (policy !== undefined || !options.document?.nonce)
				const payloadRequest = wantsPayload(request)
				/** One URL, theme and kind of response: what `cache.memory` keeps one copy of. */
				const variant = themeVariant(theme)
				let etag: string | undefined
				if (caching && cache.etag) {
					const version = await cache.etag({
						url,
						request,
						params: validated.params,
						search: validated.search,
						signal: driverSignal,
						...(requestContext ? { context: requestContext } : {}),
					})
					if (version !== undefined && version !== null) {
						if (typeof version !== 'string' && typeof version !== 'number') throw new TypeError(`Route ${match.route.id}: cache.etag must return a string, a number or undefined`)
						// The deferred values of a stream may read a cookie: who has one never revalidates the copy of who had none.
						const visitor = renderMode === 'stream' && hasOtherCookies(request.headers.get('cookie'), visitorTheme?.config.cookie) ? 'cookies' : ''
						etag = await weakEtag([String(version), buildId, variant, payloadRequest ? 'payload' : 'document', renderMode, visitor, String(PAYLOAD_VERSION)])
					}
				}
				const cacheHeaders: Record<string, string> = caching ? { 'cache-control': pageCacheControl(cache), vary: 'Accept, Cookie', ...(etag ? { etag } : {}) } : {}
				if (etag && etagMatches(request.headers.get('if-none-match'), etag)) {
					// The loader and the render never run; the browser keeps its copy, policy included.
					return finish(new Response(null, { status: 304, headers: cacheHeaders }), true)
				}
				const memory = caching && etag && cache.memory && renderMode !== 'stream' ? memoryOf(match.route.id, cache.memory) : undefined
				const slot = `${payloadRequest ? 'payload' : 'document'}\n${url.origin}${url.pathname}${memorySearch(sidecar, url, validated.search)}\n${variant}`
				const stored = memory && etag ? (memory.get(slot, etag) ?? (await sharedPage(memory, match.route.id, slot, etag))) : undefined
				if (stored) {
					responseState?.repeatHeaders(stored.writes)
					const headers = new Headers(stored.headers as [string, string][])
					return finish(new Response(request.method === 'HEAD' ? null : stored.body.slice(), { status: 200, headers }), true)
				}
				/** What the loader, the plugins and the calls of this render write in the headers from here on. */
				const writes = memory ? (responseState?.recordHeaders() ?? []) : []
				/** Whether a deferred value that settled before the render failed in a way the next request may not. */
				let deferredFailed = false
				/**
				 * The headers of the rendered response, and its copy in `cache.memory`. A response that sets
				 * a cookie (a loader that creates a session) is not cached after all.
				 */
				const cacheResult = (body: string, headers: Record<string, string>, failures: ResourceFailures, unfinished = false): Record<string, string> => {
					// A render that read the user of its request (useAuth(), getAuth(), a guarded route) shows that user: a
					// signed-in one, or one that an `authorize` or the application's own authentication decides, is never
					// shared by a cache.
					personal = showsVisitor(unfinished)
					if (cache && !sessionRequest && personal) {
						if (!(options.production ?? true)) warnCache(`[meeko] Route ${match.route.id} declares cache, but this response reads useAuth() or getAuth(), or calls a route with auth or authorize, for its own visitor (a signed-in user, an authorize, or isAuthenticated / sessions: false), so it is sent with no-store and never cached.`)
						return headers
					}
					if (cache && !sessionRequest && (session?.current || session?.cookieHeader || responseState?.wroteCookies)) {
						// Development has no page cache, but tells that production will not cache this page either.
						if (!(options.production ?? true)) warnCache(`[meeko] Route ${match.route.id} declares cache, but this response sets a cookie or starts a session, so it is sent with no-store and never cached.`)
						return headers
					}
					if (cache && !sessionRequest && responseState?.restrictsCaching) {
						if (!(options.production ?? true)) warnCache(`[meeko] Route ${match.route.id} declares cache, but this request wrote a cache-control with private, no-store or no-cache in responseHeaders, so the page is never cached.`)
						return headers
					}
					if (!caching || deferredFailed || Object.values(failures).some(isPassingFailure)) return headers
					const cached = { ...headers, ...cacheHeaders }
					if (memory && etag && cache.memory) {
						const bytes = new TextEncoder().encode(body)
						const page = { etag, bytes: bytes.byteLength, headers: Object.entries(cached), writes: [...writes] }
						memory.set(slot, { ...page, body: bytes })
						sharedPages()?.set(match.route.id, cache.memory, slot, { ...page, body })
					}
					return cached
				}
				// `earlyHead`: a stream document sends its start before the loader. Only a GET document whose
				// headers do not depend on its HTML: a cached response needs the hashes of its whole document.
				if (renderMode === 'stream' && sidecar?.earlyHead === true && !payloadRequest && request.method === 'GET' && !caching) {
					// The plugins run first, so what they write still reaches the headers.
					await startPlugins()
					// Status, headers and cookies are final from here on, as after the loader of a stream.
					if (requestContext) {
						await sessionOf(requestContext)[lockSessionCookie]?.()
						await sessionOf(requestContext).verify()
						responseState?.lock('the response of this "stream" page with earlyHead started before its loader; set cookies and headers in a middleware')
					}
					const host = documentParts(options.document, request, requestNonce(), options.modulePreload?.(match.route))
					// The stylesheets of the route apply after the `<style>` tags of the render: here they only download.
					const stylesheets = stylesheetPreloads(options.routeStylesheets?.(match.route) ?? [])
					// `<html>` from the document configuration and the theme, which the page cannot know yet.
					const start = headDocument(options.document, host.nonce, undefined, {}, url.pathname, theme)
					// The entry downloads with the stylesheets; its `<script>` still runs after the payload.
					const entry = options.clientEntry && !(options.modulePreload?.(match.route).entry ?? []).includes(options.clientEntry) ? `<link rel="modulepreload"${host.nonceAttribute} href="${escapeHtml(options.clientEntry)}">` : ''
					// A `<title>` of the host waits for the managed head, as without the option: the first title
					// of the document is the one that counts, and it must be the page's.
					const hostHead = splitHostTitles(host.head)
					earlyHostTitles = hostHead.titles
					personal = showsVisitor(true)
					const body = earlyBody(`${start.open}${hostHead.rest}${stylesheets}${entry}${host.routePreload}`, (reason) => deferredWork.abort(reason))
					const response = finish(new Response(body.body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', ...streamHeaders } }), true, noncePolicy())
					early = {
						response,
						end: (rest) => {
							body.end(rest)
							return response
						},
						fail: body.fail,
						get cancelled() {
							return body.cancelled
						},
					}
					earlyOpen = start.open
					sent(early)
				}
				// The data keys the loader declares travel in the payload: the browser reruns it when one is invalidated.
				const dependencies = new Set<string>()
				const context: PageRequestContext = {
					request,
					params: validated.params,
					search: validated.search,
					searchParams: url.searchParams,
					signal: driverSignal,
					state: stateStore,
					depends: (...keys) => {
						for (const key of keys) dependencies.add(checkDataKey(key, 'depends'))
					},
					...(requestContext ? { context: requestContext } : {}),
				}
				// A client page's loader and head run in the browser; the server only guards and validates.
				const data = !clientPage && sidecar?.load ? await sidecar.load(context) : undefined
				if (data instanceof Response) {
					// After an early start, the error handling below turns it into a refresh or an error page.
					if (early) throw data
					return finish(data)
				}
				const streaming = renderMode === 'stream'
				const requestId = requestContext?.requestId ?? fallbackRequestId
				// Deferred values replace themselves with null in the payload and travel by path.
				const extracted = data === undefined ? { value: undefined, found: [] } : extractDeferred(data, ['data'])
				const outcomes = extracted.found.map(({ deferred }) => settleOnServer(deferred, driverSignal))
				const observeOutcome = (outcome: ServerOutcome): void => {
					if (outcome.status !== 'rejected' || outcome.error.status < 500) return
					// A client that left, or a HEAD request, is not a server failure.
					if (request.signal.aborted || deferredWork.signal.aborted) return
					observe(outcome.failure, requestId)
				}
				let deferredEntries: Record<string, unknown>[]
				if (streaming) {
					deferredEntries = extracted.found.map(({ path }, id) => ({ id, path, status: 'pending' }))
				} else {
					// ssr and prerender keep the full HTML: every deferred value settles before rendering.
					const settled = await Promise.all(outcomes)
					if (renderMode === 'prerender') {
						// Stored HTML would keep a transient failure until the next build.
						const failed = settled.findIndex((outcome) => outcome.status === 'rejected')
						const outcome = settled[failed]
						if (outcome?.status === 'rejected') {
							throw new Error(`Prerendered route ${match.route.id} cannot store the rejected deferred value at ${extracted.found[failed]!.path.join('.')} (${outcome.error.code} ${outcome.error.status})`, { cause: outcome.failure })
						}
					}
					deferredEntries = settled.map((outcome, id) => {
						extracted.found[id]!.deferred[deferredSettle](outcome)
						observeOutcome(outcome)
						if (outcome.status === 'rejected' && isPassingFailure(outcome.error)) deferredFailed = true
						return { id, path: extracted.found[id]!.path, ...publicOutcome(outcome) }
					})
				}
				const props: Record<string, unknown> = {
					params: validated.params,
					search: validated.search,
					...(data === undefined ? {} : { data }),
				}
				const payloadProps: Record<string, unknown> = {
					params: validated.params,
					search: validated.search,
					...(data === undefined ? {} : { data: extracted.value }),
				}
				let page: PageModule = emptyOutlet
				if (!clientPage) page = await options.loadPage(match.route.file)
				const namedLayout = match.route.layout
				// The layout props of the +group.ts files, then the page's. A client page's function runs in
				// the browser after its loader; its object already reaches the server HTML.
				const declaredLayoutProps = namedLayout
					? {
							...namedLayout.props,
							...(clientPage ? (typeof sidecar?.layoutProps === 'function' ? {} : resolveLayoutProps(sidecar?.layoutProps, undefined)) : resolveLayoutProps(sidecar?.layoutProps, { ...context, data })),
						}
					: {}
				const plugins = await startPlugins()
				let pageFailure: { readonly error: unknown } | undefined
				const pageFailed = (error: unknown): void => {
					pageFailure = { error }
				}
				// Top-level data awaits load before the HTML, also before the first byte of a stream.
				const { tree, layoutProps } = await renderWithLayoutProps(
					namedLayout?.name,
					declaredLayoutProps,
					stateStore,
					async (named, initial, seed) => {
						const treeStyles: string[] = page.css ? [page.css] : []
						const { module, input } = await wrapInLayouts(options.loadPage, page, clientPage ? {} : props, match.route.layouts, treeStyles, named, pageFailed)
						return { ...(await renderPageTree(module, input, initial, route!, plugins, driverSignal, theme, options.document?.config, seed)), treeStyles }
					},
					namedLayout?.file,
					match.route.id,
				).catch((error: unknown) => {
					layoutFailed = match.route.layouts.length > 0 && pageFailure?.error !== error
					throw error
				})
				const { rendered, store, data: readData, head: collected, teleports } = tree
				// A document places its teleports before the first byte, also in a stream; a navigation payload renders them in the browser.
				const placed = wantsPayload(request) ? { app: rendered.html, body: '' } : documentBody(rendered.html, teleports, options.production ?? true)
				// Child components link their CSS in the document too, not only once the client bundle loads.
				const styles = [...tree.treeStyles, ...tree.styles]
				pageStore = store
				// head reads the state the render produced; anything it adds cannot change that render.
				const head: PageHead = payloadHead(clientPage ? {} : (sidecar?.head?.({ ...context, state: store, data }) ?? {}))
				// The payload below is the only copy of this state the browser receives. `url` is the URL this
				// render is for: a static host may serve the prerendered page under another one.
				store.seal()
				const payloadValue = {
					v: PAYLOAD_VERSION,
					...payloadBuild,
					route: match.route.id,
					render: renderMode,
					...(options.clientShell ? { shell: true } : {}),
					url: route.url,
					props: payloadProps,
					state: rendered.state,
					sharedState: store.snapshot(),
					head,
					...(deferredEntries.length ? { deferred: deferredEntries } : {}),
					...payloadData(readData),
					...(namedLayout ? { layoutProps } : {}),
					...(tree.lazy.length ? { lazy: tree.lazy } : {}),
					...(theme?.pinned === undefined ? {} : { theme: theme.pinned }),
					...(dependencies.size ? { keys: [...dependencies] } : {}),
				}
				// Always serialized: it also checks that the data can travel, whatever the document leaves out.
				const payload = serializeJson(payloadValue)
				// A navigation has no HTML of its own, so only a document can leave out what its HTML shows; a
				// navigation declares instead which of its values are marked.
				const adjusted = wantsPayload(request) ? await withMarkedHtml(payloadValue) : await withoutDocumentHtml(payloadValue, tree.renderedHtml)
				const sentPayload = adjusted ? serializeJson(adjusted) : payload
				// Status, headers and cookies are final from here on: session changes still
				// in flight finish first and later ones fail with SESSION_LOCKED. A session
				// revoked while the loader ran must not receive a 200 stream.
				if (streaming && requestContext) {
					await sessionOf(requestContext)[lockSessionCookie]?.()
					await sessionOf(requestContext).verify()
					// So are the cookies and headers of context.cookies and context.responseHeaders.
					responseState?.lock('the response of this render: "stream" page already started; set cookies and headers in the middleware, the loader or <script server> before any deferred work')
				}
				// A cacheable document is the same for every visitor and every revalidation, so it carries no
				// nonce: Meeko's CSP allows its inline scripts and styles by their hashes.
				const preload = options.modulePreload?.(match.route, tree.lazy)
				const host = documentParts(options.document, request, caching ? undefined : requestNonce(), preload)
				const documentPolicy = async (html: string): Promise<string | undefined> => {
					// Without Meeko's CSP, the page's frame-ancestors alone needs no nonce nor hash.
					if (!caching || !policy) return noncePolicy()
					const hashes = await documentHashes(html)
					return documentContentSecurityPolicy(security.policy!, hashes.scripts, hashes.styles)
				}
				const nonceAttribute = host.nonceAttribute
				const documentHead = (): HeadDocument => headDocument(options.document, host.nonce, collected, routeHeadInput(head), url.pathname, theme)
				const styleTags = documentStyleTags(styles, nonceAttribute, options.routeStylesheets?.(match.route, tree.lazy))
				const headRequest = request.method === 'HEAD'
				if (streaming) {
					const sentCookie = requestContext ? sessionOf(requestContext).cookieHeader : undefined
					let cookieChange = false
					const line = async (id: number): Promise<string> => {
						let outcome = await outcomes[id]!
						// Defense in depth for a session object without the lock: the first
						// value that settles after the change fails, the others still arrive.
						if (!cookieChange && requestContext && sessionOf(requestContext).cookieHeader !== sentCookie) {
							cookieChange = true
							outcome = rejectedOutcome(new ApiError('SESSION_LOCKED', 500, 'The session cookie changed after the response headers were sent; change the session in the loader, before any deferred work'))
						}
						observeOutcome(outcome)
						return serializeJson({ deferred: id, ...wireOutcome(outcome) })
					}
					const body = (first: string, piece: (text: string, id: number) => string, last: string): ReadableStream<Uint8Array> | null => {
						if (headRequest) {
							deferredWork.abort(new DOMException('A HEAD response has no body', 'AbortError'))
							return null
						}
						return streamBody(
							first,
							outcomes.map((_, id) => line(id).then((text) => piece(text, id))),
							last,
							(reason, failed) => {
								if (failed) observe(reason, requestId)
								deferredWork.abort(reason)
							},
						)
					}
					// A stream keeps only the ETag: its body goes out while the deferred values settle, so it
					// is never stored, and a proxy must still pass it through as written.
					const streamCache = (headers: Record<string, string>): Record<string, string> => {
						const cached = cacheResult('', headers, readData.failures, deferredEntries.length > 0)
						return cached === headers ? headers : { ...cached, 'cache-control': `${cached['cache-control']}, no-transform` }
					}
					if (wantsPayload(request)) {
						return finish(
							new Response(
								body(`${sentPayload}\n`, (text) => `${text}\n`, ''),
								{
									status: 200,
									headers: streamCache({ 'content-type': 'application/meeko+ndjson; charset=utf-8', ...streamHeaders }),
								},
							),
							caching,
						)
					}
					const script = options.clientEntry ? `<script type="module" async${nonceAttribute} src="${escapeHtml(options.clientEntry)}"></script>` : ''
					const csrfMeta = csrfMetaOf(requestContext)
					const parts = documentHead()
					const closing = `${host.bodyEnd}</body></html>`
					const piece = (text: string, id: number): string => `<script type="application/json" data-meeko-deferred="${id}">${text}</script>`
					if (early) {
						// The start went out with `<html>`, the host's head and the module preloads; the rest of
						// the `<head>` follows it, the default tags and the managed head of this render included,
						// so each tag appears once. Every inline tag carries the nonce of the policy already sent.
						if (parts.open !== earlyOpen && !(options.production ?? true)) {
							const message = `[meeko] Route ${match.route.id} uses earlyHead, but its head sets attributes of <html> that differ from those of document in meeko.config.ts; the server sent <html> before the loader, so they only apply when the page hydrates. Declare them in document (lang, head.htmlAttrs) instead.`
							if (!earlyWarnings.has(message)) {
								earlyWarnings.add(message)
								console.warn(message)
							}
						}
						// The start announced the modules of the route; the components that the render chose go now.
						const announced = options.modulePreload?.(match.route).route ?? []
						const chosen = (preload?.route ?? []).filter((href) => !announced.includes(href))
						const rest = `${parts.fallback}${csrfMeta}${parts.head}${earlyHostTitles}${styleTags}</head>${parts.bodyOpen}<div id="app">${placed.app}</div>${placed.body}<script id="meeko-payload" type="application/json">${sentPayload}</script>${script}${routePreloadScript(chosen, nonceAttribute, preload?.inlineScripts)}`
						return early.end(body(rest, piece, closing)!)
					}
					const shellStart = `${parts.prefix}${csrfMeta}${parts.head}${host.head}${styleTags}</head>${parts.bodyOpen}<div id="app">`
					const shellEnd = `<script id="meeko-payload" type="application/json">${sentPayload}</script>${script}${host.routePreload}`
					const opening = `${shellStart}${placed.app}</div>${placed.body}${shellEnd}`
					// The deferred chunks are JSON data blocks, which script-src does not check. The page and its
					// teleports may carry user content: only what Meeko writes around them is hashed.
					const csp = await documentPolicy(`${shellStart}</div>${shellEnd}${closing}`)
					return finish(
						new Response(body(opening, piece, closing), {
							status: 200,
							headers: streamCache({ 'content-type': 'text/html; charset=utf-8', ...streamHeaders }),
						}),
						true,
						csp,
					)
				}
				if (wantsPayload(request)) {
					return finish(
						new Response(headRequest ? null : sentPayload, {
							status: 200,
							headers: cacheResult(sentPayload, { 'content-type': 'application/meeko+json; charset=utf-8', 'cache-control': 'no-store' }, readData.failures),
						}),
						caching,
					)
				}
				const script = options.clientEntry ? `<script type="module"${nonceAttribute} src="${escapeHtml(options.clientEntry)}"></script>` : ''
				const csrfMeta = csrfMetaOf(requestContext)
				const parts = documentHead()
				const shellStart = `${parts.prefix}${csrfMeta}${parts.head}${host.head}${styleTags}</head>${parts.bodyOpen}<div id="app">`
				const shellEnd = `<script id="meeko-payload" type="application/json">${sentPayload}</script>${script}${host.routePreload}${host.bodyEnd}</body></html>`
				const document = `${shellStart}${placed.app}</div>${placed.body}${shellEnd}`
				// The page and its teleports may carry user content: only what Meeko writes around them is hashed.
				const csp = await documentPolicy(`${shellStart}</div>${shellEnd}`)
				const headers: Record<string, string> = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
				// The stored copy keeps its policy: the hashes are those of its own HTML.
				if (csp !== undefined && caching) {
					headers['content-security-policy'] = csp
					if (security.frameOptions) headers['x-frame-options'] = security.frameOptions
				}
				return finish(
					new Response(headRequest ? null : document, {
						status: 200,
						headers: cacheResult(document, headers, readData.failures),
					}),
					true,
					csp,
				)
			}
			return requestContext ? await withRequestContext(requestContext, options.serverFetch, render) : await render()
		} catch (caught) {
			deferredWork.abort(caught)
			// The error page is not the page that fixed its theme, unless its `<html>` already went out.
			if (!early) theme = visitorTheme
			// A client that left an early document, and the loader it aborted, are not a server failure.
			if (early && (early.cancelled || request.signal.aborted)) {
				early.fail(caught)
				return early.response
			}
			let error = caught
			if (error instanceof Response) {
				if (!early) return finish(error)
				// The status went out as 200: a redirect becomes a refresh in the `<head>` that is still open,
				// and any other response the error page of its status.
				if (redirectStatuses.has(error.status) && error.headers.get('location')) {
					try {
						return early.end(earlyRedirect(error))
					} catch (rejected) {
						// A redirect that a refresh cannot carry is a failure of the loader, with its error page.
						error = rejected
					}
				} else error = earlyResponseError(error)
			}
			const known = pageError(error)
			const requestId = requestContext?.requestId ?? fallbackRequestId
			const report = (failure: unknown): void => {
				observe(failure, requestId)
			}
			if (known.status >= 500) report(error)
			if (wantsPayload(request)) {
				return finish(errorResponse(known, requestId))
			}
			const errorFile = errorRoute
			if (errorFile) {
				// A middleware refuses before the route options load: its error page keeps their framing and policy.
				if (security === globalSecurity && matched?.route.sidecar && options.loadRoute) {
					try {
						security = pageSecurityOf((await options.loadRoute(matched.route.sidecar)) as PageRoute, matched.route.id)
					} catch {
						// Options that do not load are the failure this page shows, or are reported when the page runs.
					}
				}
				const failure: ErrorPageFailure = { status: known.status, message: known.status >= 500 ? 'Internal Server Error' : known.code }
				/** The error page alone: no layouts, payload nor client entry, so it depends on nothing that may have failed. */
				const renderBare = async (): Promise<Response> => {
					const errorPage = await options.loadPage(errorFile)
					const treeStyles: string[] = errorPage.css ? [errorPage.css] : []
					const { module, input } = await wrapInLayouts(options.loadPage, errorPage, errorPageProps(failure), [], treeStyles)
					// A failure after the render sealed the page state still renders its error page.
					const {
						rendered: errorRendered,
						head: collected,
						teleports,
						styles: errorStyles,
						lazy: errorLazy,
					} = await renderPageTree(
						module,
						input,
						pageStore.sealed ? new StateStore() : pageStore,
						route!,
						// Plugins that failed (perhaps the failure shown here) leave the error page without their values.
						await startPlugins().catch(() => emptyPluginState),
						request.signal,
						theme,
						options.document?.config,
					)
					// Not hydrated: only the entry's imports, as in every document, and no route preload script.
					const host = documentParts(options.document, request, requestNonce(), options.modulePreload?.())
					const head = headDocument(options.document, host.nonce, collected, {}, undefined, theme, errorTitleEntry(ERROR_PAGE_TITLE, 0))
					// The error page is not hydrated, so a missing target only keeps its teleport in place.
					const placed = documentBody(errorRendered.html, teleports, true)
					// Nor does its CSS arrive later: the document inlines it, as for a page.
					const styleTags = documentStyleTags([...treeStyles, ...errorStyles], host.nonceAttribute, options.routeStylesheets?.({ file: errorFile, layouts: [] }, errorLazy))
					const rest = `${styleTags}</head>${head.bodyOpen}<div id="app">${placed.app}</div>${placed.body}${host.bodyEnd}</body></html>`
					// An early document completes its `<head>` with the error page, with status 200.
					if (early) return early.end(`${head.fallback}${NOINDEX_META}${head.head}${earlyHostTitles}${rest}`)
					const document = `${head.prefix}${head.head}${host.head}${rest}`
					return finish(
						new Response(request.method === 'HEAD' ? null : document, {
							status: known.status,
							headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
						}),
						true,
						noncePolicy(),
					)
				}
				// The layouts would show a user that is no longer signed in, or nobody when the session could not be read.
				const unknownUser = known.code === 'SESSION_REVOKED' || (requestContext ? requestContext.signal.aborted : options.createContext !== undefined)
				// An error page keeps the frame of the site and hydrates, as in a client navigation: a page that
				// is not found with app/error.meeko is the document of a URL without a route, and any other
				// failure shows the nearest error page inside the route's layouts. If that fails, or a layout is
				// what failed, the error page goes alone.
				const attempts: Array<() => Promise<Response>> = []
				const url = new URL(request.url)
				const search = pageSearchObject(url.searchParams)
				if (known.status === 404 && errorFile === options.errorPage?.file) {
					attempts.push(() => {
						route = routeSnapshot(url, null, {}, search, false)
						return renderErrorPage(options.errorPage!, failure, new StateStore())
					})
				} else if (matched && !layoutFailed && !unknownUser) {
					const { route: record, params } = matched
					attempts.push(() => {
						// Only what the URL says, and an empty state: neither the values that the page's schemas
						// computed nor what its loader wrote may reach a visitor who was refused the page.
						route = routeSnapshot(url, record.id, params, search, false)
						return renderErrorPage(routeErrorPage(record, errorFile), failure, new StateStore(), record.id)
					})
				}
				attempts.push(renderBare)
				let previous: string | null | undefined = null
				for (const attempt of attempts) {
					try {
						return requestContext ? await withRequestContext(requestContext, options.serverFetch, attempt) : await attempt()
					} catch (attemptError) {
						// One report per failure: not again the one this error page shows (a plugin's, or the user's
						// data) nor the one of an error page that fails with its layouts and alone.
						const message = (attemptError as Error | undefined)?.message
						// A layout that also refuses the visitor, as the page did, is not a failure.
						const refusal = attempt !== renderBare && pageError(attemptError).status < 500
						if (attemptError !== error && message !== previous && !refusal) report(attemptError)
						if (!refusal) previous = message
						// The error route failed; keep private errors out of the response.
					}
				}
			}
			const text = known.status >= 500 ? 'Internal Server Error' : known.code
			if (early) return early.end(`${NOINDEX_META}</head><body>${escapeHtml(text)}</body></html>`)
			return finish(
				new Response(request.method === 'HEAD' ? null : text, {
					status: known.status,
					headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
				}),
			)
		}
	}
	/**
	 * Answers with the response of `handle` or, when a stream document sends its start before its
	 * loader, with that response as soon as it goes out; `handle` then ends its body.
	 */
	const respond = (request: Request): Promise<Response> => {
		let early: EarlyDocument | undefined
		let started!: (response: Response) => void
		const flushed = new Promise<Response>((resolve) => {
			started = resolve
		})
		const settled = handle(request, (document) => {
			early = document
			started(document.response)
		}).then(
			(response) => {
				// Every outcome after the start ends that document; any other would be lost.
				if (early && response !== early.response) early.fail(new Error('A page with earlyHead answered with another response after its document started'))
				return response
			},
			(error: unknown) => {
				if (!early) throw error
				early.fail(error)
				return early.response
			},
		)
		return Promise.race([settled, flushed])
	}
	// href(id) in pages, layouts, loaders and head resolves against this handler's manifest.
	return (request) => withRequestStore({ routes: options.routes, htmlMarks: new Set() }, () => respond(request))
}
