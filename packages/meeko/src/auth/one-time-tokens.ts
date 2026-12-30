// One-time tokens: password reset, magic links, email verification and invitations. A token is
// 32 random bytes in base64url; the store only keeps its SHA-256, so a leaked table or Redis dump
// cannot be replayed. `consume` is atomic and single-use in every store.

import type { RedisSessionClient } from '../server/runtime/session-stores'
import type { JsonObject } from './primitives/json-data'

import { encodeBase64Url } from '../server/runtime/base64url'
import { isWellFormedText } from '../server/runtime/well-formed'
import { parseJsonObject, serializeJsonObject } from './primitives/json-data'
import { randomBytes, sha256Base64Url } from './primitives/secure-bytes'

/** Random bytes of a token: 256 bits. */
const tokenBytes = 32
/** A token is exactly the unpadded base64url of {@link tokenBytes} bytes. */
const tokenPattern = /^[A-Za-z0-9_-]{43}$/
/** A SHA-256 digest in unpadded base64url. */
const digestPattern = /^[A-Za-z0-9_-]{43}$/
const purposePattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/
const maxSubjectLength = 256
const maxDataBytes = 4096
const defaultTtlMs = 60 * 60 * 1000
const maxTtlMs = 30 * 24 * 60 * 60 * 1000
const defaultMaxPending = 10
const maxMaxPending = 100

/**
 * Datos propios de un token de un solo uso: un objeto JSON simple (textos, números finitos,
 * booleanos, `null`, arrays y objetos) de como mucho 4096 bytes serializado. Viaja al store, nunca
 * en el enlace; por ejemplo, el correo nuevo de un cambio de correo o el rol de una invitación.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OneTimeTokenData } from "@meekojs/meeko/auth";
 *
 * const data: OneTimeTokenData = { email: "ada@example.com", role: "editor" };
 * ```
 */
export type OneTimeTokenData = JsonObject

/**
 * Registro de un token en su store. Sólo guarda el resumen SHA-256 del token, nunca el token.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OneTimeTokenRecord } from "@meekojs/meeko/auth";
 *
 * const record: OneTimeTokenRecord = {
 *   digest: "n4bQgYhMfWWaL-qgxVrQFaO_TxsrC4Is0V1sFbDwCgg",
 *   purpose: "password-reset",
 *   subject: "user_42",
 *   createdAt: Date.now(),
 *   expiresAt: Date.now() + 3_600_000,
 * };
 * ```
 */
export interface OneTimeTokenRecord {
	/** SHA-256 del token en base64url sin relleno (43 caracteres): la clave del registro. */
	readonly digest: string
	/** Propósito del token, como `password-reset`: un token sólo se canjea con el suyo. */
	readonly purpose: string
	/** Sujeto del token, normalmente el ID del usuario. */
	readonly subject: string
	/** {@link OneTimeTokenData} serializados en JSON, o `undefined` sin datos. */
	readonly dataJson?: string | undefined
	/** Creación, en milisegundos desde la época. */
	readonly createdAt: number
	/** Caducidad, en milisegundos desde la época. */
	readonly expiresAt: number
}

/**
 * Qué debe cumplir un registro para que el store lo devuelva o lo canjee: el propósito, el sujeto
 * si se indica y que no haya caducado en `now`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OneTimeTokenQuery } from "@meekojs/meeko/auth";
 *
 * const query: OneTimeTokenQuery = { purpose: "email-verification", subject: "user_42", now: Date.now() };
 * ```
 */
export interface OneTimeTokenQuery {
	/** Propósito exigido. */
	readonly purpose: string
	/** Sujeto exigido, o `undefined` para cualquiera. */
	readonly subject?: string | undefined
	/** Instante de la comprobación, en milisegundos desde la época: el registro debe caducar después. */
	readonly now: number
}

/**
 * Almacén de los tokens de un solo uso. `MemoryOneTimeTokenStore`, `RedisOneTimeTokenStore` y
 * `SqlOneTimeTokenStore` lo implementan; uno propio debe cumplir lo mismo:
 *
 * - `consume` es atómico frente a peticiones concurrentes de todas las instancias: de dos canjes
 *   simultáneos del mismo token, sólo uno devuelve el registro.
 * - Un error del almacenamiento rechaza la promesa (_fail closed_); nunca devuelve un registro que
 *   no comprobó.
 * - Los errores no incluyen resúmenes, sujetos ni datos.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { OneTimeTokens } from "@meekojs/meeko/auth";
 * import type { OneTimeTokenStore } from "@meekojs/meeko/auth";
 *
 * declare const store: OneTimeTokenStore;
 * const tokens = new OneTimeTokens({ store, production: store.persistent });
 * ```
 */
export interface OneTimeTokenStore {
	/** `true` si los tokens sobreviven a un reinicio y se comparten entre instancias. Producción lo exige. */
	readonly persistent: boolean
	/**
	 * Guarda un registro nuevo. Si el sujeto ya tiene `maxPending` tokens pendientes con ese
	 * propósito, borra antes los más antiguos, de modo que nunca pasa de ese número.
	 */
	insert(record: OneTimeTokenRecord, maxPending: number): Promise<void>
	/** Borra y devuelve, en una operación atómica, el registro de `digest` si cumple `query`; si no, `undefined`. */
	consume(digest: string, query: OneTimeTokenQuery): Promise<OneTimeTokenRecord | undefined>
	/** Devuelve sin borrarlo el registro de `digest` si cumple `query`; si no, `undefined`. */
	find(digest: string, query: OneTimeTokenQuery): Promise<OneTimeTokenRecord | undefined>
	/** Borra los tokens pendientes de `subject`, sólo los de `purpose` si se indica, y devuelve cuántos borró. */
	revokeSubject(subject: string, purpose: string | undefined): Promise<number>
	/** Libera los recursos propios del store. */
	close?(): Promise<void>
}

