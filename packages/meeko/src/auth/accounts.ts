// Accounts service: the glue between the account store, the sessions and the login guard for the
// flows with a password (sign up, sign in, sign out, change password). Hashing is injected so that
// this module stays portable (Web APIs only): `@meekojs/meeko/password` needs `node:crypto`.

import type { SessionHandle } from '../server/runtime/sessions'
import type { Schema } from '../shared/schema'
import type { AccountExtra, AccountRecord, AccountStore, PublicAccount } from './account-store'
import type { LoginAttemptContext, LoginGuard } from './login-guard'

import { ApiError } from '../server/errors'
import { isWellFormedText } from '../server/runtime/well-formed'
import { publicAccount } from './account-store'
import { normalizeLoginIdentifier } from './login-guard'

/** RFC 5321: an address is at most 254 characters. The same cap as the account store. */
const maxEmailLength = 254
const emailPattern = /^[^\s@]+@[^\s@]+$/u
const defaultMinLength = 12
const defaultMaxBytes = 1024

/**
 * Lo que {@link createAccounts} usa del `RequestContext` de la petición: la IP del cliente, las
 * cabeceras de respuesta (para `Retry-After`) y la sesión. Un `RequestContext` lo cumple.
 *
 * @typeParam D Los datos de la sesión que devuelve `sessionData`.
 * @since 2.5.0
 * @example
 * ```ts
 * import type { AccountsContext } from "@meekojs/meeko/auth";
 *
 * declare const context: import("@meekojs/meeko/server").RequestContext;
 * const accountsContext: AccountsContext<any> = context;
 * ```
 */
export interface AccountsContext<D = unknown> extends LoginAttemptContext {
	/** La sesión de la petición (`context.session`). */
	readonly session: Pick<SessionHandle<D>, 'create' | 'current' | 'revoke' | 'revokeAll' | 'revokeOthers'>
}

/**
 * Cómo comprobar y guardar contraseñas: las funciones de `@meekojs/meeko/password` cumplen esta
 * forma (`{ hash: hashPassword, verify: verifyPassword, needsRehash }`), y en un Worker sirve una
 * propia basada en Web Crypto.
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import { hashPassword, needsRehash, verifyPassword } from "@meekojs/meeko/password";
 * import type { PasswordHasher } from "@meekojs/meeko/auth";
 *
 * const hasher: PasswordHasher = { hash: hashPassword, verify: verifyPassword, needsRehash };
 * ```
 */
export interface PasswordHasher {
	/** Calcula el hash de una contraseña. */
	readonly hash: (password: string) => Promise<string>
	/** Comprueba una contraseña contra un hash guardado; `false` si no coincide. */
	readonly verify: (password: string, hash: string) => Promise<boolean>
	/** Si el hash debe recalcularse tras un inicio de sesión correcto; por defecto, nunca. */
	readonly needsRehash?: ((hash: string) => boolean) | undefined
}

/**
 * Reglas de las contraseñas nuevas de {@link createAccounts}. No hay reglas de composición
 * (mayúsculas, símbolos…): sólo longitud y, de forma opcional, contraseñas filtradas (NIST 800-63B).
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import type { PasswordPolicy } from "@meekojs/meeko/auth";
 *
 * const policy: PasswordPolicy = { minLength: 14, isBreached: async (password) => password === "correct horse battery staple" };
 * ```
 */
export interface PasswordPolicy {
	/** Caracteres (puntos de código) como mínimo; 12 por defecto. */
	readonly minLength?: number | undefined
	/** Bytes UTF-8 como máximo, comprobados antes de calcular ningún hash; 1024 por defecto. */
	readonly maxLength?: number | undefined
	/**
	 * Indica si una contraseña aparece en una filtración conocida; si devuelve `true`, se rechaza
	 * como `weak-password`. Un error rechaza el alta o el cambio (_fail closed_). No envíe la
	 * contraseña entera a un tercero: use un servicio de rangos de hash (_k-anonymity_).
	 */
	readonly isBreached?: ((password: string) => boolean | Promise<boolean>) | undefined
}

