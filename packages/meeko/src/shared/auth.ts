import type { ReadonlySignal } from '../core/reactivity'

/**
 * Forma pública del usuario de la aplicación (desde `1.15`): lo que `auth.user` de
 * `server/runtime.ts` devuelve y lo que `useAuth().user` lee en los componentes. Está vacía: la
 * aplicación la declara una vez con una aumentación de módulo de `@meekojs/meeko/server`, como
 * `MeekoSession`. Sin declaración, el usuario es `unknown`. Llega al navegador, así que sólo debe
 * tener datos que el propio usuario puede ver: nunca contraseñas, tokens ni la sesión completa. El
 * tipo no valida en ejecución.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * // server/types/user.d.ts
 * import type {} from "@meekojs/meeko/server";
 * declare module "@meekojs/meeko/server" {
 *   interface MeekoUser { name: string; role: "owner" | "staff" }
 * }
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-composable.md#tipos-del-usuario-meekouser
 */
// Empty on purpose: applications add their fields through module augmentation.
export interface MeekoUser {}

/**
 * Usuario público de la aplicación (desde `1.15`): {@link MeekoUser} si la aplicación la declara, o
 * `unknown` si no. Es el tipo de `useAuth().user.value` cuando hay sesión iniciada y de lo que
 * devuelve `auth.user` en `server/runtime.ts`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { AuthUser } from "@meekojs/meeko/framework";
 *
 * export function initials(user: AuthUser): string {
 *   return user.name.slice(0, 2).toUpperCase();
 * }
 * ```
 */
export type AuthUser = [keyof MeekoUser] extends [never] ? unknown : MeekoUser

/**
 * Estado de autenticación de una petición (desde `1.15`), el que devuelve `getAuth()` en el
 * servidor y el que sirve `GET /_meeko/session`: si hay sesión iniciada y la proyección pública del
 * usuario, o `null`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { AuthSnapshot } from "@meekojs/meeko/framework";
 *
 * export function greeting(auth: AuthSnapshot): string {
 *   return auth.loggedIn ? "Hola de nuevo" : "Inicia sesión";
 * }
 * ```
 */
export interface AuthSnapshot {
	/** `true` si la petición tiene una sesión iniciada. */
	readonly loggedIn: boolean
	/** La proyección pública del usuario de `auth.user`, o `null` sin sesión o sin `auth.user`. */
	readonly user: AuthUser | null
}

/**
 * Opciones de `useAuth().logout()` (desde `1.15`).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { AuthLogoutOptions } from "@meekojs/meeko/framework";
 *
 * const toHome: AuthLogoutOptions = { redirect: "/" };
 * ```
 */
export interface AuthLogoutOptions {
	/**
	 * Ruta de este mismo sitio que se carga al cerrar la sesión, como `"/"` o `"/login?bye=1"`. Debe
	 * empezar por una sola `/`: una URL de otro sitio, `//otro.example` o `javascript:` rechazan sin
	 * cerrar la sesión. Por defecto, se vuelve a cargar la página actual.
	 */
	readonly redirect?: string
}

/**
 * Lo que devuelve `useAuth()` (desde `1.15`): el estado de la sesión del usuario, compartido por
 * toda la aplicación, y las acciones para cerrarla o volver a leerla.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { AuthState } from "@meekojs/meeko/framework";
 *
 * export function label(auth: AuthState): string {
 *   return auth.loggedIn.value ? "Cerrar sesión" : "Entrar";
 * }
 * ```
 */
export interface AuthState {
	/**
	 * La proyección pública del usuario que declara `auth.user` en `server/runtime.ts`, o `null` sin
	 * sesión iniciada o sin `auth.user`.
	 */
	readonly user: ReadonlySignal<AuthUser | null>
	/** `true` si hay una sesión iniciada. */
	readonly loggedIn: ReadonlySignal<boolean>
	/** `true` mientras `logout()` o `refresh()` esperan al servidor. */
	readonly pending: ReadonlySignal<boolean>
	/**
	 * Token CSRF de la sesión de Meeko, para el campo oculto `_csrf` del formulario de cierre de
	 * sesión sin JavaScript, o `undefined` sin sesión (y con `sessions: false`).
	 */
	readonly csrfToken: ReadonlySignal<string | undefined>
	/**
	 * Cierra la sesión: envía `POST /_meeko/session/logout` con Origin y el token CSRF, vacía el
	 * estado, avisa a las demás pestañas y carga `options.redirect` o, sin ella, la página actual,
	 * para que ningún dato protegido quede en memoria. Rechaza con un `ClientError` si el servidor
	 * la rechaza; entonces el estado no cambia.
	 */
	logout(options?: AuthLogoutOptions): Promise<void>
	/** Vuelve a leer el estado del servidor (`GET /_meeko/session`) y lo aplica. */
	refresh(): Promise<void>
}

/** Key of the auth snapshot in the page state, which carries the server's value to hydration. */
export const AUTH_STATE_KEY = 'meeko:auth'

/** `GET`: the auth state of the request, as JSON. */
export const AUTH_SESSION_ENDPOINT = '/_meeko/session'

/** `POST`: closes the session, from `logout()` or a native form. */
export const AUTH_LOGOUT_ENDPOINT = '/_meeko/session/logout'

/** Where `requireUser()` sends an anonymous request without `auth.loginPath`. */
export const DEFAULT_LOGIN_PATH = '/login'

/** The `BroadcastChannel` through which the tabs of an origin share session changes. */
export const AUTH_CHANNEL = 'meeko:auth'

/**
 * The snapshot that travels in the page state. `stale` marks one rendered when no request had a
 * user (a prerendered page, a static shell): hydration renders it, then the browser asks the server.
 */
export interface AuthWireSnapshot {
	readonly loggedIn: boolean
	readonly user: unknown
	readonly stale?: true
}

/** The anonymous state. */
export const anonymousAuth: AuthWireSnapshot = Object.freeze({ loggedIn: false, user: null })

/** Whether `value` is a plain JSON object: what a user projection may be. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
	const prototype = Object.getPrototypeOf(value) as unknown
	return prototype === Object.prototype || prototype === null
}

/**
 * Reads a snapshot from the page state, a navigation payload or `GET /_meeko/session`: what does not
 * have its shape (a forged or older payload) is `undefined`, never a guess.
 */
export function readAuthSnapshot(value: unknown): AuthWireSnapshot | undefined {
	if (!isPlainObject(value) || typeof value.loggedIn !== 'boolean') return undefined
	const user = value.user === undefined ? null : value.user
	if (user !== null && !isPlainObject(user)) return undefined
	// A user without a session is not a state the server writes.
	if (!value.loggedIn && user !== null) return undefined
	return value.stale === true ? { loggedIn: value.loggedIn, user, stale: true } : { loggedIn: value.loggedIn, user }
}

/**
 * Whether `value` is a path of this site for a `Location` or `location.assign`: one leading `/`, no
 * backslash (browsers read it as `/`) and no control characters. `//evil.example`, `/\evil.example`,
 * absolute URLs and `javascript:` are not.
 */
export function isSameSitePath(value: unknown): value is string {
	return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !/[\\\u0000-\u001f\u007f]/.test(value)
}
