import type { Unsubscribe } from '../socket/runtime'
import type { RateLimitHit } from './rate-limit'
import type { RedisSubscriberClient } from './redis-pubsub'
import type { SessionRecord, SessionStore } from './sessions'

import { serializeJson } from '../../core/server'
import { RedisChannelSubscriptions } from './redis-pubsub'
import { isValidSessionSubject, sessionDigest } from './sessions'

/**
 * Interfaz mínima de un cliente Redis para {@link RedisSessionStore}: `get`, `set` con `PX`, `del` y
 * `eval`. node-redis 4 o posterior la cumple; también un adaptador sobre la API REST de Upstash.
 *
 * @example
 * ```ts
 * import type { RedisSessionClient } from "@meekojs/meeko/server";
 *
 * function upstashClient(url: string, token: string): RedisSessionClient {
 *   const command = async (...args: Array<string | number>): Promise<unknown> => {
 *     const response = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(args) });
 *     return ((await response.json()) as { result?: unknown }).result;
 *   };
 *   return {
 *     get: async (key) => (await command("GET", key)) as string | null,
 *     set: (key, value, { PX }) => command("SET", key, value, "PX", PX),
 *     del: (key) => command("DEL", key),
 *     eval: (script, { keys, arguments: args }) => command("EVAL", script, keys.length, ...keys, ...args),
 *   };
 * }
 * ```
 * @see https://meekojs.com/docs/framework#redis-mediante-la-api-rest-de-upstash
 */
export interface RedisSessionClient {
	/** Lee una clave, o `null` si no existe. */
	get(key: string): Promise<string | null>
	/** Escribe una clave con caducidad en milisegundos. */
	set(key: string, value: string, options: { PX: number }): Promise<unknown>
	/** Borra una clave. */
	del(key: string): Promise<unknown>
	/** Ejecuta un script Lua de forma atómica. */
	eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>
	/** Cierra la conexión; sólo se usa con `closeClient`. */
	quit?(): Promise<unknown>
}

/**
 * Opciones de {@link RedisSessionStore}.
 *
 * @example
 * ```ts
 * import type { RedisSessionStoreOptions } from "@meekojs/meeko/server";
 *
 * const options: RedisSessionStoreOptions = { prefix: "app:prod:session:", subscriber: redis.duplicate() };
 * ```
 */
export interface RedisSessionStoreOptions {
	/** Prefijo de las claves, único por aplicación y entorno; termina en `:` y no tiene espacios. */
	prefix: string
	/** Cierra el cliente Redis al cerrar el store, cuando el store es dueño de la conexión. */
	closeClient?: boolean
	/**
	 * Conexión suscriptora dedicada (por ejemplo, `client.duplicate()`). Con ella el store recibe las
	 * revocaciones que cualquier instancia publica en `<prefix>revoked`. La aplicación la abre y la cierra.
	 */
	subscriber?: RedisSubscriberClient
}

function decodeRecord<T>(value: string, id: string): SessionRecord<T> {
	let record: unknown
	try {
		record = JSON.parse(value) as unknown
	} catch {
		throw new Error('Corrupt session record')
	}
	if (!record || typeof record !== 'object') throw new Error('Corrupt session record')
	const candidate = record as Partial<SessionRecord<T>>
	if (candidate.id !== id || typeof candidate.csrfToken !== 'string' || !Object.hasOwn(candidate, 'data') || typeof candidate.createdAt !== 'number' || typeof candidate.expiresAt !== 'number' || !Number.isFinite(candidate.createdAt) || !Number.isFinite(candidate.expiresAt) || (candidate.familyId !== undefined && (typeof candidate.familyId !== 'string' || candidate.familyId.length === 0))) {
		throw new Error('Corrupt session record')
	}
	if ((candidate.subject !== undefined && !isValidSessionSubject(candidate.subject)) || (candidate.lastSeenAt !== undefined && (typeof candidate.lastSeenAt !== 'number' || !Number.isFinite(candidate.lastSeenAt))) || (candidate.idleMs !== undefined && (typeof candidate.idleMs !== 'number' || !Number.isSafeInteger(candidate.idleMs) || candidate.idleMs <= 0)) || (candidate.userAgent !== undefined && typeof candidate.userAgent !== 'string') || (candidate.signedInAt !== undefined && (typeof candidate.signedInAt !== 'number' || !Number.isFinite(candidate.signedInAt)))) {
		throw new Error('Corrupt session record')
	}
	return candidate as SessionRecord<T>
}

/** The family ids a subject script returned. */
function familyIds(result: unknown, message: string): string[] {
	if (!Array.isArray(result) || result.some((familyId: unknown) => typeof familyId !== 'string')) throw new Error(message)
	return result as string[]
}

/** A record read without knowing its id in advance, as the subject scripts return them. */
function decodeStoredRecord<T>(value: unknown): SessionRecord<T> {
	if (typeof value !== 'string') throw new Error('Corrupt session record')
	let id: unknown
	try {
		id = (JSON.parse(value) as { id?: unknown } | null)?.id
	} catch {
		throw new Error('Corrupt session record')
	}
	if (typeof id !== 'string') throw new Error('Corrupt session record')
	return decodeRecord<T>(value, id)
}

/**
 * Milliseconds a Redis key of `record` lives: until its absolute expiry, or less with its own idle
 * timeout. The manager's idle timeout shortens it on the first touch.
 */
function redisLifetime(record: SessionRecord<unknown>, now: number): number {
	const absolute = record.expiresAt - now
	return typeof record.idleMs === 'number' && Number.isSafeInteger(record.idleMs) && record.idleMs > 0 ? Math.min(absolute, record.idleMs) : absolute
}

/** Members of the subject index that each set or replace script checks for families that ended. */
const indexSampleSize = 16

/**
 * Lua shared by the set and replace scripts: adds the family (`family`) to the subject index
 * (`index`), keeps the index alive as long as its longest session (`lifetime`, in ms) and drops,
 * from a random sample of at most 16 members, those whose family no longer has an active id. The
 * work of each write stays bounded; `trimSubject` and `listSubject` sweep the whole index.
 */
