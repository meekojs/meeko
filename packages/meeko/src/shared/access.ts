/**
 * Roles y permisos de la aplicación, tal como los declara {@link defineAccess} (desde `2.1`).
 *
 * @typeParam P Nombres de los permisos.
 * @typeParam R Nombres de los roles.
 * @since 2.1.0
 * @example
 * ```ts
 * import type { Access } from "@meekojs/meeko/framework";
 *
 * export function roleOptions(access: Access): { value: string; permissions: number }[] {
 *   return access.roles.map((role) => ({ value: role, permissions: access.permissionsOf(role).length }));
 * }
 * ```
 */
export interface Access<P extends string = string, R extends string = string> {
	/** Todos los permisos declarados. */
	readonly permissions: readonly P[]
	/** Todos los roles declarados. */
	readonly roles: readonly R[]
	/**
	 * Permisos que concede un rol, o la unión de los de varios, en el orden en que se declararon. Un rol
	 * que no está declarado, `null` y `undefined` no conceden ninguno.
	 */
	permissionsOf(roles: string | readonly string[] | null | undefined): readonly P[]
}

/**
 * Lo que recibe {@link defineAccess}: los permisos que existen y los que concede cada rol.
 *
 * @typeParam P Nombres de los permisos.
 * @typeParam R Nombres de los roles.
 * @since 2.1.0
 * @example
 * ```ts
 * import type { AccessDefinition } from "@meekojs/meeko/framework";
 *
 * const definition: AccessDefinition<"orders.read", "staff"> = { permissions: ["orders.read"], roles: { staff: ["orders.read"] } };
 * ```
 */
export interface AccessDefinition<P extends string, R extends string> {
	/** Los permisos de la aplicación, como `"orders.refund"`: lo que el código comprueba. */
	readonly permissions: readonly P[]
	/** Los permisos de cada rol; `"*"` los concede todos, también los que se declaren más adelante. */
	readonly roles: Readonly<Record<R, '*' | readonly NoInfer<P>[]>>
}

/**
 * Roles y permisos de la aplicación para los tipos (desde `2.1`). Está vacía: la aplicación la
 * declara una vez en `shared/types`, como `MeekoUser`, y desde entonces `auth: { can }`,
 * `requirePermission()`, `hasPermission()` y `useAuth().can()` sólo admiten permisos que existen.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * // shared/types/access.d.ts
 * import type { access } from "../utils/access";
 *
 * declare module "@meekojs/meeko/framework" {
 *   interface MeekoAccess { definition: typeof access }
 * }
 * ```
 */
// Empty on purpose: the application adds `definition` through module augmentation.
export interface MeekoAccess {}

type Undeclared = 'declare MeekoAccess { definition: typeof access } in shared/types/access.d.ts to use permissions'

/**
 * Nombre de un permiso de la aplicación (desde `2.1`), según declare {@link MeekoAccess}. Sin esa
 * declaración, ningún nombre es válido y el error dice qué falta.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * import type { Permission } from "@meekojs/meeko/framework";
 *
 * export interface MenuItem { label: string; permission?: Permission }
 * ```
 */
export type Permission = MeekoAccess extends { readonly definition: Access<infer P> } ? P : Undeclared

/**
 * Nombre de un rol de la aplicación (desde `2.1`), según declare {@link MeekoAccess}. Sirve para
 * tipar el rol en `MeekoSession`, en `MeekoUser` o en una fila de la base de datos.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * import type { Role } from "@meekojs/meeko/framework";
 *
 * export interface Account { id: string; role: Role }
 * ```
 */
export type Role = MeekoAccess extends { readonly definition: Access<string, infer R> } ? R : Undeclared

/**
 * Lo que piden `auth: { can }`, `requirePermission()`, `hasPermission()` y `useAuth().can()` (desde
 * `2.1`): un permiso, o una lista de la que hacen falta todos. Una lista vacía nunca se cumple.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * import type { RequiredPermissions } from "@meekojs/meeko/framework";
 *
 * export interface MenuItem { label: string; needs?: RequiredPermissions }
 * ```
 */
export type RequiredPermissions = Permission | readonly Permission[]

function checkNames(label: string, names: readonly string[]): void {
	for (const name of names) {
		if (typeof name !== 'string' || name.trim() === '' || name === '*') throw new TypeError(`defineAccess(): ${JSON.stringify(name)} is not a valid ${label} name`)
	}
	if (new Set(names).size !== names.length) throw new TypeError(`defineAccess(): a ${label} is declared twice`)
}

/**
 * Declara los roles y permisos de la aplicación en un solo sitio (desde `2.1`). El código comprueba
 * permisos, nunca nombres de rol: así, un rol nuevo sólo cambia esta declaración. Páselo a
 * `auth.access` en `server/runtime.ts`, con `auth.roles` para decir qué roles tiene cada petición, y
 * declare {@link MeekoAccess} para que TypeScript conozca los nombres. Se puede importar en el
 * navegador: no contiene nada secreto, aunque sí los nombres de todos los roles y permisos.
 *
 * @param definition Los permisos que existen y los que concede cada rol.
 * @returns La declaración, inmutable.
 * @throws {TypeError} Si un nombre está vacío o repetido, o un rol concede un permiso sin declarar.
 * @since 2.1.0
 * @example
 * ```ts
 * // shared/utils/access.ts
 * import { defineAccess } from "@meekojs/meeko/framework";
 *
 * export const access = defineAccess({
 *   permissions: ["orders.read", "orders.refund", "users.manage"],
 *   roles: {
 *     admin: "*",
 *     staff: ["orders.read", "orders.refund"],
 *     client: ["orders.read"],
 *   },
 * });
 * ```
 */
export function defineAccess<const P extends string, const R extends string>(definition: AccessDefinition<P, R>): Access<P, R> {
	const permissions = Object.freeze([...definition.permissions])
	const roles = Object.freeze(Object.keys(definition.roles) as R[])
	checkNames('permission', permissions)
	checkNames('role', roles)
	// A map, not the object: a role named like a member of Object.prototype grants nothing.
	const granted = new Map<string, ReadonlySet<P>>()
	for (const role of roles) {
		const list: '*' | readonly P[] = definition.roles[role]
		const unknown = list === '*' ? undefined : list.find((permission) => !permissions.includes(permission))
		if (unknown !== undefined) throw new TypeError(`defineAccess(): the role ${role} grants ${JSON.stringify(unknown)}, which is not in permissions`)
		granted.set(role, new Set(list === '*' ? permissions : list))
	}
	return Object.freeze({
		permissions,
		roles,
		permissionsOf(held: string | readonly string[] | null | undefined): readonly P[] {
			const sets = (typeof held === 'string' ? [held] : (held ?? [])).map((role) => granted.get(role))
			return permissions.filter((permission) => sets.some((set) => set?.has(permission)))
		},
	})
}

/** Whether `held` has every required permission. Nothing held, or nothing required, is a refusal. */
export function grants(held: readonly string[] | undefined, required: string | readonly string[]): boolean {
	const names = typeof required === 'string' ? [required] : required
	return held !== undefined && names.length > 0 && names.every((name) => held.includes(name))
}