/**
 * Opciones de {@link createAccounts}.
 *
 * @typeParam X Los campos propios de la cuenta.
 * @typeParam D Los datos de la sesión.
 * @since 2.5.0
 * @example
 * ```ts
 * import { hashPassword, needsRehash, verifyPassword } from "@meekojs/meeko/password";
 * import { LoginGuard, MemoryAccountStore } from "@meekojs/meeko/auth";
 * import type { AccountsOptions } from "@meekojs/meeko/auth";
 *
 * declare const sessions: import("@meekojs/meeko/server").SessionManager;
 * const options: AccountsOptions = {
 *   store: new MemoryAccountStore(),
 *   guard: new LoginGuard({ counter: sessions }),
 *   passwords: { hash: hashPassword, verify: verifyPassword, needsRehash },
 * };
 * ```
 */
export interface AccountsOptions<X extends AccountExtra = AccountExtra, D = { user: string }> {
	/** Dónde viven las cuentas. */
	readonly store: AccountStore<X>
	/**
	 * Guarda de los intentos de entrada. La contraseña actual de `changePassword` se cuenta con una
	 * copia suya de namespace `password`, así que un inicio de sesión no gasta sus intentos.
	 */
	readonly guard: LoginGuard
	/** Cómo calcular y comprobar los hashes. */
	readonly passwords: PasswordHasher
	/** Reglas de las contraseñas nuevas. */
	readonly password?: PasswordPolicy | undefined
	/** Esquema (Standard Schema) de `extra` en el alta; sin él, `extra` se ignora y la cuenta guarda `{}`. */
	readonly extra?: Schema<unknown, X> | undefined
	/** Datos de la sesión de una cuenta; por defecto, `{ user: account.id }`. */
	readonly sessionData?: ((account: PublicAccount<X>) => D) | undefined
	/**
	 * Las demás piezas que dejan un rastro de la cuenta, para revocarlo al cambiar la contraseña:
	 * `OneTimeTokens` cumple esta forma.
	 */
	readonly tokens?: { readonly revokeSubject: (subject: string, purpose?: string) => Promise<number> } | undefined
	/** Si `register` abre sesión en la cuenta nueva; `true` por defecto. Con `false`, el alta no toca la sesión. */
	readonly signInOnRegister?: boolean | undefined
	/**
	 * Exige un almacén persistente (`persistent: true`), como `SessionManager` y `OneTimeTokens`:
	 * con `MemoryAccountStore`, las cuentas se perderían al reiniciar.
	 *
	 * @since 2.6.0
	 */
	readonly production?: boolean | undefined
}

/**
 * Los datos de {@link Accounts.register}.
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import type { AccountRegistration } from "@meekojs/meeko/auth";
 *
 * const input: AccountRegistration = { email: "ada@example.com", password: "correct horse battery staple", extra: { name: "Ada" } };
 * ```
 */
export interface AccountRegistration {
	/** Correo tal como llegó. */
	readonly email: string
	/** Contraseña en texto. */
	readonly password: string
	/** Campos propios, validados con el esquema `extra` de las opciones. */
	readonly extra?: unknown
}

/**
 * Los datos de {@link Accounts.login}.
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import type { AccountCredentials } from "@meekojs/meeko/auth";
 *
 * const input: AccountCredentials = { email: "ada@example.com", password: "correct horse battery staple" };
 * ```
 */
export interface AccountCredentials {
	/** Correo tal como llegó. */
	readonly email: string
	/** Contraseña en texto. */
	readonly password: string
}

/**
 * Los datos de {@link Accounts.changePassword}.
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import type { AccountPasswordChange } from "@meekojs/meeko/auth";
 *
 * const input: AccountPasswordChange = { current: "correct horse battery staple", next: "a brand new long password" };
 * ```
 */
export interface AccountPasswordChange {
	/** La contraseña actual. */
	readonly current: string
	/** La contraseña nueva. */
	readonly next: string
}

/**
 * Por qué {@link Accounts.register} no creó la cuenta.
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import type { AccountsFailure } from "@meekojs/meeko/auth";
 *
 * const messages: Record<AccountsFailure, string> = {
 *   "email-taken": "Ese correo ya tiene cuenta",
 *   "invalid-email": "El correo no es válido",
 *   "weak-password": "La contraseña es demasiado corta o está filtrada",
 *   "invalid-extra": "Faltan datos de la cuenta",
 * };
 * ```
 */
export type AccountsFailure = 'email-taken' | 'invalid-email' | 'weak-password' | 'invalid-extra'