function indexSubjectLua(index: string, family: string, lifetime: string, prefix: string): string {
	return `if ${index} then redis.call('SADD', ${index}, ${family}) if redis.call('PTTL', ${index}) < tonumber(${lifetime}) then redis.call('PEXPIRE', ${index}, ${lifetime}) end for _, member in ipairs(redis.call('SRANDMEMBER', ${index}, ${indexSampleSize})) do if member ~= ${family} and redis.call('EXISTS', ${prefix} .. 'family:' .. member) == 0 then redis.call('SREM', ${index}, member) end end end`
}

// The subject scripts read each member's active record and keep only those whose own `subject`
// matches: a stale member, or one left by a family that ended, is dropped instead of trusted. A
// record that Lua's cjson cannot decode (an unpaired surrogate escape, more than 1000 levels) counts
// as owned, so that revocation fails closed: the index only ever receives the families of the
// subject, and dropping such a member would leave a live session that no revocation reaches.
const ownedRecordLua = "local active = redis.call('GET', ARGV[1] .. 'family:' .. family) local raw = active and redis.call('GET', ARGV[1] .. active) local owned = false local record = nil if raw then local ok, decoded = pcall(cjson.decode, raw) if ok and type(decoded) == 'table' then record = decoded owned = decoded.subject == ARGV[2] and (decoded.familyId or decoded.id) == family else owned = true end end"

// The listing returns an undecodable record too: the server decodes it with JSON.parse and checks its subject.
const listSubjectScript = `-- meeko:session:list-subject\nlocal found = {} for _, family in ipairs(redis.call('SMEMBERS', KEYS[1])) do ${ownedRecordLua} if owned then found[#found + 1] = raw else redis.call('SREM', KEYS[1], family) end end return found`

const revokeSubjectScript = `-- meeko:session:revoke-subject\nlocal revoked = {} for _, family in ipairs(redis.call('SMEMBERS', KEYS[1])) do if family ~= ARGV[3] then ${ownedRecordLua} if owned then redis.call('DEL', ARGV[1] .. active) redis.call('DEL', ARGV[1] .. 'family:' .. family) redis.call('PUBLISH', ARGV[4], family) revoked[#revoked + 1] = family end redis.call('SREM', KEYS[1], family) end end return revoked`

// KEYS: index. ARGV: prefix, subject, kept family, max, revocation channel. Sorts the live families
// by their last activity (an undecodable record first, failing closed) and revokes the oldest ones
// over `max`, never the kept family.
const trimSubjectScript = `-- meeko:session:trim-subject\nlocal live = {} for _, family in ipairs(redis.call('SMEMBERS', KEYS[1])) do ${ownedRecordLua} if owned then local seen = -1 if record then seen = tonumber(record.lastSeenAt) or tonumber(record.createdAt) or -1 end live[#live + 1] = { family, active, seen } else redis.call('SREM', KEYS[1], family) end end local excess = #live - tonumber(ARGV[4]) local revoked = {} if excess > 0 then table.sort(live, function(a, b) return a[3] < b[3] end) for _, entry in ipairs(live) do if excess <= 0 then break end if entry[1] ~= ARGV[3] then redis.call('DEL', ARGV[1] .. entry[2]) redis.call('DEL', ARGV[1] .. 'family:' .. entry[1]) redis.call('SREM', KEYS[1], entry[1]) redis.call('PUBLISH', ARGV[5], entry[1]) revoked[#revoked + 1] = entry[1] excess = excess - 1 end end end return revoked`

// Compare-and-set on the raw record: Lua never re-encodes the JSON, which cjson would alter (number
// precision, empty arrays). 0: gone or no longer active; 1: touched; 2: another request touched it first.
const touchScript = "-- meeko:session:touch\nlocal current = redis.call('GET', KEYS[1]) if not current then return 0 end local active = redis.call('GET', KEYS[2]) if active and active ~= ARGV[4] then return 0 end if current ~= ARGV[1] then return 2 end redis.call('SET', KEYS[1], ARGV[2], 'PX', ARGV[3]) if active then redis.call('PEXPIRE', KEYS[2], ARGV[3]) end return 1"

/**
 * Store de sesiones persistente en Redis: la caducidad la gestiona Redis, `replace` y
 * `revokeFamily` son scripts atómicos y un índice por familia localiza la sesión activa. La
 * aplicación abre y cierra el cliente salvo con `closeClient`.
 *
 * @typeParam T Datos de la aplicación en la sesión.
 * @example
 * ```ts
 * // server/runtime.ts
 * import { createClient } from "redis";
 * import { RedisSessionStore, SessionManager } from "@meekojs/meeko/server";
 *
 * export default defineServerRuntime(async ({ env, production, prerendering }) => {
 *   const redis = createClient({ url: env.MEEKO_REDIS_URL });
 *   await redis.connect();
 *   const subscriber = redis.duplicate();
 *   await subscriber.connect();
 *   const store = new RedisSessionStore(redis, { prefix: "app:prod:session:", subscriber });
 *   return {
 *     sessions: new SessionManager({ store, production: production && !prerendering }),
 *     close: async () => { await subscriber.quit(); await redis.quit(); },
 *   };
 * });
 * ```
 * @see https://meekojs.com/docs/framework#sesiones-y-seguridad
 */
