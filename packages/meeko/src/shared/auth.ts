import type { ReadonlySignal } from '../core/reactivity'
import type { RequiredPermissions } from './access'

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
 * @see https://meekojs.com/docs/framework-auth-composable#tipos-del-usuario-meekouser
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
 * Tipo de lo que devuelve `auth.user` (desde `1.15`), según la aplicación declare o no `MeekoUser`.
 * Con la declaración, es {@link MeekoUser} o `null`. Sin ella, un objeto cualquiera o `null`, aunque
 * {@link ExactAuthUser} rechaza todos sus campos: declare `MeekoUser` para devolver un usuario.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { AuthUserResult } from "@meekojs/meeko/server";
 *
 * export function isAnonymous(result: AuthUserResult): boolean {
 *   return result === null || result === undefined;
 * }
 * ```
 */
export type AuthUserResult = [keyof MeekoUser] extends [never] ? object | null | undefined : MeekoUser | null | undefined

type JsonPrimitive = string | number | boolean | bigint | symbol | null | undefined
type KeysOfAny<D> = D extends unknown ? keyof D : never
type DeclaredAt<D, K> = D extends unknown ? (K extends keyof D ? D[K] : never) : never
type ItemOf<D> = D extends readonly (infer Item)[] ? Item : never
/** The message that a field outside `MeekoUser` shows in the editor, as the type that it must have. */
type UndeclaredField<K> = [keyof MeekoUser] extends [never] ? `auth.user: declare MeekoUser in server/types/user.d.ts before returning '${K & string}'` : `auth.user: '${K & string}' is not declared in MeekoUser`

/**
 * Lo que `auth.user` devuelve, sin campos que {@link MeekoUser} no declare (desde `1.15`). TypeScript
 * deja pasar propiedades de más en un valor que no es un literal (una variable, `session.current.data`,
 * una fila de la base de datos), y todas irían al navegador en cada página. Este tipo las vuelve un
 * error: cada campo de más, a cualquier profundidad, exige un tipo imposible cuyo texto nombra el
 * campo (`auth.user: 'passwordHash' is not declared in MeekoUser`). `null`, `undefined` y los valores
 * primitivos pasan tal cual. Lo aplica `defineServerRuntime`; no valida en ejecución, donde
 * actúan las comprobaciones de `auth.user`.
 *
 * @typeParam Result Tipo que devuelve la proyección.
 * @typeParam Declared Tipo que declara la aplicación. Por defecto, {@link AuthUser}.
 * @since 1.15.0
 * @example
 * ```ts
 * import type { ExactAuthUser } from "@meekojs/meeko/server";
 *
 * // Con MeekoUser { name: string }, `passwordHash` ya no es un campo permitido.
 * type Rejected = ExactAuthUser<{ name: string; passwordHash: string }>;
 * ```
 */
export type ExactAuthUser<Result, Declared = AuthUser> = Result extends JsonPrimitive ? Result : Result extends readonly unknown[] ? { [Index in keyof Result]: ExactAuthUser<Result[Index], ItemOf<Declared>> } : Result extends object ? { [Key in keyof Result]: Key extends KeysOfAny<Declared> ? ExactAuthUser<Result[Key], DeclaredAt<Declared, Key>> : UndeclaredField<Key> } : Result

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
	 * Cierra también la sesión del usuario en todos sus demás dispositivos (desde `1.15`): revoca todas
	 * sus sesiones, no sólo la de este navegador, y envía `scope=all`. Exige que la sesión se creara con
	 * `context.session.create(data, { subject })` y un store que lo admita; si no, el servidor rechaza
	 * (`409 SESSION_SUBJECT_REQUIRED` o `500 SESSION_SUBJECTS_UNSUPPORTED`) y la sesión sigue abierta:
	 * nunca se cierra sólo la de este navegador sin avisar. Con `sessions: false`, el `auth.logout` de la
	 * aplicación debe declararlo en `auth.logoutScopes`. Por defecto, `false`.
	 */
	readonly everywhere?: boolean
	/**
	 * Ruta de este mismo sitio que se carga al cerrar la sesión, como `"/"` o `"/login?bye=1"`. Debe
	 * empezar por una sola `/`: una URL de otro sitio, `//otro.example` o `javascript:` rechazan sin
	 * cerrar la sesión. Por defecto, se vuelve a cargar la página actual.
	 */
	readonly redirect?: string
}

