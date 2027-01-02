import type { PageRender } from '../definitions/define-page'

import { observeCallback } from '../../core/error-observer'
import { isAbortOf } from '../../shared/abort'
import { LOAD_GRACE_MS } from './document-load'
import { acceptsEntry, createScrollMemory, entryOf, scrollContainer, scrollPage } from './scroll-memory'

/**
 * Una ruta del manifiesto que comparten el renderizador del servidor y el navegador. Lo produce
 * `discoverRoutes` de `@meekojs/meeko/build`.
 *
 * @example
 * ```ts
 * import type { RouteRecord } from "@meekojs/meeko/framework";
 *
 * const route: RouteRecord = {
 *   id: "/users/[id]",
 *   file: "app/pages/users/[id].meeko",
 *   layouts: ["app/app.meeko", "app/layouts/default.meeko"],
 *   error: "app/pages/+error.meeko",
 * };
 * ```
 */
export interface RouteRecord {
	/** ID de la ruta: `/`, `/users/[id]` o `/docs/[...slug]`. */
	readonly id: string
	/** Archivo `.meeko` de la página. */
	readonly file: string
	/** Cadena de layouts, de fuera hacia dentro. */
	readonly layouts: readonly string[]
	/** `+error.meeko` más cercano, si existe. */
	readonly error?: string
	/**
	 * Módulo que exporta las opciones de ruta: un archivo `*.route.ts` o, en una página con
	 * `<script server>`, el ID de módulo `<página>.meeko?meeko-route&lang.ts`, que sólo carga el
	 * plugin de Vite de Meeko. No siempre es una ruta de archivo.
	 */
	readonly sidecar?: string
	/** Modo de render leído estáticamente del sidecar al descubrir la ruta; sin él, SSR. */
	readonly render?: PageRender
	/**
	 * Layout con nombre de `app/layouts` que envuelve la página, con su archivo (que también está en
	 * {@link RouteRecord.layouts}) y las `layoutProps` de los `+group.ts` de sus carpetas. Sin él, la
	 * página no tiene layout con nombre (`layout: false`, o sin `app/layouts/default.meeko`).
	 * @since 1.5.0
	 */
	readonly layout?: NamedLayoutRecord
	/**
	 * Archivos de los middleware con nombre de la ruta (`defineRouteMiddleware(fn, { global: false })`),
	 * en el orden en que se ejecutan después de los globales: los de sus `+group.ts`, de fuera hacia
	 * dentro, y los de la página, sin repetir. Sin él, la ruta sólo ejecuta los globales.
	 * @since 1.6.0
	 */
	readonly middleware?: readonly string[]
	/**
	 * Archivos de todos los middleware de ruta de servidor de la ruta (`app/middleware/*.server.ts`,
	 * con `defineServerRouteMiddleware`), en el orden en que se ejecutan en el servidor: los globales y
	 * después los con nombre, con la misma herencia que {@link RouteRecord.middleware}. A diferencia de
	 * `middleware`, es la cadena completa, para que un host sin cargador falle en lugar de saltarse los
	 * globales. Las rutas `render: "client"` y `"prerender"` no lo llevan, y el manifiesto del
	 * navegador tampoco.
	 * @since 1.6.0
	 */
	readonly serverMiddleware?: readonly string[]
}

/**
 * Layout con nombre de una ruta o de la página de error: su nombre (`"default"`, `"dashboard"`,
 * `"admin/panel"`), su archivo y las props estáticas que le pasan los `+group.ts` de las carpetas de
 * la página. Las `layoutProps` de la propia página se aplican encima en cada petición.
 *
 * @since 1.5.0
 * @example
 * ```ts
 * import type { NamedLayoutRecord } from "@meekojs/meeko/framework";
 *
 * const layout: NamedLayoutRecord = {
 *   name: "dashboard",
 *   file: "app/layouts/dashboard.meeko",
 *   props: { showAlert: false },
 * };
 * ```
 * @see https://meekojs.com/docs/framework#layouts-con-nombre
 */