export class RedisSessionStore<T = unknown> implements SessionStore<T> {
	readonly persistent = true
	/** Sólo existe con un cliente `subscriber`. */
	readonly subscribeRevocations?: (listener: (familyId: string) => void) => Promise<Unsubscribe>
	/**
	 * @param client Cliente Redis conectado.
	 * @param options Prefijo, propiedad del cliente y suscriptor.
	 * @throws {TypeError} Si el prefijo está vacío, tiene espacios o no termina en `:`.
	 */
	constructor(
		private readonly client: RedisSessionClient,
		private readonly options: RedisSessionStoreOptions,
	) {
		if (!options.prefix || !options.prefix.endsWith(':') || /\s/.test(options.prefix)) throw new TypeError("Session Redis prefix must be nonempty, contain no whitespace, and end with ':'")
		const subscriber = options.subscriber
		if (subscriber) {
			const subscriptions = new RedisChannelSubscriptions<(familyId: string) => void>(
				(channel, listener) => subscriber.subscribe(channel, listener),
				(channel, listener) => subscriber.unsubscribe(channel, listener),
				(familyId, listeners) => {
					if (!familyId) return
					for (const listener of listeners) {
						try {
							listener(familyId)
						} catch (error) {
							console.error('[meeko] Session revocation listener failed', error)
						}
					}
				},
			)
			this.subscribeRevocations = (listener) => subscriptions.add(this.revocationChannel(), listener)
		}
	}
	private revocationChannel(): string {
		return `${this.options.prefix}revoked`
	}
	private key(id: string): string {
		return `${this.options.prefix}${id}`
	}
	private familyKey(id: string): string {
		return `${this.options.prefix}family:${id}`
	}
	/** The subject's index: a set of family ids, keyed by a digest so no user id appears in key names. */
	private async subjectKey(subject: string): Promise<string> {
		return `${this.options.prefix}subject:${await sessionDigest(subject)}`
	}
	async get(id: string): Promise<SessionRecord<T> | undefined> {
		const value = await this.client.get(this.key(id))
		if (value === null) return undefined
		const record = decodeRecord<T>(value, id)
		if (record.expiresAt > Date.now()) {
			// Older records without a family id are migrated by the first rotation.
			if (!record.familyId || (await this.client.get(this.familyKey(record.familyId))) === id) return record
			await this.delete(id)
			return undefined
		}
		await this.delete(id)
		return undefined
	}
	async set(record: SessionRecord<T>): Promise<void> {
		const now = Date.now()
		const ttlMs = record.expiresAt - now
		if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0) throw new RangeError('Session must have a future expiration')
		const familyId = record.familyId ?? record.id
		const keys = [this.key(record.id), this.familyKey(familyId)]
		const args = [serializeJson({ ...record, familyId }), record.id, String(redisLifetime(record, now)), familyId]
		// The subject index changes in the same script as the session: revokeSubject sees both or neither.
		if (record.subject !== undefined) {
			keys.push(await this.subjectKey(record.subject))
			args.push(String(ttlMs), this.options.prefix)
		}
		const result = await this.client.eval(`-- meeko:session:set\nlocal prior = redis.call('GET', KEYS[1]) if prior then local old = cjson.decode(prior) if (old.familyId or old.id) ~= ARGV[4] then return 0 end end local active = redis.call('GET', KEYS[2]) if active and active ~= ARGV[2] then return 0 end redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[3]) redis.call('SET', KEYS[2], ARGV[2], 'PX', ARGV[3]) ${indexSubjectLua('KEYS[3]', 'ARGV[4]', 'ARGV[5]', 'ARGV[6]')} return 1`, { keys, arguments: args })
		if (result !== 1) throw new Error('Session family already has an active id')
	}
	async delete(id: string): Promise<void> {
		const value = await this.client.get(this.key(id))
		if (value === null) return
		const record = decodeRecord<T>(value, id)
		await this.client.eval("-- meeko:session:delete\nlocal raw = redis.call('GET', KEYS[1]) if not raw then return 0 end local active = redis.call('GET', KEYS[2]) redis.call('DEL', KEYS[1]) if active == ARGV[1] then redis.call('DEL', KEYS[2]) end return 1", { keys: [this.key(id), this.familyKey(record.familyId ?? id)], arguments: [id] })
	}
	async replace(previousId: string, record: SessionRecord<T>): Promise<boolean> {
		const now = Date.now()
		const ttlMs = record.expiresAt - now
		if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0) throw new RangeError('Session must have a future expiration')
		if (!record.familyId) throw new Error('Rotated session requires a family id')
		const keys = [this.key(previousId), this.key(record.id), this.familyKey(record.familyId)]
		const args = [serializeJson(record), previousId, record.familyId, String(now), String(redisLifetime(record, now)), record.id]
		if (record.subject !== undefined) {
			keys.push(await this.subjectKey(record.subject))
			args.push(String(ttlMs), this.options.prefix, record.subject)
		}
		// A family takes a subject only when it has none: SessionHandle starts a new family otherwise.
		const result = await this.client.eval(`-- meeko:session:replace\nlocal raw = redis.call('GET', KEYS[1]) if not raw then return 0 end local previous = cjson.decode(raw) local family = previous.familyId or previous.id if family ~= ARGV[3] or previous.expiresAt <= tonumber(ARGV[4]) then return 0 end if previous.subject and previous.subject ~= ARGV[9] then return 0 end local active = redis.call('GET', KEYS[3]) if active and active ~= ARGV[2] then return 0 end redis.call('SET', KEYS[2], ARGV[1], 'PX', ARGV[5]) redis.call('SET', KEYS[3], ARGV[6], 'PX', ARGV[5]) redis.call('DEL', KEYS[1]) ${indexSubjectLua('KEYS[4]', 'ARGV[3]', 'ARGV[7]', 'ARGV[8]')} return 1`, { keys, arguments: args })
		if (result !== 0 && result !== 1) throw new Error('Unexpected Redis rotation result')
		return result === 1
	}
	/**
	 * Las sesiones activas de `subject` (desde `1.15`), leídas con un script del índice
	 * `<prefix>subject:<SHA-256 del usuario>`, que de paso quita las familias que ya terminaron.
	 * Un registro que Lua no puede decodificar se devuelve igualmente y se comprueba aquí; uno que
	 * tampoco es JSON válido hace fallar la lectura en lugar de desaparecer del listado.
	 */
	async listSubject(subject: string): Promise<SessionRecord<T>[]> {
		const result = await this.client.eval(listSubjectScript, { keys: [await this.subjectKey(subject)], arguments: [this.options.prefix, subject] })
		if (!Array.isArray(result)) throw new Error('Unexpected Redis subject listing result')
		const now = Date.now()
		return result.map((raw: unknown) => decodeStoredRecord<T>(raw)).filter((record) => record.subject === subject && record.expiresAt > now)
	}
	/**
	 * Revoca en un único script atómico todas las familias de `subject` salvo `exceptFamilyId`, y
	 * publica cada una en `<prefix>revoked` como `revokeFamily` (desde `1.15`). Un registro que Lua no
	 * puede decodificar también se revoca (_fail closed_).
	 */
	async revokeSubject(subject: string, exceptFamilyId?: string): Promise<string[]> {
		const result = await this.client.eval(revokeSubjectScript, { keys: [await this.subjectKey(subject)], arguments: [this.options.prefix, subject, exceptFamilyId ?? '', this.revocationChannel()] })
		return familyIds(result, 'Unexpected Redis subject revocation result')
	}
	/**
	 * Revoca en un único script atómico las familias de actividad más antigua de `subject` hasta
	 * dejar `max`, sin tocar `keepFamilyId`, y publica cada una en `<prefix>revoked` (desde `1.15`).
	 */
	async trimSubject(subject: string, max: number, keepFamilyId: string): Promise<string[]> {
		if (!Number.isSafeInteger(max) || max <= 0) throw new RangeError('trimSubject max must be a positive integer')
		const result = await this.client.eval(trimSubjectScript, { keys: [await this.subjectKey(subject)], arguments: [this.options.prefix, subject, keepFamilyId, String(max), this.revocationChannel()] })
		return familyIds(result, 'Unexpected Redis subject trim result')
	}
	/**
	 * Guarda `lastSeenAt` en la sesión activa `id` con una comparación e intercambio atómicos, y
	 * acorta la caducidad de la sesión y de su familia a `min(caducidad absoluta, idleMs)` (desde `1.15`).
	 */
	async touch(id: string, lastSeenAt: number, idleMs?: number): Promise<boolean> {
		const raw = await this.client.get(this.key(id))
		if (raw === null) return false
		const record = decodeRecord<T>(raw, id)
		const now = Date.now()
		const absolute = record.expiresAt - now
		if (!Number.isSafeInteger(absolute) || absolute <= 0) return false
		const lifetime = idleMs !== undefined && Number.isSafeInteger(idleMs) && idleMs > 0 ? Math.min(absolute, idleMs) : absolute
		const result = await this.client.eval(touchScript, { keys: [this.key(id), this.familyKey(record.familyId ?? id)], arguments: [raw, serializeJson({ ...record, lastSeenAt: Math.max(lastSeenAt, record.lastSeenAt ?? 0) }), String(lifetime), id] })
		if (result !== 0 && result !== 1 && result !== 2) throw new Error('Unexpected Redis touch result')
		return result !== 0
	}
	async revokeFamily(familyId: string): Promise<void> {
		await this.client.eval("-- meeko:session:revoke-family\nlocal active = redis.call('GET', KEYS[1]) if active then redis.call('DEL', ARGV[1] .. active) redis.call('DEL', KEYS[1]) else redis.call('DEL', ARGV[1] .. ARGV[2]) end redis.call('PUBLISH', ARGV[3], ARGV[2]) return 1", { keys: [this.familyKey(familyId)], arguments: [this.options.prefix, familyId, this.revocationChannel()] })
	}
	/**
	 * Cuenta una petición en la ventana fija `<prefix>ratelimit:<key>` con un script atómico
	 * (`INCR` y `PEXPIRE` en la primera petición de la ventana), compartido por todas las instancias.
	 */
	async rateLimit(key: string, windowMs: number): Promise<RateLimitHit> {
		if (!Number.isSafeInteger(windowMs) || windowMs <= 0) throw new RangeError('Rate limit window must be a positive integer of milliseconds')
		const result = await this.client.eval("-- meeko:rate-limit\nlocal count = redis.call('INCR', KEYS[1]) local ttl = redis.call('PTTL', KEYS[1]) if count == 1 or ttl < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) ttl = tonumber(ARGV[1]) end return {count, ttl}", { keys: [`${this.options.prefix}ratelimit:${key}`], arguments: [String(windowMs)] })
		const [count, resetInMs] = Array.isArray(result) ? result.map(Number) : []
		if (!Number.isSafeInteger(count) || count! < 1 || !Number.isFinite(resetInMs)) throw new Error('Unexpected Redis rate limit result')
		return { count: count!, resetInMs: Math.max(0, resetInMs!) }
	}
	async close(): Promise<void> {
		if (this.options.closeClient) await this.client.quit?.()
	}
}

