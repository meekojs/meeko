import type { DocumentConfig } from '../../shared/head'
import type { ResourceFailures } from '../composables/resources/engine'
import type { PageHead, PageSchema } from '../definitions/define-page'
import type { PluginRegistration, PluginState } from '../definitions/define-plugin'
import type { RouteMiddleware } from '../middleware/runtime'
import type { DeferredLine } from './client-deferred'
import type { HydrationPayload } from './client-payload'
import type { ComponentErrorHandler } from './component-errors'
import type { DeferredInternals } from './deferred'
import type { NavigationTrace } from './devtools-activity'
import type { DocumentLoad } from './document-load'
import type { BrowserLayoutWriter, LayoutSlot } from './layout'
import type { LoadEnd } from './load-observer'
import type { LiveRoute, NavigationState, RouteState } from './navigation'
import type { PropsSource } from './props'
import type { Component, DomScope } from './renderer'
import type { ErrorPageRecord, NamedLayoutRecord, NavigationContext, Navigator, RouteMatch, RouteRecord, UnmatchedNavigationContext } from './router'

import { markingObserver } from '../../core/error-observer'
import { batch, currentEffectOwner, finishWithCleanup, previewDry, provide, runDry, signal, untrack } from '../../core/reactivity'
import { AUTH_STATE_KEY } from '../../shared/auth'
import { ClientError } from '../../shared/clients'
import { errorTitleEntry, routeHeadInput } from '../../shared/head'
import { checkDataKey, invalidateAll, registerDataDependent, watchDataChanges } from '../../shared/invalidation'
import { pinnedTheme, resolveThemeConfig, THEME_STATE_KEY } from '../../shared/theme'
import { provideResourceCache, ResourceCache, ResourceScope, withResourceScope } from '../composables/resources/engine'
import { provideBrowserWindow } from '../composables/useStorage'
import { ERROR_PAGE_TITLE, PageInputError, pageSearchObject, validatePageInputs } from '../definitions/define-page'
import { emptyPluginState, notifyPluginErrorHandlers, runPlugins } from '../definitions/define-plugin'
import { hasRouteMiddleware, routeMiddlewareChain, runRouteMiddleware } from '../middleware/runtime'
import { BrowserAuth, registerBrowserAuth } from './auth-browser'
import { deferredReceiver, driveClientDeferred, isRecord, ndjsonLines, placePayloadDeferred, readDeferredLine, watchDeferredChunks } from './client-deferred'
import { documentHtmlRecovery } from './client-document-html'
import { readPayload } from './client-payload'
import { createAppErrorChannel, provideAppErrorChannel } from './component-errors'
import { traceNavigation, traceResourceCacheHit } from './devtools-activity'
import { canClaimDocumentLoad, chunkRecoveryKey, claimDocumentLoad, createPageLoader, documentUsed, isMissingChunk, loadDocumentAgain, onFailedModuleLoad, watchPageEdits } from './document-load'
import { watchGlobalErrors } from './global-errors'
import { BrowserHead, provideHead, withHeadLevel } from './head'
import { withIdRoot } from './ids'
import { browserLayoutWriter, createLayoutSlot, resolveLayoutProps, withLayoutWriter } from './layout'
import { loadLazyComponent, loadLazyComponents } from './lazy-components'
import { createLeaveGuards, provideLeaveGuards } from './leave-guards'
import { mountBatch } from './lifecycle'
import { monitoringObserver, observeVitals } from './monitoring'
import { activateAppNavigation } from './navigate'
import { fixedRoute, liveRoute, provideNavigation, provideRoute, routeIsActive, routeSnapshot } from './navigation'
import { reactiveProps } from './props'
import { hasRegionRecoveryFailure, parseRegionHtml, provideDocumentHtmlReader } from './renderer'
import { activateRouteManifest, createAppNavigator, matchRoute, reportNavigationError, sameDocument } from './router'
import { hydrateWithStateStore, StateStore, withStateStore } from './state'
import { watchStylesheets } from './stylesheets'
import { lateRender, mayAwaitData, renderWithSuspense, withOwner } from './suspense'
import { BrowserTheme, registerBrowserTheme } from './theme-browser'
import { createViewTransitionController } from './view-transitions'

export { useNavigation } from '../composables/useNavigation'
export { useRoute } from '../composables/useRoute'
export type { NavigationState, RouteState } from './navigation'

/**
 * Forma pública de un módulo `.meeko` compilado que necesita `mountClientApp` para renderizar e
 * hidratar páginas y layouts.
 *
 * @example
 * ```ts
 * import type { ClientComponent } from "@meekojs/meeko/framework";
 * import { modules as pages } from "virtual:meeko-client-pages";
 *
 * async function loadPage(file: string): Promise<ClientComponent> {
 *   const load = pages[file];
 *   if (!load) throw new Error(`Page module missing: ${file}`);
 *   return await load() as ClientComponent;
 * }
 * ```
 */
export interface ClientComponent {
	/** Renderiza el HTML y captura el estado de sus señales. */
	renderWithState(props: Record<string, unknown>): { html: string; state: Record<string, unknown> }
	/** Renderiza el HTML, opcionalmente desde un estado capturado. */
	renderToString(props: Record<string, unknown>, state?: Record<string, unknown>): string
	/** Hidrata el HTML existente dentro de `scope`; devuelve la función de liberación. */
	hydrateScope(scope: DomScope, props: Record<string, unknown>, state?: Record<string, unknown>): () => void
}

/**
 * Opciones de ruta que se ejecutan en el navegador: las de una ruta `render: "client"` o las de un
 * host que usa `loadRoute`. Son públicas, así que no pueden contener secretos; un sidecar sólo de
 * servidor no debe pasarse a `loadRoute`.
 *
 * @example
 * ```ts
 * import type { ClientRoute } from "@meekojs/meeko/framework";
 *
 * export const route: ClientRoute = {
 *   load: async ({ params, signal }) => (await fetch(`/api/notes/${String(params.id)}`, { signal })).json(),
 *   head: ({ data }) => ({ title: (data as { title: string }).title }),
 * };
 * ```
 */
export interface ClientRoute {
	/** Schema de los parámetros de la ruta. */
	params?: PageSchema
	/** Schema de los parámetros de búsqueda. */
	search?: PageSchema
	/** Loader del navegador; recibe la navegación, `params`, `search` y el estado provisional. */
	load?: (context: ClientRouteContext) => Promise<unknown> | unknown
	/** Calcula el `title` y la `description` con los datos del loader; se aplican al documento. */
	head?: (context: ClientRouteContext & { data: unknown }) => PageHead
	/**
	 * Props del layout con nombre: un objeto o una función que las calcula con los datos del loader.
	 * @since 1.5.0
	 */
	layoutProps?: unknown
	/**
	 * Tema de la configuración que muestra la página; al salir vuelve la elección de la persona.
	 * @since 2.11.0
	 */
	theme?: string
}

type ClientRouteContext = NavigationContext & {
	params: Readonly<Record<string, unknown>>
	search: Readonly<Record<string, unknown>>
	state: StateStore
	/** Declares the data keys of the loader: an invalidation of one reruns it (since 1.10). */
	depends: (...keys: string[]) => void
}

/**
 * Opciones de {@link mountClientApp}. La entrada cliente que genera Meeko las rellena a partir de
 * los módulos virtuales del plugin de Vite.
 *
 * @example
 * ```ts
 * import { mountClientApp, readHydrationDocument } from "@meekojs/meeko/framework";
 * import type { ClientAppOptions, ClientComponent } from "@meekojs/meeko/framework";
 *
 * const { root, payload } = readHydrationDocument(document);
 * const options: ClientAppOptions = {
 *   root,
 *   payload,
 *   routes,
 *   serverData: true,
 *   loadPage: async (file) => await pages[file]!() as ClientComponent,
 *   onError: (error, source) => console.error(source, error),
 * };
 * const app = await mountClientApp(options);
 * ```
 */
export interface ClientAppOptions {
	/** View Transitions nativas al confirmar una navegación; false por defecto. No anima la hidratación inicial. */
	readonly viewTransitions?: boolean
	/** Manifiesto de rutas, el mismo que usa el servidor. */
	readonly routes: readonly RouteRecord[]
	/**
	 * Página de error de la aplicación (`app/error.meeko`) y sus layouts raíz. Hidrata una página
	 * `404` del servidor y respalda las rutas sin `+error.meeko`, también al hidratar su error.
	 * @since 1.1.0
	 */
	readonly errorPage?: ErrorPageRecord | undefined
	/** Elemento raíz que contiene el HTML SSR (`#app`); `readHydrationDocument` lo localiza. */
	readonly root: Element
	/**
	 * Payload de hidratación de `#meeko-payload`, como texto JSON o ya analizado. Léalo con
	 * `readHydrationDocument`: `document.getElementById` puede devolver un elemento de la
	 * página con el mismo `id`.
	 */
	readonly payload: string | unknown
	/** Carga el módulo compilado de una página o un layout por su archivo. */
	readonly loadPage: (file: string) => Promise<ClientComponent>
	/** Carga las opciones de ruta públicas de un sidecar para ejecutar su loader en el navegador. */
	readonly loadRoute?: (file: string) => Promise<ClientRoute>
	/**
	 * Carga el sidecar de navegador de una ruta `render: "client"`. Estas rutas siempre toman sus
	 * datos de este loader, también con `serverData`; por defecto, `loadRoute`.
	 */
	readonly loadClientRoute?: (file: string) => Promise<ClientRoute>
	/** Carga el middleware de ruta global, que se ejecuta como en SSR antes de pedir cada navegación. */
	readonly loadMiddleware?: () => Promise<readonly RouteMiddleware[]>
	/**
	 * Carga un middleware con nombre de {@link RouteRecord.middleware} por su archivo, la primera vez
	 * que se navega a una ruta que lo declara. Se ejecuta después de los globales, como en SSR; una
	 * ruta con middleware con nombre y sin este cargador falla en lugar de saltárselo.
	 * @since 1.6.0
	 */
	readonly loadNamedMiddleware?: (file: string) => Promise<RouteMiddleware>
	/**
	 * Pide al servidor los datos públicos del loader al navegar. Con `true`, la misma URL con
	 * `Accept: application/meeko+json`; desde `1.3`, con `"static"`, el archivo
	 * `<ruta>/index.meeko.json` que escribe el adaptador `static`, para un hosting estático que no
	 * negocia `Accept`.
	 */
	readonly serverData?: boolean | 'static'
	/** Implementación de `fetch` para las navegaciones; por defecto, la global. */
	readonly fetch?: typeof fetch
	/** Observa los fallos de navegación por clic o historial; tiene prioridad sobre `onError`. */
	readonly onNavigationError?: (error: unknown) => void
	/**
	 * Observa los fallos de esta aplicación en el navegador: navegación, clientes Socket y eventos,
	 * efectos o limpiezas de componentes sin un `provideErrorHandler` más cercano. Desde `1.3`,
	 * también las excepciones no capturadas (`"uncaught"`) y las promesas rechazadas sin manejar
	 * (`"rejection"`) de la página mientras la aplicación está montada; el navegador ya no las
	 * repite en la consola. Sin `onError` ni `app.onError`, las recibe el primer
	 * `provideErrorHandler` activo; sin ninguno, el navegador las muestra como siempre.
	 */
	readonly onError?: ComponentErrorHandler
	/** Ventana del navegador; por defecto, `window`. */
	readonly browser?: Window
	/**
	 * `document` de `meeko.config.ts`, el mismo que renderiza el servidor: la entrada cliente que
	 * genera Meeko lo toma de `virtual:meeko-manifest/client`. `useHead` y la navegación lo usan para
	 * aplicar `titleTemplate`, mostrar su `title` (sin plantilla) en las páginas sin título y
	 * restaurar sus etiquetas, con la misma regla que el servidor.
	 * @since 1.2.0
	 */
	readonly document?: DocumentConfig | undefined
	/**
	 * Plugins de aplicación (`definePlugin`), que se ejecutan en orden antes de la hidratación. Sus
	 * valores de `provide` llegan a todos los componentes, y sus observadores de `onError` reciben lo
	 * mismo que `onError`. La entrada que genera Meeko pasa los de `app/plugins` y los módulos.
	 * @since 1.2.0
	 */
	readonly plugins?: readonly PluginRegistration[]
}