/**
 * Opciones de `useAuth().revokeSession()` (desde `1.15`).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { AuthRevokeSessionOptions } from "@meekojs/meeko/framework";
 *
 * const toLogin: AuthRevokeSessionOptions = { redirect: "/login" };
 * ```
 */
export interface AuthRevokeSessionOptions {
	/**
	 * Ruta de este mismo sitio que se carga si la sesión revocada es la de este navegador (entonces
	 * `revokeSession()` actúa como `logout()`), como `"/login"`. Debe empezar por una sola `/`. Por
	 * defecto, se vuelve a cargar la página actual. Se ignora al revocar la sesión de otro dispositivo.
	 */
	readonly redirect?: string
}

/**
 * Una sesión abierta del usuario (un dispositivo), como la lista `useAuth().sessions()` (desde `1.15`):
 * la misma forma que `SessionInfo` de `@meekojs/meeko/server`. `id` es un identificador público y
 * opaco, distinto del de la cookie: sólo sirve para `revokeSession()`. Sin el token CSRF ni los datos
 * de la sesión.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { AuthSession } from "@meekojs/meeko/framework";
 *
 * export function label(session: AuthSession): string {
 *   return session.current ? "Este dispositivo" : (session.userAgent ?? "Dispositivo desconocido");
 * }
 * ```
 */
export interface AuthSession {
	/** Identificador público de la sesión, para `revokeSession()`. */
	readonly id: string
	/** Emisión del ID actual de la sesión (inicio de sesión o última rotación), en milisegundos desde la época. */
	readonly createdAt: number
	/** Inicio de sesión, en milisegundos desde la época: la rotación del ID lo conserva (`createdAt` en sesiones anteriores a `1.15`). */
	readonly signedInAt: number
	/** Última actividad registrada, en milisegundos desde la época; el servidor la anota como mucho una vez por minuto. */
	readonly lastSeenAt: number
	/** Instante en que caduca de forma absoluta, en milisegundos desde la época. */
	readonly expiresAt: number
	/** Dispositivo, a partir del `User-Agent` del inicio de sesión (recortado a 256 caracteres), si lo hubo. */
	readonly userAgent?: string
	/** `true` en la sesión de este navegador. */
	readonly current: boolean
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
	/**
	 * Si el usuario tiene un permiso de `defineAccess`, o todos los de una lista (desde `2.1`). Es
	 * reactivo: se actualiza con la sesión. Sin sesión, o sin `auth.access` en `server/runtime.ts`,
	 * devuelve `false`. Sólo sirve para mostrar u ocultar: la ruta de API, el RPC o la página deben
	 * exigir el permiso en el servidor.
	 * @since 2.1.0
	 */
	can(permission: RequiredPermissions): boolean
	/** `true` mientras `logout()`, `logoutOthers()`, `sessions()`, `revokeSession()` o `refresh()` esperan al servidor. */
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
	/**
	 * Cierra la sesión del usuario en todos sus demás dispositivos y conserva la de este navegador
	 * (desde `1.15`): envía `POST /_meeko/session/logout` con `scope=others`. El servidor rota el ID y
	 * el token CSRF de esta sesión, así que una copia robada de su cookie tampoco sobrevive; el estado
	 * `csrfToken` se actualiza y las demás pestañas lo releen. No recarga la página. Resuelve con
	 * cuántas sesiones revocó, o `undefined` con `sessions: false`, donde el proveedor no lo informa.
	 * Rechaza con un `ClientError` si el servidor la rechaza (`409 SESSION_SUBJECT_REQUIRED`,
	 * `500 SESSION_SUBJECTS_UNSUPPORTED`, `401 UNAUTHENTICATED`); entonces nada cambia. Úselo tras cambiar
	 * la contraseña.
	 */
	logoutOthers(): Promise<number | undefined>
	/**
	 * Lista las sesiones abiertas del usuario, de la actividad más reciente a la más antigua y con
	 * `current: true` en la de este navegador (desde `1.15`): `GET /_meeko/session/devices`. Exige una
	 * sesión creada con `subject`. Rechaza con un `ClientError` sin sesión (`401 UNAUTHENTICATED`) o sin
	 * `subject` (`409 SESSION_SUBJECT_REQUIRED`).
	 */
	sessions(): Promise<readonly AuthSession[]>
	/**
	 * Revoca una sesión del usuario por el `id` de {@link AuthSession} (desde `1.15`):
	 * `POST /_meeko/session/devices/revoke`. Resuelve `true` si la revocó y `false` si el servidor no
	 * encuentra ninguna sesión con ese `id` en el usuario (también si es de otro usuario: no se
	 * distingue). Si es la de este navegador, actúa como `logout()`: vacía el estado, avisa a las demás
	 * pestañas y carga `options.redirect` o la página actual.
	 */
	revokeSession(id: string, options?: AuthRevokeSessionOptions): Promise<boolean>
}