/**
 * Fila de sesión que intercambian {@link SqlSessionStore} y su driver, con cualquier cliente y
 * dialecto SQL.
 *
 * @example
 * ```ts
 * import type { SqlSessionRow } from "@meekojs/meeko/server";
 *
 * const fromDatabase = (row: { id: string; family_id: string; csrf_token: string; data_json: string; created_at: number; expires_at: number }): SqlSessionRow => ({
 *   id: row.id, familyId: row.family_id, csrfToken: row.csrf_token,
 *   dataJson: row.data_json, createdAt: row.created_at, expiresAt: row.expires_at,
 * });
 * ```
 */
export interface SqlSessionRow {
	/** ID opaco de la sesión, clave primaria. */
	id: string
	/** Familia de la sesión, con índice único. Migre las filas existentes con `family_id = id`. */
	familyId: string
	/** Token CSRF. */
	csrfToken: string
	/** Datos de la sesión serializados en JSON. */
	dataJson: string
	/** Creación, en milisegundos desde la época. */
	createdAt: number
	/** Caducidad, en milisegundos desde la época. */
	expiresAt: number
	/**
	 * Usuario de la sesión, columna `subject_id` con índice (desde `1.15`). `null` o ausente en las
	 * sesiones sin usuario. Un driver con `listBySubject` debe guardarlo en `write` y `replace`.
	 */
	subjectId?: string | null
	/** Última actividad, columna `last_seen_at` (desde `1.15`); la escribe `write`, `replace` y `touch`. */
	lastSeenAt?: number | null
	/** Inactividad máxima propia de la sesión, columna `idle_ms` (desde `1.15`). */
	idleMs?: number | null
	/** `User-Agent` recortado de la petición que creó la sesión, columna `user_agent` (desde `1.15`). */
	userAgent?: string | null
	/**
	 * Inicio de sesión, columna `signed_in_at` (desde `1.15`), que la rotación conserva a diferencia de
	 * `created_at`. Opcional: un driver sin la columna lo ignora al escribir y no lo devuelve al leer,
	 * y la sesión toma `createdAt` en su lugar. Con la columna, `read`, `write`, `replace` y
	 * `listBySubject` deben transferirlo.
	 */
	signedInAt?: number | null
}