/**
 * Aplicación montada que devuelve {@link mountClientApp}.
 *
 * @example
 * ```ts
 * const app = await mountClientApp(options);
 * await app.navigate("/users/42");
 * const theme = app.state.get("theme", () => "light");
 * app.dispose();
 * ```
 */
export interface ClientApp {
	/** Navega dentro de la aplicación; rechaza con el error original si la navegación falla. */
	navigate: Navigator['navigate']
	/** Estado de `useState` compartido por la aplicación. */
	readonly state: StateStore
	/** Libera páginas, layouts, listeners y conexiones Socket de la aplicación. */
	dispose(): void
}

/** Atributo de `<html>` y evento de `window` que anuncian que la primera página ya es interactiva. */
const HYDRATED_ATTRIBUTE = 'data-meeko-hydrated'
const HYDRATED_EVENT = 'meeko:hydrated'

/**
 * Marca el documento como hidratado: pone `data-meeko-hydrated` en `<html>` y lanza `meeko:hydrated`
 * en `document` (burbujea hasta `window`). Una vez por documento: un remontaje (HMR) conserva el atributo y no lo repite.
 */
function markHydrated(browser: Window): void {
	const root = browser.document.documentElement
	if (root.hasAttribute(HYDRATED_ATTRIBUTE)) return
	root.setAttribute(HYDRATED_ATTRIBUTE, '')
	browser.document.dispatchEvent(new (browser as Window & typeof globalThis).Event(HYDRATED_EVENT, { bubbles: true }))
}

/** Outlet of a client page until its loader resolves; the server rendered it empty. */
const emptyOutlet: Component<Record<string, unknown>> = {
	renderWithState: () => ({ html: '', state: {} }),
	renderToString: () => '',
	hydrateScope: () => () => {},
}

/** Milliseconds a pointer must rest on a link before the code of its route starts downloading. */
const prefetchHoverDelay = 65

/**
 * Milliseconds the navigation data that a `data-meeko-prefetch="data"` link requested ahead of its
 * click stays usable, counted from the request: a click after that requests it again.
 */
const dataPrefetchTtl = 10_000

/** `true` when the reader asked to save data or the connection is 2G: nothing downloads ahead of a click. */
function saveDataActive(browser: Window): boolean {
	const connection = (browser.navigator as (Window['navigator'] & { connection?: { saveData?: boolean; effectiveType?: string } }) | undefined)?.connection
	return connection?.saveData === true || (typeof connection?.effectiveType === 'string' && /(^|-)2g$/.test(connection.effectiveType))
}

/**
 * The navigation payload file of a page on a static host: `index.meeko.json` in the page's folder,
 * next to its `index.html` (`/docs` → `/docs/index.meeko.json`, `/` → `/index.meeko.json`). The
 * query string and the fragment are not part of a stored page.
 */
function staticPayloadUrl(url: URL): string {
	const target = new URL(url.href)
	target.pathname = `${url.pathname.replace(/\/+$/, '')}/index.meeko.json`
	target.search = ''
	target.hash = ''
	return target.href
}

/** The navigation data of one URL, requested ahead of the click on a link to it. */
interface DataPrefetch {
	/** The URL without its fragment: the same request. */
	readonly key: string
	readonly control: AbortController
	/** The response, or `undefined` when it cannot be used (failure, redirect, error, document). */
	readonly response: Promise<Response | undefined>
	/** The CSRF token of the session when it was requested. */
	readonly session: string | null
	readonly timer: ReturnType<Window['setTimeout']>
}

/** The request of a navigation to `url`: the fragment never reaches the server. */
function dataPrefetchKey(url: URL): string {
	return url.href.split('#')[0]!
}

/**
 * The URL a document was rendered for: `rendered` (the path and query of the payload) on the
 * browser's origin, or the browser's URL when the payload does not say it. The path is set as it
 * came, never resolved against the origin, so `//x` stays a path.
 */
function renderedUrl(rendered: string | undefined, browserUrl: URL): URL {
	if (rendered === undefined) return browserUrl
	const query = rendered.indexOf('?')
	const url = new URL(browserUrl.href)
	url.pathname = query < 0 ? rendered : rendered.slice(0, query)
	url.search = query < 0 ? '' : rendered.slice(query)
	url.hash = ''
	return url
}

/**
 * A static host also serves a page under the name of its file (`/docs/index.html`), which is no
 * route: the entry takes the URL the page was rendered for, with its query and its fragment.
 */
function leaveIndexFile(browser: Window, payload: HydrationPayload): void {
	if (payload.error || payload.url === undefined) return
	const url = new URL(browser.location.href)
	const folder = renderedUrl(payload.url, url).pathname.replace(/\/+$/, '')
	if (url.pathname !== `${folder}/index.html`) return
	url.pathname = folder || '/'
	browser.history.replaceState(browser.history.state ?? null, '', url)
}

/** A navigation to a route, or without `match` to a URL that renders the application error page. */
type RenderContext = UnmatchedNavigationContext & { readonly match?: RouteMatch }

/** What a navigation that commits leaves for its load observers: the failure behind a 5xx error page. */
interface NavigationOutcome {
	failure?: { readonly error: unknown }
}

/** The data of a navigation while it loads: its stream, its trace and its outcome. */
interface NavigationStream {
	control?: AbortController
	committed?: boolean
	readonly data?: (phase: 'ready' | 'cancel' | 'error') => void
	readonly outcome: NavigationOutcome
}

/** Props of `+error.meeko`, with the same public messages as the server error page and the ID of the request that failed. */
function errorPageProps(error: unknown): { status: number; message: string; requestId?: string } {
	if (error instanceof PageInputError) return { status: 400, message: error.code }
	const requestId = error instanceof ClientError && error.requestId ? { requestId: error.requestId } : {}
	if (error instanceof ClientError && error.status >= 400 && error.status < 500) return { status: error.status, message: error.code, ...requestId }
	return { status: 500, message: 'Internal Server Error', ...requestId }
}

/**
 * The error page props of a failed route data response, from the public `{ code, status, requestId }` of
 * Meeko. Undefined for the answer of a proxy or another service, which says nothing of the page; a 404
 * needs no body, as in a static host.
 */
async function routeFailure(response: Response): Promise<{ status: number; message: string; requestId?: string } | undefined> {
	const { status } = response
	const body: unknown = await response.json().catch(() => undefined)
	const failure = isRecord(body) && typeof body.code === 'string' && body.code && (status === 404 || body.status === status) ? body : undefined
	if (!failure && status !== 404) return undefined
	const message = status >= 500 ? 'Internal Server Error' : ((failure?.code as string | undefined) ?? 'NOT_FOUND')
	return { status, message, ...(typeof failure?.requestId === 'string' ? { requestId: failure.requestId } : {}) }
}

interface LayoutInstance {
	file: string
	outlet: { value: Component<Record<string, unknown>> }
	/** The props of a named layout, which the page writes with `useLayout()`. */
	slot?: LayoutSlot
	/** The root its outlet mounts in, with every context that the content of the outlet reads. */
	outletOwner?: object | undefined
}

/** `component` for the outlet of `layout`, which learns the root where it mounts. */
function inOutlet(layout: LayoutInstance, component: Component<Record<string, unknown>>): Component<Record<string, unknown>> {
	return {
		...component,
		hydrateScope: (scope, props, state) => {
			layout.outletOwner = currentEffectOwner()
			return component.hydrateScope(scope, props, state)
		},
	}
}

/**
 * The committed page whose data a refresh of its loader replaces: its props are a view that the
 * refresh updates in place, so its components stay mounted.
 */
interface CommittedPage {
	readonly url: URL
	readonly route: RouteRecord | undefined
	/** An error page, or the empty outlet of a client page before its first commit. */
	readonly error: boolean
	readonly props: PropsSource<Record<string, unknown>>
	/** The data keys its loader declared with `depends`. */
	keys: readonly string[]
}

/** The named layout of a tree: its record and the props its page declares. */
interface TreeLayout {
	readonly record: NamedLayoutRecord | undefined
	readonly declared: Record<string, unknown>
}

function applyCsrfToken(browser: Window, token: string): () => void {
	const meta = browser.document.querySelector<HTMLMetaElement>('meta[name="meeko-csrf-token"]')
	const previous = meta?.getAttribute('content') ?? null
	let created: HTMLMetaElement | undefined
	if (token && meta) meta.content = token
	else if (token) {
		created = browser.document.createElement('meta')
		created.name = 'meeko-csrf-token'
		created.content = token
		browser.document.head.append(created)
	} else meta?.remove()
	return () => {
		if (meta) {
			if (!meta.isConnected) browser.document.head.append(meta)
			if (previous === null) meta.removeAttribute('content')
			else meta.setAttribute('content', previous)
		} else created?.remove()
	}
}

function bind(component: ClientComponent, props: Record<string, unknown>): Component<Record<string, unknown>> {
	return {
		renderWithState: () => component.renderWithState(props),
		renderToString: () => component.renderToString(props),
		hydrateScope: (scope, _unused, state) => component.hydrateScope(scope, props, state),
	}
}

