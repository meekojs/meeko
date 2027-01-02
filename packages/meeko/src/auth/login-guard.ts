// A login guard: throttling per identifier and client, and failures that take the same time
// whatever failed. It generalizes the dashboard's `loginVerdict` and `withConstantFailure`.

import type { ResponseHeaders } from '../server/runtime/cookies'
import type { RateLimitHit } from '../server/runtime/rate-limit'

import { ApiError } from '../server/errors'
import { addressBucket, parseDuration } from '../server/runtime/env'
import { rateLimitKey, retryAfterSeconds } from '../server/runtime/rate-limit'

/**
 * Contador de ventana fija de {@link LoginGuard}: `SessionManager` (`context` no lo expone; páselo
 * desde `server/runtime.ts`) y los `SessionStore` con `rateLimit` (`RedisSessionStore`,
 * `SqlSessionStore` con `rateLimit` en su driver, `MemorySessionStore`) lo cumplen. Debe ser
 * atómico entre instancias y rechazar si falla.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { MemorySessionStore, SessionManager } from "@meekojs/meeko/server";
 * import type { LoginGuardCounter } from "@meekojs/meeko/auth";
 *
 * const counter: LoginGuardCounter = new SessionManager({ store: new MemorySessionStore() });
 * ```
 */
export interface LoginGuardCounter {
	/** Cuenta un intento en la ventana fija `key` y devuelve el total y lo que falta para la siguiente. */
	rateLimit(key: string, windowMs: number): Promise<RateLimitHit>
}

/**
 * Opciones de {@link LoginGuard}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { LoginGuardOptions } from "@meekojs/meeko/auth";
 *
 * declare const sessions: import("@meekojs/meeko/server").SessionManager;
 * const options: LoginGuardOptions = { counter: sessions, limit: 5, window: "15m" };
 * ```
 */
export interface LoginGuardOptions {
	/** Dónde se cuentan los intentos, normalmente el `SessionManager` de la aplicación. */
	readonly counter: LoginGuardCounter
	/**
	 * Intentos por identificador y cliente en cada ventana, correctos o no: 5 por defecto. Por
	 * encima, ese cliente recibe `429` para ese identificador hasta la ventana siguiente, también con
	 * la contraseña correcta.
	 */
	readonly limit?: number | undefined
	/**
	 * Fallos por identificador desde cualquier IP antes de que cada fallo espere más: por defecto,
	 * `limit`. Nunca bloquea: la contraseña correcta desde otro cliente sigue entrando.
	 */
	readonly failureLimit?: number | undefined
	/**
	 * Intentos por identificador desde cualquier IP en cada ventana, correctos o no, por encima de
	 * los cuales todos reciben `429`, también con las credenciales correctas. Sin él (por defecto),
	 * no hay ese límite. Bloquea la cuenta para todos, así que no lo use con la contraseña: es para el
	 * segundo factor, cuyo código de 6 dígitos una red de muchas IP adivinaría sin él, y donde quien
	 * lo intenta ya conoce la contraseña.
	 */
	readonly maxAttempts?: number | undefined
	/** Ventana de los contadores: milisegundos o un texto como `"15m"`; 15 minutos por defecto. */
	readonly window?: number | string | undefined
	/** Duración mínima de un intento fallido en milisegundos; 1000 por defecto. */
	readonly minimumFailureMs?: number | undefined
	/** Espera extra máxima de un fallo, por muchos que acumule el identificador; 15 000 ms por defecto. */
	readonly maxDelayMs?: number | undefined
	/**
	 * Nombre de los contadores, para separar guardas: `"login"` por defecto, y otro como `"mfa"` para
	 * el segundo factor.
	 */
	readonly namespace?: string | undefined
	/**
	 * Caracteres de un identificador normalizado; 256 por defecto. Uno más largo falla sin llamar a
	 * `verify`, y uno recibido de más del cuádruple ni siquiera se normaliza, para que un texto enorme
	 * no cueste una normalización NFKC.
	 */
	readonly maxIdentifierLength?: number | undefined
	/** Reloj monótono en milisegundos; `performance.now` por defecto. Para pruebas. */
	readonly now?: (() => number) | undefined
}

/**
 * Lo que {@link LoginGuard.attempt} usa del `RequestContext` de la petición: la IP del cliente y las
 * cabeceras de la respuesta, donde escribe `Retry-After`. Un `RequestContext` lo cumple.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { LoginAttemptContext } from "@meekojs/meeko/auth";
 *
 * const context: LoginAttemptContext = { clientAddress: "203.0.113.7" };
 * ```
 */