/**
 * Driver SQL de {@link SqlSessionStore}: la aplicación escribe las sentencias con su cliente. `replace`
 * y `revokeFamily` deben ser atómicos. `D1SessionDriver` de `@meekojs/meeko/cloudflare` es una
 * implementación.
 *
 * @example
 * ```ts
 * import type { SqlSessionDriver } from "@meekojs/meeko/server";
 *
 * const driver: SqlSessionDriver = {
 *   read: (id) => db.get("SELECT * FROM sessions WHERE id = ?", id),
 *   write: (row) => db.run("INSERT OR REPLACE INTO sessions VALUES (?, ?, ?, ?, ?, ?)", row.id, row.familyId, row.csrfToken, row.dataJson, row.createdAt, row.expiresAt),
 *   remove: (id) => db.run("DELETE FROM sessions WHERE id = ?", id),
 *   replace: (previousId, row, now) => db.transaction(() => replaceRow(previousId, row, now)),
 *   revokeFamily: (familyId) => db.run("DELETE FROM sessions WHERE family_id = ?", familyId),
 * };
 * ```
 * @see https://meekojs.com/docs/framework#sesiones-y-seguridad
 */
export interface SqlSessionDriver {
	/** Lee la fila con ese ID, o `undefined`. */
	read(id: string): Promise<SqlSessionRow | undefined>
	/** Inserta o actualiza una fila por su ID opaco; debe imponer un único ID activo por familia. */
	write(row: SqlSessionRow): Promise<void>
	/** Borra la fila con ese ID. */
	remove(id: string): Promise<void>
	/** Sustituye en una transacción una fila no caducada de la misma familia; `false` si no existe. */
	replace(previousId: string, row: SqlSessionRow, now: number): Promise<boolean>
	/** Borra en una operación atómica la fila activa de la familia, también desde un handle anterior. */
	revokeFamily(familyId: string): Promise<void>
	/**
	 * Cuenta una petición en la ventana fija de `key` con una sola sentencia atómica y devuelve la
	 * fila resultante (desde `1.7`). Opcional: con él, {@link SqlSessionStore} implementa
	 * `SessionStore.rateLimit` y los límites de `rateLimit` se comparten entre instancias; sin él,
	 * se cuentan en la memoria de cada instancia, con un aviso en producción.
	 *
	 * `key` son los 32 bytes del SHA-256 de la clave del contador, que Meeko ya calcula como un
	 * resumen de la ruta y el sujeto: nunca llega una IP en claro y la columna tiene ancho fijo
	 * (`bytea` en PostgreSQL, `BLOB` en SQLite). Si no existe una fila para `key`, o su ventana
	 * terminó (`window_ends_at <= now`), la sentencia escribe `count = 1` y
	 * `window_ends_at = now + windowMs`; si no, suma uno y conserva el final de la ventana. Debe ser
	 * atómica frente a peticiones concurrentes, como `INSERT … ON CONFLICT DO UPDATE … RETURNING`.
	 * Si falla, la petición limitada se rechaza.
	 *
	 * @param key SHA-256 de la clave del contador.
	 * @param windowMs Duración de la ventana, un entero positivo de milisegundos.
	 * @param now Instante de la petición, en milisegundos desde la época.
	 * @returns La fila tras contar la petición.
	 * @since 1.7.0
	 * @example
	 * ```ts
	 * import type { SqlSessionDriver } from "@meekojs/meeko/server";
	 *
	 * const rateLimit: SqlSessionDriver["rateLimit"] = async (key, windowMs, now) => {
	 *   const { rows } = await pool.query<{ count: number; window_ends_at: string }>(
	 *     `INSERT INTO meeko_rate_limits AS r (key, window_ends_at, count) VALUES ($1, $2::bigint + $3::bigint, 1)
	 *      ON CONFLICT (key) DO UPDATE SET
	 *        count = CASE WHEN r.window_ends_at <= $2 THEN 1 ELSE r.count + 1 END,
	 *        window_ends_at = CASE WHEN r.window_ends_at <= $2 THEN EXCLUDED.window_ends_at ELSE r.window_ends_at END
	 *      RETURNING count, window_ends_at`,
	 *     [Buffer.from(key), now, windowMs],
	 *   );
	 *   return { count: rows[0]!.count, windowEndsAt: Number(rows[0]!.window_ends_at) };
	 * };
	 * ```
	 * @see https://meekojs.com/docs/framework#rate-limit-en-sql
	 */
	rateLimit?(key: Uint8Array, windowMs: number, now: number): Promise<SqlRateLimitRow>
	/**
	 * Lee las filas no caducadas (`expires_at > now`) del usuario `subjectId` (desde `1.15`).
	 * Opcional, junto con `revokeSubject`: con ambos, {@link SqlSessionStore} admite
	 * `create(data, { subject })` y la gestión de las sesiones de un usuario; sin ellos, usarla es un
	 * error de configuración. Exige las columnas `subject_id` (con índice), `last_seen_at`, `idle_ms`
	 * y `user_agent`, que `read`, `write` y `replace` deben transferir.
	 *
	 * @param subjectId Usuario de las sesiones.
	 * @param now Instante de la lectura, en milisegundos desde la época.
	 * @returns Las filas del usuario, en cualquier orden.
	 * @since 1.15.0
	 * @example
	 * ```ts
	 * import type { SqlSessionDriver } from "@meekojs/meeko/server";
	 *
	 * const listBySubject: SqlSessionDriver["listBySubject"] = async (subjectId, now) => {
	 *   const { rows } = await pool.query("SELECT * FROM meeko_sessions WHERE subject_id = $1 AND expires_at > $2", [subjectId, now]);
	 *   return rows.map(fromDatabase);
	 * };
	 * ```
	 * @see https://meekojs.com/docs/framework-auth#sesiones-de-un-usuario-en-sql
	 */
	listBySubject?(subjectId: string, now: number): Promise<SqlSessionRow[]>
	/**
	 * Borra con una única sentencia atómica las filas del usuario `subjectId`, salvo la de la familia
	 * `exceptFamilyId` si se indica, y devuelve los `family_id` borrados (desde `1.15`), por ejemplo
	 * con `DELETE … RETURNING family_id`. Opcional, junto con `listBySubject`.
	 *
	 * @param subjectId Usuario de las sesiones.
	 * @param exceptFamilyId Familia que se conserva, o `undefined`.
	 * @returns Las familias revocadas.
	 * @since 1.15.0
	 * @example
	 * ```ts
	 * import type { SqlSessionDriver } from "@meekojs/meeko/server";
	 *
	 * const revokeSubject: SqlSessionDriver["revokeSubject"] = async (subjectId, exceptFamilyId) => {
	 *   const { rows } = await pool.query<{ family_id: string }>(
	 *     "DELETE FROM meeko_sessions WHERE subject_id = $1 AND family_id IS DISTINCT FROM $2 RETURNING family_id",
	 *     [subjectId, exceptFamilyId ?? null],
	 *   );
	 *   return rows.map((row) => row.family_id);
	 * };
	 * ```
	 * @see https://meekojs.com/docs/framework-auth#sesiones-de-un-usuario-en-sql
	 */
	revokeSubject?(subjectId: string, exceptFamilyId: string | undefined): Promise<string[]>
	/**
	 * Borra con una única sentencia atómica las filas no caducadas del usuario `subjectId` que quedan
	 * fuera de las `max` de actividad más reciente (`COALESCE(last_seen_at, created_at)`), sin borrar
	 * nunca la de la familia `keepFamilyId`, y devuelve los `family_id` borrados (desde `1.15`).
	 * Opcional: sin él, `SessionManager` aplica `maxSessionsPerSubject` con `listBySubject` y
	 * `revokeFamily`, sin atomicidad frente a inicios de sesión simultáneos.
	 *
	 * @param subjectId Usuario de las sesiones.
	 * @param max Sesiones que se conservan, un entero positivo.
	 * @param keepFamilyId Familia que nunca se borra: la del inicio de sesión en curso.
	 * @param now Instante de la escritura, en milisegundos desde la época.
	 * @returns Las familias revocadas.
	 * @since 1.15.0
	 * @example
	 * ```ts
	 * import type { SqlSessionDriver } from "@meekojs/meeko/server";
	 *
	 * const trimSubject: SqlSessionDriver["trimSubject"] = async (subjectId, max, keepFamilyId, now) => {
	 *   const { rows } = await pool.query<{ family_id: string }>(
	 *     `DELETE FROM meeko_sessions WHERE subject_id = $1 AND family_id <> $2 AND family_id IN (
	 *        SELECT family_id FROM meeko_sessions WHERE subject_id = $1 AND expires_at > $4
	 *        ORDER BY (family_id = $2) DESC, COALESCE(last_seen_at, created_at) DESC, created_at DESC OFFSET $3
	 *      ) RETURNING family_id`,
	 *     [subjectId, keepFamilyId, max, now],
	 *   );
	 *   return rows.map((row) => row.family_id);
	 * };
	 * ```
	 * @see https://meekojs.com/docs/framework-auth#límite-de-sesiones-por-usuario
	 */
	trimSubject?(subjectId: string, max: number, keepFamilyId: string, now: number): Promise<string[]>
	/**
	 * Guarda `last_seen_at` de la fila `id` si no ha caducado (`expires_at > now`), sin retroceder
	 * nunca, y resuelve si la fila existía (desde `1.15`). Opcional: lo exige el cierre por
	 * inactividad (`idleMs`), y con él también se registra la actividad de las sesiones con usuario.
	 *
	 * @param id ID de la sesión.
	 * @param lastSeenAt Instante de la actividad.
	 * @param now Instante de la escritura, en milisegundos desde la época.
	 * @returns `false` si la fila ya no existe o caducó.
	 * @since 1.15.0
	 * @example
	 * ```ts
	 * import type { SqlSessionDriver } from "@meekojs/meeko/server";
	 *
	 * const touch: SqlSessionDriver["touch"] = async (id, lastSeenAt, now) => {
	 *   const result = await pool.query(
	 *     "UPDATE meeko_sessions SET last_seen_at = GREATEST(COALESCE(last_seen_at, 0), $2) WHERE id = $1 AND expires_at > $3",
	 *     [id, lastSeenAt, now],
	 *   );
	 *   return result.rowCount === 1;
	 * };
	 * ```
	 * @see https://meekojs.com/docs/framework-auth#cierre-por-inactividad
	 */
	touch?(id: string, lastSeenAt: number, now: number): Promise<boolean>
	/** Cierra la conexión; sólo se usa con `closeDriver`. */
	close?(): Promise<void>
}