async function createTree(chain: readonly string[], props: Record<string, unknown>, loadPage: ClientAppOptions['loadPage'], fromLayout: number, leaf: string | Component<Record<string, unknown>>, named: TreeLayout = { record: undefined, declared: {} }, retainedLayouts: readonly LayoutInstance[] = []): Promise<{ component: Component<Record<string, unknown>>; layouts: LayoutInstance[]; modules: unknown[]; writer: BrowserLayoutWriter; declared: Record<string, unknown> }> {
	const page = typeof leaf === 'string' ? await loadPage(leaf) : undefined
	const namedIndex = named.record ? chain.indexOf(named.record.file) : -1
	// A named layout that the navigation keeps receives the new page's props at the commit.
	const owner = {}
	const retainedSlot = namedIndex >= 0 && namedIndex < fromLayout ? retainedLayouts[namedIndex]?.slot : undefined
	let writer = browserLayoutWriter(retainedSlot, owner)
	// useHead of the page outranks its layouts', and a layout's outranks app.meeko's, as in SSR.
	let component = page ? withHeadLevel(bind(page, props), chain.length) : (leaf as Component<Record<string, unknown>>)
	// useLayout() reaches the page from what the named layout wraps, or from the page itself.
	if (namedIndex < 0 || namedIndex < fromLayout) component = withLayoutWriter(component, writer)
	const layouts: LayoutInstance[] = []
	/** The compiled modules that render the tree, for `mayAwaitData`; an empty outlet renders none. */
	const modules: unknown[] = page ? [page] : []
	for (let index = chain.length - 1; index >= fromLayout; index--) {
		const file = chain[index]!
		const layout = await loadPage(file)
		modules.push(layout)
		if (index === namedIndex) {
			// The named layout's props are reactive: the page changes them without remounting it.
			const slot = createLayoutSlot(named.record!.name, named.declared, component, owner)
			writer = browserLayoutWriter(slot, owner)
			const instance: LayoutInstance = { file, outlet: slot.outlet, slot }
			slot.outlet.value = inOutlet(instance, withLayoutWriter(component, writer))
			component = withHeadLevel(bind(layout, slot.props), index)
			layouts.unshift(instance)
			continue
		}
		const outlet = signal(component)
		const instance: LayoutInstance = { file, outlet }
		outlet.value = inOutlet(instance, component)
		const layoutProps = Object.defineProperty({}, 'outlet', {
			enumerable: true,
			get: () => outlet.value,
		}) as Record<string, unknown>
		component = withHeadLevel(bind(layout, layoutProps), index)
		layouts.unshift(instance)
	}
	return { component, layouts, modules, writer, declared: named.declared }
}

/**
 * Hidrata el árbol SSR de la aplicación y gestiona la navegación de cliente: historial, enlaces,
 * cancelación, middleware de ruta y limpieza. Al navegar sólo sustituye el primer outlet que
 * cambia; los layouts renderizan su outlet con `<component is="props.outlet">`. La navegación es
 * transaccional: si falla, la página anterior sigue visible.
 *
 * Desde `1.18`, al terminar de hidratar la primera página pone `data-meeko-hydrated` en `<html>` y lanza
 * `meeko:hydrated` en `document` (una vez por documento, también en producción), para que las pruebas
 * del navegador esperen con `page.waitForSelector('html[data-meeko-hydrated]')` en vez de `networkidle`.
 *
 * @param options Rutas, raíz, payload y cargadores de módulos.
 * @returns La aplicación montada.
 * @throws {TypeError} Si el payload no es válido o viene de otro build.
 * @throws {Error} Si la ruta o sus parámetros no coinciden con los del SSR, o falla la hidratación.
 * @example
 * ```ts
 * import { mountClientApp, readHydrationDocument } from "@meekojs/meeko/framework";
 * import type { ClientComponent } from "@meekojs/meeko/framework";
 * import { modules as pages } from "virtual:meeko-client-pages";
 * import { errorPage, routes } from "virtual:meeko-manifest/client";
 *
 * const { root, payload } = readHydrationDocument(document);
 * const app = await mountClientApp({
 *   root,
 *   payload,
 *   routes,
 *   errorPage,
 *   serverData: true,
 *   loadPage: async (file) => await pages[file]!() as ClientComponent,
 * });
 * ```
 * @see https://meekojs.com/docs/framework#routing-layouts-y-ssr
 */