/** Key of the auth snapshot in the page state, which carries the server's value to hydration. */
export const AUTH_STATE_KEY = 'meeko:auth'

/** `GET`: the auth state of the request, as JSON. */
export const AUTH_SESSION_ENDPOINT = '/_meeko/session'

/** `POST`: closes the session, from `logout()` or a native form. */
export const AUTH_LOGOUT_ENDPOINT = '/_meeko/session/logout'

/** `GET`: the user's open sessions (devices), as JSON. */
export const AUTH_DEVICES_ENDPOINT = '/_meeko/session/devices'

/** `POST`: revokes one of the user's sessions by its public id, from `revokeSession()` or a native form. */
export const AUTH_DEVICE_REVOKE_ENDPOINT = '/_meeko/session/devices/revoke'

/** What a logout closes: this browser's session, every other session of the user, or all of them. */
export type AuthLogoutScope = 'current' | 'others' | 'all'

/** Reads the sessions of `GET /_meeko/session/devices`; what does not have that shape is `undefined`. */
export function readAuthSessions(value: unknown): AuthSession[] | undefined {
	if (!Array.isArray(value)) return undefined
	const sessions: AuthSession[] = []
	for (const item of value as unknown[]) {
		if (!isPlainObject(item) || typeof item.id !== 'string' || typeof item.current !== 'boolean') return undefined
		const { createdAt, lastSeenAt, expiresAt, userAgent } = item
		const signedInAt = item.signedInAt ?? createdAt
		if (typeof createdAt !== 'number' || typeof signedInAt !== 'number' || typeof lastSeenAt !== 'number' || typeof expiresAt !== 'number') return undefined
		if (userAgent !== undefined && typeof userAgent !== 'string') return undefined
		sessions.push(Object.freeze({ id: item.id, createdAt, signedInAt, lastSeenAt, expiresAt, ...(userAgent === undefined ? {} : { userAgent }), current: item.current }))
	}
	return sessions
}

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
	/** What the roles of the user grant; absent for a visitor and without `auth.access`. */
	readonly permissions?: readonly string[]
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
	const permissions = value.permissions
	if (permissions !== undefined && (!value.loggedIn || !Array.isArray(permissions) || !permissions.every((name) => typeof name === 'string'))) return undefined
	return { loggedIn: value.loggedIn, user, ...(permissions === undefined ? {} : { permissions }), ...(value.stale === true ? { stale: true } : {}) }
}

/**
 * Whether `value` is a path of this site for a `Location` or `location.assign`: one leading `/`, no
 * backslash (browsers read it as `/`) and no control characters. `//evil.example`, `/\evil.example`,
 * absolute URLs and `javascript:` are not.
 */
export function isSameSitePath(value: unknown): value is string {
	return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !/[\\\u0000-\u001f\u007f]/.test(value)
}
