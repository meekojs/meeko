/**
 * The server half of roles and permissions: what the roles of a request grant, and the check of
 * `auth: { can }` in API, RPC and Socket. `auth.ts` reads the same permissions for `useAuth()`.
 */
import type { Access, RequiredPermissions } from '../../shared/access'
import type { RequestContext } from './request-context'
import type { SessionManager } from './sessions'

import { grants } from '../../shared/access'
import { ApiError } from '../errors'
import { warnOnce } from './env'
import { responseStateOf, sessionOf } from './request-context'
import { isDisabledSession } from './sessions'

/**
 * Quién puede usar una ruta de API, un RPC o un canal Socket. `"required"` pide una sesión iniciada;
 * `{ can }` (desde `2.1`) pide además un permiso de `defineAccess`, o todos los de una lista: sin
 * sesión responde `401 UNAUTHENTICATED` y sin el permiso, `403 FORBIDDEN`.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * import type { AuthRequirement } from "@meekojs/meeko/server";
 *
 * const signedIn: AuthRequirement = "required";
 * ```
 */
export type AuthRequirement =
	| 'required'
	| 'optional'
	| {
			/** El permiso necesario, o una lista de la que hacen falta todos. */
			readonly can: RequiredPermissions
	  }

/** What `auth.roles` of `server/runtime.ts` may return. */
export type RequestRoles = string | readonly string[] | null | undefined

/** `auth.access` and `auth.roles` of `server/runtime.ts`, checked at startup. */
export interface ResolvedAccess {
	readonly definition: Access
	readonly roles: (context: RequestContext<unknown, unknown>) => RequestRoles | Promise<RequestRoles>
}

/**
 * Checks `auth.access` and `auth.roles` of `server/runtime.ts`, which need each other.
 * @throws {TypeError} With the field that is wrong.
 */
export function resolveAccess(definition: unknown, roles: unknown): ResolvedAccess | undefined {
	if (definition === undefined && roles === undefined) return undefined
	if (typeof (definition as Partial<Access> | null | undefined)?.permissionsOf !== 'function') throw new TypeError('server/runtime.ts: auth.access must be what defineAccess() returns; auth.roles needs it')
	if (typeof roles !== 'function') throw new TypeError('server/runtime.ts: auth.access needs auth.roles, a function of the request context that returns the roles of the user')
	return { definition: definition as Access, roles: roles as ResolvedAccess['roles'] }
}

const configurations = new WeakMap<SessionManager<unknown>, ResolvedAccess>()

/** @internal Gives the requests of `sessions` the application's roles and permissions. */
export function registerAccess(sessions: SessionManager<unknown>, access: ResolvedAccess): void {
	configurations.set(sessions, access)
}

/** `next` of a value that may be a promise, without waiting for one that is not. */
export function then<T, R>(value: PromiseLike<T> | T, next: (value: T) => R | PromiseLike<R>): R | PromiseLike<R> {
	return typeof (value as PromiseLike<T> | null)?.then === 'function' ? (value as PromiseLike<T>).then(next) : next(value as T)
}

function permissionsOfRoles({ definition }: ResolvedAccess, roles: RequestRoles): readonly string[] {
	const held: unknown[] = roles === null || roles === undefined ? [] : Array.isArray(roles) ? roles : [roles]
	for (const role of held) {
		if (typeof role !== 'string') throw new TypeError('server/runtime.ts: auth.roles must return the name of a role, an array of names or null')
		if (!definition.roles.includes(role)) warnOnce(`auth:role:${role}`, `[meeko] auth.roles devuelve el rol ${JSON.stringify(role)}, que no está en defineAccess(): no concede ningún permiso.`)
	}
	return definition.permissionsOf(held as string[])
}

type Permissions = readonly string[] | PromiseLike<readonly string[]>

/** The permissions of each request, with the session they were read for. */
const requests = new WeakMap<object, { readonly record: unknown; readonly permissions: Permissions }>()

/**
 * The permissions of an authenticated request. `auth.roles` runs once per request, and again if the
 * request changes its session, so a login never keeps the permissions of the previous user.
 */
export function requestPermissions(context: RequestContext<unknown, unknown>, access: ResolvedAccess): Permissions {
	const owner: object = responseStateOf(context) ?? context
	const session = sessionOf(context)
	const record = isDisabledSession(session) ? undefined : session.current
	const known = requests.get(owner)
	if (known && known.record === record) return known.permissions
	const permissions = then(access.roles(context), (roles) => permissionsOfRoles(access, roles))
	requests.set(owner, { record, permissions })
	return permissions
}

/** Whether a route needs an authenticated request: `"required"`, or any permission. */
export function requiresUser(auth: AuthRequirement | undefined): boolean {
	return auth === 'required' || (typeof auth === 'object' && auth !== null)
}

/**
 * The permissions of `auth: { can }`, for a request that is already authenticated: `403 FORBIDDEN`
 * without them. A route that asks for what the application never declared is a server fault.
 */
export async function enforcePermissions(auth: AuthRequirement | undefined, context: RequestContext<unknown, unknown>, sessions: SessionManager<unknown>): Promise<void> {
	if (typeof auth !== 'object' || auth === null) return
	const access = configurations.get(sessions)
	if (!access) throw new Error('auth: { can } needs the roles of the application: declare auth.access and auth.roles in server/runtime.ts')
	const required: readonly string[] = typeof auth.can === 'string' ? [auth.can] : auth.can
	if (!Array.isArray(required) || required.length === 0) throw new TypeError('auth: { can } must name a permission, or a list with at least one')
	const unknown = required.find((permission) => !access.definition.permissions.includes(permission))
	if (unknown !== undefined) throw new TypeError(`auth: { can } asks for ${JSON.stringify(unknown)}, which is not in the permissions of defineAccess()`)
	if (!grants(await requestPermissions(context, access), required)) throw new ApiError('FORBIDDEN', 403)
}