/**
 * Opciones de {@link OneTimeTokens}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { MemoryOneTimeTokenStore } from "@meekojs/meeko/auth";
 * import type { OneTimeTokensOptions } from "@meekojs/meeko/auth";
 *
 * const options: OneTimeTokensOptions = { store: new MemoryOneTimeTokenStore(), ttlMs: 15 * 60 * 1000 };
 * ```
 */
export interface OneTimeTokensOptions {
	/** Almacén de los tokens. */
	readonly store: OneTimeTokenStore
	/** Exige un store persistente (`persistent: true`), como `SessionManager`. */
	readonly production?: boolean | undefined
	/** Duración por defecto de un token en milisegundos; 1 hora. Como mucho 30 días. */
	readonly ttlMs?: number | undefined
	/**
	 * Tokens pendientes por sujeto y propósito; 10 por defecto, como mucho 100. Al emitir uno más,
	 * el más antiguo deja de valer.
	 */
	readonly maxPendingPerSubject?: number | undefined
	/** Reloj en milisegundos desde la época; `Date.now` por defecto. Para pruebas. */
	readonly now?: (() => number) | undefined
}

/**
 * Qué emitir con {@link OneTimeTokens.issue}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OneTimeTokenIssue } from "@meekojs/meeko/auth";
 *
 * const issue: OneTimeTokenIssue = { purpose: "invitation", subject: "team_7", data: { email: "ada@example.com" }, ttlMs: 7 * 24 * 60 * 60 * 1000 };
 * ```
 */
export interface OneTimeTokenIssue {
	/**
	 * Para qué sirve el token, como `password-reset`, `magic-link` o `email-verification`: de 1 a 64
	 * caracteres entre letras ASCII, dígitos y `.`, `_`, `:` y `-`, empezando por letra o dígito.
	 */
	readonly purpose: string
	/** A quién pertenece, normalmente el ID del usuario: un texto de 1 a 256 caracteres. */
	readonly subject: string
	/** Datos que devuelve el canje; véase {@link OneTimeTokenData}. */
	readonly data?: OneTimeTokenData | undefined
	/** Duración de este token en milisegundos; por defecto, la de las opciones. Como mucho 30 días. */
	readonly ttlMs?: number | undefined
	/**
	 * Cuántos tokens pendientes de este sujeto y propósito quedan al emitir éste, de 1 a 100; por
	 * defecto, `maxPendingPerSubject`.
	 * @since 2.18.0
	 */
	readonly maxPending?: number | undefined
}

/**
 * Un token recién emitido. `token` sólo existe aquí: envíelo (por correo, en un enlace) y no lo
 * guarde ni lo escriba en registros.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { IssuedOneTimeToken } from "@meekojs/meeko/auth";
 *
 * function resetLink(issued: IssuedOneTimeToken): string {
 *   return `https://example.com/reset-password#token=${issued.token}`;
 * }
 * ```
 */
export interface IssuedOneTimeToken {
	/** El token, 43 caracteres base64url (256 bits aleatorios). */
	readonly token: string
	/** Caducidad, en milisegundos desde la época. */
	readonly expiresAt: number
}

/**
 * Qué exigir al canjear o consultar un token.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OneTimeTokenCheck } from "@meekojs/meeko/auth";
 *
 * const check: OneTimeTokenCheck = { purpose: "email-verification", subject: "user_42" };
 * ```
 */
export interface OneTimeTokenCheck {
	/** Propósito con el que se emitió; un token de otro propósito no vale y no se gasta. */
	readonly purpose: string
	/**
	 * Sujeto exigido, por ejemplo el usuario de la sesión al verificar su correo; un token de otro
	 * sujeto no vale y no se gasta.
	 */
	readonly subject?: string | undefined
}

/**
 * Lo que devuelve un token válido.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OneTimeTokenGrant } from "@meekojs/meeko/auth";
 *
 * function userOf(grant: OneTimeTokenGrant | undefined): string | undefined {
 *   return grant?.subject;
 * }
 * ```
 */
export interface OneTimeTokenGrant {
	/** Sujeto con el que se emitió. */
	readonly subject: string
	/** Datos con los que se emitió, o `undefined`. */
	readonly data: OneTimeTokenData | undefined
	/** Caducidad, en milisegundos desde la época. */
	readonly expiresAt: number
}

function checkPurpose(purpose: unknown): string {
	if (typeof purpose !== 'string' || !purposePattern.test(purpose)) throw new TypeError('One-time token purpose must be 1 to 64 ASCII letters, digits, ".", "_", ":" or "-", starting with a letter or digit')
	return purpose
}

function checkSubject(subject: unknown): string {
	// Without unpaired surrogates: Redis's Lua decoder refuses their JSON escape, so the token could never be consumed.
	if (typeof subject !== 'string' || subject.length === 0 || subject.length > maxSubjectLength || !isWellFormedText(subject)) throw new TypeError(`One-time token subject must be a well-formed string of 1 to ${maxSubjectLength} characters`)
	return subject
}