export interface LoginAttemptContext {
	/** IP del cliente, `context.clientAddress`; sin ella, todos los clientes comparten el contador. */
	readonly clientAddress?: string | undefined
	/** Cabeceras de la respuesta, `context.responseHeaders`; con ellas, un `429` lleva `Retry-After`. */
	readonly responseHeaders?: Pick<ResponseHeaders, 'set'> | undefined
}

/**
 * Comprobación de las credenciales de un intento. Recibe el identificador normalizado y devuelve la
 * cuenta si las credenciales son correctas, o `undefined`, `null` o `false` si no.
 *
 * @typeParam T Lo que devuelve un intento correcto, como el usuario.
 * @since 1.15.0
 * @example
 * ```ts
 * import { verifyPassword } from "@meekojs/meeko/password";
 * import type { LoginVerifier } from "@meekojs/meeko/auth";
 *
 * declare function findUser(email: string): Promise<{ id: string; passwordHash: string } | undefined>;
 * declare const password: string;
 * declare const dummyHash: string;
 * const verify: LoginVerifier<{ id: string }> = async (email) => {
 *   const user = await findUser(email);
 *   const valid = await verifyPassword(password, user?.passwordHash ?? dummyHash);
 *   return valid && user ? { id: user.id } : undefined;
 * };
 * ```
 */
export type LoginVerifier<T> = (identifier: string) => Promise<T | false | null | undefined>

/**
 * Normaliza el identificador de una cuenta (correo o nombre de usuario): NFKC, minúsculas
 * independientes del idioma y sin espacios al principio ni al final. Así `Ada@Example.com`,
 * ` ada@example.com` y `ａｄａ@example.com` (anchura completa) son la misma cuenta y el mismo
 * contador. Normalice igual al registrar la cuenta y al buscarla.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { normalizeLoginIdentifier } from "@meekojs/meeko/auth";
 *
 * normalizeLoginIdentifier("  Ada@Example.COM "); // "ada@example.com"
 * ```
 */
export function normalizeLoginIdentifier(identifier: string): string {
	if (typeof identifier !== 'string') return ''
	// Lowercasing can leave a string that is not NFKC (a few characters decompose), so normalize twice.
	return identifier.normalize('NFKC').toLowerCase().normalize('NFKC').trim()
}

/** Base of the exponential extra wait: 1 s, 2 s, 4 s… */
const baseDelayMs = 1000
/** A raw identifier longer than `maxIdentifierLength` times this is refused before normalizing it. */
const rawLengthFactor = 4

function positiveInteger(value: number | undefined, fallback: number, label: string, allowZero = false): number {
	const result = value ?? fallback
	if (!Number.isSafeInteger(result) || result < (allowZero ? 0 : 1)) throw new RangeError(`LoginGuard ${label} must be a ${allowZero ? 'nonnegative' : 'positive'} integer`)
	return result
}