/**
 * Fila de un contador de `rateLimit` que devuelve `SqlSessionDriver.rateLimit` (desde `1.7`): el
 * total de la ventana, incluida la petición actual, y el instante en que termina.
 *
 * @since 1.7.0
 * @example
 * ```ts
 * import type { SqlRateLimitRow } from "@meekojs/meeko/server";
 *
 * const fromDatabase = (row: { count: number; window_ends_at: string }): SqlRateLimitRow => ({
 *   count: row.count,
 *   windowEndsAt: Number(row.window_ends_at), // node-postgres devuelve bigint como texto
 * });
 * ```
 */
export interface SqlRateLimitRow {
	/** Peticiones contadas en la ventana, incluida esta; un entero positivo. */
	count: number
	/** Final de la ventana, en milisegundos desde la época. */
	windowEndsAt: number
}

/**
 * Opciones de {@link SqlSessionStore}.
 *
 * @example
 * ```ts
 * import { SqlSessionStore } from "@meekojs/meeko/server";
 *
 * const store = new SqlSessionStore(driver, { closeDriver: true });
 * ```
 */
export interface SqlSessionStoreOptions {
	/** Cierra el driver al cerrar el store, cuando el store es dueño de la conexión. */
	closeDriver?: boolean
}

/**
 * `rateLimit` of a `SqlSessionStore`, required exactly when the one of its driver is. A mapped type over
 * the driver keeps that, and `Pick` with a literal key makes it a base a class can extend. The
 * intersection adds the optional member to a driver whose type has none. An `any` driver, which
 * has no keys of its own to map, only keeps that optional member.
 */