function checkTtl(ttlMs: unknown, label: string): number {
	if (typeof ttlMs !== 'number' || !Number.isSafeInteger(ttlMs) || ttlMs <= 0 || ttlMs > maxTtlMs) throw new RangeError(`${label} must be a positive integer of milliseconds of at most 30 days`)
	return ttlMs
}

function checkMaxPending(maxPending: number, label: string): number {
	if (!Number.isSafeInteger(maxPending) || maxPending < 1 || maxPending > maxMaxPending) throw new RangeError(`${label} must be an integer from 1 to ${maxMaxPending}`)
	return maxPending
}

/** Whether a record that a store returned really satisfies the query: a defense against a faulty custom store. */
function satisfies(record: OneTimeTokenRecord | undefined, digest: string, query: OneTimeTokenQuery): record is OneTimeTokenRecord {
	return record !== undefined && record.digest === digest && record.purpose === query.purpose && (query.subject === undefined || record.subject === query.subject) && typeof record.expiresAt === 'number' && record.expiresAt > query.now
}

/**
 * Tokens de un solo uso para restablecer la contraseña, enlaces mágicos, verificación de correo e
 * invitaciones. Cada token tiene 256 bits aleatorios, un propósito, un sujeto, datos opcionales y
 * caducidad; el store sólo guarda su SHA-256. `consume` es atómico: de dos canjes simultáneos sólo
 * uno gana. Un token desconocido, caducado, ya usado, de otro propósito o de otro sujeto devuelve
 * lo mismo, `undefined`, sin pistas de cuál fue el motivo.
 *
 * Con `production: true` exige un store persistente: `MemoryOneTimeTokenStore` sólo vale en
 * desarrollo y pruebas.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { OneTimeTokens, RedisOneTimeTokenStore } from "@meekojs/meeko/auth";
 *
 * declare const redis: import("@meekojs/meeko/server").RedisSessionClient;
 * const tokens = new OneTimeTokens({ store: new RedisOneTimeTokenStore(redis, { prefix: "app:prod:" }), production: true });
 *
 * // Al pedir el restablecimiento: los enlaces anteriores dejan de valer.
 * await tokens.revokeSubject("user_42", "password-reset");
 * const { token } = await tokens.issue({ purpose: "password-reset", subject: "user_42", ttlMs: 30 * 60 * 1000 });
 *
 * // Al enviar el formulario con la contraseña nueva:
 * const grant = await tokens.consume(token, { purpose: "password-reset" });
 * if (!grant) throw new Error("enlace no válido o caducado");
 * ```
 * @see https://meekojs.com/docs/framework-auth-accounts#tokens-de-un-solo-uso
 */
export class OneTimeTokens {
	private readonly store: OneTimeTokenStore
	private readonly ttlMs: number
	private readonly maxPending: number
	private readonly now: () => number

	/**
	 * @param options Store, modo de producción, duración por defecto y límite de pendientes.
	 * @throws {Error} En producción con un store no persistente.
	 * @throws {RangeError} Si `ttlMs` o `maxPendingPerSubject` no son válidos.
	 */
	constructor(options: OneTimeTokensOptions) {
		if (!options || typeof options.store !== 'object' || options.store === null) throw new TypeError('OneTimeTokens needs a store')
		if (options.production && options.store.persistent !== true) throw new Error('Persistent one-time token storage is required in production')
		this.store = options.store
		this.ttlMs = options.ttlMs === undefined ? defaultTtlMs : checkTtl(options.ttlMs, 'OneTimeTokens ttlMs')
		this.maxPending = checkMaxPending(options.maxPendingPerSubject ?? defaultMaxPending, 'OneTimeTokens maxPendingPerSubject')
		this.now = options.now ?? Date.now
	}

	/**
	 * Emite un token y guarda su resumen. Devuelve el token, que no vuelve a estar disponible.
	 * @throws {TypeError} Si el propósito, el sujeto o los datos no son válidos.
	 * @throws {RangeError} Si `ttlMs` o `maxPending` no son válidos o los datos pasan de 4096 bytes.
	 */
	async issue(options: OneTimeTokenIssue): Promise<IssuedOneTimeToken> {
		const purpose = checkPurpose(options?.purpose)
		const subject = checkSubject(options.subject)
		const ttlMs = options.ttlMs === undefined ? this.ttlMs : checkTtl(options.ttlMs, 'One-time token ttlMs')
		const maxPending = options.maxPending === undefined ? this.maxPending : checkMaxPending(options.maxPending, 'One-time token maxPending')
		const dataJson = options.data === undefined ? undefined : serializeJsonObject(options.data, maxDataBytes, 'One-time token data')
		const token = encodeBase64Url(randomBytes(tokenBytes))
		const createdAt = this.now()
		const record: OneTimeTokenRecord = { digest: await sha256Base64Url(token), purpose, subject, ...(dataJson === undefined ? {} : { dataJson }), createdAt, expiresAt: createdAt + ttlMs }
		await this.store.insert(record, maxPending)
		return { token, expiresAt: record.expiresAt }
	}