/**
 * Guarda de inicio de sesión que funciona con cualquier `SessionManager` y `context.clientAddress`.
 * `attempt` cuenta el intento y comprueba las credenciales, salvo que el cliente ya esté bloqueado
 * para ese identificador: el `429` ya lo dice, así que `verify` no gasta un hash caro en el atacante.
 * Fuera de ese caso nunca omite ni acorta la comprobación. Decide con estos contadores:
 *
 * - **por identificador y cliente** (la IP, o su red /64 en IPv6), cuenta cada intento: por encima
 *   de `limit` en la ventana, ese cliente recibe `429 RATE_LIMITED` con `Retry-After` para ese
 *   identificador, también con la contraseña correcta;
 * - **por identificador desde cualquier IP**, cuenta sólo los fallos: por encima de `failureLimit`,
 *   cada fallo espera más (1 s, 2 s, 4 s… hasta `maxDelayMs`), pero la contraseña correcta desde otro
 *   cliente sigue entrando, así que nadie bloquea al usuario legítimo desde otra IP;
 * - con `maxAttempts`, **por identificador desde cualquier IP**, cuenta cada intento: por encima,
 *   todos reciben `429`. Es para el segundo factor, nunca para la contraseña.
 *
 * Un fallo, sea un usuario que no existe, una contraseña incorrecta o un `429`, dura como mínimo
 * `minimumFailureMs` más esa espera, así que el tiempo de respuesta no revela qué falló. Una cuenta
 * que no existe recibe el mismo `401 INVALID_CREDENTIALS` y cuenta igual. Un error de `verify` o
 * del contador se relanza tras la misma espera (_fail closed_). Combínela con el `rateLimit` de la
 * ruta, que limita todos los intentos de cada IP antes de leer el cuerpo.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * // server/api/auth/login.post.ts
 * import { verifyPassword } from "@meekojs/meeko/password";
 * import { defineApiRoute } from "@meekojs/meeko/server";
 * import { LoginGuard } from "@meekojs/meeko/auth";
 *
 * declare const sessions: import("@meekojs/meeko/server").SessionManager;
 * declare const loginInput: import("@meekojs/meeko/server").Schema<{ email: string; password: string }>;
 * declare function findUser(email: string): Promise<{ id: string; passwordHash: string } | undefined>;
 * declare const dummyHash: string; // await hashPassword(crypto.randomUUID()), una vez al arrancar
 *
 * const guard = new LoginGuard({ counter: sessions });
 *
 * export default defineApiRoute({
 *   body: loginInput,
 *   rateLimit: { limit: 20, window: "15m" },
 *   handler: async ({ body, context }) => {
 *     const user = await guard.attempt(context, body.email, async (email) => {
 *       const found = await findUser(email);
 *       const valid = await verifyPassword(body.password, found?.passwordHash ?? dummyHash);
 *       return valid && found ? found : undefined;
 *     });
 *     await context.session.create({ user: user.id });
 *     return { ok: true as const };
 *   },
 * });
 * ```
 * @see https://meekojs.com/docs/framework-auth-accounts#guarda-de-inicio-de-sesión
 */
export class LoginGuard {
	private readonly counter: LoginGuardCounter
	private readonly limit: number
	private readonly failureLimit: number
	/**
	 * Intentos por identificador desde cualquier IP, o `undefined` si no hay ese límite. `createAccounts`
	 * lo exige en la guarda del segundo factor.
	 * @since 2.19.0
	 */
	readonly maxAttempts: number | undefined
	private readonly windowMs: number
	private readonly minimumFailureMs: number
	private readonly maxDelayMs: number
	private readonly namespace: string
	private readonly maxIdentifierLength: number
	private readonly now: () => number
	private readonly options: LoginGuardOptions

	/**
	 * @param options Contador, límites, ventana y tiempos.
	 * @throws {TypeError} Sin un `counter` con `rateLimit`, o con un `namespace` vacío.
	 * @throws {RangeError} Si un límite, la ventana o un tiempo no son válidos.
	 */
	constructor(options: LoginGuardOptions) {
		if (!options || typeof options.counter?.rateLimit !== 'function') throw new TypeError('LoginGuard needs a counter with rateLimit, such as the SessionManager')
		this.counter = options.counter
		this.limit = positiveInteger(options.limit, 5, 'limit')
		this.failureLimit = positiveInteger(options.failureLimit, this.limit, 'failureLimit')
		this.maxAttempts = options.maxAttempts === undefined ? undefined : positiveInteger(options.maxAttempts, 1, 'maxAttempts')
		this.windowMs = parseDuration(options.window ?? '15m', 'LoginGuard window')
		this.minimumFailureMs = positiveInteger(options.minimumFailureMs, 1000, 'minimumFailureMs', true)
		this.maxDelayMs = positiveInteger(options.maxDelayMs, 15_000, 'maxDelayMs', true)
		this.maxIdentifierLength = positiveInteger(options.maxIdentifierLength, 256, 'maxIdentifierLength')
		const namespace = options.namespace ?? 'login'
		if (typeof namespace !== 'string' || !/^[\w.:-]{1,64}$/.test(namespace)) throw new TypeError('LoginGuard namespace must be 1 to 64 letters, digits, "_", ".", ":" or "-"')
		this.namespace = namespace
		this.now = options.now ?? (() => performance.now())
		this.options = options
	}