export async function mountClientApp(options: ClientAppOptions): Promise<ClientApp> {
	const browser = options.browser ?? window
	const viewTransitions = createViewTransitionController(browser)
	const payload = readPayload(options.payload)
	// Adopts the head that SSR wrote; a page without a title shows the host's, not the previous page's.
	const documentHead = new BrowserHead(browser.document, options.document)
	const themeConfig = resolveThemeConfig(options.document?.theme, 'document.theme')
	const appError = options.errorPage
	leaveIndexFile(browser, payload)
	const matched = matchRoute(options.routes, browser.location.pathname)
	// The shell of a client route that a static host serves under any URL of the route, or under
	// another URL its rewrite rules send there: it hydrates as its own route, without parameters, and
	// the first navigation below loads the route of the browser's URL.
	const shellRoute = payload.shell ? options.routes.find((route) => route.id === payload.route) : undefined
	// An error payload without a route renders app/error.meeko, whatever the URL: a server answers it
	// for a URL without a route, and a static host's 404.html for any missing file, including a URL
	// that matches a dynamic route whose page was not prerendered. With a route, the server failed to
	// render its page and answered its error page inside its layouts.
	const initial = payload.error && !payload.route ? undefined : shellRoute ? { route: shellRoute, params: {} } : matched
	const initialError = payload.error ? (initial?.route.error ?? appError?.file) : undefined
	if (payload.error) {
		if (!initialError || (initial?.route.id ?? '') !== payload.route) throw new Error('Meeko route hydration mismatch')
	} else if (payload.shell) {
		if (!shellRoute || shellRoute.render !== 'client') throw new Error('Meeko route hydration mismatch')
	} else {
		if (!initial || initial.route.id !== payload.route) throw new Error('Meeko route hydration mismatch')
		if (JSON.stringify(initial.params) !== JSON.stringify(payload.props.params)) throw new Error('Meeko route parameters do not match SSR')
	}
	const stateStore = new StateStore(payload.sharedState)
	// What the plugins publish once they start; `isActive` of the routes below reads its link resolver.
	let plugins: PluginState = emptyPluginState
	const resolveLink = () => plugins.resolveLink
	// The route of useRoute(): the server's values, so hydration matches, also when the document was
	// rendered for another URL (a static host serves 404.html for any missing file and a prerendered
	// page whatever the query). The browser's URL and its fragment arrive right after hydration.
	const initialUrl = new URL(browser.location.href)
	const serverUrl = renderedUrl(payload.url, initialUrl)
	let committedRoute: LiveRoute = liveRoute(payload.error ? routeSnapshot(serverUrl, initial?.route.id ?? null, initial?.params ?? {}, pageSearchObject(serverUrl.searchParams), false) : routeSnapshot(serverUrl, payload.route, payload.props.params as Record<string, unknown>, payload.props.search as Record<string, unknown>, false), resolveLink)
	const resourceCache = new ResourceCache(200, () => traceResourceCacheHit(browser))
	// The route of the plugins follows the committed route, also when a navigation replaces the
	// whole tree (and its live route): reading it also reads `routeGeneration`.
	const routeGeneration = signal(0)
	const followCommitted = <K extends Exclude<keyof RouteState, 'isActive' | 'refresh'>>(key: K): RouteState[K] =>
		Object.freeze({
			get value() {
				void routeGeneration.value
				return committedRoute.state[key].value
			},
		}) as RouteState[K]
	const pluginPath = followCommitted('path')
	const pluginRoute: RouteState = Object.freeze({
		url: followCommitted('url'),
		path: pluginPath,
		id: followCommitted('id'),
		params: followCommitted('params'),
		search: followCommitted('search'),
		isActive: routeIsActive(pluginPath, resolveLink),
		refresh: invalidateAll,
	})
	// The session of useAuth(): hydration renders the server's snapshot, which later payloads, the
	// CSRF token and the other tabs keep current. The plugins already read it; what a change of user
	// clears and who observes its failures are set below.
	let authIdentityChanged: (remote: boolean) => void = () => {}
	let reportAuth = (error: unknown): void => reportNavigationError(browser, error)
	const auth = new BrowserAuth(
		browser,
		{
			fetch: (input, init) => (options.fetch ?? fetch)(input, init),
			server: options.serverData !== 'static',
			identityChanged: (remote) => authIdentityChanged(remote),
			report: (error) => reportAuth(error),
		},
		payload.sharedState[AUTH_STATE_KEY],
	)
	const releaseAuth = registerBrowserAuth(browser, auth)
	// href(id) already resolves while the plugins start.
	const releasePluginManifest = activateRouteManifest(options.routes)
	try {
		plugins = await runPlugins(options.plugins, { side: 'client', route: pluginRoute, auth: () => auth.current() })
	} catch (error) {
		releaseAuth()
		throw error
	} finally {
		releasePluginManifest()
	}
	const pluginObserver: ComponentErrorHandler | undefined = plugins.errorHandlers.length ? (error, source) => notifyPluginErrorHandlers(plugins.errorHandlers, error, { side: 'client', source }) : undefined
	const hostObserver = options.onError
	// With monitoring on, the page's errors also go to the server, like a plugin's `app.onError`.
	const monitor = monitoringObserver(browser, !hostObserver && !pluginObserver)
	// The Web Vitals of a load belong to the route it opened, whatever the user navigates to later.
	void observeVitals(browser, payload.error ? undefined : matchRoute(options.routes, browser.location.pathname)?.route.id)
	const observers = [hostObserver, pluginObserver, monitor].filter((observer): observer is ComponentErrorHandler => observer !== undefined)
	const applicationObserver: ComponentErrorHandler | undefined =
		observers.length > 1
			? (error, source) => {
					// Each observer runs even when an earlier one throws; the first failure is rethrown.
					let failure: { readonly error: unknown } | undefined
					for (const observer of observers) {
						try {
							observer(error, source)
						} catch (observerError) {
							failure ??= { error: observerError }
						}
					}
					if (failure) throw failure.error
				}
			: observers[0]
	const errorChannel = createAppErrorChannel(applicationObserver)
	// What the host's navigation observer receives is not reported again if it escapes to `window`.
	const observeNavigationError =
		(options.onNavigationError && markingObserver(options.onNavigationError)) ??
		((error: unknown) => {
			const handler = errorChannel.current()
			if (handler) return handler(error, 'navigation')
			reportNavigationError(browser, error)
		})
	reportAuth = (error) => reportNavigationError(browser, error, observeNavigationError)
	const pending = signal(false)
	const leaveGuards = createLeaveGuards(browser)
	/** The user accepted to leave the page for the navigation in progress. */
	let leaveAccepted = false
	/** The redirect that is starting a navigation comes from one the user accepted; `run` reads it as it reads `clickedLink`. */
	let redirectAccepted = false
	/** Loads a document for a navigation, without the browser asking what the user already accepted. */
	const loadDocument = (load: () => void): void => {
		leaveGuards.letGo(leaveAccepted)
		load()
	}
	/** The `<a>` whose click is starting a navigation, read by `run` before its first `await`. */
	let clickedLink: Element | undefined
	/** The link that started the pending navigation: it carries `data-pending` until that navigation settles. */
	let pendingLink: Element | undefined
	/**
	 * Mirrors `pending` on the document, for CSS: `data-navigating` on `<html>` and `data-pending` on
	 * the link that started the navigation, if a click did. Only in the browser, so never in SSR HTML.
	 */
	const markNavigation = (active: boolean, link?: Element): void => {
		pendingLink?.removeAttribute('data-pending')
		pendingLink = active ? link : undefined
		pendingLink?.setAttribute('data-pending', '')
		const html = (browser.document as Document | undefined)?.documentElement
		if (active) html?.setAttribute('data-navigating', '')
		else html?.removeAttribute('data-navigating')
	}
	const navigationState: NavigationState = {
		pending: {
			get value() {
				return pending.value
			},
		},
	}
	/** The navigation payload of a URL, from the server or, on a static host, its file. */
	const requestPayload = (url: URL, signal?: AbortSignal): Promise<Response> => {
		const init = { credentials: 'same-origin', ...(signal ? { signal } : {}) } as const
		return options.serverData === 'static' ? (options.fetch ?? fetch)(staticPayloadUrl(url), init) : (options.fetch ?? fetch)(url.href, { ...init, headers: { accept: 'application/meeko+json' } })
	}
	/** Whether a deployment changed the build between this document and `next`. */
	const fromAnotherBuild = (next: HydrationPayload): boolean => payload.build !== undefined && next.build !== undefined && next.build !== payload.build
	const recovery = documentHtmlRecovery({
		payload,
		url: serverUrl,
		request: requestPayload,
		report: (error) => reportNavigationError(browser, error, observeNavigationError),
		loadAgain: (error) => replaceDocument(error),
	})
	const hydrateApp = (routeState: RouteState, hydrate: () => () => void) =>
		hydrateWithStateStore(stateStore, () => {
			provideAppErrorChannel(errorChannel)
			provideNavigation(navigationState)
			provideLeaveGuards(leaveGuards)
			provide(chunkRecoveryKey, (error) => recoverLazyChunk(error))
			provideRoute(routeState)
			provideResourceCache(resourceCache)
			provideBrowserWindow(browser)
			provideHead(documentHead)
			provideDocumentHtmlReader(recovery.read)
			plugins.apply()
			return hydrate()
		})
	// A client page arrives with its layouts around an empty outlet; the page
	// itself commits below through the regular navigation path.
	const clientFirst = payload.render === 'client'
	const reportDeferred = (error: unknown): void => reportNavigationError(browser, error, observeNavigationError)
	// Streamed values hydrate pending, exactly as the server rendered them, and
	// are applied only after hydrateScope returns.
	const initialDeferred = placePayloadDeferred(payload.props, payload.deferred)
	const initialReceiver = deferredReceiver(initialDeferred, reportDeferred)
	let stopChunks = (): void => {}
	if ([...initialDeferred.values()].some((value) => value.status === 'pending')) {
		stopChunks = watchDeferredChunks(browser, initialReceiver.receive, initialReceiver.end, reportDeferred)
	}
	let first: Awaited<ReturnType<typeof createTree>>
	// The page reads its props from a view that a refresh of its loader updates in place.
	const initialProps = reactiveProps(payload.props)
	let release: () => void
	// href(id) resolves against this app's manifest from hydration until dispose.
	const releaseManifest = activateRouteManifest(options.routes)
	// Uncaught exceptions and unhandled rejections of the page reach the application observer
	// from hydration until dispose.
	const releaseGlobalErrors = watchGlobalErrors(browser, () => errorChannel.current())
	// The theme of `<html>` follows the stored choice; components hydrate with the server's values
	// (the page state carries them) and receive the browser's once hydration ends.
	const theme = themeConfig ? new BrowserTheme(browser, themeConfig, documentHead, payload.sharedState[THEME_STATE_KEY], pinnedTheme(themeConfig, payload.theme, 'Meeko payload')) : undefined
	const releaseTheme = theme ? registerBrowserTheme(browser, theme) : () => {}
	// navigate() and useSearchParam() reach this app from any component, also from an event handler.
	// An onMounted of the hydration runs before the navigator exists: its call waits for it.
	let ready: Navigator['navigate'] | undefined
	let resolveReady!: (navigate: Navigator['navigate']) => void
	const whenReady = new Promise<Navigator['navigate']>((resolve) => {
		resolveReady = resolve
	})
	const releaseNavigation = activateAppNavigation({
		routes: options.routes,
		browser,
		navigate: (to, navigateOptions) => (ready ? ready(to, navigateOptions) : whenReady.then((navigate) => navigate(to, navigateOptions))),
		resolveLink: plugins.resolveLink,
		report: (error) => reportNavigationError(browser, error, observeNavigationError),
	})
	const stylesheets = watchStylesheets(browser, reportDeferred)
	const loadPage = createPageLoader(options.loadPage, stylesheets, reportDeferred)
	/** Whether a document load of `url` may bring files this one misses; offline, it would only replace the page with the browser's error. */
	const canReload = (url: string): boolean => browser.navigator?.onLine !== false && canClaimDocumentLoad(browser, url)
	/** A recovery already asked for a document, which replaces this one. */
	let documentRequested = false
	/** Who waits to know that the requested document is not coming. */
	const documentWaits = new Set<() => void>()
	const keepDocument = (): void => {
		documentRequested = false
		for (const resolve of documentWaits) resolve()
		documentWaits.clear()
	}
	/** The load of the current URL that is on its way, if any. */
	let documentLoad: DocumentLoad | undefined
	/** Asks for this URL as a new document; resolves if it does not come, and this one stays. */
	const requestDocument = async (accepted: boolean): Promise<void> => {
		documentRequested = true
		documentLoad = loadDocumentAgain(browser, () => {
			leaveGuards.letGo(accepted)
			return accepted || !leaveGuards.blocking()
		})
		await documentLoad.settled
		documentLoad = undefined
		keepDocument()
	}
	/** The load that replaces the document that is hydrating; settles if the new one does not come. */
	let reloading: Promise<void> | undefined
	/** `canReload` for the document that is hydrating, which nobody asked to leave: not if it was already used. */
	const canReloadFirst = (): boolean => reloading !== undefined || (!documentUsed(browser) && canReload(initialUrl.href))
	const reloadFirst = (): Promise<void> | undefined => {
		if (reloading) return reloading
		if (!canReloadFirst() || !claimDocumentLoad(browser, initialUrl.href)) return undefined
		return (reloading = requestDocument(false).then(() => void (reloading = undefined)))
	}
	/** A load before the page hydrates: what is missing loads the document again. If the new one does not come, the page goes on with what there is. */
	const beforeHydration =
		<M>(load: (file: string, canReload: () => boolean) => Promise<M>) =>
		async (file: string): Promise<M> => {
			try {
				return await load(file, canReloadFirst)
			} catch (error) {
				const replaced = isMissingChunk(error) ? reloadFirst() : undefined
				if (!replaced) throw error
				await replaced
				return load(file, () => false)
			}
		}
	const loadFirst = beforeHydration(loadPage)
	try {
		// The named layout hydrates with the props the server rendered it with.
		const initialLayout = initial ? initial.route.layout : appError!.layout
		const initialLayouts = initial ? initial.route.layouts : appError!.layouts
		const named: TreeLayout = { record: initialLayout, declared: payload.layoutProps ?? { ...initialLayout?.props } }
		first = await createTree(initialLayouts, initialProps.props, loadFirst, 0, initialError ?? (clientFirst ? emptyOutlet : initial!.route.file), named)
		// The registries of the page and its layouts exist now: hydration finds the components they chose loaded.
		if (payload.lazy.length) await loadLazyComponents(payload.lazy, beforeHydration(createPageLoader(loadLazyComponent, stylesheets, reportDeferred)))
		// Awaited data comes from the payload: hydration stays synchronous and never requests it again.
		const initialData = new ResourceScope('read', payload.resources, undefined, payload.resourceErrors)
		// onMounted callbacks run once the whole tree has hydrated. The head adopts the SSR tags once,
		// with every useHead of the hydrated tree registered.
		release = documentHead.hold(() => {
			// An error page without its own title has the one of its SSR error document.
			// The document's payload only adopts the head SSR wrote: page content could forge it.
			if (payload.error) documentHead.adoptRoute(routeHeadInput(payload.head), undefined, errorTitleEntry(ERROR_PAGE_TITLE, initialLayouts.length))
			else documentHead.adoptRoute(routeHeadInput(payload.head), initialUrl.pathname)
			return withResourceScope(initialData, () => hydrateApp(committedRoute.state, () => mountBatch(() => withIdRoot(options.document?.idPrefix, () => first.component.hydrateScope({ root: options.root }, {}, payload.state)))))
		})
		resourceCache.merge(initialData.loadedData())
		// What the page wrote with useLayout() while it hydrated; the server already rendered it.
		first.writer.activate()
		// Components that read the theme already settled at the end of the hydration batch.
		theme?.settle()
	} catch (error) {
		stopChunks()
		releaseNavigation()
		releaseManifest()
		releaseGlobalErrors()
		releaseTheme()
		releaseAuth()
		stylesheets.dispose()
		throw error
	}
	const pageEdits = watchPageEdits(browser)
	let layouts = first.layouts
	let committedPage: CommittedPage = { url: initialUrl, route: initial?.route, error: Boolean(payload.error) || clientFirst, props: initialProps, keys: payload.keys }
	/** Counts the commits, so a refresh that started before one never applies its data. */
	let commits = 0
	initialReceiver.open()
	/** The ndjson read of the committed stream route; the next commit cancels it. */
	let activeStream: AbortController | undefined
	let disposed = false
	/** The navigation data that a `data-meeko-prefetch="data"` link requested ahead of its click. */
	let dataPrefetch: DataPrefetch | undefined
	/** Drops the prefetched data, aborting its request or the read of its response. */
	const discardDataPrefetch = (): void => {
		const entry = dataPrefetch
		if (!entry) return
		dataPrefetch = undefined
		browser.clearTimeout(entry.timer)
		entry.control.abort()
	}
	// Another user (a logout, a login, another tab): nothing loaded for the previous one is reused, and
	// a change made in another tab loads the current page's data again, so the server decides what it shows.
	authIdentityChanged = (remote) => {
		discardDataPrefetch()
		resourceCache.clear()
		if (remote) void invalidateAll()
	}
	auth.hydrated()
	let stableUrl = browser.location.href
	/** A change of the committed URL that renders nothing (a fragment, or a shallow navigation) updates `useRoute().url`. */
	const syncUrl = (url: URL): void => {
		if (disposed) return
		viewTransitions.skip()
		const committed = committedRoute.current()
		const href = url.pathname + url.search
		if (committed.url === href + url.hash) return
		try {
			committedRoute.set({ ...committed, url: href + url.hash })
		} catch (error) {
			reportNavigationError(browser, error, observeNavigationError)
		}
	}
	// A document rendered for another URL: once hydrated, useRoute() says the browser's. The page
	// keeps the parameters and search the server validated; an error page reads the query as SSR.
	const hydrated = committedRoute.current()
	if (hydrated.url !== initialUrl.pathname + initialUrl.search) {
		try {
			committedRoute.set({
				...hydrated,
				url: initialUrl.pathname + initialUrl.search + initialUrl.hash,
				path: initialUrl.pathname,
				...(payload.error ? { search: pageSearchObject(initialUrl.searchParams) } : {}),
			})
		} catch (error) {
			reportNavigationError(browser, error, observeNavigationError)
		}
	}
	syncUrl(initialUrl)
	const recoverCommitFailure = (error: unknown): never => {
		// A failed outlet update or hydration can leave live scopes attached to a
		// partially replaced tree. Recreate the last committed route with SSR.
		try {
			loadDocument(() => browser.location.replace(stableUrl))
		} catch (recoveryError) {
			throw new AggregateError([error, recoveryError], 'Meeko navigation failed and could not restore the previous route', { cause: recoveryError })
		}
		throw error
	}
	// Server middleware already guarded the first load of a client page.
	let initialClientLoad = clientFirst
	/** A navigation started: the first page may no longer be the one on screen. */
	let navigated = false
	let navigationCount = 0
	const consumeStream = (lines: AsyncGenerator<string> | undefined, values: ReadonlyMap<number, DeferredInternals>, signal: AbortSignal | undefined): void => {
		const receiver = deferredReceiver(values, reportDeferred)
		receiver.open()
		if (!lines || !signal) {
			receiver.end()
			return
		}
		void (async () => {
			try {
				for await (const text of lines) {
					let line: DeferredLine
					try {
						line = readDeferredLine(JSON.parse(text))
					} catch (error) {
						reportDeferred(error)
						continue
					}
					receiver.receive(line)
				}
			} catch (error) {
				// The read failed mid-way (network, server write): what never arrived is incomplete.
				if (!signal.aborted) reportDeferred(error)
			}
			if (!signal.aborted) receiver.end()
		})()
	}
	/** A failure that the navigation shows as an error page: reported, and what its load ends with. */
	const reportErrorPage = (error: unknown, outcome: NavigationOutcome): void => {
		outcome.failure = { error }
		reportNavigationError(browser, error, observeNavigationError)
	}
	const renderRoute = async (context: RenderContext, initialLoad: boolean, prepared: Promise<void> | undefined, outcome: NavigationOutcome, trace?: NavigationTrace): Promise<void | boolean> => {
		const source = context.match?.route.render === 'client' || !options.serverData || options.loadRoute ? 'client' : options.serverData === 'static' ? 'static' : 'server'
		const stream: NavigationStream = { outcome, ...(trace ? { data: trace.data(source) } : {}) }
		try {
			const result = await renderRouteData(context, initialLoad, prepared, stream)
			stream.data?.(context.signal.aborted || disposed || result === false ? 'cancel' : 'ready')
			return result
		} catch (error) {
			stream.data?.(context.signal.aborted ? 'cancel' : 'error')
			throw error
		} finally {
			if (!stream.committed) stream.control?.abort()
		}
	}
	/**
	 * Follows the redirect of a navigation: a route of this application navigates in place, and any
	 * other HTTP(S) URL loads as a document. The target comes from data (a middleware may redirect to
	 * a `?next=` of the URL), so another scheme, such as `javascript:`, which would run in this page,
	 * fails without navigating.
	 */
	const followRedirect = (target: URL, source: string): void => {
		if (target.protocol !== 'http:' && target.protocol !== 'https:') throw new Error(`${source} redirected to a ${target.protocol} URL; only http: and https: redirects are followed`)
		if (target.origin === browser.location.origin && matchRoute(options.routes, target.pathname)) {
			const accepted = leaveAccepted
			queueMicrotask(() => {
				if (disposed) return
				redirectAccepted = accepted
				try {
					navigator.navigate(target.href).catch((error: unknown) => reportNavigationError(browser, error, observeNavigationError))
				} finally {
					redirectAccepted = false
				}
			})
		} else loadDocument(() => browser.location.assign(target.href))
	}
	const renderRouteData = async (context: RenderContext, initialLoad: boolean, prepared: Promise<void> | undefined, stream: NavigationStream): Promise<void | boolean> => {
		const match = context.match
		const loadTarget = (file: string): Promise<ClientComponent> => loadPage(file, initialLoad ? canReloadFirst : () => canReload(context.url.href))
		// The server guarded the first load of a client page, except a static shell's, which no server rendered for this URL.
		if (match && hasRouteMiddleware(match.route, options) && (!initialLoad || payload.shell)) {
			const response = await runRouteMiddleware(await routeMiddlewareChain(match.route, options), {
				url: context.url,
				match,
				signal: context.signal,
				phase: 'client',
			})
			if (context.signal.aborted || disposed) return false
			if (response) {
				const location = response.headers.get('location')
				if (response.status >= 300 && response.status < 400 && location) {
					const target = new URL(location, context.url)
					if (target.href === context.url.href) throw new Error('Route middleware redirected to the same URL')
					followRedirect(target, 'Route middleware')
				} else reportNavigationError(browser, new Error(`Route middleware blocked navigation: HTTP ${response.status}`), observeNavigationError)
				return false
			}
		}
		let props: Record<string, unknown> = {}
		let serverSharedState: Record<string, unknown> | undefined
		let serverCsrfToken: string | null = null
		let loaderDraft: ReturnType<StateStore['navigationDraft']> | undefined
		let head: PageHead = {}
		let errorPage: string | undefined
		let lines: AsyncGenerator<string> | undefined
		let navigationDeferred: ReadonlyMap<number, DeferredInternals> | undefined
		let serverData: Record<string, unknown> = {}
		let serverFailures: ResourceFailures = {}
		/** The data keys the page's loader declared with `depends`. */
		let pageKeys: readonly string[] = []
		// useRoute() values of the target: the parameters the page receives once they are known.
		let routeParams: Readonly<Record<string, unknown>> = match?.params ?? {}
		let routeSearch: Readonly<Record<string, unknown>> = pageSearchObject(context.url.searchParams)
		const route = match?.route
		// Props of the named layout: those of the +group.ts files until the page's arrive.
		const groupLayoutProps = (): Record<string, unknown> => ({ ...(route ? route.layout : appError?.layout)?.props })
		let layoutDeclared = groupLayoutProps()
		/** The theme that the page fixes; an error page shows the user's choice. */
		let pageTheme: string | undefined
		/** Aborted when this navigation is superseded before its commit, or by the next commit or dispose. */
		const routeWork = (): AbortSignal => {
			if (!stream.control) {
				const control = new AbortController()
				stream.control = control
				const supersede = (): void => control.abort(context.signal.reason)
				if (context.signal.aborted) supersede()
				else context.signal.addEventListener('abort', supersede, { once: true })
			}
			return stream.control.signal
		}
		const runSidecar = async (sidecar: ClientRoute | undefined, onLoaderError?: (error: unknown) => void): Promise<void> => {
			const validated = await validatePageInputs(sidecar, match!.params, pageSearchObject(context.url.searchParams))
			routeParams = validated.params
			routeSearch = validated.search
			loaderDraft = sidecar?.load ? stateStore.navigationDraft() : undefined
			const dependencies = new Set<string>()
			const depends = (...keys: string[]): void => {
				for (const key of keys) dependencies.add(checkDataKey(key, 'depends'))
			}
			const routeContext = { ...context, match: match!, ...validated, state: loaderDraft?.state ?? stateStore, depends }
			try {
				const data = sidecar?.load ? await sidecar.load(routeContext) : undefined
				if (data !== undefined) driveClientDeferred(data, reportDeferred, routeWork())
				props = {
					params: validated.params,
					search: validated.search,
					...(data === undefined ? {} : { data }),
				}
				head = sidecar?.head?.({ ...routeContext, data }) ?? {}
				layoutDeclared = { ...groupLayoutProps(), ...resolveLayoutProps(sidecar?.layoutProps, { ...routeContext, data }) }
				pageTheme = pinnedTheme(themeConfig, sidecar?.theme, `Route ${route!.id}`)
				pageKeys = [...dependencies]
			} catch (error) {
				if (!onLoaderError || context.signal.aborted || disposed) throw error
				stream.data?.('error')
				onLoaderError(error)
			}
		}
		if (!route) {
			// A URL without a route shows app/error.meeko inside the root layouts, as the server answers it.
			errorPage = appError!.file
			props = { status: 404, message: 'NOT_FOUND' }
			// On the first load this is already the document of the URL: a static host sent the shell of
			// another route, and loading it again would answer the same one, forever.
			if (options.serverData && !options.loadRoute && !initialLoad) {
				// Server middleware, files or redirects may own a URL without a page
				// route. Probing it with a fetch would run GET side effects twice and
				// break cross-origin redirects, so the browser loads it as a document;
				// the server answers app/error.meeko when nothing else does.
				if (context.signal.aborted || disposed) return false
				loadDocument(() => browser.location.assign(context.url.href))
				return false
			}
		} else if (route.render === 'client') {
			const loadSidecar = options.loadClientRoute ?? options.loadRoute
			if (!route.sidecar || !loadSidecar) throw new Error(`Route ${route.id} renders in the browser but its client sidecar cannot be loaded`)
			const sidecar = await loadSidecar(route.sidecar)
			if (context.signal.aborted || disposed) return
			// A failed browser loader shows the nearest +error.meeko (or app/error.meeko) inside the route's layouts.
			const routeError = route.error ?? appError?.file
			await runSidecar(
				sidecar,
				routeError
					? (error) => {
							const failure = errorPageProps(error)
							if (failure.status >= 500) reportErrorPage(error, stream.outcome)
							loaderDraft = undefined
							props = failure
							head = {}
							errorPage = routeError
							layoutDeclared = groupLayoutProps()
						}
					: undefined,
			)
		} else if (options.serverData && !options.loadRoute) {
			// The code of the page and of the layouts it adds downloads while its data is requested, not
			// after it: `createTree` awaits the same imports below, where a failed one is reported.
			for (const file of [route.file, ...route.layouts.slice(Math.min(context.retainedLayouts, layouts.length))]) void loadPage(file, () => true).catch(() => {})
			// A static host serves each page's payload as a file next to its index.html.
			// The response a link prefetched for this URL, once, or the request of every navigation.
			const response = await (takeDataPrefetch(context.url, context.signal) ?? requestPayload(context.url, context.signal))
			// A loader or middleware redirect: follow it instead of this navigation. A browser fetch
			// reports a followed redirect; a custom fetch may hand back the 3xx response itself.
			const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
			const redirect = response.redirected && response.url ? new URL(response.url) : location ? new URL(location, context.url) : undefined
			// A static host redirects files, not pages: the browser loads the page itself instead.
			if (redirect && options.serverData === 'static') {
				void response.body?.cancel().catch(() => {})
				if (context.signal.aborted || disposed) return false
				loadDocument(() => browser.location.assign(context.url.href))
				return false
			}
			if (redirect) {
				void response.body?.cancel().catch(() => {})
				if (context.signal.aborted || disposed) return false
				if (redirect.href === context.url.href) throw new Error('Route data redirected to the same URL')
				followRedirect(redirect, 'Route data')
				return false
			}
			// The page failed on the server (a guard, its loader, notFound()): the nearest error page, as in SSR.
			const failedPage = response.ok ? undefined : (route.error ?? appError?.file)
			const failure = failedPage ? await routeFailure(response) : undefined
			if (context.signal.aborted || disposed) return
			if (failure) {
				if (failure.status >= 500) reportErrorPage(new Error(`Route data request failed: HTTP ${response.status}`), stream.outcome)
				serverCsrfToken = response.headers.get('x-meeko-csrf-token')
				props = failure
				errorPage = failedPage
				layoutDeclared = groupLayoutProps()
			} else {
				if (!response.ok) throw new Error(`Route data request failed: HTTP ${response.status}`)
				// A server that does not speak Meeko's protocol (a static host serving the prerendered
				// index.html, a proxy or a CDN) answers with the document: load it instead of failing.
				if ((response.headers.get('content-type') ?? '').toLowerCase().startsWith('text/html')) {
					void response.body?.cancel().catch(() => {})
					if (context.signal.aborted || disposed) return false
					// History navigation already shows this URL: load it in place of its entry.
					loadDocument(() => (browser.location.href === context.url.href ? browser.location.replace(context.url.href) : browser.location.assign(context.url.href)))
					return false
				}
				serverCsrfToken = response.headers.get('x-meeko-csrf-token')
				let payload: HydrationPayload
				// A stream route answers ndjson: the payload line commits, later lines settle deferred values.
				if ((response.headers.get('content-type') ?? '').startsWith('application/meeko+ndjson')) {
					if (!response.body) throw new Error('Empty Meeko navigation stream')
					// Superseded before the commit (navigation signal) or after it (next commit or dispose).
					lines = ndjsonLines(response.body, routeWork())
					const line = await lines.next()
					if (line.done) throw new Error('Empty Meeko navigation stream')
					payload = readPayload(line.value)
				} else payload = readPayload(await response.text())
				if (payload.route !== route.id) throw new Error('Meeko route data mismatch')
				if (context.signal.aborted || disposed) return
				// The code of this tab cannot paint it. When the document load is refused, it is tried anyway.
				if (fromAnotherBuild(payload) && loadTargetDocument(context, initialLoad)) return false
				navigationDeferred = placePayloadDeferred(payload.props, payload.deferred)
				serverSharedState = payload.sharedState
				serverData = payload.resources
				serverFailures = payload.resourceErrors
				pageKeys = payload.keys
				props = payload.props
				routeParams = payload.props.params as Record<string, unknown>
				routeSearch = payload.props.search as Record<string, unknown>
				head = payload.head
				layoutDeclared = payload.layoutProps ?? groupLayoutProps()
				pageTheme = pinnedTheme(themeConfig, payload.theme, `Route ${route.id}`)
			}
		} else {
			const sidecar = route.sidecar && options.loadRoute ? await options.loadRoute(route.sidecar) : undefined
			await runSidecar(sidecar)
		}
		await prepared
		if (context.signal.aborted || disposed) return
		const target = routeSnapshot(context.url, route?.id ?? null, routeParams, routeSearch, true)
		const retained = Math.min(context.retainedLayouts, layouts.length)
		const namedLayout = (): TreeLayout => ({ record: route ? route.layout : appError?.layout, declared: layoutDeclared })
		let nextProps = reactiveProps(props)
		let next = await createTree(route ? route.layouts : appError!.layouts, nextProps.props, loadTarget, retained, errorPage ?? route!.file, namedLayout(), layouts)
		if (context.signal.aborted || disposed) return
		// The new page and its components load their top-level data awaits before the commit, while
		// the previous page stays visible. These passes are dry, like SSR: a throwaway state keeps them
		// from touching the app, no effect runs, no socket connects and no onMounted or browser
		// continuation starts. A tree whose compiled modules have no data await skips them.
		const prepare = async (tree: typeof next): Promise<ResourceScope> => {
			const scope = new ResourceScope('collect', serverData, context.signal, serverFailures)
			if (!tree.modules.some((module) => mayAwaitData(module))) return scope
			const preview = loaderDraft ? loaderDraft.state.snapshot() : { ...serverSharedState, ...stateStore.snapshot() }
			await renderWithSuspense(
				() => {
					scope.beginPass()
					// The layouts that stay are not rendered again: the tree reads their contexts from the outlet it will mount in.
					const owner = layouts[retained - 1]?.outletOwner
					return runDry(() =>
						withResourceScope(scope, () =>
							withOwner(owner, () =>
								withStateStore(new StateStore(preview), () => {
									// The dry pass already sees the route it is loading, as the commit will.
									provideRoute(fixedRoute(target, resolveLink))
									// A navigation requests its data: what the application cached is for what mounts later.
									provideResourceCache(new ResourceCache())
									if (!owner) {
										provideBrowserWindow(browser)
										plugins.apply()
									}
									const render = () => withIdRoot(options.document?.idPrefix, () => tree.component.renderWithState({}))
									if (!owner) return render()
									// What the layouts that stay derive from their route follows it too, only for this pass.
									const current = committedRoute.current()
									return previewDry(
										() => committedRoute.set(target),
										() => committedRoute.set(current),
										render,
									)
								}),
							),
						),
					)
				},
				{ signal: context.signal },
			)
			return scope
		}
		let pageData: ResourceScope
		try {
			pageData = await prepare(next)
		} catch (error) {
			if (context.signal.aborted || disposed) return
			stream.data?.('error')
			// A failed data await shows the nearest +error.meeko (or app/error.meeko) inside the layouts, like a loader failure.
			const routeError = errorPage === undefined ? (route?.error ?? appError?.file) : undefined
			if (!routeError) throw error
			const failure = errorPageProps(error)
			if (failure.status >= 500) reportErrorPage(error, stream.outcome)
			loaderDraft = undefined
			props = failure
			head = {}
			errorPage = routeError
			layoutDeclared = groupLayoutProps()
			nextProps = reactiveProps(props)
			next = await createTree(route ? route.layouts : appError!.layouts, nextProps.props, loadTarget, retained, routeError, namedLayout(), layouts)
			if (context.signal.aborted || disposed) return
			pageData = await prepare(next)
		}
		if (context.signal.aborted || disposed) return
		stream.data?.('ready')
		const committedData = new ResourceScope('read', Object.fromEntries(pageData.loadedData()), undefined, pageData.toleratedFailures())
		// A region that the loaded data does not cover, such as an if: that an onMounted shows, mounts once its own data loads.
		// onMounted callbacks of the new tree run once the commit has finished.
		const commit = () =>
			withResourceScope(committedData, () =>
				lateRender(() =>
					mountBatch(() => {
						commitTree()
						// The URL of the new page is in the history before its onMounted callbacks run.
						context.commitHistory?.()
					}),
				),
			)
		const commitTree = () => {
			if (retained) {
				const outlet = layouts[retained - 1]!.outlet
				const previous = outlet.value
				const previousRoute = committedRoute.current()
				// A named layout that stays receives the new page's props in the same batch: nothing of
				// the previous page's stays. One created by the new tree already has them.
				const keptSlot = next.writer.slot && !next.layouts.some((layout) => layout.slot === next.writer.slot) ? next.writer.slot : undefined
				const restoreSlot = keptSlot?.save()
				// One batch, outlet first: the outlet releases the previous page before any effect
				// that reads the route runs, and the new page renders with the new route.
				try {
					withStateStore(stateStore, () =>
						batch(() => {
							keptSlot?.reset(next.declared, next.writer.owner)
							outlet.value = inOutlet(layouts[retained - 1]!, next.component)
							committedRoute.set(target)
						}),
					)
				} catch (error) {
					// The outlet binding restores and rehydrates its previous page; only
					// a failed restoration leaves a region that needs a full reload.
					if (hasRegionRecoveryFailure(error)) recoverCommitFailure(error)
					try {
						withStateStore(stateStore, () =>
							batch(() => {
								restoreSlot?.()
								outlet.value = previous
								committedRoute.set(previousRoute)
							}),
						)
					} catch (restoreError) {
						recoverCommitFailure(new AggregateError([error, restoreError], 'Meeko navigation could not restore the previous outlet'))
					}
					throw error
				}
				layouts = [...layouts.slice(0, retained), ...next.layouts]
				stableUrl = context.url.href
				// What the new page wrote with useLayout() while it rendered.
				withStateStore(stateStore, () => next.writer.activate())
				return
			}
			// A new tree reads its own route; the previous one keeps its values until it is released.
			const nextRoute = liveRoute(target, resolveLink)
			const rendered = withStateStore(stateStore, () => {
				provideRoute(nextRoute.state)
				provideBrowserWindow(browser)
				plugins.apply()
				return withIdRoot(options.document?.idPrefix, () => next.component.renderWithState({}))
			})
			// Hydrate the next view after the committed one, between private markers,
			// so a failure leaves the visible route and its bindings untouched.
			const document = options.root.ownerDocument
			const start = document.createComment('meeko:navigation')
			const end = document.createComment('/meeko:navigation')
			options.root.append(start, end)
			let nextRelease: () => void
			try {
				options.root.insertBefore(parseRegionHtml(options.root, rendered.html), end)
				nextRelease = hydrateApp(nextRoute.state, () => withIdRoot(options.document?.idPrefix, () => next.component.hydrateScope({ root: options.root, start, end }, {}, rendered.state)))
			} catch (error) {
				for (let node: ChildNode | null = start; node;) {
					const following: ChildNode | null = node === end ? null : node.nextSibling
					node.remove()
					node = following
				}
				throw error
			}
			const previousRelease = release
			release = nextRelease
			committedRoute = nextRoute
			routeGeneration.value++
			layouts = next.layouts
			stableUrl = context.url.href
			// The layout hydrated with the declared props; what the page wrote while it rendered applies now.
			withStateStore(stateStore, () => next.writer.activate())
			while (options.root.firstChild && options.root.firstChild !== start) options.root.firstChild.remove()
			// The new route is committed; a cleanup failure of the old one is observed, not rolled back.
			try {
				previousRelease()
			} catch (error) {
				reportNavigationError(browser, error, observeNavigationError)
			}
		}
		// The head changes once per commit: the entries of the released page leave, the new page's
		// arrive and the route head is replaced.
		const commitWithToken = () =>
			documentHead.hold(() => {
				const restoreToken = serverCsrfToken === null ? undefined : applyCsrfToken(browser, serverCsrfToken)
				// Before the commit: the new page renders with its theme.
				const restoreTheme = theme?.pin(errorPage === undefined ? pageTheme : undefined)
				try {
					commit()
				} catch (error) {
					restoreTheme?.()
					try {
						restoreToken?.()
					} catch (restoreError) {
						throw new AggregateError([error, restoreError], 'Meeko navigation and CSRF recovery failed', { cause: restoreError })
					}
					throw error
				}
				// notFound(), a loader or data failure, or app/error.meeko for a URL without a route.
				if (errorPage === undefined) documentHead.setRoute(routeHeadInput(head), context.url.pathname)
				else documentHead.setRoute(routeHeadInput(head), undefined, errorTitleEntry(ERROR_PAGE_TITLE, (route ? route.layouts : appError!.layouts).length))
			})
		const committed = await viewTransitions.commit(
			() => {
				// The server's word on the session for this request, applied with the commit that brings its token.
				if (serverSharedState) auth.receive(serverSharedState[AUTH_STATE_KEY])
				if (serverSharedState) stateStore.seedForNavigation(serverSharedState, commitWithToken)
				else if (loaderDraft) loaderDraft.commit(commitWithToken)
				else commitWithToken()
				context.settleScroll?.()
			},
			context.signal,
			!initialLoad && (context.viewTransition ?? options.viewTransitions ?? false),
		)
		if (!committed) return false
		committedPage = { url: context.url, route, error: errorPage !== undefined, props: nextProps, keys: errorPage === undefined ? pageKeys : [] }
		commits++
		pageEdits.commit()
		resourceCache.merge(pageData.loadedData())
		// The previous route is gone: stop reading its stream, then read this one's.
		stream.committed = true
		activeStream?.abort()
		activeStream = stream.control
		if (navigationDeferred) consumeStream(lines, navigationDeferred, stream.control?.signal)
	}
	/** The refresh of the committed page's data in flight; a navigation or a newer refresh aborts it. */
	let refreshControl: AbortController | undefined
	/**
	 * Runs the loader of the committed page again and replaces its data in place: the page and its
	 * components stay mounted and only what reads the data updates, together with the head. A
	 * redirect, a `404` or a page that no longer matches loads the URL as a navigation instead.
	 */
	const refreshRoute = async (): Promise<void> => {
		const page = committedPage
		// A navigation in flight loads the data it shows; an error page has no loader to rerun.
		if (disposed || pending.value || page.error || !page.route) return
		refreshControl?.abort()
		const control = new AbortController()
		refreshControl = control
		const generation = commits
		const route = page.route
		const current = (): boolean => !control.signal.aborted && !disposed && generation === commits
		const reload = (): void => {
			if (current()) void navigator.navigate(page.url.href, { replace: true }).catch((error: unknown) => reportNavigationError(browser, error, observeNavigationError))
		}
		try {
			let props: Record<string, unknown>
			let head: PageHead = {}
			let keys: readonly string[] = []
			let token: string | null = null
			let sharedState: Record<string, unknown> | undefined
			let draft: ReturnType<StateStore['navigationDraft']> | undefined
			let deferred: ReadonlyMap<number, DeferredInternals> | undefined
			let lines: AsyncGenerator<string> | undefined
			let streamControl: AbortController | undefined
			let resources: Record<string, unknown> = {}
			if (route.render === 'client' || !options.serverData || options.loadRoute) {
				const loadSidecar = route.render === 'client' ? (options.loadClientRoute ?? options.loadRoute) : options.loadRoute
				const sidecar = route.sidecar && loadSidecar ? await loadSidecar(route.sidecar) : undefined
				if (!current()) return
				const match = matchRoute(options.routes, page.url.pathname)
				if (!match || match.route.id !== route.id) return reload()
				const validated = await validatePageInputs(sidecar, match.params, pageSearchObject(page.url.searchParams))
				const dependencies = new Set<string>()
				draft = sidecar?.load ? stateStore.navigationDraft() : undefined
				const routeContext = {
					url: page.url,
					match,
					signal: control.signal,
					retainedLayouts: layouts.length,
					...validated,
					state: draft?.state ?? stateStore,
					depends: (...added: string[]): void => {
						for (const key of added) dependencies.add(checkDataKey(key, 'depends'))
					},
				} satisfies ClientRouteContext
				const data = sidecar?.load ? await sidecar.load(routeContext) : undefined
				if (!current()) return
				if (data !== undefined) driveClientDeferred(data, reportDeferred, control.signal)
				props = { params: validated.params, search: validated.search, ...(data === undefined ? {} : { data }) }
				head = sidecar?.head?.({ ...routeContext, data }) ?? {}
				keys = [...dependencies]
			} else {
				const response = await requestPayload(page.url, control.signal)
				const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
				const redirect = response.redirected && response.url ? new URL(response.url) : location ? new URL(location, page.url) : undefined
				if (redirect || response.status === 404 || (response.headers.get('content-type') ?? '').toLowerCase().startsWith('text/html')) {
					// The data now redirects (the record was deleted) or is gone: the navigation shows what the URL is now.
					void response.body?.cancel().catch(() => {})
					return reload()
				}
				if (!response.ok) throw new Error(`Route data refresh failed: HTTP ${response.status}`)
				token = response.headers.get('x-meeko-csrf-token')
				let payload: HydrationPayload
				if ((response.headers.get('content-type') ?? '').startsWith('application/meeko+ndjson')) {
					if (!response.body) throw new Error('Empty Meeko navigation stream')
					streamControl = new AbortController()
					const stop = (): void => streamControl!.abort()
					control.signal.addEventListener('abort', stop, { once: true })
					lines = ndjsonLines(response.body, streamControl.signal)
					const line = await lines.next()
					if (line.done) throw new Error('Empty Meeko navigation stream')
					control.signal.removeEventListener('abort', stop)
					payload = readPayload(line.value)
				} else payload = readPayload(await response.text())
				if (!current()) {
					streamControl?.abort()
					return
				}
				if (payload.route !== route.id) return reload()
				// Data of another build is applied too. Nobody asked to leave, and what a new document would lose
				// (an open dialog, a selection) cannot be told from here: the next navigation loads it.
				deferred = placePayloadDeferred(payload.props, payload.deferred)
				props = payload.props
				head = payload.head
				keys = payload.keys
				sharedState = payload.sharedState
				resources = payload.resources
			}
			const apply = (): void => {
				const restoreToken = token === null ? undefined : applyCsrfToken(browser, token)
				try {
					// Same route, same params: the page keeps its params and search, and receives its new data.
					const previous = untrack(() => ({ ...page.props.props }))
					withStateStore(stateStore, () => page.props.update({ ...props, params: previous.params ?? props.params, search: previous.search ?? props.search }))
				} catch (error) {
					restoreToken?.()
					throw error
				}
				documentHead.setRoute(routeHeadInput(head), page.url.pathname)
			}
			documentHead.hold(() => {
				if (sharedState) auth.receive(sharedState[AUTH_STATE_KEY])
				if (sharedState) stateStore.seedForNavigation(sharedState, apply)
				else if (draft) draft.commit(apply)
				else apply()
			})
			page.keys = keys
			resourceCache.merge(new Map(Object.entries(resources)))
			if (deferred) {
				// The stream of the previous data is over: its values were replaced.
				if (streamControl) {
					activeStream?.abort()
					activeStream = streamControl
				}
				consumeStream(lines, deferred, streamControl?.signal)
			}
		} catch (error) {
			if (!current()) return
			// The previous data stays on screen; the failure reaches the application's observer.
			reportNavigationError(browser, error, observeNavigationError)
		} finally {
			if (refreshControl === control) refreshControl = undefined
		}
	}
	const releaseRouteData = registerDataDependent({ keys: () => committedPage.keys, refresh: refreshRoute })
	/** Whether a new document would bring the code that `error` misses; offline, it would only replace the page with the browser's error. */
	const missesChunk = (error: unknown): boolean => !disposed && isMissingChunk(error) && browser.navigator?.onLine !== false
	/**
	 * Loads the target as a document when the code of its route is gone, because a deployment replaced
	 * the files this tab knows: the new document brings the new ones. Once per URL in a short window.
	 */
	const recoverMissingChunk = (error: unknown, context: RenderContext, initialLoad: boolean): boolean => {
		if (context.signal.aborted || !missesChunk(error)) return false
		if (initialLoad && reloading) {
			void reloading.then(() => {
				if (!disposed) reportNavigationError(browser, error, observeNavigationError)
			})
			return true
		}
		return loadTargetDocument(context, initialLoad, error)
	}
	const loadTargetDocument = (context: RenderContext, initialLoad: boolean, reason?: unknown): boolean => {
		const target = context.url.href
		// Nobody asked to leave the first document.
		if (initialLoad && documentUsed(browser)) return false
		if (!claimDocumentLoad(browser, target)) return false
		if (browser.location.href !== target) {
			documentRequested = true
			loadDocument(() => browser.location.assign(target))
			return true
		}
		// The entry already shows the target (a traversal or the first load). The router first puts the
		// committed URL back; without that, replacing a URL with a fragment by itself would only scroll.
		const navigation = navigationCount
		browser.setTimeout(() => {
			if (disposed || navigation !== navigationCount) return
			if (browser.location.href !== target) {
				documentRequested = true
				return loadDocument(() => browser.location.replace(target))
			}
			void requestDocument(leaveAccepted).then(() => {
				if (!disposed && reason !== undefined) reportNavigationError(browser, reason, observeNavigationError)
			})
		}, 0)
		return true
	}
	/**
	 * Loads the document again to repair what fails with `error` inside the page. Nobody asked to leave
	 * it, so it only does when that loses nothing: no leave guard is active, nothing was typed in it
	 * and no navigation is on its way. `error` is reported if the new document does not come, unless
	 * whoever asked fails with it (`report`).
	 */
	const replaceDocument = (error: unknown, report = true): boolean => {
		// Other parts of the page fail for the same reason while the new document arrives.
		if (documentRequested) return true
		if (pending.value || pageEdits.any() || leaveGuards.blocking() || !claimDocumentLoad(browser, browser.location.href)) return false
		void requestDocument(false).then(() => {
			if (report && !disposed) reportNavigationError(browser, error, observeNavigationError)
		})
		return true
	}
	/** A `load:lazy` component whose code is gone. */
	const recoverLazyChunk = (error: unknown): boolean => missesChunk(error) && replaceDocument(error)
	/** The same for `resolveComponent` and `defineLazyComponents`, whose load fails by itself if this document stays. */
	const recoverModule = (error: unknown): Promise<void> | undefined => (missesChunk(error) && replaceDocument(error, false) ? new Promise((resolve) => documentWaits.add(resolve)) : undefined)
	// A stylesheet that the server linked fails without stopping anything: the page hydrates meanwhile.
	stylesheets.onLinkedMissing(() => (navigated || browser.location.href !== initialUrl.href || leaveGuards.blocking() ? undefined : reloadFirst()))
	const releaseModuleRecovery = onFailedModuleLoad(recoverModule)
	/** The browser brought this document back from its back/forward cache: the one it asked for is not coming. */
	const onDocumentRestored = (event: PageTransitionEvent): void => {
		if (event.persisted) keepDocument()
	}
	browser.addEventListener('pageshow', onDocumentRestored)
	const run = async (context: RenderContext): Promise<void | boolean> => {
		// A navigation brings the data of its page: a refresh of the previous one stops.
		refreshControl?.abort()
		viewTransitions.skip()
		const trace = traceNavigation(browser, context.match?.route.id ?? null)
		const token = ++navigationCount
		leaveAccepted = redirectAccepted
		leaveGuards.letGo(false)
		// Only this URL may use the data a link prefetched; that of any other is dropped.
		if (dataPrefetch && dataPrefetch.key !== dataPrefetchKey(context.url)) discardDataPrefetch()
		const initialLoad = initialClientLoad
		initialClientLoad = false
		if (!initialLoad) {
			navigated = true
			// The document of the page that the person leaves would come over the one they go to.
			if (documentLoad) discardDataPrefetch()
			documentLoad?.cancel()
		}
		pending.value = true
		// Only a click passes its link: a programmatic navigation or a history traversal marks no link.
		const link = clickedLink
		clickedLink = undefined
		markNavigation(true, link)
		const outcome: NavigationOutcome = {}
		let endLoad: LoadEnd | undefined
		try {
			if (!initialLoad && !(await plugins.beforeNavigate(context.url, context.match?.route.id ?? null))) {
				trace?.finish('cancel')
				return false
			}
			if (!initialLoad && !leaveAccepted && leaveGuards.blocking()) {
				// The application waits for the user, not for a page.
				pending.value = false
				markNavigation(false)
				const leave = await leaveGuards.allow()
				if (!leave || context.signal.aborted) {
					trace?.finish('cancel')
					return false
				}
				leaveAccepted = true
				pending.value = true
				markNavigation(true, link)
			}
			endLoad = plugins.startLoad?.({ kind: 'navigation', key: context.match?.route.id ?? '404', refreshing: false })
			// Requested with the code and the data of the page, not before them; the first load's is part of `setup`.
			const prepared = initialLoad ? undefined : plugins.prepareRoute(context.url, context.match?.route.id ?? null)
			// A navigation that ends without rendering never awaits it.
			prepared?.catch(() => {})
			const result = await renderRoute(context, initialLoad, prepared, outcome, trace)
			const cancelled = context.signal.aborted || disposed || result === false
			trace?.finish(cancelled ? 'cancel' : 'commit')
			if (cancelled) endLoad?.('cancel')
			else if (outcome.failure) endLoad?.('error', outcome.failure.error)
			else endLoad?.('done')
			return result
		} catch (error) {
			if (recoverMissingChunk(error, context, initialLoad)) {
				trace?.finish('cancel')
				endLoad?.('cancel')
				return false
			}
			trace?.finish(context.signal.aborted ? 'cancel' : 'error')
			if (context.signal.aborted) endLoad?.('cancel')
			else endLoad?.('error', error)
			throw error
		} finally {
			if (token === navigationCount) {
				pending.value = false
				markNavigation(false)
				// What the navigation did not use belongs to the page it left.
				discardDataPrefetch()
			}
		}
	}
	const navigator = createAppNavigator(options.routes, run, browser, observeNavigationError, appError ? { layouts: appError.layouts, hydrated: !initial, render: run } : undefined, syncUrl, shellRoute?.layouts)
	ready = navigator.navigate
	resolveReady(ready)
	/** El `<a href>` más cercano de un evento, que puede ser el propio destino o uno de sus ancestros. */
	const anchorOf = (target: EventTarget | null): HTMLAnchorElement | undefined => {
		if (!target || !('closest' in target) || typeof target.closest !== 'function') return undefined
		return (target.closest('a[href]') as HTMLAnchorElement | null) ?? undefined
	}
	/** El destino de un enlace que el router navegaría (mismo origen, sin descarga ni otro `target`, con ruta), o `undefined`. */
	const internalLink = (anchor: HTMLAnchorElement): { url: URL; match: NonNullable<ReturnType<typeof matchRoute>> } | undefined => {
		if (anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return undefined
		let url: URL
		try {
			url = new URL(anchor.href, browser.location.href)
		} catch {
			return undefined
		}
		if (url.origin !== browser.location.origin) return undefined
		// A fragment of the current page (`#section`) is the browser's: it scrolls without a navigation.
		if (url.hash && sameDocument(url, new URL(browser.location.href))) return undefined
		const match = matchRoute(options.routes, url.pathname)
		return match ? { url, match } : undefined
	}
	const onClick = (event: MouseEvent) => {
		if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
		const anchor = anchorOf(event.target)
		const link = anchor && internalLink(anchor)
		if (!anchor || !link) return
		event.preventDefault()
		const transition = anchor.getAttribute('data-meeko-view-transition')
		// `run` reads the link synchronously; a navigation that never reaches it leaves no link behind.
		clickedLink = anchor
		try {
			void navigator.navigate(link.url.href, transition === 'false' || transition === 'true' ? { viewTransition: transition === 'true' } : {}).catch((error: unknown) => reportNavigationError(browser, error, observeNavigationError))
		} finally {
			clickedLink = undefined
		}
	}
	browser.document.addEventListener('click', onClick)
	const releaseClicks = viewTransitions.keepClicks()
	/** The CSRF token of the session, which a login or a logout rotates. */
	const sessionToken = (): string | null => browser.document.querySelector('meta[name="meeko-csrf-token"]')?.getAttribute('content') ?? null
	// A form submission is an action of its own: what was prefetched before it may be stale.
	const onSubmit = (): void => discardDataPrefetch()
	browser.document.addEventListener('submit', onSubmit, { capture: true })
	const releaseDataChanges = watchDataChanges(discardDataPrefetch)
	/**
	 * Requests ahead of its click the navigation data of a link with `data-meeko-prefetch="data"`:
	 * the same request the navigation makes, only for routes whose data comes from the server or a
	 * static payload file. A browser loader never runs ahead: it may have effects of its own.
	 */
	const prefetchData = (anchor: HTMLAnchorElement, link: { url: URL; match: RouteMatch }): void => {
		if (anchor.getAttribute('data-meeko-prefetch') !== 'data' || !options.serverData || options.loadRoute || link.match.route.render === 'client' || pending.value) return
		const key = dataPrefetchKey(link.url)
		// The page on screen already has its data, and a request in flight or a response is reused.
		if (key === dataPrefetchKey(committedPage.url) || dataPrefetch?.key === key) return
		discardDataPrefetch()
		const control = new AbortController()
		const drop = (): undefined => {
			if (dataPrefetch?.control === control) discardDataPrefetch()
			return undefined
		}
		// Only a payload the navigation would commit is kept: a redirect, an error, a 404 or a document
		// is dropped without following it, and the click then makes its own request.
		const response = new Promise<Response>((resolve) => resolve(requestPayload(link.url, control.signal))).then((answer) => {
			if (answer.ok && !answer.redirected && !(answer.headers.get('content-type') ?? '').toLowerCase().startsWith('text/html')) return answer
			void answer.body?.cancel().catch(() => {})
			return drop()
		}, drop)
		dataPrefetch = { key, control, response, session: sessionToken(), timer: browser.setTimeout(drop, dataPrefetchTtl) }
	}
	/**
	 * The prefetched response of `url`, at most once: the navigation takes the request in flight or its
	 * response, and its own cancellation cancels it. `undefined` when there is none, or when the
	 * session changed since: the navigation then makes its usual request.
	 */
	const takeDataPrefetch = (url: URL, signal: AbortSignal): Promise<Response> | undefined => {
		const entry = dataPrefetch
		if (!entry || entry.key !== dataPrefetchKey(url)) return undefined
		dataPrefetch = undefined
		browser.clearTimeout(entry.timer)
		if (entry.session !== sessionToken() || signal.aborted) {
			entry.control.abort()
			return undefined
		}
		signal.addEventListener('abort', () => entry.control.abort(signal.reason), { once: true })
		return entry.response.then((response) => response ?? requestPayload(url, signal))
	}
	// The code of a route starts downloading when the reader points at one of its links, before the
	// click. Only the imports of the page and its layouts: no loader runs and no data is requested.
	// The route of the first render is already loaded.
	const prefetched = new Set<string>(initial && !payload.error ? [initial.route.id] : [])
	const prefetchRoute = (anchor: HTMLAnchorElement): void => {
		if (disposed || anchor.getAttribute('data-meeko-prefetch') === 'false' || saveDataActive(browser)) return
		const link = internalLink(anchor)
		if (!link) return
		prefetchData(anchor, link)
		const route = link.match.route
		if (prefetched.has(route.id)) return
		prefetched.add(route.id)
		// A failed import is retried by the next intent, and reported by the navigation that needs it.
		const failed = (): void => void prefetched.delete(route.id)
		plugins.prepareRoute(link.url, route.id).catch(failed)
		for (const file of [route.file, ...route.layouts]) loadPage(file, () => true).catch(failed)
	}
	let hoverAnchor: HTMLAnchorElement | undefined
	let hoverTimer: ReturnType<Window['setTimeout']> | undefined
	const cancelHover = (): void => {
		if (hoverTimer !== undefined) browser.clearTimeout(hoverTimer)
		hoverTimer = undefined
		hoverAnchor = undefined
	}
	/** A resting pointer waits a moment, so crossing a link on the way elsewhere downloads nothing. */
	const onHover = (event: Event): void => {
		const anchor = anchorOf(event.target)
		if (!anchor || anchor === hoverAnchor) return
		cancelHover()
		hoverAnchor = anchor
		hoverTimer = browser.setTimeout(() => {
			hoverTimer = undefined
			prefetchRoute(anchor)
		}, prefetchHoverDelay)
	}
	const onHoverEnd = (event: Event): void => {
		const anchor = anchorOf(event.target)
		const next = (event as MouseEvent).relatedTarget
		if (anchor && anchor === hoverAnchor && !(next && 'nodeType' in next && anchor.contains(next as Node))) cancelHover()
	}
	/** Keyboard focus and the start of a touch or press are intent already: there is nothing to wait for. */
	const onIntent = (event: Event): void => {
		cancelHover()
		const anchor = anchorOf(event.target)
		if (anchor) prefetchRoute(anchor)
	}
	const intentEvents = ['focusin', 'pointerdown', 'touchstart'] as const
	browser.document.addEventListener('mouseover', onHover, { passive: true })
	browser.document.addEventListener('mouseout', onHoverEnd, { passive: true })
	for (const type of intentEvents) browser.document.addEventListener(type, onIntent, { passive: true })
	if (clientFirst) {
		// Every layout is retained, so the commit fills the deepest empty outlet
		// (or the empty root without layouts) exactly like a later navigation.
		try {
			await navigator.navigate(browser.location.href, { replace: true })
		} catch (error) {
			reportNavigationError(browser, error, observeNavigationError)
		}
	}
	markHydrated(browser)
	return {
		navigate: navigator.navigate,
		state: stateStore,
		dispose() {
			if (disposed) return
			disposed = true
			releaseRouteData()
			leaveGuards.dispose()
			pageEdits.dispose()
			releaseModuleRecovery()
			documentLoad?.cancel()
			stylesheets.dispose()
			browser.removeEventListener('pageshow', onDocumentRestored)
			refreshControl?.abort()
			viewTransitions.skip()
			releaseClicks()
			// The document keeps the head of the last page.
			documentHead.dispose()
			navigator.dispose()
			markNavigation(false)
			stopChunks()
			activeStream?.abort()
			recovery.dispose()
			browser.document.removeEventListener('click', onClick)
			browser.document.removeEventListener('submit', onSubmit, { capture: true })
			releaseDataChanges()
			discardDataPrefetch()
			cancelHover()
			browser.document.removeEventListener('mouseover', onHover)
			browser.document.removeEventListener('mouseout', onHoverEnd)
			for (const type of intentEvents) browser.document.removeEventListener(type, onIntent)
			releaseNavigation()
			releaseManifest()
			releaseGlobalErrors()
			releaseTheme()
			releaseAuth()
			finishWithCleanup(release, () => errorChannel.clear())
		},
	}
}