	/**
	 * Canjea un token: si es válido para `check`, lo borra en una operación atómica y devuelve su
	 * sujeto y sus datos. Si no (desconocido, caducado, ya usado, de otro propósito o de otro
	 * sujeto, o con otra forma), devuelve `undefined`. Un error del store rechaza.
	 * @throws {TypeError} Si `check.purpose` o `check.subject` no tienen una forma válida.
	 */
	async consume(token: string, check: OneTimeTokenCheck): Promise<OneTimeTokenGrant | undefined> {
		const query = this.query(check)
		const digest = await this.digestOf(token)
		if (!digest) return undefined
		return this.grantOf(await this.store.consume(digest, query), digest, query)
	}

	/**
	 * Comprueba un token sin gastarlo, por ejemplo para que la página del enlace diga ya si caducó.
	 * Devuelve lo mismo que {@link OneTimeTokens.consume}. No autoriza nada: la acción debe canjearlo.
	 * @throws {TypeError} Si `check.purpose` o `check.subject` no tienen una forma válida.
	 */
	async peek(token: string, check: OneTimeTokenCheck): Promise<OneTimeTokenGrant | undefined> {
		const query = this.query(check)
		const digest = await this.digestOf(token)
		if (!digest) return undefined
		return this.grantOf(await this.store.find(digest, query), digest, query)
	}

	/**
	 * Invalida los tokens pendientes de `subject` (sólo los de `purpose` si se indica), por ejemplo
	 * tras cambiar la contraseña o al pedir otro enlace. Devuelve cuántos borró.
	 * @throws {TypeError} Si el sujeto o el propósito no tienen una forma válida.
	 */
	async revokeSubject(subject: string, purpose?: string): Promise<number> {
		return this.store.revokeSubject(checkSubject(subject), purpose === undefined ? undefined : checkPurpose(purpose))
	}

	private query(check: OneTimeTokenCheck): OneTimeTokenQuery {
		const purpose = checkPurpose(check?.purpose)
		const subject = check.subject === undefined ? undefined : checkSubject(check.subject)
		return { purpose, subject, now: this.now() }
	}

	/** The digest of a well-formed token, or `undefined`: a malformed one never reaches the store. */
	private async digestOf(token: unknown): Promise<string | undefined> {
		if (typeof token !== 'string' || !tokenPattern.test(token)) return undefined
		return sha256Base64Url(token)
	}

	private grantOf(record: OneTimeTokenRecord | undefined, digest: string, query: OneTimeTokenQuery): OneTimeTokenGrant | undefined {
		if (!satisfies(record, digest, query)) return undefined
		let data: OneTimeTokenData | undefined
		if (record.dataJson !== undefined) {
			data = parseJsonObject(record.dataJson)
			// A record whose data no longer parses was altered: fail closed, without its content.
			if (!data) throw new Error('Corrupt one-time token record')
		}
		return { subject: record.subject, data, expiresAt: record.expiresAt }
	}
}

/**
 * Opciones de {@link MemoryOneTimeTokenStore}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { MemoryOneTimeTokenStore } from "@meekojs/meeko/auth";
 * import type { MemoryOneTimeTokenStoreOptions } from "@meekojs/meeko/auth";
 *
 * const options: MemoryOneTimeTokenStoreOptions = { maxEntries: 1000 };
 * const store = new MemoryOneTimeTokenStore(options);
 * ```
 */
export interface MemoryOneTimeTokenStoreOptions {
	/** Tokens guardados como mucho; 10 000 por defecto. Por encima, se descartan los más antiguos. */
	readonly maxEntries?: number | undefined
}

/**
 * Store de tokens en la memoria del proceso, sólo para desarrollo y pruebas: no es persistente
 * (`persistent: false`), así que `OneTimeTokens` lo rechaza en producción. Sus operaciones son
 * síncronas por dentro, de modo que `consume` es atómico dentro del proceso.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { MemoryOneTimeTokenStore, OneTimeTokens } from "@meekojs/meeko/auth";
 *
 * const tokens = new OneTimeTokens({ store: new MemoryOneTimeTokenStore() });
 * const { token } = await tokens.issue({ purpose: "magic-link", subject: "user_42" });
 * ```
 */
export class MemoryOneTimeTokenStore implements OneTimeTokenStore {
	/** Siempre `false`: los tokens se pierden al reiniciar y no se comparten entre instancias. */
	readonly persistent = false
	private readonly records = new Map<string, OneTimeTokenRecord>()
	private readonly maxEntries: number

	/**
	 * @param options Límite de tokens guardados.
	 * @throws {RangeError} Si `maxEntries` no es un entero positivo.
	 */
	constructor(options: MemoryOneTimeTokenStoreOptions = {}) {
		const maxEntries = options.maxEntries ?? 10_000
		if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new RangeError('MemoryOneTimeTokenStore maxEntries must be a positive integer')
		this.maxEntries = maxEntries
	}

	/** Guarda el registro, descarta los caducados y los más antiguos del sujeto por encima de `maxPending`. */
	async insert(record: OneTimeTokenRecord, maxPending: number): Promise<void> {
		if (this.records.has(record.digest)) throw new Error('One-time token digest already exists')
		const same: OneTimeTokenRecord[] = []
		for (const existing of this.records.values()) {
			if (existing.expiresAt <= record.createdAt) this.records.delete(existing.digest)
			else if (existing.subject === record.subject && existing.purpose === record.purpose) same.push(existing)
		}
		same.sort((a, b) => a.createdAt - b.createdAt)
		for (const old of same.slice(0, Math.max(0, same.length - maxPending + 1))) this.records.delete(old.digest)
		this.records.set(record.digest, { ...record })
		// Insertion order is creation order: past the cap, the oldest go first.
		for (const digest of this.records.keys()) {
			if (this.records.size <= this.maxEntries) break
			this.records.delete(digest)
		}
	}

