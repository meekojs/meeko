import type { RequestCookies } from '../../server/runtime/cookies'
import type { RedisSessionClient } from '../../server/runtime/session-stores'

import { decodeBase64Url, encodeBase64Url, randomBytes, sha256, timingSafeEqual, utf8 } from './bytes'
import { challengeOf } from './client-data'
import { WebAuthnError } from './errors'

/**
 * Almacén de los retos pendientes de WebAuthn (desde `1.15`). Cada reto se guarda una vez y se
 * consume una vez: `take` lo lee y lo borra en la misma operación atómica, así que dos peticiones
 * con el mismo reto nunca lo ven las dos, ni en instancias distintas.
 *
 * Meeko incluye {@link MemoryWebAuthnChallengeStore} (una instancia) y
 * {@link RedisWebAuthnChallengeStore}. Para SQL, `take` es un `DELETE … RETURNING`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnChallengeStore } from "@meekojs/meeko/auth";
 * import { pool } from "./db.js";
 *
 * export const sqlChallengeStore: WebAuthnChallengeStore = {
 *   async set(key, value, ttlMs) {
 *     await pool.query("INSERT INTO webauthn_challenges (key, value, expires_at) VALUES ($1, $2, $3)", [key, value, Date.now() + ttlMs]);
 *   },
 *   async take(key) {
 *     const { rows } = await pool.query("DELETE FROM webauthn_challenges WHERE key = $1 AND expires_at > $2 RETURNING value", [key, Date.now()]);
 *     return rows[0]?.value;
 *   },
 * };
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-passkeys.md
 */
export interface WebAuthnChallengeStore {
	/** Guarda `value` en `key` durante `ttlMs` milisegundos. Debe rechazar si el almacenamiento falla. */
	set(key: string, value: string, ttlMs: number): Promise<void>
	/**
	 * Lee y borra `key` de forma atómica: devuelve el valor sólo a la primera llamada y `undefined`
	 * a las siguientes, o si caducó o nunca existió.
	 */
	take(key: string): Promise<string | undefined>
}

/**
 * Opciones de {@link MemoryWebAuthnChallengeStore}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { MemoryWebAuthnChallengeStoreOptions } from "@meekojs/meeko/auth";
 *
 * const options: MemoryWebAuthnChallengeStoreOptions = { maxEntries: 50_000 };
 * ```
 */
export interface MemoryWebAuthnChallengeStoreOptions {
	/** Retos pendientes como mucho; al llegar, se descartan los caducados y después los más antiguos. Por defecto, 10 000. */
	readonly maxEntries?: number | undefined
}

/**
 * Retos de WebAuthn en la memoria del proceso (desde `1.15`): para desarrollo o una aplicación de
 * una sola instancia. Con varias instancias, un reto emitido por una no existe en las demás; use
 * {@link RedisWebAuthnChallengeStore} u otro almacén compartido. Guarda como mucho `maxEntries`
 * retos y, al llenarse, olvida los más antiguos: limite la ruta de opciones con `rateLimit`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { MemoryWebAuthnChallengeStore, WebAuthnChallenges } from "@meekojs/meeko/auth";
 *
 * export const challenges = new WebAuthnChallenges({ store: new MemoryWebAuthnChallengeStore() });
 * ```
 */
export class MemoryWebAuthnChallengeStore implements WebAuthnChallengeStore {
	private readonly entries = new Map<string, { readonly value: string; readonly expiresAt: number }>()
	private readonly maxEntries: number
	/** @param options Límite de retos pendientes. */
	constructor(options: MemoryWebAuthnChallengeStoreOptions = {}) {
		const maxEntries = options.maxEntries ?? 10_000
		if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new RangeError('maxEntries must be a positive integer')
		this.maxEntries = maxEntries
	}
	/** Guarda el reto; si el almacén está lleno, descarta primero los caducados y después los más antiguos. */
	async set(key: string, value: string, ttlMs: number): Promise<void> {
		const now = Date.now()
		this.entries.delete(key)
		if (this.entries.size >= this.maxEntries) {
			for (const [entryKey, entry] of this.entries) if (entry.expiresAt <= now) this.entries.delete(entryKey)
			// A Map iterates in insertion order: the first keys are the oldest.
			for (const entryKey of this.entries.keys()) {
				if (this.entries.size < this.maxEntries) break
				this.entries.delete(entryKey)
			}
		}
		this.entries.set(key, { value, expiresAt: now + ttlMs })
	}
	/** Lee y borra el reto; `undefined` si no existe o caducó. */
	async take(key: string): Promise<string | undefined> {
		const entry = this.entries.get(key)
		this.entries.delete(key)
		return entry && entry.expiresAt > Date.now() ? entry.value : undefined
	}
}