export interface NamedLayoutRecord {
	/** Nombre del layout: su ruta bajo `app/layouts`, sin `.meeko` y con `/`. */
	readonly name: string
	/** Archivo `.meeko` del layout; es uno de los `layouts` de la ruta. */
	readonly file: string
	/** `layoutProps` de los `+group.ts` de las carpetas de la página, de fuera hacia dentro. */
	readonly props?: Readonly<Record<string, unknown>>
}

/**
 * Resultado de {@link matchRoute}: la ruta y sus parámetros ya decodificados.
 *
 * @example
 * ```ts
 * import { matchRoute } from "@meekojs/meeko/framework";
 *
 * const match = matchRoute(routes, "/users/42");
 * if (match) console.log(match.route.id, match.params.id); // "/users/[id]" "42"
 * ```
 */
export interface RouteMatch {
	/** Ruta que coincide. */
	readonly route: RouteRecord
	/** Parámetros de la URL por nombre; un catch-all une sus segmentos con `/`. */
	readonly params: Readonly<Record<string, string>>
}

/**
 * Página de error de la aplicación (`app/error.meeko`) y los layouts raíz que la rodean. Renderiza
 * las URL sin ruta y respalda las rutas sin `+error.meeko`. La devuelve `discoverErrorPage` y la
 * reciben `errorPage` de `mountClientApp`, `createFrameworkHandler` y `AppManifest`.
 *
 * @since 1.1.0
 * @example
 * ```ts
 * import type { ErrorPageRecord } from "@meekojs/meeko/framework";
 *
 * const errorPage: ErrorPageRecord = {
 *   file: "app/error.meeko",
 *   layouts: ["app/app.meeko", "app/layouts/default.meeko"],
 * };
 * ```
 * @see https://meekojs.com/docs/framework#página-de-error-de-la-aplicación-apperrormeeko
 */
export interface ErrorPageRecord {
	/** Archivo `.meeko` de la página de error. */
	readonly file: string
	/** Cadena de layouts raíz, de fuera hacia dentro: `app/app.meeko` y después el layout raíz. */
	readonly layouts: readonly string[]
	/**
	 * Layout `default` que la envuelve, si existe: una URL sin ruta se muestra con él.
	 * @since 1.5.0
	 */
	readonly layout?: NamedLayoutRecord
}

/** Manifest of the request the server is rendering; registered by the page handler. */
let serverManifest: (() => readonly RouteRecord[] | undefined) | undefined
/** Manifests of the mounted browser apps; the last mounted one is active. */
const browserManifests: (readonly RouteRecord[])[] = []

/** Lets the server renderer supply the manifest of the current request. */
export function provideServerRouteManifest(source: () => readonly RouteRecord[] | undefined): void {
	serverManifest = source
}

/** Makes `routes` the browser manifest of `href(id)` until the returned release runs. */
export function activateRouteManifest(routes: readonly RouteRecord[]): () => void {
	browserManifests.push(routes)
	let active = true
	return () => {
		if (!active) return
		active = false
		const index = browserManifests.lastIndexOf(routes)
		if (index >= 0) browserManifests.splice(index, 1)
	}
}

/** Whether this call runs inside a server request, where browser navigation does not exist. */
export function serverRequestActive(): boolean {
	return serverManifest?.() !== undefined
}

/** Manifest of the running application: the current server request, else the mounted browser app. */
export function activeRouteManifest(): readonly RouteRecord[] {
	const routes = serverManifest?.() ?? browserManifests[browserManifests.length - 1]
	if (!routes) {
		throw new Error('href(id) needs a running Meeko application (a server request or a mounted browser app); outside one, pass the manifest: href(routes, id)')
	}
	return routes
}

type Segment = { kind: 'static' | 'param' | 'rest'; value: string }

function segments(id: string): Segment[] {
	if (!id.startsWith('/')) throw new TypeError(`Route must start with /: ${id}`)
	return id
		.split('/')
		.slice(1)
		.filter(Boolean)
		.map((part, index, all) => {
			if (/^\[\.\.\.[A-Za-z_$][\w$]*\]$/.test(part)) {
				if (index !== all.length - 1) throw new TypeError(`Catch-all must be final: ${id}`)
				return { kind: 'rest', value: part.slice(4, -1) }
			}
			if (/^\[[A-Za-z_$][\w$]*\]$/.test(part)) return { kind: 'param', value: part.slice(1, -1) }
			if (part.includes('[') || part.includes(']')) throw new TypeError(`Invalid route segment: ${part}`)
			return { kind: 'static', value: part }
		})
}