	/** Borra y devuelve el registro si cumple `query`, sin esperas entre la lectura y el borrado. */
	async consume(digest: string, query: OneTimeTokenQuery): Promise<OneTimeTokenRecord | undefined> {
		const record = this.records.get(digest)
		if (!record || record.purpose !== query.purpose || (query.subject !== undefined && record.subject !== query.subject)) return undefined
		this.records.delete(digest)
		return record.expiresAt > query.now ? record : undefined
	}

	/** Devuelve el registro sin borrarlo si cumple `query`. */
	async find(digest: string, query: OneTimeTokenQuery): Promise<OneTimeTokenRecord | undefined> {
		const record = this.records.get(digest)
		if (!record || record.purpose !== query.purpose || (query.subject !== undefined && record.subject !== query.subject) || record.expiresAt <= query.now) return undefined
		return record
	}

	/** Borra los tokens del sujeto, sólo los de `purpose` si se indica. */
	async revokeSubject(subject: string, purpose: string | undefined): Promise<number> {
		let removed = 0
		for (const record of [...this.records.values()]) {
			if (record.subject === subject && (purpose === undefined || record.purpose === purpose)) {
				this.records.delete(record.digest)
				removed++
			}
		}
		return removed
	}

	/** Vacía el store. */
	async close(): Promise<void> {
		this.records.clear()
	}
}

/**
 * Opciones de {@link RedisOneTimeTokenStore}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { RedisOneTimeTokenStoreOptions } from "@meekojs/meeko/auth";
 *
 * const options: RedisOneTimeTokenStoreOptions = { prefix: "app:prod:" };
 * ```
 */
export interface RedisOneTimeTokenStoreOptions {
	/**
	 * Prefijo de las claves, único por aplicación y entorno: no vacío, sin espacios y terminado en
	 * `:`. Puede ser el mismo que el de las sesiones, porque las claves de los tokens van bajo
	 * `<prefix>ott:`. En Redis Cluster, incluya una _hash tag_ (`{app}:prod:`) para que todas las
	 * claves vivan en el mismo slot.
	 */
	readonly prefix: string
}

// Each script starts with its name, as RedisSessionStore's do, for monitoring and test doubles.
// The index of a subject is a sorted set of `<digest> <purpose>` members scored by creation time:
// a digest is always 43 characters, so the purpose starts at character 45.

/** KEYS: token, index. ARGV: record JSON, ttl ms, member, createdAt, maxPending, token key prefix, purpose. */
const insertScript = "-- meeko:ott:insert\nif redis.call('EXISTS', KEYS[1]) == 1 then return 0 end local same = {} for _, member in ipairs(redis.call('ZRANGE', KEYS[2], 0, -1)) do if redis.call('EXISTS', ARGV[6] .. string.sub(member, 1, 43)) == 0 then redis.call('ZREM', KEYS[2], member) elseif string.sub(member, 45) == ARGV[7] then same[#same + 1] = member end end for i = 1, #same - tonumber(ARGV[5]) + 1 do redis.call('DEL', ARGV[6] .. string.sub(same[i], 1, 43)) redis.call('ZREM', KEYS[2], same[i]) end redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2]) redis.call('ZADD', KEYS[2], ARGV[4], ARGV[3]) if redis.call('PTTL', KEYS[2]) < tonumber(ARGV[2]) then redis.call('PEXPIRE', KEYS[2], ARGV[2]) end return 1"

/** KEYS: token. ARGV: purpose, subject or '', now. Returns the record JSON, or nil. */
const consumeScript = "-- meeko:ott:consume\nlocal raw = redis.call('GET', KEYS[1]) if not raw then return false end local record = cjson.decode(raw) if record.purpose ~= ARGV[1] or (ARGV[2] ~= '' and record.subject ~= ARGV[2]) then return false end redis.call('DEL', KEYS[1]) if tonumber(record.expiresAt) <= tonumber(ARGV[3]) then return false end return raw"

/** KEYS: index. ARGV: purpose or '', token key prefix. Returns how many tokens it deleted. */
const revokeScript = "-- meeko:ott:revoke\nlocal removed = 0 for _, member in ipairs(redis.call('ZRANGE', KEYS[1], 0, -1)) do if ARGV[1] == '' or string.sub(member, 45) == ARGV[1] then removed = removed + redis.call('DEL', ARGV[2] .. string.sub(member, 1, 43)) redis.call('ZREM', KEYS[1], member) end end return removed"

interface StoredToken {
	purpose: string
	subject: string
	data?: string
	createdAt: number
	expiresAt: number
}

function decodeStored(raw: string, digest: string): OneTimeTokenRecord {
	let value: unknown
	try {
		value = JSON.parse(raw) as unknown
	} catch {
		throw new Error('Corrupt one-time token record')
	}
	const stored = (value ?? {}) as Partial<StoredToken>
	if (typeof stored.purpose !== 'string' || typeof stored.subject !== 'string' || (stored.data !== undefined && typeof stored.data !== 'string') || typeof stored.createdAt !== 'number' || typeof stored.expiresAt !== 'number' || !Number.isFinite(stored.expiresAt)) {
		throw new Error('Corrupt one-time token record')
	}
	return { digest, purpose: stored.purpose, subject: stored.subject, ...(stored.data === undefined ? {} : { dataJson: stored.data }), createdAt: stored.createdAt, expiresAt: stored.expiresAt }
}