/**
 * Opciones de {@link RedisWebAuthnChallengeStore}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { RedisWebAuthnChallengeStoreOptions } from "@meekojs/meeko/auth";
 *
 * const options: RedisWebAuthnChallengeStoreOptions = { prefix: "example:prod:" };
 * ```
 */
export interface RedisWebAuthnChallengeStoreOptions {
	/** Prefijo de las claves, único por aplicación y entorno; termina en `:` y no tiene espacios. Las claves son `<prefix>webauthn:<resumen>`. */
	readonly prefix: string
}

const takeScript = "-- meeko:webauthn:take\nlocal value = redis.call('GET', KEYS[1]) if value then redis.call('DEL', KEYS[1]) end return value"

/**
 * Retos de WebAuthn en Redis (desde `1.15`), compartidos por todas las instancias. Acepta el mismo
 * cliente que `RedisSessionStore` (`node-redis` o un adaptador con `get`, `set` con `PX`, `del` y
 * `eval`): `set` escribe con caducidad y `take` lee y borra en un script Lua atómico, así que un reto
 * nunca se consume dos veces.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { createClient } from "redis";
 * import { RedisWebAuthnChallengeStore, WebAuthnChallenges } from "@meekojs/meeko/auth";
 *
 * const redis = createClient({ url: process.env.MEEKO_REDIS_URL });
 * await redis.connect();
 * export const challenges = new WebAuthnChallenges({ store: new RedisWebAuthnChallengeStore(redis, { prefix: "example:prod:" }) });
 * ```
 */
export class RedisWebAuthnChallengeStore implements WebAuthnChallengeStore {
	private readonly prefix: string
	/**
	 * @param client Cliente Redis conectado; el almacén no lo cierra.
	 * @param options Prefijo de las claves.
	 * @throws {TypeError} Si el prefijo está vacío, tiene espacios o no termina en `:`.
	 */
	constructor(
		private readonly client: Pick<RedisSessionClient, 'eval' | 'set'>,
		options: RedisWebAuthnChallengeStoreOptions,
	) {
		if (!options?.prefix || !options.prefix.endsWith(':') || /\s/.test(options.prefix)) throw new TypeError("WebAuthn Redis prefix must be nonempty, contain no whitespace, and end with ':'")
		this.prefix = `${options.prefix}webauthn:`
	}
	/** Escribe el reto con `SET … PX`. */
	async set(key: string, value: string, ttlMs: number): Promise<void> {
		await this.client.set(this.prefix + key, value, { PX: ttlMs })
	}
	/** Lee y borra el reto en un script atómico. */
	async take(key: string): Promise<string | undefined> {
		const value = await this.client.eval(takeScript, { keys: [this.prefix + key], arguments: [] })
		return typeof value === 'string' ? value : undefined
	}
}

/**
 * Ceremonia de WebAuthn: el registro de una passkey o un inicio de sesión.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnCeremony } from "@meekojs/meeko/auth";
 *
 * const ceremony: WebAuthnCeremony = "authentication";
 * ```
 */
export type WebAuthnCeremony = 'authentication' | 'registration'

/**
 * Opciones de {@link WebAuthnChallenges}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { MemoryWebAuthnChallengeStore } from "@meekojs/meeko/auth";
 * import type { WebAuthnChallengesOptions } from "@meekojs/meeko/auth";
 *
 * const options: WebAuthnChallengesOptions = { store: new MemoryWebAuthnChallengeStore(), ttlMs: 5 * 60_000 };
 * ```
 */
export interface WebAuthnChallengesOptions {
	/** Dónde viven los retos pendientes. */
	readonly store: WebAuthnChallengeStore
	/** Vida de un reto en milisegundos, entre 10 s y 1 h. Por defecto, 5 minutos, el `timeout` de las opciones. */
	readonly ttlMs?: number | undefined
	/** Nombre de la cookie que liga los retos al navegador. Por defecto, `__Host-meeko.webauthn`; debe empezar por `__Host-`. */
	readonly cookieName?: string | undefined
}

/**
 * Un reto consumido por {@link WebAuthnChallenges.consume}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { ConsumedWebAuthnChallenge } from "@meekojs/meeko/auth";
 *
 * const expected = (consumed: ConsumedWebAuthnChallenge) => consumed.challenge;
 * ```
 */