type SqlStoreRateLimit<Driver extends SqlSessionDriver> = Pick<{ readonly [Key in keyof ((0 extends 1 & Driver ? unknown : Driver) & Pick<SqlSessionDriver, 'rateLimit'>)]: Key extends 'rateLimit' ? (key: string, windowMs: number) => Promise<RateLimitHit> : unknown }, 'rateLimit'>

/** An empty class: it only gives `SqlSessionStore` the type above. */
const RateLimitFromDriver = class {} as new <Driver extends SqlSessionDriver>() => SqlStoreRateLimit<Driver>

/**
 * Store de sesiones SQL genérico y persistente: la aplicación aporta las sentencias mediante su
 * driver. Las filas caducadas se borran al leerlas. No notifica revocaciones a otras instancias.
 * Desde `1.7`, si el driver implementa `rateLimit`, el store también: su `rateLimit(key, windowMs)`
 * cuenta en la base de datos una petición de la ventana fija de `key`, y los límites los comparten
 * todas las instancias. Sin él, se cuentan en la memoria de cada una, con un aviso en producción. Si
 * el tipo del driver dice que lo tiene, como el de `createSqlDrivers`, el del store también, y éste
 * sirve de `LoginGuardCounter`.
 * La duración propia de cada sesión (`SessionRecord.ttlMs`) se deduce de `expiresAt - createdAt`,
 * sin columna adicional.
 *
 * @typeParam T Datos de la aplicación en la sesión.
 * @typeParam Driver Tipo del driver, que se deduce de él: decide si el store tiene `rateLimit`. Al
 * escribir `T` a mano (`new SqlSessionStore<Data>(driver)`) no se deduce y `rateLimit` queda opcional.
 * @example
 * ```ts
 * export default defineServerRuntime(({ production, prerendering }) => ({
 *   sessions: new SessionManager({ store: new SqlSessionStore(driver), production: production && !prerendering }),
 * }));
 * ```
 * @see https://meekojs.com/docs/framework#sesiones-y-seguridad
 */