/**
 * Store persistente de tokens en Redis, con el mismo cliente mínimo que `RedisSessionStore`
 * (`get`, `set` con `PX`, `del` y `eval`; node-redis 4 o posterior, o un adaptador de Upstash).
 * Cada token vive en `<prefix>ott:token:<resumen>` con su caducidad en `PX`; un índice por sujeto,
 * `<prefix>ott:subject:<SHA-256 del sujeto>`, permite revocar y acotar los pendientes. Todas las
 * claves llevan `ott:`, así que el prefijo puede ser el mismo que el de `RedisSessionStore` o el de
 * `RedisWebAuthnChallengeStore` sin que sus claves choquen. Emitir, canjear
 * y revocar son scripts Lua atómicos, así que de dos canjes simultáneos en cualquier instancia sólo
 * uno gana. Si Redis falla, la operación rechaza (_fail closed_).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * // server/runtime.ts
 * import { createClient } from "redis";
 * import { OneTimeTokens, RedisOneTimeTokenStore } from "@meekojs/meeko/auth";
 * import { defineServerRuntime, RedisSessionStore, SessionManager } from "@meekojs/meeko/server";
 *
 * export default defineServerRuntime(async ({ env, production, prerendering }) => {
 *   const redis = createClient({ url: env.MEEKO_REDIS_URL });
 *   await redis.connect();
 *   const live = production && !prerendering;
 *   return {
 *     sessions: new SessionManager({ store: new RedisSessionStore(redis, { prefix: "app:prod:session:" }), production: live }),
 *     services: () => ({ tokens: new OneTimeTokens({ store: new RedisOneTimeTokenStore(redis, { prefix: "app:prod:" }), production: live }) }),
 *     close: async () => { await redis.quit(); },
 *   };
 * });
 * ```
 */
export class RedisOneTimeTokenStore implements OneTimeTokenStore {
	/** Siempre `true`. */
	readonly persistent = true

	/**
	 * @param client Cliente Redis conectado, con la forma de `RedisSessionClient`.
	 * @param options Prefijo de las claves.
	 * @throws {TypeError} Si el prefijo está vacío, tiene espacios o no termina en `:`.
	 */
	constructor(
		private readonly client: Pick<RedisSessionClient, 'eval' | 'get'>,
		private readonly options: RedisOneTimeTokenStoreOptions,
	) {
		if (!options || typeof options.prefix !== 'string' || !options.prefix.endsWith(':') || /\s/.test(options.prefix)) throw new TypeError("One-time token Redis prefix must be nonempty, contain no whitespace, and end with ':'")
	}

	// Every key lives under `<prefix>ott:`: a prefix shared with RedisSessionStore, whose subject
	// index is `<prefix>subject:<digest>` (a set, not a sorted set), never reaches its keys.
	private tokenPrefix(): string {
		return `${this.options.prefix}ott:token:`
	}

	private async indexKey(subject: string): Promise<string> {
		// The subject (an ID, perhaps an email) never appears in a key name.
		return `${this.options.prefix}ott:subject:${await sha256Base64Url(subject)}`
	}

	/** Guarda el token y actualiza el índice del sujeto en un script atómico. */
	async insert(record: OneTimeTokenRecord, maxPending: number): Promise<void> {
		if (!digestPattern.test(record.digest)) throw new TypeError('One-time token digest must be 43 base64url characters')
		const ttlMs = record.expiresAt - record.createdAt
		if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0) throw new RangeError('One-time token must have a future expiration')
		const stored: StoredToken = { purpose: record.purpose, subject: record.subject, ...(record.dataJson === undefined ? {} : { data: record.dataJson }), createdAt: record.createdAt, expiresAt: record.expiresAt }
		const result = await this.client.eval(insertScript, {
			keys: [`${this.tokenPrefix()}${record.digest}`, await this.indexKey(record.subject)],
			arguments: [JSON.stringify(stored), String(ttlMs), `${record.digest} ${record.purpose}`, String(record.createdAt), String(maxPending), this.tokenPrefix(), record.purpose],
		})
		if (Number(result) !== 1) throw new Error('One-time token digest already exists')
	}

	/** Lee, comprueba y borra el token en un único script Lua. */
	async consume(digest: string, query: OneTimeTokenQuery): Promise<OneTimeTokenRecord | undefined> {
		if (!digestPattern.test(digest)) return undefined
		const raw = await this.client.eval(consumeScript, { keys: [`${this.tokenPrefix()}${digest}`], arguments: [query.purpose, query.subject ?? '', String(query.now)] })
		if (raw === null || raw === undefined || raw === false) return undefined
		if (typeof raw !== 'string') throw new Error('Unexpected Redis one-time token result')
		return decodeStored(raw, digest)
	}

	/** Lee el token sin borrarlo. */
	async find(digest: string, query: OneTimeTokenQuery): Promise<OneTimeTokenRecord | undefined> {
		if (!digestPattern.test(digest)) return undefined
		const raw = await this.client.get(`${this.tokenPrefix()}${digest}`)
		if (raw === null) return undefined
		const record = decodeStored(raw, digest)
		return record.purpose === query.purpose && (query.subject === undefined || record.subject === query.subject) && record.expiresAt > query.now ? record : undefined
	}

	/** Borra los tokens del índice del sujeto en un script atómico. */
	async revokeSubject(subject: string, purpose: string | undefined): Promise<number> {
		const result = await this.client.eval(revokeScript, { keys: [await this.indexKey(subject)], arguments: [purpose ?? '', this.tokenPrefix()] })
		const removed = Number(result)
		if (!Number.isSafeInteger(removed) || removed < 0) throw new Error('Unexpected Redis one-time token result')
		return removed
	}
}