export interface ConsumedWebAuthnChallenge {
	/** El reto en base64url, para `expectedChallenge`. */
	readonly challenge: string
	/** El _user handle_ que se guardó con el reto, si se guardó uno. */
	readonly userHandle?: string | undefined
}

/** The `context` the challenge helpers need: the request cookies. */
interface CookieContext {
	readonly cookies: RequestCookies
}

const defaultTtlMs = 5 * 60_000
const minTtlMs = 10_000
const maxTtlMs = 60 * 60_000
const bindingBytes = 32
const recordVersion = 1

interface ChallengeRecord {
	readonly v: number
	readonly c: WebAuthnCeremony
	readonly b: string
	readonly e: number
	readonly u?: string
}

function notFound(message: string): WebAuthnError {
	return new WebAuthnError('WEBAUTHN_CHALLENGE_NOT_FOUND', message)
}

async function digest(value: string): Promise<string> {
	return encodeBase64Url(await sha256(utf8(value)))
}

function isCeremony(value: unknown): value is WebAuthnCeremony {
	return value === 'registration' || value === 'authentication'
}

/**
 * Retos de un solo uso para las ceremonias de WebAuthn (desde `1.15`).
 *
 * `save` guarda el reto de unas opciones en el almacén, con su ceremonia, su caducidad y, si se
 * indica, el _user handle_ del usuario; la clave es el SHA-256 del reto. Además liga el reto al
 * navegador con una cookie `__Host-meeko.webauthn` aleatoria, `HttpOnly`, `Secure`,
 * `SameSite=Strict` y host-only, cuyo resumen se guarda con el reto.
 *
 * `consume` lee el reto del `clientDataJSON` de la respuesta y lo saca del almacén en una operación
 * atómica antes de verificar nada: el reto se gasta aunque la verificación falle, y una segunda
 * petición con el mismo reto, en esta u otra instancia, recibe `WEBAUTHN_CHALLENGE_NOT_FOUND`.
 * También lo rechaza si caducó, si es de otra ceremonia o si la cookie del navegador no es la del
 * que pidió las opciones.
 *
 * **Por qué un almacén y una cookie.** Un reto guardado sólo en una cookie (aunque vaya firmado)
 * puede reenviarse con la misma respuesta mientras no caduque: el servidor no recuerda que ya se
 * usó. El almacén lo hace imposible. La cookie no guarda el reto, sólo liga el almacén al navegador:
 * un reto emitido a otro navegador no sirve aquí. No se usa la sesión de Meeko porque el inicio de
 * sesión ocurre sin sesión y sus datos no se pueden modificar sin crear otra. Como la cookie es la
 * misma para todas las ceremonias del navegador, varias pestañas y la interfaz condicional
 * conviven: cada reto tiene su propia entrada en el almacén.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * // server/lib/passkeys.ts
 * import { defineWebAuthnRelyingParty, MemoryWebAuthnChallengeStore, WebAuthnChallenges } from "@meekojs/meeko/auth";
 *
 * export const relyingParty = defineWebAuthnRelyingParty({ id: "example.com", name: "Example", origins: ["https://example.com"] });
 * export const challenges = new WebAuthnChallenges({ store: new MemoryWebAuthnChallengeStore() });
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-passkeys.md
 */