/**
 * El servicio que devuelve {@link createAccounts}. Un resultado `{ error }` es un fallo esperado
 * (se muestra al usuario); una `ApiError` es un rechazo de seguridad (`401` credenciales, `429`
 * demasiados intentos, `401` sin sesión, `409` sesión sin `subject`).
 *
 * @since 2.5.0
 * @example
 * ```ts
 * import type { Accounts } from "@meekojs/meeko/auth";
 *
 * declare const accounts: Accounts;
 * declare const context: import("@meekojs/meeko/auth").AccountsContext<{ user: string }>;
 * const result = await accounts.register(context, { email: "ada@example.com", password: "correct horse battery staple" });
 * if ("error" in result) console.log(result.error);
 * ```
 */
export interface Accounts<X extends AccountExtra = AccountExtra, D = { user: string }> {
	/**
	 * Crea una cuenta y, salvo `signInOnRegister: false`, abre sesión en ella. El hash se calcula
	 * antes de buscar el correo, así que un correo ya usado cuesta lo mismo que uno nuevo.
	 * Devuelve `email-taken` si ya existe: sin verificación de correo, eso delata qué cuentas existen.
	 * Limite la ruta con `rateLimit`.
	 */
	register(context: AccountsContext<D>, input: AccountRegistration): Promise<{ readonly account: PublicAccount<X> } | { readonly error: AccountsFailure }>
	/**
	 * Comprueba las credenciales con la guarda y abre una sesión nueva (otro ID y otro token CSRF)
	 * para la cuenta. Una cuenta que no existe, desactivada o sin contraseña responde igual que una
	 * contraseña incorrecta, tras comparar con un hash ficticio. Si la contraseña cambia o la cuenta
	 * se desactiva mientras se comprueba, la sesión recién abierta se cierra y responde `401`.
	 * @throws {ApiError} `INVALID_CREDENTIALS` (`401`) o `RATE_LIMITED` (`429`, con `Retry-After`).
	 */
	login(context: AccountsContext<D>, input: AccountCredentials): Promise<{ readonly account: PublicAccount<X> }>
	/**
	 * Cierra la sesión: `current` (por defecto) la de la petición, `others` las demás del usuario y
	 * `all` todas, también la de la petición. Devuelve cuántas revocó cuando `scope` es `others` o `all`.
	 * @throws {ApiError} `UNAUTHENTICATED` (`401`) o `SESSION_SUBJECT_REQUIRED` (`409`) con `others` o `all`.
	 */
	logout(context: AccountsContext<D>, options?: { readonly scope?: 'current' | 'others' | 'all' | undefined }): Promise<{ readonly revoked?: number }>
	/**
	 * Cambia la contraseña de la cuenta de la sesión: exige la actual (contada por la guarda), guarda
	 * el hash nuevo, revoca las demás sesiones, rota la de la petición y revoca los tokens pendientes
	 * de `tokens`. Si falla una de esas revocaciones, la otra se intenta igual y el error llega después
	 * de guardar el hash: la contraseña ya es la nueva.
	 * @throws {ApiError} `UNAUTHENTICATED` (`401`), `INVALID_CREDENTIALS` (`401`), `RATE_LIMITED` (`429`) o `CONFLICT` (`409`) si la cuenta cambió a la vez.
	 */
	changePassword(context: AccountsContext<D>, input: AccountPasswordChange): Promise<{ readonly account: PublicAccount<X> } | { readonly error: 'weak-password' }>
}

function byteLength(text: string): number {
	return new TextEncoder().encode(text).length
}

