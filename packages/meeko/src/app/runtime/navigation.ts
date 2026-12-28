import type { ReadonlySignal } from '../../core/reactivity'
import type { GeneratedRoutes, RouteId } from '../../framework'
import type { LinkResolver } from '../../shared/link'

import { batch, createContext, provide, signal } from '../../core/reactivity'
import { invalidateAll } from '../../shared/invalidation'
import { linkHref, routeCurrent } from '../../shared/link'
import { activeRouteManifest, href } from './router'

/**
 * Estado de navegación de la aplicación del navegador que renderiza un componente. Lo devuelve
 * {@link useNavigation}.
 *
 * @example
 * ```ts
 * import { useNavigation } from "@meekojs/meeko/framework";
 * import type { NavigationState } from "@meekojs/meeko/framework";
 *
 * const navigation: NavigationState = useNavigation();
 * const busy = navigation.pending.value;
 * ```
 */
export interface NavigationState {
	/**
	 * `true` desde que empieza una navegación hasta que su página se confirma, falla o se cancela.
	 * Desde `1.10`, durante ese tiempo `<html>` lleva `data-navigating` y, si la navegación empezó
	 * con un clic, el `<a>` pulsado lleva `data-pending`, para estilarlos desde CSS.
	 */
	readonly pending: ReadonlySignal<boolean>
}

export const navigationKey = /*#__PURE__*/ createContext<NavigationState>('Meeko navigation')

/** Makes an application's navigation status available to its component tree. */
export function provideNavigation(state: NavigationState): void {
	provide(navigationKey, state)
}

/**
 * Ruta confirmada que renderiza un componente: la de la petición en SSR y la de la última
 * navegación confirmada en el navegador. La devuelve {@link useRoute}; cada campo es una señal de
 * sólo lectura.
 *
 * @since 1.2.0
 * @example
 * ```ts
 * import { useRoute } from "@meekojs/meeko/framework";
 * import type { RouteState } from "@meekojs/meeko/framework";
 *
 * const route: RouteState = useRoute();
 * const onUsers = route.path.value.startsWith("/users");
 * ```
 */
export interface RouteState {
	/**
	 * URL relativa al origen: `pathname`, `search` y, en el navegador, el fragmento (`/users/42?tab=a#bio`).
	 * En SSR no hay fragmento, porque el navegador no lo envía: al hidratar vale lo mismo que en el
	 * servidor y, si la dirección tiene `#fragmento`, se actualiza justo después de la hidratación.
	 */
	readonly url: ReadonlySignal<string>
	/** `pathname` de la URL, codificado como en `location.pathname` (`/users/42`). */
	readonly path: ReadonlySignal<string>
	/** ID de la ruta en el manifiesto (`"/users/[id]"`), o `null` en la página `404` de `app/error.meeko`. */
	readonly id: ReadonlySignal<string | null>
	/** Parámetros de la ruta, con la misma forma que recibe la página (validados por su schema). */
	readonly params: ReadonlySignal<Readonly<Record<string, unknown>>>
	/** Parámetros de búsqueda, con la misma forma que recibe la página (validados por su schema). */
	readonly search: ReadonlySignal<Readonly<Record<string, unknown>>>
	/**
	 * Indica si la ruta `to` está activa, con la misma regla que `<MeekoLink>` y su atributo
	 * `match`: `"page"` cuando la ruta confirmada es exactamente la de `to` (con sus `params`) y,
	 * con `prefix: true`, `"true"` cuando está por debajo de ella por segmentos completos
	 * (`/dashboard` cubre `/dashboard/stats`, no `/dashboards`); si no, `false`. `"/"` sólo
	 * coincide exacta, también con `prefix`. Ignora la query string y el fragmento, y compara las
	 * rutas codificadas como `href()`. Desde `2.16`, compara con la dirección que dan los
	 * resolvedores de enlaces (`app.resolveLink`), como `<MeekoLink>`: en `/en/guide`,
	 * `isActive("/guide")` es `"page"` con el prefijo de idioma de `@meekojs/i18n`.
	 * El resultado sirve tal cual para `bind:aria-current` (`false` quita el atributo) y como
	 * condición. Es reactivo: lee `path`, así que una plantilla o un `computed` que lo usan se
	 * actualizan al navegar; en SSR y al hidratar devuelve lo mismo.
	 *
	 * @param to ID de la ruta, como `"/users/[id]"`: sólo las rutas que existen.
	 * @param options `params` de una ruta dinámica (obligatorios en ella) y `prefix`.
	 * @returns `"page"`, `"true"` o `false`, el valor de `aria-current`.
	 * @throws {Error} Si la ruta no existe o los `params` no coinciden con ella, como `href()`.
	 * @since 1.5.0
	 * @example
	 * ```html
	 * <!-- app/components/SectionTab.meeko -->
	 * <script lang="ts">
	 * const route = useRoute();
	 * const inSettings = computed(() => route.isActive("/settings", { prefix: true }) !== false);
	 * </script>
	 * <template>
	 *   <a href="/settings" bind:aria-current="route.isActive('/settings', { prefix: true })">Ajustes</a>
	 *   <p if="inSettings.value">Estás en Ajustes</p>
	 * </template>
	 * ```
	 */
	isActive<K extends RouteId>(to: K, ...options: ActiveArguments<K>): 'page' | 'true' | false
	/**
	 * Vuelve a pedir todos los datos de la ruta actual (desde `1.10`): ejecuta otra vez el loader de
	 * la página (su `load` o su código de nivel superior de `<script server>`) y recarga cada
	 * `useApi` y `useRpcQuery` montado, también los de los layouts. Los componentes siguen montados:
	 * la página recibe sus datos nuevos en su sitio y los recursos conservan los anteriores mientras
	 * llegan (`refreshing` en `true`). Es la alternativa explícita a invalidar claves concretas con
	 * `invalidate()`. Mientras hay una navegación en curso no vuelve a ejecutar el loader, porque la
	 * navegación ya trae los datos de su página. En SSR no hace nada.
	 *
	 * @returns Una promesa que se cumple cuando terminan las recargas; nunca rechaza. Un fallo del
	 * loader deja los datos anteriores y llega al observador de errores de la aplicación.
	 * @since 1.10.0
	 * @example
	 * ```html
	 * <script lang="ts">
	 * const route = useRoute();
	 * </script>
	 * <template><button on:click="() => route.refresh()">Actualizar</button></template>
	 * ```
	 */
	refresh(): Promise<void>
}