export class WebAuthnChallenges {
	/** Vida de un reto en milisegundos. */
	readonly ttlMs: number
	/** Nombre de la cookie que liga los retos al navegador. */
	readonly cookieName: string
	private readonly store: WebAuthnChallengeStore
	/**
	 * @param options Almacén, vida de los retos y nombre de la cookie.
	 * @throws {TypeError} Si falta el almacén o la cookie no empieza por `__Host-`.
	 * @throws {RangeError} Si `ttlMs` está fuera de los límites.
	 */
	constructor(options: WebAuthnChallengesOptions) {
		const store = options?.store
		if (typeof store?.set !== 'function' || typeof store.take !== 'function') throw new TypeError('WebAuthnChallenges needs a store with set and take')
		const ttlMs = options.ttlMs ?? defaultTtlMs
		if (!Number.isInteger(ttlMs) || ttlMs < minTtlMs || ttlMs > maxTtlMs) throw new RangeError(`WebAuthn challenge ttlMs must be an integer between ${minTtlMs} and ${maxTtlMs}`)
		const cookieName = options.cookieName ?? '__Host-meeko.webauthn'
		if (!/^__Host-[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(cookieName)) throw new TypeError('The WebAuthn challenge cookie name must start with __Host-')
		this.store = store
		this.ttlMs = ttlMs
		this.cookieName = cookieName
	}

	/**
	 * Guarda el reto de unas opciones recién creadas y liga el navegador con la cookie. Llámelo en la
	 * misma ruta que crea las opciones, antes de devolverlas.
	 *
	 * @param context El `context` de la ruta, para escribir la cookie.
	 * @param ceremony `"registration"` o `"authentication"`.
	 * @param challenge El `challenge` de las opciones.
	 * @param extra `userHandle` del usuario que registra la passkey, o el de un inicio de sesión que
	 * ya conoce al usuario; `consume` lo devuelve.
	 * @throws {TypeError} Si la ceremonia, el reto o el _user handle_ no son válidos.
	 */
	async save(context: CookieContext, ceremony: WebAuthnCeremony, challenge: string, extra: { readonly userHandle?: string | undefined } = {}): Promise<void> {
		if (!isCeremony(ceremony)) throw new TypeError('WebAuthn ceremony must be registration or authentication')
		const bytes = decodeBase64Url(challenge, 64)
		if (!bytes || bytes.length < 16) throw new TypeError('The WebAuthn challenge must be the base64url challenge of the options')
		const userHandle = extra.userHandle
		if (userHandle !== undefined && !decodeBase64Url(userHandle, 64)?.length) throw new TypeError('The WebAuthn userHandle must be base64url of 1 to 64 bytes')
		const current = context.cookies.get(this.cookieName)
		const binding = current !== undefined && decodeBase64Url(current, bindingBytes)?.length === bindingBytes ? current : encodeBase64Url(randomBytes(bindingBytes))
		const entry: ChallengeRecord = { v: recordVersion, c: ceremony, b: await digest(binding), e: Date.now() + this.ttlMs, ...(userHandle === undefined ? {} : { u: userHandle }) }
		await this.store.set(await digest(challenge), JSON.stringify(entry), this.ttlMs)
		// The cookie outlives every challenge it binds: each save extends it to this challenge's life.
		context.cookies.set(this.cookieName, binding, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/', maxAge: Math.ceil(this.ttlMs / 1000) })
	}

	/**
	 * Consume el reto de una respuesta de WebAuthn: lo saca del almacén (para siempre, aunque después
	 * la verificación falle) y comprueba su ceremonia, su caducidad y la cookie del navegador.
	 *
	 * @param context El `context` de la ruta, para leer la cookie.
	 * @param ceremony La ceremonia que se verifica.
	 * @param response La respuesta del navegador, sin validar.
	 * @returns El reto para `expectedChallenge` y el _user handle_ guardado con él.
	 * @throws {WebAuthnError} `WEBAUTHN_CHALLENGE_NOT_FOUND` si el reto no existe, caducó, ya se usó,
	 * es de otra ceremonia o de otro navegador; `WEBAUTHN_INVALID_RESPONSE` o
	 * `WEBAUTHN_INVALID_CLIENT_DATA` si la respuesta no trae un `clientDataJSON` legible.
	 */
	async consume(context: CookieContext, ceremony: WebAuthnCeremony, response: unknown): Promise<ConsumedWebAuthnChallenge> {
		if (!isCeremony(ceremony)) throw new TypeError('WebAuthn ceremony must be registration or authentication')
		const inner = typeof response === 'object' && response !== null ? (response as { response?: unknown }).response : undefined
		const clientDataJSON = typeof inner === 'object' && inner !== null ? (inner as { clientDataJSON?: unknown }).clientDataJSON : undefined
		const challenge = challengeOf(clientDataJSON)
		const stored = await this.store.take(await digest(challenge))
		if (stored === undefined) throw notFound('WebAuthn challenge is unknown, expired or already used')
		let entry: ChallengeRecord
		try {
			entry = JSON.parse(stored) as ChallengeRecord
		} catch {
			throw notFound('Stored WebAuthn challenge is unreadable')
		}
		if (entry?.v !== recordVersion || entry.c !== ceremony) throw notFound('WebAuthn challenge belongs to another ceremony')
		if (typeof entry.e !== 'number' || entry.e <= Date.now()) throw notFound('WebAuthn challenge expired')
		const cookie = context.cookies.get(this.cookieName)
		const binding = cookie === undefined ? undefined : decodeBase64Url(await digest(cookie), 32)
		const expected = typeof entry.b === 'string' ? decodeBase64Url(entry.b, 32) : undefined
		if (!binding || !expected || !timingSafeEqual(binding, expected)) throw notFound('WebAuthn challenge was issued to another browser')
		return typeof entry.u === 'string' ? { challenge, userHandle: entry.u } : { challenge }
	}
}