/**
 * Una fila de la tabla de tokens de {@link SqlOneTimeTokenStore}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { SqlOneTimeTokenRow } from "@meekojs/meeko/auth";
 *
 * const fromDatabase = (row: { digest: string; purpose: string; subject: string; data_json: string | null; created_at: number; expires_at: number }): SqlOneTimeTokenRow => ({
 *   digest: row.digest, purpose: row.purpose, subject: row.subject,
 *   dataJson: row.data_json, createdAt: row.created_at, expiresAt: row.expires_at,
 * });
 * ```
 */
export interface SqlOneTimeTokenRow {
	/** SHA-256 del token en base64url (43 caracteres), clave primaria. */
	readonly digest: string
	/** Propósito del token. */
	readonly purpose: string
	/** Sujeto del token. */
	readonly subject: string
	/** Datos en JSON, o `null`. */
	readonly dataJson: string | null
	/** Creación, en milisegundos desde la época (`Number()` acepta un `bigint` devuelto como texto). */
	readonly createdAt: number | string
	/** Caducidad, en milisegundos desde la época (`Number()` acepta un `bigint` devuelto como texto). */
	readonly expiresAt: number | string
}

/**
 * Driver SQL de {@link SqlOneTimeTokenStore}: la aplicación escribe las sentencias con su cliente.
 * La [guía de cuentas](https://meekojs.com/docs/framework-auth-accounts) trae el esquema y las sentencias de PostgreSQL y
 * SQLite. `consume` debe ser una única sentencia atómica (`DELETE … RETURNING`).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { SqlOneTimeTokenDriver } from "@meekojs/meeko/auth";
 *
 * declare const db: { all(sql: string, ...params: unknown[]): Promise<any[]>; run(sql: string, ...params: unknown[]): Promise<{ changes: number }>; transaction<T>(work: () => Promise<T>): Promise<T> };
 * const driver: SqlOneTimeTokenDriver = {
 *   insert: (row, maxPending) => db.transaction(async () => {
 *     await db.run("INSERT INTO meeko_one_time_tokens VALUES (?, ?, ?, ?, ?, ?)", row.digest, row.purpose, row.subject, row.dataJson, row.createdAt, row.expiresAt);
 *     await db.run("DELETE FROM meeko_one_time_tokens WHERE subject = ?1 AND purpose = ?2 AND digest NOT IN (SELECT digest FROM meeko_one_time_tokens WHERE subject = ?1 AND purpose = ?2 ORDER BY created_at DESC, digest DESC LIMIT ?3)", row.subject, row.purpose, maxPending);
 *   }),
 *   consume: async (digest, purpose, subject, now) => (await db.all("DELETE FROM meeko_one_time_tokens WHERE digest = ?1 AND purpose = ?2 AND expires_at > ?3 AND (?4 IS NULL OR subject = ?4) RETURNING digest, purpose, subject, data_json AS dataJson, created_at AS createdAt, expires_at AS expiresAt", digest, purpose, now, subject))[0],
 *   find: async (digest, purpose, subject, now) => (await db.all("SELECT digest, purpose, subject, data_json AS dataJson, created_at AS createdAt, expires_at AS expiresAt FROM meeko_one_time_tokens WHERE digest = ?1 AND purpose = ?2 AND expires_at > ?3 AND (?4 IS NULL OR subject = ?4)", digest, purpose, now, subject))[0],
 *   revokeSubject: async (subject, purpose) => (await db.run("DELETE FROM meeko_one_time_tokens WHERE subject = ?1 AND (?2 IS NULL OR purpose = ?2)", subject, purpose)).changes,
 *   deleteExpired: async (now) => (await db.run("DELETE FROM meeko_one_time_tokens WHERE expires_at <= ?", now)).changes,
 * };
 * ```
 * @see https://meekojs.com/docs/framework-auth-accounts#almacenamiento
 */
export interface SqlOneTimeTokenDriver {
	/**
	 * Inserta la fila y, en la misma transacción, borra las más antiguas del mismo sujeto y propósito
	 * para que queden como mucho `maxPending`.
	 */
	insert(row: SqlOneTimeTokenRow, maxPending: number): Promise<void>
	/**
	 * Borra y devuelve, en una única sentencia atómica, la fila de `digest` con ese propósito, que
	 * caduca después de `now` y, si `subject` no es `null`, de ese sujeto; `undefined` si no hay.
	 */
	consume(digest: string, purpose: string, subject: string | null, now: number): Promise<SqlOneTimeTokenRow | undefined>
	/** Devuelve sin borrarla la misma fila que `consume`, o `undefined`. */
	find(digest: string, purpose: string, subject: string | null, now: number): Promise<SqlOneTimeTokenRow | undefined>
	/** Borra las filas del sujeto (sólo las de `purpose` si no es `null`) y devuelve cuántas borró. */
	revokeSubject(subject: string, purpose: string | null): Promise<number>
	/** Borra las filas caducadas en `now` y devuelve cuántas; para una limpieza periódica. */
	deleteExpired?(now: number): Promise<number>
	/** Libera la conexión cuando el store es su dueño. */
	close?(): Promise<void>
}