// The params rule of href(): required by a dynamic route, rejected by a static one and free
// without the generated declarations.
type ActiveParamsOption<K extends string> = K extends keyof GeneratedRoutes ? (keyof GeneratedRoutes[K] extends never ? { params?: never } : { params: GeneratedRoutes[K] }) : { params?: Readonly<Record<string, string>> }
type ActiveOptions<K extends string> = ActiveParamsOption<K> & {
	/** `true` para que también cuenten las rutas por debajo de `to`, con `"true"`. */
	prefix?: boolean
}
type ActiveArguments<K extends string> = K extends keyof GeneratedRoutes ? (keyof GeneratedRoutes[K] extends never ? [options?: ActiveOptions<K>] : [options: ActiveOptions<K>]) : [options?: ActiveOptions<K>]

/** The resolver of the application, read on each call: a plugin registers it after its route exists. */
export type RouteLinkResolver = () => LinkResolver | undefined

/** `isActive` of a `RouteState` whose committed path is `path`; reading it tracks `path`. */
export function routeIsActive(path: ReadonlySignal<string>, resolver?: RouteLinkResolver): RouteState['isActive'] {
	return ((to: string, options?: { readonly params?: Readonly<Record<string, string>>; readonly prefix?: boolean }) => {
		const target = href(activeRouteManifest(), to, options?.params ? { params: options.params } : {})
		// "/" stays exact also when a resolver turns it into "/en", which every page of the language is below.
		return routeCurrent(path.value, linkHref(resolver?.(), to, target), options?.prefix === true && to !== '/')
	}) as RouteState['isActive']
}

/** Values of a committed route, as `RouteState` exposes them. */
export interface RouteSnapshot {
	readonly url: string
	readonly path: string
	readonly id: string | null
	readonly params: Readonly<Record<string, unknown>>
	readonly search: Readonly<Record<string, unknown>>
}

export const routeKey = /*#__PURE__*/ createContext<RouteState>('Meeko route')

/** Makes a route available to the component tree of the active root. */
export function provideRoute(route: RouteState): void {
	provide(routeKey, route)
}

/** A route whose values never change: a server render or the dry pass of a navigation. */
export function fixedRoute(snapshot: RouteSnapshot, resolver?: RouteLinkResolver): RouteState {
	const read = <T>(value: T): ReadonlySignal<T> => Object.freeze({ value })
	const path = read(snapshot.path)
	return Object.freeze({
		url: read(snapshot.url),
		path,
		id: read(snapshot.id),
		params: read(snapshot.params),
		search: read(snapshot.search),
		isActive: routeIsActive(path, resolver),
		// A server render or a dry pass loads its data once.
		refresh: () => Promise.resolve(),
	})
}

/** The committed route of a browser tree. `set` changes every field in one batch. */
export interface LiveRoute {
	readonly state: RouteState
	current(): RouteSnapshot
	set(next: RouteSnapshot): void
}

export function liveRoute(initial: RouteSnapshot, resolver?: RouteLinkResolver): LiveRoute {
	const url = signal(initial.url)
	const path = signal(initial.path)
	const id = signal(initial.id)
	const params = signal(initial.params)
	const search = signal(initial.search)
	const read = <T>(source: { readonly value: T }): ReadonlySignal<T> =>
		Object.freeze({
			get value() {
				return source.value
			},
		})
	let snapshot = initial
	return {
		state: Object.freeze({ url: read(url), path: read(path), id: read(id), params: read(params), search: read(search), isActive: routeIsActive(path, resolver), refresh: invalidateAll }),
		current: () => snapshot,
		set(next) {
			snapshot = next
			batch(() => {
				url.value = next.url
				path.value = next.path
				id.value = next.id
				params.value = next.params
				search.value = next.search
			})
		},
	}
}

/** Snapshot of `url` for a route: the hash only exists in the browser. */
export function routeSnapshot(url: URL, id: string | null, params: Readonly<Record<string, unknown>>, search: Readonly<Record<string, unknown>>, withHash: boolean): RouteSnapshot {
	return { url: url.pathname + url.search + (withHash ? url.hash : ''), path: url.pathname, id, params, search }
}