	/**
	 * Otra guarda con los mismos contador, límites y tiempos, pero con sus propios contadores: un
	 * identificador que se cuenta en una no cuenta en la otra.
	 *
	 * @param namespace El nombre de los contadores de la guarda nueva.
	 * @returns La guarda nueva.
	 * @throws {TypeError} Si `namespace` no es válido.
	 * @since 2.5.0
	 * @example
	 * ```ts
	 * import { LoginGuard } from "@meekojs/meeko/auth";
	 *
	 * declare const sessions: import("@meekojs/meeko/server").SessionManager;
	 * const login = new LoginGuard({ counter: sessions });
	 * const mfa = login.withNamespace("mfa");
	 * ```
	 */
	withNamespace(namespace: string): LoginGuard {
		return new LoginGuard({ ...this.options, namespace })
	}

	/**
	 * Decide un intento de inicio de sesión. Normaliza `identifier` con
	 * {@link normalizeLoginIdentifier}, cuenta el intento y, si el cliente no está bloqueado para ese
	 * identificador, llama a `verify` con él. Devuelve lo que devolvió `verify` si las credenciales son
	 * correctas. Si no, lanza tras la duración mínima de un fallo, también cuando el bloqueo evitó
	 * llamar a `verify`.
	 *
	 * @param context El `RequestContext` de la petición (`clientAddress` y `responseHeaders`).
	 * @param identifier Correo o nombre de usuario tal como llegó.
	 * @param verify Comprueba las credenciales con el identificador normalizado.
	 * @throws {ApiError} `INVALID_CREDENTIALS` (`401`) si las credenciales no son correctas, o
	 * `RATE_LIMITED` (`429`, con `Retry-After` y `details.retryAfter`) si el cliente superó `limit`
	 * para ese identificador, o el identificador superó `maxAttempts`.
	 */
	async attempt<T>(context: LoginAttemptContext, identifier: string, verify: LoginVerifier<T>): Promise<T> {
		const started = this.now()
		let minimumMs = this.minimumFailureMs
		try {
			// A huge input is refused before NFKC, whose cost grows with it (NFKC may lengthen or shorten
			// a string, so the raw bound is generous).
			const raw = typeof identifier === 'string' && identifier.length <= this.maxIdentifierLength * rawLengthFactor ? identifier : ''
			const normalized = normalizeLoginIdentifier(raw)
			// An empty or oversized identifier cannot be an account.
			const acceptable = normalized.length > 0 && normalized.length <= this.maxIdentifierLength
			// Every malformed identifier shares one counter subject, which is never a real name.
			const subject = acceptable ? `id:${normalized}` : 'invalid'
			const client = context?.clientAddress ? `ip:${addressBucket(context.clientAddress)}` : 'unknown'
			// The keys are digests: the store never sees the identifier or the address.
			const pair = await this.counter.rateLimit(await rateLimitKey(`auth:${this.namespace}:pair`, `${subject}\n${client}`), this.windowMs)
			// With maxAttempts, every attempt also counts for the identifier from every client.
			const total = this.maxAttempts === undefined ? undefined : await this.counter.rateLimit(await rateLimitKey(`auth:${this.namespace}:attempts`, subject), this.windowMs)
			const lockedFor = Math.max(pair.count > this.limit ? pair.resetInMs : -1, total && total.count > this.maxAttempts! ? total.resetInMs : -1)
			const locked = lockedFor >= 0
			// A locked pair is refused whatever the credentials, and the 429 already says so: checking
			// them would only spend an expensive hash on the attacker. Otherwise they are always checked.
			const account = acceptable && !locked ? await verify(normalized) : undefined
			const valid = account !== undefined && account !== null && account !== false
			if (valid) return account
			// A right password from a locked client counts like a wrong one: the refusal is the same.
			const failures = await this.counter.rateLimit(await rateLimitKey(`auth:${this.namespace}:failures`, subject), this.windowMs)
			minimumMs = this.minimumFailureMs + this.delayFor(failures.count)
			if (locked) {
				const retryAfter = retryAfterSeconds(lockedFor)
				context?.responseHeaders?.set('retry-after', String(retryAfter))
				throw new ApiError('RATE_LIMITED', 429, { message: 'Too many attempts for this identifier', details: { retryAfter } })
			}
			throw new ApiError('INVALID_CREDENTIALS', 401)
		} catch (error) {
			const left = started + minimumMs - this.now()
			if (left > 0) await new Promise((resolve) => setTimeout(resolve, left))
			throw error
		}
	}

	/** The extra wait of a failure when its identifier has `failures` failures in the window. */
	private delayFor(failures: number): number {
		if (failures <= this.failureLimit) return 0
		return Math.min(this.maxDelayMs, baseDelayMs * 2 ** Math.min(failures - this.failureLimit - 1, 16))
	}
}