function rank(id: string): number[] {
	return segments(id).map((part) => (part.kind === 'static' ? 3 : part.kind === 'param' ? 2 : 1))
}

function compareRoute(a: RouteRecord, b: RouteRecord): number {
	const left = rank(a.id)
	const right = rank(b.id)
	for (let index = 0; index < Math.max(left.length, right.length); index++) {
		const score = (right[index] ?? 0) - (left[index] ?? 0)
		if (score) return score
	}
	return a.id.localeCompare(b.id)
}

function collisionKey(id: string): string {
	return segments(id)
		.map((part) => (part.kind === 'static' ? part.value : part.kind === 'param' ? '[]' : '[...]'))
		.join('/')
}

function decodePart(part: string): string | undefined {
	try {
		const value = decodeURIComponent(part)
		return value.includes('/') || value.includes('\\') || value === '.' || value === '..' ? undefined : value
	} catch {
		return undefined
	}
}

/**
 * Crea un manifiesto de rutas inmutable: comprueba que no haya dos rutas con la misma forma de URL
 * y ordena las estáticas antes que las de parámetros y los catch-all.
 *
 * @param routes Rutas descubiertas o declaradas a mano.
 * @returns El manifiesto ordenado y congelado.
 * @throws {Error} `Route collision` si dos rutas resuelven a la misma URL.
 * @throws {TypeError} Si un ID no empieza por `/`, tiene un segmento inválido o un catch-all que no es el último.
 * @example
 * ```ts
 * import { createRouteManifest, matchRoute } from "@meekojs/meeko/framework";
 *
 * const routes = createRouteManifest([
 *   { id: "/users/[id]", file: "app/pages/users/[id].meeko", layouts: [] },
 *   { id: "/users/new", file: "app/pages/users/new.meeko", layouts: [] },
 * ]);
 * matchRoute(routes, "/users/new")?.route.id; // "/users/new"
 * ```
 */
export function createRouteManifest(routes: readonly RouteRecord[]): readonly RouteRecord[] {
	const keys = new Map<string, string>()
	for (const route of routes) {
		const key = collisionKey(route.id)
		const previous = keys.get(key)
		if (previous) throw new Error(`Route collision: ${previous} and ${route.file} both resolve to ${key || '/'}`)
		keys.set(key, route.file)
	}
	return Object.freeze([...routes].sort(compareRoute))
}

/**
 * Busca la ruta de una URL en el mismo manifiesto que usan SSR y la navegación de cliente. Decodifica
 * cada segmento y rechaza los que contienen `/`, `\`, `.` o `..`.
 *
 * @param routes Manifiesto creado con {@link createRouteManifest}.
 * @param pathname Ruta de la URL, que empieza por `/`.
 * @returns La ruta y sus parámetros, o `undefined` si ninguna coincide.
 * @example
 * ```ts
 * import { matchRoute } from "@meekojs/meeko/framework";
 *
 * const match = matchRoute(routes, new URL(request.url).pathname);
 * if (!match) return new Response("Not Found", { status: 404 });
 * ```
 */
export function matchRoute(routes: readonly RouteRecord[], pathname: string): RouteMatch | undefined {
	if (!pathname.startsWith('/')) return undefined
	const raw = pathname.split('/').slice(1).filter(Boolean)
	const path = raw.map(decodePart)
	if (path.some((part) => part === undefined)) return undefined
	for (const route of routes) {
		const pattern = segments(route.id)
		const params: Record<string, string> = {}
		let index = 0
		let matched = true
		for (const part of pattern) {
			if (part.kind === 'rest') {
				if (index === path.length) {
					matched = false
					break
				}
				params[part.value] = path.slice(index).join('/')
				index = path.length
				break
			}
			const value = path[index++]
			if (value === undefined || (part.kind === 'static' && part.value !== value)) {
				matched = false
				break
			}
			if (part.kind === 'param') params[part.value] = value
		}
		if (matched && index === path.length) return { route, params }
	}
	return undefined
}