/**
 * Opciones de {@link SqlOneTimeTokenStore}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { SqlOneTimeTokenStoreOptions } from "@meekojs/meeko/auth";
 *
 * const options: SqlOneTimeTokenStoreOptions = { closeDriver: true };
 * ```
 */
export interface SqlOneTimeTokenStoreOptions {
	/** Cierra el driver con `driver.close()` al cerrar el store, cuando el store es dueño de la conexión. */
	readonly closeDriver?: boolean | undefined
}

function rowRecord(row: SqlOneTimeTokenRow | undefined, digest: string): OneTimeTokenRecord | undefined {
	if (row === undefined || row === null) return undefined
	const createdAt = Number(row.createdAt)
	const expiresAt = Number(row.expiresAt)
	if (row.digest !== digest || typeof row.purpose !== 'string' || typeof row.subject !== 'string' || (row.dataJson !== null && row.dataJson !== undefined && typeof row.dataJson !== 'string') || !Number.isFinite(createdAt) || !Number.isFinite(expiresAt)) {
		throw new Error('Corrupt one-time token record')
	}
	return { digest, purpose: row.purpose, subject: row.subject, ...(typeof row.dataJson === 'string' ? { dataJson: row.dataJson } : {}), createdAt, expiresAt }
}

/**
 * Store persistente de tokens en una base de datos SQL a través de un {@link SqlOneTimeTokenDriver}.
 * El framework no depende de ninguna librería SQL: el driver ejecuta las sentencias de la guía con
 * el cliente de la aplicación (PostgreSQL, SQLite, D1…). Un fallo del driver rechaza (_fail closed_).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { OneTimeTokens, SqlOneTimeTokenStore } from "@meekojs/meeko/auth";
 * import type { SqlOneTimeTokenDriver } from "@meekojs/meeko/auth";
 *
 * declare const driver: SqlOneTimeTokenDriver;
 * const store = new SqlOneTimeTokenStore(driver);
 * const tokens = new OneTimeTokens({ store, production: true });
 * setInterval(() => void store.deleteExpired().catch(console.error), 60 * 60 * 1000);
 * ```
 * @see https://meekojs.com/docs/framework-auth-accounts#almacenamiento
 */
export class SqlOneTimeTokenStore implements OneTimeTokenStore {
	/** Siempre `true`. */
	readonly persistent = true

	/**
	 * @param driver Sentencias SQL de la aplicación.
	 * @param options `closeDriver` cierra el driver al cerrar el store.
	 * @throws {TypeError} Si al driver le falta una operación obligatoria.
	 */
	constructor(
		private readonly driver: SqlOneTimeTokenDriver,
		private readonly options: SqlOneTimeTokenStoreOptions = {},
	) {
		for (const method of ['insert', 'consume', 'find', 'revokeSubject'] as const) {
			if (typeof driver?.[method] !== 'function') throw new TypeError(`SqlOneTimeTokenDriver must implement ${method}`)
		}
	}

	/** Inserta la fila con el driver. */
	async insert(record: OneTimeTokenRecord, maxPending: number): Promise<void> {
		await this.driver.insert({ digest: record.digest, purpose: record.purpose, subject: record.subject, dataJson: record.dataJson ?? null, createdAt: record.createdAt, expiresAt: record.expiresAt }, maxPending)
	}

	/** Canjea con la sentencia atómica del driver. */
	async consume(digest: string, query: OneTimeTokenQuery): Promise<OneTimeTokenRecord | undefined> {
		if (!digestPattern.test(digest)) return undefined
		return rowRecord(await this.driver.consume(digest, query.purpose, query.subject ?? null, query.now), digest)
	}

	/** Lee la fila sin borrarla. */
	async find(digest: string, query: OneTimeTokenQuery): Promise<OneTimeTokenRecord | undefined> {
		if (!digestPattern.test(digest)) return undefined
		return rowRecord(await this.driver.find(digest, query.purpose, query.subject ?? null, query.now), digest)
	}

	/** Borra las filas del sujeto con el driver. */
	async revokeSubject(subject: string, purpose: string | undefined): Promise<number> {
		const removed = Number(await this.driver.revokeSubject(subject, purpose ?? null))
		if (!Number.isSafeInteger(removed) || removed < 0) throw new Error('SqlOneTimeTokenDriver.revokeSubject must resolve a count')
		return removed
	}

	/**
	 * Borra los tokens caducados con `driver.deleteExpired` y devuelve cuántos; 0 si el driver no lo
	 * implementa. Llámelo periódicamente (cron, `pg_cron` o una tarea de la aplicación).
	 */
	async deleteExpired(now: number = Date.now()): Promise<number> {
		if (!this.driver.deleteExpired) return 0
		return Number(await this.driver.deleteExpired(now))
	}

	/** Cierra el driver sólo con `closeDriver`. */
	async close(): Promise<void> {
		if (this.options.closeDriver) await this.driver.close?.()
	}
}
