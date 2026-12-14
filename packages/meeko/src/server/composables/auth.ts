import type { RequiredPermissions } from '../../shared/access'
import type { AuthSnapshot, AuthUser, AuthWireSnapshot } from '../../shared/auth'

import { currentServerAuth } from '../../app/runtime/auth-context'
import { grants } from '../../shared/access'
import { isSameSitePath } from '../../shared/auth'
import { PageStatusError, redirect } from '../runtime/page-body'
import { activePage } from './usePage'

/**
 * Opciones de {@link requireUser} (desde `1.15`).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { RequireUserOptions } from "@meekojs/meeko/framework";
 *
 * const staff: RequireUserOptions = { login: "/staff/login" };
 * ```
 */
export interface RequireUserOptions {
	/**
	 * Página de inicio de sesión de este sitio, como `"/login"` o `"/entrar?motivo=sesion"`. Por
	 * defecto, `auth.loginPath` de `server/runtime.ts` o `"/login"`.
	 */
	readonly login?: string
}

async function requestSnapshot(caller: string): Promise<AuthWireSnapshot> {
	const source = currentServerAuth()
	if (!source) throw new Error(`${caller}() runs on the server while a request is served: in <script server>, a loader, a server route middleware or an API or RPC handler`)
	return source.read()
}

/**
 * Devuelve el estado de autenticación de la petición en curso (desde `1.15`): `{ loggedIn, user }`,
 * el mismo que pinta `useAuth()` en el SSR de esa petición, calculado una sola vez. Sirve en el
 * `<script server>` y el `load` de una página, en el middleware de ruta de servidor y en los
 * handlers de API y RPC. `user` es la proyección de `auth.user` de `server/runtime.ts`, o `null`.
 *
 * @returns El estado de la petición.
 * @throws {Error} Fuera de una petición del servidor, o con `sessions: false` sin `isAuthenticated`
 * ni `auth.user`.
 * @since 1.15.0
 * @example
 * ```html
 * <script server lang="ts">
 * const auth = await getAuth();
 * export const greeting = auth.loggedIn ? "Hola de nuevo" : "Bienvenido";
 * </script>
 * <template><h1>{greeting}</h1></template>
 * ```
 * @see https://meekojs.com/docs/framework-auth-composable#en-el-servidor-getauth-y-requireuser
 */
export async function getAuth(): Promise<AuthSnapshot> {
	const snapshot = await requestSnapshot('getAuth')
	return { loggedIn: snapshot.loggedIn, user: snapshot.user as AuthSnapshot['user'] }
}

/**
 * Exige una sesión iniciada en una página (desde `1.15`): sin ella, redirige a la página de inicio
 * de sesión con `next`, la ruta y la consulta de la petición (`/login?next=%2Fpanel%3Ftab%3D2`),
 * siempre una ruta de este sitio. Con sesión, devuelve el usuario de `auth.user`, o `null` si
 * `server/runtime.ts` no lo declara. Se llama en el código de nivel superior del `<script server>`
 * o en un middleware de ruta de servidor, como `redirect()`.
 *
 * @param options La página de inicio de sesión, si no es la de `auth.loginPath`.
 * @returns El usuario de la sesión.
 * @throws {Error} `MEEK073` fuera de ese código; `TypeError` si `login` no es una ruta de este sitio.
 * @since 1.15.0
 * @example
 * ```html
 * <script server lang="ts">
 * const user = await requireUser();
 * export const name = user.name;
 * </script>
 * <template><h1>Panel de {name}</h1></template>
 * ```
 * @see https://meekojs.com/docs/framework-auth-composable#en-el-servidor-getauth-y-requireuser
 */
export async function requireUser(options: RequireUserOptions = {}): Promise<AuthUser> {
	const page = activePage('requireUser')
	const login = options.login
	if (login !== undefined && !isSameSitePath(login)) throw new TypeError(`requireUser(): login must be a path of this site, such as "/login"; got ${JSON.stringify(login)}`)
	const auth = await getAuth()
	if (auth.loggedIn) return auth.user as AuthUser
	const target = new URL(login ?? currentServerAuth()!.loginPath(), page.url.origin)
	const next = `${page.url.pathname}${page.url.search}`
	// The login page itself never asks to come back to itself.
	if (target.pathname !== page.url.pathname) target.searchParams.set('next', next)
	return redirect(`${target.pathname}${target.search}${target.hash}`)
}

/**
 * Dice si el usuario de la petición en curso tiene un permiso de `defineAccess`, o todos los de una
 * lista (desde `2.1`). Sirve donde `getAuth()`: en el `<script server>` y el `load` de una página, en
 * el middleware de ruta de servidor y en los handlers de API y RPC, para decidir qué datos devolver.
 * Para exigirlo, use `auth: { can }` en el contrato o {@link requirePermission} en la página.
 *
 * @param permission El permiso, o una lista de la que hacen falta todos.
 * @returns `false` sin sesión, sin el permiso o sin `auth.access` en `server/runtime.ts`.
 * @throws {Error} Fuera de una petición del servidor.
 * @since 2.1.0
 * @example
 * ```html
 * <script server lang="ts">
 * export const showRefunds = await hasPermission("orders.refund");
 * </script>
 * <template><a if="showRefunds" href="/refunds">Reembolsos</a></template>
 * ```
 */
export async function hasPermission(permission: RequiredPermissions): Promise<boolean> {
	return grants((await requestSnapshot('hasPermission')).permissions, permission)
}

/**
 * Exige un permiso de `defineAccess` en una página, o todos los de una lista (desde `2.1`). Sin
 * sesión, redirige a la página de inicio de sesión como {@link requireUser}; con sesión y sin el
 * permiso, responde `403` con la página de error más cercana. Se llama en el código de nivel
 * superior del `<script server>` o en un middleware de ruta de servidor.
 *
 * @param permission El permiso, o una lista de la que hacen falta todos.
 * @param options La página de inicio de sesión, si no es la de `auth.loginPath`.
 * @returns El usuario de la sesión, como `requireUser()`.
 * @throws {Error} `MEEK073` fuera de ese código.
 * @since 2.1.0
 * @example
 * ```html
 * <script server lang="ts">
 * await requirePermission("users.manage");
 * </script>
 * <template><h1>Usuarios</h1></template>
 * ```
 */
export async function requirePermission(permission: RequiredPermissions, options: RequireUserOptions = {}): Promise<AuthUser> {
	activePage('requirePermission')
	const user = await requireUser(options)
	if (!(await hasPermission(permission))) throw new PageStatusError('FORBIDDEN', 403)
	return user
}