export class SqlSessionStore<T = unknown, Driver extends SqlSessionDriver = SqlSessionDriver> extends RateLimitFromDriver<Driver> implements SessionStore<T> {
	readonly persistent = true
	/**
	 * Las sesiones activas de un usuario, con `SqlSessionDriver.listBySubject` (desde `1.15`). Sólo
	 * existe si el driver implementa `listBySubject` y `revokeSubject`.
	 */
	readonly listSubject?: (subject: string) => Promise<SessionRecord<T>[]>
	/**
	 * Revoca las sesiones de un usuario con `SqlSessionDriver.revokeSubject` (desde `1.15`). Sólo
	 * existe si el driver implementa `listBySubject` y `revokeSubject`.
	 */
	readonly revokeSubject?: (subject: string, exceptFamilyId?: string) => Promise<string[]>
	/**
	 * Aplica el límite de sesiones por usuario con `SqlSessionDriver.trimSubject` (desde `1.15`). Sólo
	 * existe si el driver implementa `trimSubject`, `listBySubject` y `revokeSubject`.
	 */
	readonly trimSubject?: (subject: string, max: number, keepFamilyId: string) => Promise<string[]>
	/** Registra actividad con `SqlSessionDriver.touch` (desde `1.15`). Sólo existe si el driver lo implementa. */
	readonly touch?: (id: string, lastSeenAt: number) => Promise<boolean>
	/**
	 * @param driver Driver con `replace` y `revokeFamily` atómicos, y `rateLimit`, `listBySubject`,
	 * `revokeSubject`, `trimSubject` y `touch` opcionales.
	 * @param options Propiedad de la conexión.
	 * @throws {TypeError} Si el driver no implementa `replace` o `revokeFamily`, si implementa sólo uno
	 * de `listBySubject` y `revokeSubject`, `trimSubject` sin ellos, o si un método opcional no es una
	 * función.
	 */
	constructor(
		private readonly driver: Driver,
		private readonly options: SqlSessionStoreOptions = {},
	) {
		super()
		if (typeof driver.replace !== 'function' || typeof driver.revokeFamily !== 'function') throw new TypeError('SQL session driver requires atomic replace and family revocation')
		if (driver.rateLimit !== undefined) {
			if (typeof driver.rateLimit !== 'function') throw new TypeError('SQL session driver rateLimit must be a function')
			// Typed by the base class, which a class member could not do: hence the assignment.
			Object.assign(this, { rateLimit: (key: string, windowMs: number) => this.countRateLimit(key, windowMs) })
		}
		const listBySubject = driver.listBySubject
		const revokeSubject = driver.revokeSubject
		if (listBySubject !== undefined || revokeSubject !== undefined) {
			if (typeof listBySubject !== 'function' || typeof revokeSubject !== 'function') throw new TypeError('SQL session driver must implement both listBySubject and revokeSubject')
			this.listSubject = async (subject) => {
				const now = Date.now()
				const rows = await listBySubject.call(driver, subject, now)
				if (!Array.isArray(rows)) throw new TypeError('SqlSessionDriver.listBySubject must resolve an array of rows')
				return rows.map((row) => this.decodeRow(row, row?.id)).filter((record) => record.subject === subject && record.expiresAt > now)
			}
			this.revokeSubject = async (subject, exceptFamilyId) => {
				const families = await revokeSubject.call(driver, subject, exceptFamilyId)
				if (!Array.isArray(families) || families.some((familyId) => typeof familyId !== 'string')) throw new TypeError('SqlSessionDriver.revokeSubject must resolve the revoked family ids')
				return families
			}
		}
		if (driver.trimSubject !== undefined) {
			const trimSubject = driver.trimSubject
			if (typeof trimSubject !== 'function' || this.listSubject === undefined) throw new TypeError('SQL session driver trimSubject must be a function, with listBySubject and revokeSubject')
			this.trimSubject = async (subject, max, keepFamilyId) => {
				const families = await trimSubject.call(driver, subject, max, keepFamilyId, Date.now())
				if (!Array.isArray(families) || families.some((familyId) => typeof familyId !== 'string')) throw new TypeError('SqlSessionDriver.trimSubject must resolve the revoked family ids')
				return families
			}
		}
		if (driver.touch !== undefined) {
			const touch = driver.touch
			if (typeof touch !== 'function') throw new TypeError('SQL session driver touch must be a function')
			this.touch = async (id, lastSeenAt) => (await touch.call(driver, id, lastSeenAt, Date.now())) === true
		}
	}
	private async countRateLimit(key: string, windowMs: number): Promise<RateLimitHit> {
		if (!Number.isSafeInteger(windowMs) || windowMs <= 0) throw new RangeError('Rate limit window must be a positive integer of milliseconds')
		// A fixed-width digest of the key: neither addresses nor app keys reach the table in clear.
		const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))
		const now = Date.now()
		const row = (await this.driver.rateLimit!(digest, windowMs, now)) as Partial<Record<keyof SqlRateLimitRow, unknown>> | undefined
		// SQL clients may return bigint columns as strings or BigInt.
		const count = Number(row?.count)
		const windowEndsAt = Number(row?.windowEndsAt)
		if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(windowEndsAt) || windowEndsAt <= 0) throw new TypeError('SqlSessionDriver.rateLimit must resolve { count, windowEndsAt }')
		return { count, resetInMs: Math.max(0, windowEndsAt - now) }
	}
	/** A record from a driver row; the 1.15 columns are optional and `null` when empty. */
	private decodeRow(row: SqlSessionRow | undefined, id: unknown): SessionRecord<T> {
		if (!row || typeof id !== 'string' || row.id !== id || typeof row.dataJson !== 'string' || typeof row.familyId !== 'string' || !row.familyId) throw new Error('Session SQL schema requires a nonempty family_id column')
		// Rows have no TTL column: Meeko writes `expiresAt = createdAt + ttl`, so the session's own TTL
		// survives rotation without a schema change.
		const ttlMs = row.expiresAt - row.createdAt
		// SQL clients may return bigint columns as strings or BigInt.
		const lastSeenAt = row.lastSeenAt === null || row.lastSeenAt === undefined ? undefined : Number(row.lastSeenAt)
		const idleMs = row.idleMs === null || row.idleMs === undefined ? undefined : Number(row.idleMs)
		const signedInAt = row.signedInAt === null || row.signedInAt === undefined ? undefined : Number(row.signedInAt)
		return decodeRecord<T>(
			serializeJson({
				id: row.id,
				familyId: row.familyId,
				csrfToken: row.csrfToken,
				data: JSON.parse(row.dataJson) as unknown,
				createdAt: row.createdAt,
				expiresAt: row.expiresAt,
				...(Number.isSafeInteger(ttlMs) && ttlMs > 0 ? { ttlMs } : {}),
				...(row.subjectId === null || row.subjectId === undefined ? {} : { subject: row.subjectId }),
				...(lastSeenAt === undefined ? {} : { lastSeenAt }),
				...(idleMs === undefined ? {} : { idleMs }),
				...(row.userAgent === null || row.userAgent === undefined ? {} : { userAgent: row.userAgent }),
				...(signedInAt === undefined ? {} : { signedInAt }),
			}),
			id,
		)
	}
	/** The driver row of a record, with the 1.15 columns as `null` when the record has none. */
	private encodeRow(record: SessionRecord<T>, familyId: string): SqlSessionRow {
		return {
			id: record.id,
			familyId,
			csrfToken: record.csrfToken,
			dataJson: serializeJson(record.data),
			createdAt: record.createdAt,
			expiresAt: record.expiresAt,
			subjectId: record.subject ?? null,
			lastSeenAt: record.lastSeenAt ?? null,
			idleMs: record.idleMs ?? null,
			userAgent: record.userAgent ?? null,
			signedInAt: record.signedInAt ?? null,
		}
	}
	async get(id: string): Promise<SessionRecord<T> | undefined> {
		const row = await this.driver.read(id)
		if (!row) return undefined
		const record = this.decodeRow(row, id)
		if (record.expiresAt > Date.now()) return record
		await this.delete(id)
		return undefined
	}
	async set(record: SessionRecord<T>): Promise<void> {
		if (!Number.isSafeInteger(record.expiresAt) || record.expiresAt <= Date.now()) throw new RangeError('Session must have a future expiration')
		await this.driver.write(this.encodeRow(record, record.familyId ?? record.id))
	}
	async delete(id: string): Promise<void> {
		await this.driver.remove(id)
	}
	async replace(previousId: string, record: SessionRecord<T>): Promise<boolean> {
		if (!Number.isSafeInteger(record.expiresAt) || record.expiresAt <= Date.now()) throw new RangeError('Session must have a future expiration')
		if (!record.familyId) throw new Error('Rotated session requires a family id')
		return this.driver.replace(previousId, this.encodeRow(record, record.familyId), Date.now())
	}
	async revokeFamily(familyId: string): Promise<void> {
		await this.driver.revokeFamily(familyId)
	}
	async close(): Promise<void> {
		if (this.options.closeDriver) await this.driver.close?.()
	}
}