/**
 * Crea el servicio de cuentas con contraseña: alta, entrada, salida y cambio de contraseña, con las
 * defensas que cada proyecto suele olvidar: comparación con un hash ficticio si la cuenta no existe,
 * intentos contados por la guarda, sesión nueva al entrar (sin fijación de sesión), `subject` en la
 * sesión para «tus dispositivos» y revocación de las demás sesiones al cambiar la contraseña. No
 * envía correos ni pide segundo factor. Las contraseñas, los hashes y los correos no entran en
 * ningún error.
 *
 * @param options Almacén, guarda, hasher y reglas.
 * @returns El servicio.
 * @throws {TypeError} Si falta el almacén, la guarda o el hasher.
 * @throws {RangeError} Si `minLength` o `maxLength` no son enteros positivos, o `minLength` supera a `maxLength`.
 * @throws {Error} Con `production: true` y un almacén no persistente.
 * @since 2.5.0
 * @example
 * ```ts
 * // server/api/auth/login.post.ts
 * import { hashPassword, needsRehash, verifyPassword } from "@meekojs/meeko/password";
 * import { createAccounts, LoginGuard, MemoryAccountStore } from "@meekojs/meeko/auth";
 * import { defineApiRoute } from "@meekojs/meeko/server";
 *
 * declare const sessions: import("@meekojs/meeko/server").SessionManager;
 * declare const loginInput: import("@meekojs/meeko/server").Schema<{ email: string; password: string }>;
 *
 * const accounts = createAccounts({
 *   store: new MemoryAccountStore(),
 *   guard: new LoginGuard({ counter: sessions }),
 *   passwords: { hash: hashPassword, verify: verifyPassword, needsRehash },
 * });
 *
 * export default defineApiRoute({
 *   body: loginInput,
 *   rateLimit: { limit: 20, window: "15m" },
 *   handler: async ({ body, context }) => {
 *     await accounts.login(context, body);
 *     return { ok: true as const };
 *   },
 * });
 * ```
 */