/** Builds a URL from a manifest route and rejects absent or extra parameters. */
export function href(
	routes: readonly RouteRecord[],
	id: string,
	options: {
		params?: Readonly<Record<string, string>>
		search?: Readonly<Record<string, string | number | boolean | null | undefined>>
		hash?: string | undefined
	} = {},
): string {
	if (!routes.some((route) => route.id === id)) throw new Error(`Unknown route: ${id}`)
	const params = options.params ?? {}
	const used = new Set<string>()
	const path = segments(id).map((part) => {
		if (part.kind === 'static') return encodeURIComponent(part.value)
		const value = params[part.value]
		if (!value) throw new Error(`Missing route parameter: ${part.value}`)
		used.add(part.value)
		if (part.kind === 'rest') {
			const pieces = value.split('/')
			if (pieces.some((piece) => !piece || piece === '.' || piece === '..')) throw new Error(`Invalid catch-all parameter: ${part.value}`)
			return pieces.map(encodeURIComponent).join('/')
		}
		if (value.includes('/') || value === '.' || value === '..') throw new Error(`Invalid route parameter: ${part.value}`)
		return encodeURIComponent(value)
	})
	for (const key of Object.keys(params)) if (!used.has(key)) throw new Error(`Unknown route parameter: ${key}`)
	const url = new URL(path.length ? `/${path.join('/')}` : '/', 'http://meeko.local')
	for (const [key, value] of Object.entries(options.search ?? {})) if (value !== null && value !== undefined) url.searchParams.set(key, String(value))
	const fragment = options.hash?.replace(/^#/, '')
	return url.pathname + url.search + (fragment ? `#${fragment}` : '')
}

/**
 * Lo que recibe el callback de render de {@link createNavigator} en cada navegación.
 *
 * @example
 * ```ts
 * import { createNavigator } from "@meekojs/meeko/framework";
 * import type { NavigationContext } from "@meekojs/meeko/framework";
 *
 * async function render({ url, match, signal, retainedLayouts }: NavigationContext): Promise<boolean> {
 *   const response = await fetch(url, { signal, headers: { accept: "application/meeko+json" } });
 *   if (signal.aborted) return false;
 *   console.log(match.route.id, retainedLayouts, await response.json());
 *   return true;
 * }
 * const navigator = createNavigator(routes, render);
 * ```
 */
export interface NavigationContext {
	/** Sobrescribe la opción global de View Transitions para esta navegación. */
	readonly viewTransition?: boolean
	/** URL de destino. */
	readonly url: URL
	/** Ruta de destino y sus parámetros. */
	readonly match: RouteMatch
	/** Se aborta cuando otra navegación sustituye a esta. */
	readonly signal: AbortSignal
	/** Longitud del prefijo común con la cadena de layouts de la ruta anterior, que se conserva. */
	readonly retainedLayouts: number
}

/** Opciones de {@link Navigator.navigate}. */
export interface NavigatorOptions {
	replace?: boolean
	viewTransition?: boolean
	/** Cambia la query o el fragmento de la URL sin renderizar: la página sigue montada, también con atrás y adelante. */
	shallow?: boolean
}

/**
 * Navegador de bajo nivel que devuelve {@link createNavigator}.
 *
 * @example
 * ```ts
 * const navigator = createNavigator(routes, render);
 * await navigator.navigate("/users/42");
 * await navigator.navigate("/users/43", { replace: true });
 * navigator.dispose();
 * ```
 */
export interface Navigator {
	/**
	 * Navega a `to` dentro del mismo origen. Devuelve `false` si la URL no tiene ruta o la navegación
	 * se canceló, y rechaza si falla el render o la URL es de otro origen.
	 */
	navigate(to: string, options?: NavigatorOptions): Promise<boolean>
	/** Aborta la navegación pendiente y deja de escuchar `popstate`; después, `navigate` lanza. */
	dispose(): void
}

/** Browser events cannot return a navigation promise, so surface failures safely. */
export function reportNavigationError(browser: Window, error: unknown, observer?: (error: unknown) => void): void {
	const logger = (browser as Window & { console?: { error(...args: unknown[]): void } }).console ?? console
	const reportObserverFailure = (observerError: unknown) => {
		try {
			logger.error('Meeko navigation error observer failed', observerError, error)
		} catch {
			/* A broken console must not produce an unhandled rejection. */
		}
	}
	if (observer) observeCallback(() => observer(error), reportObserverFailure)
	else
		observeCallback(
			() => logger.error('Meeko navigation failed', error),
			() => {},
		)
}

/**
 * Crea un navegador de cliente para un host propio: actualiza el historial y atiende `popstate`,
 * pero no intercepta enlaces. El host renderiza el outlet en el DOM; su callback recibe la ruta y
 * cuántos layouts se conservan, para mantener las instancias comunes y liberar las que salen.
 * Devolver `false` cancela la navegación. Atrás y adelante devuelven a la posición de cada entrada
 * cuando termina el callback, así que el DOM nuevo debe estar en su sitio para entonces. Si el
 * callback falla al ir atrás o adelante, la página en pantalla se vuelve a apilar con su URL sobre la
 * entrada de destino, que conserva la suya y su posición para intentarlo de nuevo. Si esa entrada
 * falla dos veces seguidas, toma la URL de la página en pantalla y el siguiente paso atrás la supera.
 *
 * @param routes Manifiesto de rutas.
 * @param render Callback que renderiza cada navegación.
 * @param browser Ventana del navegador; por defecto, `window`.
 * @param onError Observador de los fallos de las navegaciones por historial.
 * @returns El {@link Navigator}.
 * @example
 * ```ts
 * import { createNavigator } from "@meekojs/meeko/framework";
 *
 * const navigator = createNavigator(routes, async ({ match, signal }) => {
 *   const html = await (await fetch(`/fragments${match.route.id}`, { signal })).text();
 *   document.querySelector("#outlet")!.innerHTML = html;
 * }, window, (error) => console.error("navegación fallida", error));
 * ```
 */
export function createNavigator(routes: readonly RouteRecord[], render: (context: NavigationContext) => Promise<void | boolean> | void | boolean, browser: Window = window, onError?: (error: unknown) => void): Navigator {
	return createAppNavigator(routes, render, browser, onError)
}

/**
 * What the router of an application tells its renderer. `settleScroll` goes right after the DOM of a
 * navigation changes: a browser may capture the new state of a View Transition as soon as the update
 * callback ends, so afterwards is too late. `commitHistory` writes the new URL in the history: the
 * renderer calls it once the new page is on screen and before its `onMounted` callbacks run, so they
 * read the URL of the page they belong to. Without the call, the router writes it when the render ends.
 */
export type AppNavigationContext = NavigationContext & { readonly settleScroll?: () => void; readonly commitHistory?: () => void }

/** Context of a navigation to a URL without a route. */
export type UnmatchedNavigationContext = Omit<AppNavigationContext, 'match'>

/** Renders URLs without a route, such as the application error page, inside `layouts`. */
export interface UnmatchedNavigation {
	readonly layouts: readonly string[]
	/**
	 * The hydrated document is this error page, whatever the URL matches: a page that called
	 * `notFound()`, or a static 404.html at a dynamic route. The first navigation then compares with `layouts`.
	 */
	readonly hydrated?: boolean
	render(context: UnmatchedNavigationContext): Promise<void | boolean> | void | boolean
}

/**
 * The member of `history.state` that says which page on screen an entry belongs to. The entries that a
 * shallow navigation links share its value, so going from one to another renders nothing.
 */
const PAGE = 'meekoPage'

/** The {@link PAGE} of a history state, if it has one. */
function pageOf(state: unknown): string | undefined {
	const value = (state as Record<string, unknown> | null | undefined)?.[PAGE]
	return typeof value === 'string' ? value : undefined
}

/** A history state with its {@link PAGE} replaced, or without it. A state that is not a plain object is the application's. */
function withPage(state: unknown, page: string | undefined): unknown {
	if (!acceptsEntry(state) || pageOf(state) === page) return state
	const { [PAGE]: _previous, ...rest } = state ?? {}
	return page === undefined ? rest : { ...rest, [PAGE]: page }
}

/** Whether two URLs name the same document and differ at most in their fragment. */
export function sameDocument(first: URL, second: URL): boolean {
	return first.origin === second.origin && first.pathname === second.pathname && first.search === second.search
}

/**
 * Tells, until `stop`, whether the document is leaving. A browser that leaves a document aborts its
 * requests, and WebKit and Firefox do it before `pagehide`. `beforeunload` alone does not say it: a
 * download link or a leave that the user cancels keep the document, which is then still there after
 * `LOAD_GRACE_MS`. Only listens while a traversal renders: a lasting `beforeunload` listener can keep
 * a page out of the back/forward cache.
 */
function watchUnload(browser: Window): { leaves(): Promise<boolean>; stop(): void } {
	const watching = new AbortController()
	const { signal } = watching
	let leaving = Promise.resolve(false)
	const onUnload = (): void => {
		leaving = new Promise((resolve) => {
			browser.setTimeout(() => resolve(false), LOAD_GRACE_MS)
			browser.addEventListener('pagehide', () => resolve(true), { once: true, signal })
		})
	}
	if ((browser as Partial<Window>).document) browser.addEventListener('beforeunload', onUnload, { signal })
	return { leaves: () => leaving, stop: () => watching.abort() }
}

/**
 * Scrolls after a navigation like a document load: to the element that the fragment names or,
 * with `toTop`, to the top of the page and of its `data-meeko-scroll` element. Hosts without a document or `scrollTo` are left alone.
 */
function scrollToFragment(browser: Window, url: URL, toTop: boolean): void {
	const document = (browser as Partial<Window>).document
	let target: Element | null | undefined
	if (url.hash.length > 1 && document) {
		let id = url.hash.slice(1)
		try {
			id = decodeURIComponent(id)
		} catch {
			/* A malformed escape keeps the raw fragment. */
		}
		target = document.getElementById(id) ?? document.getElementsByName(id)[0]
	}
	// Instant, like a document load, even where the page sets `scroll-behavior: smooth`.
	if (target && typeof target.scrollIntoView === 'function') target.scrollIntoView({ behavior: 'instant' })
	else if (toTop) scrollPage(browser, scrollContainer(browser), [0, 0])
}

/**
 * `createNavigator` plus an optional renderer for URLs without a route. Without
 * it such URLs are left to the browser, as `createNavigator` does. `hydratedLayouts` are those of
 * a document hydrated as another route than its URL's, such as a static client shell.
 */
export function createAppNavigator(routes: readonly RouteRecord[], render: (context: AppNavigationContext) => Promise<void | boolean> | void | boolean, browser: Window = window, onError?: (error: unknown) => void, unmatched?: UnmatchedNavigation, onSameDocument?: (url: URL) => void, hydratedLayouts?: readonly string[]): Navigator {
	const initial = matchRoute(routes, browser.location.pathname)
	let currentLayouts: readonly string[] | undefined = hydratedLayouts ?? (initial && !unmatched?.hydrated ? initial.route.layouts : unmatched?.layouts)
	let currentUrl = browser.location.href
	// A reload keeps the state of the entry, so the entries of the page are still its own.
	let currentPage = pageOf(browser.history.state)
	let pending: AbortController | undefined
	let disposed = false
	const memory = createScrollMemory(browser, () => pending !== undefined)
	/** Writes the URL back on an entry that stays where it was, with whatever other code keeps in its state. */
	const restoreUrl = (traversal: boolean): void => {
		browser.history.replaceState(browser.history.state ?? null, '', currentUrl)
		// The entry a traversal reached is now one of the page on screen, and so is its position.
		if (traversal) memory.stay()
	}
	/**
	 * Puts the page on screen back on top of the entry that a failed traversal did not reach. Like a
	 * navigation that fails, it leaves the reader where they were, and that entry keeps its URL, state
	 * and position, so going back to it tries again.
	 */
	const returnToScreen = (): void => browser.history.pushState(withPage(memory.resume(), currentPage), '', currentUrl)
	/** The entry that the last traversal failed to reach, until a navigation succeeds. */
	let unreached: string | undefined
	/** Whether the traversal that just failed is the second in a row to miss the current entry. */
	const missedTwice = (url: URL): boolean => {
		const entry = `${url.href} ${entryOf(browser.history.state) ?? ''}`
		const twice = entry === unreached
		unreached = twice ? undefined : entry
		return twice
	}
	/** Changes the URL of the page on screen and renders nothing. The entry it leaves becomes one of the page too. */
	const goShallow = (url: URL, replace: boolean): void => {
		if (url.pathname !== new URL(currentUrl).pathname) throw new TypeError('A shallow navigation only changes the query or the fragment of the page')
		pending?.abort()
		pending = undefined
		const { history } = browser
		currentPage ??= Math.random().toString(36).slice(2, 10)
		if (replace) history.replaceState(withPage(memory.keep(), currentPage), '', url)
		else {
			const left = withPage(history.state, currentPage)
			if (left !== history.state) history.replaceState(left, '', browser.location.href)
			history.pushState(withPage(memory.leave(), currentPage), '', url)
		}
		memory.stay()
		currentUrl = url.href
		onSameDocument?.(url)
	}
	const go = async (to: string, options: NavigatorOptions, traversal: boolean): Promise<boolean> => {
		if (disposed) throw new Error('Navigator disposed')
		// In a traversal the entry has already changed, and a browser may have moved the page on its own.
		if (!traversal) memory.note()
		const url = new URL(to, browser.location.href)
		if (url.origin !== browser.location.origin) throw new TypeError('External navigation is not a Meeko route')
		if (options.shallow) {
			goShallow(url, options.replace === true)
			return true
		}
		// Only the fragment changes: the page stays as it is, like a fragment link in a document.
		if (url.hash && !options.replace && sameDocument(url, new URL(currentUrl))) {
			pending?.abort()
			pending = undefined
			browser.history.pushState(memory.leave(), '', url)
			currentUrl = url.href
			onSameDocument?.(url)
			scrollToFragment(browser, url, false)
			return true
		}
		const match = matchRoute(routes, url.pathname)
		if (!match && !unmatched) {
			if (options.replace && browser.location.href === url.href) {
				try {
					restoreUrl(traversal)
				} catch (historyError) {
					try {
						browser.location.replace(currentUrl)
					} catch (recoveryError) {
						throw new AggregateError([historyError, recoveryError], 'Meeko history and URL recovery failed', { cause: recoveryError })
					}
					throw historyError
				}
			}
			return false
		}
		pending?.abort()
		const controller = new AbortController()
		pending = controller
		const layouts = match ? match.route.layouts : unmatched!.layouts
		let retainedLayouts = 0
		if (currentLayouts) {
			while (currentLayouts[retainedLayouts] === layouts[retainedLayouts] && retainedLayouts < currentLayouts.length && retainedLayouts < layouts.length) retainedLayouts++
		}
		let scrollSettled = false
		const settleScroll = (): void => {
			if (scrollSettled) return
			scrollSettled = true
			// A new entry starts at the top or at its fragment, and a replaced one keeps the scroll unless a
			// fragment names an element. A traversal goes back to its position or, without one, to its
			// fragment or the top. The entry being left remembers its position from before this.
			if (!traversal) scrollToFragment(browser, url, !options.replace)
			else if (!memory.arrive()) scrollToFragment(browser, url, true)
		}
		// A traversal is already on its entry, with its URL and its state.
		const applyHistory = (): void => {
			if (traversal) return
			try {
				// Another render is another page: the entries of the previous one are no longer on screen.
				if (options.replace) browser.history.replaceState(withPage(memory.keep(), undefined), '', url)
				else browser.history.pushState(memory.leave(), '', url)
			} catch (error) {
				if (pending === controller) pending = undefined
				try {
					browser.location.replace(currentUrl)
				} catch (recoveryError) {
					throw new AggregateError([error, recoveryError], 'Meeko history update and navigation recovery failed', { cause: recoveryError })
				}
				throw error
			}
		}
		let historyWritten = false
		let historyFailure: { readonly error: unknown } | undefined
		// The renderer asks for it before the `onMounted` callbacks; a failure is thrown once the render ends.
		const commitHistory = (): void => {
			if (historyWritten || controller.signal.aborted || disposed) return
			historyWritten = true
			try {
				applyHistory()
			} catch (error) {
				historyFailure = { error }
			}
		}
		const shared = { url, signal: controller.signal, retainedLayouts, settleScroll, commitHistory, ...(options.viewTransition === undefined ? {} : { viewTransition: options.viewTransition }) }
		let result: void | boolean
		const unload = traversal ? watchUnload(browser) : undefined
		try {
			result = match ? await render({ ...shared, match }) : await unmatched!.render(shared)
		} catch (error) {
			// A request aborted by leaving the document is no failure. The traversal stays pending, so its
			// entry is left as it is, and it runs again if the browser brings this document back.
			if (unload && (await unload.leaves()) && !controller.signal.aborted) {
				browser.addEventListener('pageshow', onPop, { once: true })
				throw error
			}
			if (pending === controller) pending = undefined
			// Another navigation replaced this one and stopped its request: cancelled, as `false`.
			if (isAbortOf(error, controller.signal)) return false
			if (options.replace && !controller.signal.aborted && !disposed && browser.location.href === url.href) {
				try {
					// An entry missed twice in a row gives way, or a page that always fails would trap the reader.
					if (traversal && !missedTwice(url)) returnToScreen()
					else restoreUrl(traversal)
				} catch (historyError) {
					try {
						browser.location.replace(currentUrl)
					} catch (recoveryError) {
						throw new AggregateError([error, historyError, recoveryError], 'Meeko navigation and URL recovery failed', { cause: recoveryError })
					}
					throw new AggregateError([error, historyError], 'Meeko navigation and history recovery failed', { cause: historyError })
				}
			}
			throw error
		} finally {
			unload?.stop()
		}
		if (result === false) {
			if (pending === controller) pending = undefined
			if (options.replace && !controller.signal.aborted && browser.location.href === url.href) {
				try {
					restoreUrl(traversal)
				} catch (historyError) {
					try {
						browser.location.replace(currentUrl)
					} catch (recoveryError) {
						throw new AggregateError([historyError, recoveryError], 'Meeko history and URL recovery failed', { cause: recoveryError })
					}
					throw historyError
				}
			}
			return false
		}
		if (controller.signal.aborted || disposed) return false
		if (!historyWritten) commitHistory()
		if (historyFailure) throw historyFailure.error
		currentLayouts = layouts
		currentUrl = url.href
		currentPage = pageOf(browser.history.state)
		pending = undefined
		unreached = undefined
		// Here if the renderer did not ask for it with the DOM, as a host of `createNavigator`.
		settleScroll()
		memory.note()
		return true
	}
	const navigate = (to: string, options: NavigatorOptions = {}): Promise<boolean> => go(to, options, false)
	const onPop = () => {
		let url: URL | undefined
		try {
			url = new URL(browser.location.href)
		} catch {
			url = undefined
		}
		if (url && currentPage !== undefined && pageOf(browser.history.state) === currentPage) {
			pending?.abort()
			pending = undefined
			memory.stay()
			currentUrl = url.href
			onSameDocument?.(url)
			return
		}
		if (url && sameDocument(url, new URL(currentUrl))) {
			currentUrl = url.href
			onSameDocument?.(url)
			// With a fragment that names nothing the page stays, as after following a link to it.
			if (!memory.arrive()) scrollToFragment(browser, url, !url.hash)
			return
		}
		void go(browser.location.href, { replace: true }, true).catch((error: unknown) => reportNavigationError(browser, error, onError))
	}
	browser.addEventListener('popstate', onPop)
	return {
		navigate,
		dispose() {
			disposed = true
			pending?.abort()
			memory.dispose()
			browser.removeEventListener('popstate', onPop)
			browser.removeEventListener('pageshow', onPop)
		},
	}
}