export function createAccounts<X extends AccountExtra = AccountExtra, D = { user: string }>(options: AccountsOptions<X, D>): Accounts<X, D> {
	if (!options || typeof options.store?.findByEmail !== 'function') throw new TypeError('createAccounts needs an AccountStore')
	if (typeof options.guard?.attempt !== 'function') throw new TypeError('createAccounts needs a LoginGuard')
	if (typeof options.passwords?.hash !== 'function' || typeof options.passwords.verify !== 'function') throw new TypeError('createAccounts needs passwords with hash and verify')
	if (options.production && options.store.persistent !== true) throw new Error('Persistent account storage is required in production')
	const { store, guard, passwords } = options
	// Its own counters: a login with the identifier of a password change must not spend its attempts.
	const passwordGuard = guard.withNamespace('password')
	const minLength = options.password?.minLength ?? defaultMinLength
	const maxBytes = options.password?.maxLength ?? defaultMaxBytes
	if (!Number.isSafeInteger(minLength) || minLength < 1) throw new RangeError('createAccounts password.minLength must be a positive integer')
	if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new RangeError('createAccounts password.maxLength must be a positive integer')
	if (minLength > maxBytes) throw new RangeError('createAccounts password.minLength cannot exceed password.maxLength')
	const sessionData = options.sessionData ?? ((account: PublicAccount<X>) => ({ user: account.id }) as D)
	const signInOnRegister = options.signInOnRegister ?? true

	// The hash that stands in for an account that does not exist, computed once with the real
	// parameters so that both paths cost the same. A failure is not cached.
	let dummy: Promise<string> | undefined
	const dummyHash = (): Promise<string> => {
		dummy ??= passwords.hash(crypto.randomUUID()).catch((error: unknown) => {
			dummy = undefined
			throw error
		})
		return dummy
	}

	/** Whether `password` can be hashed at all, before spending any hash on it. */
	// UTF-8 takes at least one byte per UTF-16 unit, so a longer string is never encoded.
	const fits = (password: unknown): password is string => typeof password === 'string' && password.length > 0 && password.length <= maxBytes && byteLength(password) <= maxBytes

	/** Whether a new password has the allowed length, before any hash or breach lookup. */
	const allowedLength = (password: unknown): password is string => fits(password) && [...password].length >= minLength

	async function acceptable(password: unknown): Promise<boolean> {
		if (!allowedLength(password)) return false
		return !(await options.password?.isBreached?.(password))
	}

	async function signIn(context: AccountsContext<D>, account: AccountRecord<X>): Promise<PublicAccount<X>> {
		const visible = publicAccount(account)
		// `create` replaces the session of the request with a new id and CSRF token, and revokes the
		// family of a session that belonged to another account: no session fixation.
		await context.session.create(sessionData(visible), { subject: account.id })
		return visible
	}

	/** The session of the request with its user, or the error that says why there is none. */
	function currentSubject(context: AccountsContext<D>): string {
		const current = context.session.current
		if (!current) throw new ApiError('UNAUTHENTICATED', 401)
		if (current.subject === undefined) throw new ApiError('SESSION_SUBJECT_REQUIRED', 409)
		return current.subject
	}

	return {
		async register(context, input) {
			const email = typeof input?.email === 'string' && input.email.length <= maxEmailLength * 4 ? normalizeLoginIdentifier(input.email) : ''
			if (email.length === 0 || email.length > maxEmailLength || !emailPattern.test(email) || !isWellFormedText(email)) return { error: 'invalid-email' }
			let extra: X | undefined
			if (options.extra) {
				const checked = await options.extra['~standard'].validate(input.extra ?? {})
				if (checked.issues) return { error: 'invalid-extra' }
				extra = checked.value
			}
			if (!(await acceptable(input.password))) return { error: 'weak-password' }
			// Hash before looking at the email: a taken email costs the same as a new one.
			const passwordHash = await passwords.hash(input.password)
			const created = await store.create({ email, passwordHash, extra })
			if (created === 'email-taken') return { error: 'email-taken' }
			if (!signInOnRegister) return { account: publicAccount(created) }
			return { account: await signIn(context, created) }
		},

		async login(context, input) {
			const password = input?.password
			const account = await guard.attempt(context, input?.email, async (email) => {
				const found = await store.findByEmail(email)
				// An absent, disabled or passwordless account is compared with the stand-in hash, so the
				// work and the answer are those of a wrong password.
				const stored = found && found.disabledAt === null ? found.passwordHash : null
				const hash = stored ?? (await dummyHash())
				// Beyond the cap nothing is hashed (the guard still pads the failure to its minimum time).
				const valid = fits(password) && (await passwords.verify(password, hash))
				return valid && found && stored !== null ? found : undefined
			})
			let verified = account.passwordHash
			// Best effort: an outdated hash that cannot be replaced now will be on the next login.
			try {
				if (account.passwordHash && passwords.needsRehash?.(account.passwordHash) && fits(password)) {
					const passwordHash = await passwords.hash(password)
					const updated = await store.update(account.id, { passwordHash }, { expectedUpdatedAt: account.updatedAt })
					if (updated) verified = updated.passwordHash
				}
			} catch {
				// ignored on purpose
			}
			const visible = await signIn(context, account)
			// The password may have changed, or the account been disabled, while it was being checked.
			// The new session exists by now, so a change that comes later revokes it; one that came
			// before is seen here, and the session that it could not revoke is closed.
			const latest = await store.findById(account.id)
			if (!latest || latest.disabledAt !== null || latest.passwordHash !== verified) {
				await context.session.revoke()
				throw new ApiError('INVALID_CREDENTIALS', 401)
			}
			return { account: visible }
		},

		async logout(context, logoutOptions = {}) {
			const scope = logoutOptions.scope ?? 'current'
			if (scope === 'current') {
				await context.session.revoke()
				return {}
			}
			if (scope !== 'others' && scope !== 'all') throw new TypeError('logout scope must be "current", "others" or "all"')
			currentSubject(context)
			const revoked = scope === 'others' ? await context.session.revokeOthers() : await context.session.revokeAll()
			return { revoked }
		},

		async changePassword(context, input) {
			const id = currentSubject(context)
			const account = await store.findById(id)
			// A session of a deleted or disabled account is not an account that can change anything.
			if (!account || account.disabledAt !== null) throw new ApiError('UNAUTHENTICATED', 401)
			const current = input?.current
			// A length the policy refuses says nothing about the current password: checked first, it
			// does not spend an attempt of the guard.
			if (!allowedLength(input?.next)) return { error: 'weak-password' }
			// The current password is throttled like a login, on counters of its own.
			await passwordGuard.attempt(context, account.id, async () => {
				const hash = account.passwordHash ?? (await dummyHash())
				const valid = fits(current) && (await passwords.verify(current, hash))
				return valid && account.passwordHash !== null ? true : undefined
			})
			if (!(await acceptable(input.next))) return { error: 'weak-password' }
			const passwordHash = await passwords.hash(input.next)
			const updated = await store.update(account.id, { passwordHash }, { expectedUpdatedAt: account.updatedAt })
			if (!updated) throw new ApiError('CONFLICT', 409)
			// The password is the new one: every other way in is closed, and so is the old cookie. Both
			// are tried even if one fails.
			const revoked = await Promise.allSettled([context.session.revokeOthers(), options.tokens?.revokeSubject(account.id)])
			for (const result of revoked) if (result.status === 'rejected') throw result.reason
			return { account: publicAccount(updated) }
		},
	}
}
