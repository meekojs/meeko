// API keys issued by the application: a key is a prefix and 32 random bytes in base64url, and the
// store only keeps its SHA-256, so a leaked table cannot be replayed. Reading a key from a request
// and comparing it lives in api-keys.ts.

import { randomBytes, sha256, utf8 } from '../auth/webauthn/bytes'
import { encodeBase64Url } from './runtime/base64url'

/** Random bytes of a key: 256 bits. */
const keyBytes = 32
const defaultPrefix = 'mk'
const prefixPattern = /^[a-z][a-z0-9]{0,15}$/
const clientPattern = /^[A-Za-z0-9][\w.-]{0,127}$/
const permissionPattern = /^[A-Za-z0-9][\w.:/*-]{0,127}$/
const maxPermissions = 100

/**
 * Registro de una clave de API en su {@link ApiKeyStore}. Sólo guarda el resumen SHA-256 de la clave,
 * nunca la clave.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { ApiKeyRecord } from "@meekojs/meeko/server";
 *
 * const describe = (record: ApiKeyRecord): string =>
 *   `${record.client} (${record.permissions.join(", ")})${record.revokedAt === undefined ? "" : ", revocada"}`;
 * ```
 */
export interface ApiKeyRecord {
	/** ID de la clave, para listarla, revocarla o citarla en un registro: no da acceso. */
	readonly id: string
	/** Nombre o ID del cliente, como `acme`. Un cliente puede tener varias claves, para rotarlas. */
	readonly client: string
	/** SHA-256 de la clave en base64url sin relleno (43 caracteres): por él se busca. */
	readonly digest: string
	/** Permisos de la clave, como `["payments:write"]`; vacío si no tiene ninguno. */
	readonly permissions: readonly string[]
	/** Creación, en milisegundos desde la época. */
	readonly createdAt: number
	/** Caducidad, en milisegundos desde la época; sin ella, la clave vale hasta que se revoque. */
	readonly expiresAt?: number | undefined
	/** Último uso aceptado, en milisegundos desde la época, con un minuto de precisión. */
	readonly lastUsedAt?: number | undefined
	/** Revocación, en milisegundos desde la época: desde entonces la clave no vale. */
	readonly revokedAt?: number | undefined
}

/**
 * Almacén de las claves de API de los clientes, para crearlas, revocarlas y rotarlas sin desplegar.
 * {@link MemoryApiKeyStore} y `createSqlDrivers(...).apiKeys` lo implementan. Uno propio debe rechazar
 * la promesa si su almacenamiento falla, en lugar de responder sin haberlo comprobado.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import { apiKeyAuth, createSqlDrivers } from "@meekojs/meeko/server";
 * import type { ApiKeyStore } from "@meekojs/meeko/server";
 *
 * const keys: ApiKeyStore = createSqlDrivers({ query: (text, params) => pool.query(text, params) }).apiKeys;
 * export const partnerAuth = apiKeyAuth(keys, { permissions: ["payments:write"] });
 * ```
 */
export interface ApiKeyStore {
	/** Guarda una clave nueva; falla si su `id` o su `digest` ya existen. */
	insert(record: ApiKeyRecord): Promise<void>
	/** El registro con ese resumen, también si está revocado o caducado, o `undefined`. */
	find(digest: string): Promise<ApiKeyRecord | undefined>
	/** Las claves, de la más antigua a la más reciente; con `client`, sólo las suyas. */
	list(client?: string): Promise<readonly ApiKeyRecord[]>
	/** Anota un uso de la clave en `lastUsedAt`. */
	touch(id: string, at: number): Promise<void>
	/** Revoca la clave y responde si seguía sin revocar. */
	revoke(id: string, at?: number): Promise<boolean>
}

/**
 * {@link ApiKeyStore} en la memoria del proceso, para desarrollo y pruebas: las claves se pierden al
 * reiniciar y no se comparten entre instancias.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import { createApiKey, MemoryApiKeyStore } from "@meekojs/meeko/server";
 *
 * const store = new MemoryApiKeyStore();
 * const { key } = await createApiKey(store, { client: "acme" });
 * ```
 */
export class MemoryApiKeyStore implements ApiKeyStore {
	private readonly records = new Map<string, ApiKeyRecord>()
	async insert(record: ApiKeyRecord): Promise<void> {
		if (this.records.has(record.id) || (await this.find(record.digest))) throw new Error('The API key already exists')
		this.records.set(record.id, Object.freeze({ ...record, permissions: Object.freeze([...record.permissions]) }))
	}
	find(digest: string): Promise<ApiKeyRecord | undefined> {
		return Promise.resolve([...this.records.values()].find((record) => record.digest === digest))
	}
	list(client?: string): Promise<readonly ApiKeyRecord[]> {
		return Promise.resolve([...this.records.values()].filter((record) => client === undefined || record.client === client))
	}
	touch(id: string, at: number): Promise<void> {
		const record = this.records.get(id)
		if (record) this.records.set(id, Object.freeze({ ...record, lastUsedAt: Math.max(record.lastUsedAt ?? 0, at) }))
		return Promise.resolve()
	}
	revoke(id: string, at: number = Date.now()): Promise<boolean> {
		const record = this.records.get(id)
		if (!record || record.revokedAt !== undefined) return Promise.resolve(false)
		this.records.set(id, Object.freeze({ ...record, revokedAt: at }))
		return Promise.resolve(true)
	}
}

/**
 * Opciones de {@link createApiKey}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { CreateApiKeyOptions } from "@meekojs/meeko/server";
 *
 * const options: CreateApiKeyOptions = { client: "acme", prefix: "shop", permissions: ["orders:read"] };
 * ```
 */
export interface CreateApiKeyOptions {
	/** Nombre o ID del cliente: empieza por una letra o un número y sigue con letras, números, `_`, `.` o `-`. */
	readonly client: string
	/**
	 * Prefijo de la clave, de 1 a 16 letras minúsculas y números, como `shop` en `shop_4f9c…`: permite
	 * reconocerla en un registro o en un escáner de secretos. Por defecto, `mk`.
	 */
	readonly prefix?: string
	/** Permisos que exige `apiKeyAuth(store, { permissions })`. Por defecto, ninguno. */
	readonly permissions?: readonly string[]
	/** Caducidad, en milisegundos desde la época. */
	readonly expiresAt?: number
}

/**
 * Lo que devuelve {@link createApiKey}: la clave, que no se puede recuperar después, y su registro.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import { createApiKey } from "@meekojs/meeko/server";
 * import type { CreatedApiKey } from "@meekojs/meeko/server";
 *
 * const created: CreatedApiKey = await createApiKey(store, { client: "acme" });
 * console.log(created.record.id); // el ID sí se puede registrar
 * ```
 */
export interface CreatedApiKey {
	/** La clave, para enseñarla una sola vez a quien la pidió. No la registres. */
	readonly key: string
	/** El registro guardado. */
	readonly record: ApiKeyRecord
}

/** The digest under which a store keeps `key`. */
export async function apiKeyDigest(key: string): Promise<string> {
	return encodeBase64Url(await sha256(utf8(key)))
}

/**
 * Crea una clave de API para un cliente, con 256 bits aleatorios y un prefijo reconocible
 * (`shop_4f9c…`), y guarda en el store sólo su SHA-256. Para rotar la clave de un cliente, crea otra,
 * entrégasela y revoca la anterior con `store.revoke(id)` cuando deje de usarla.
 *
 * @param store Dónde se guarda.
 * @param options Cliente, prefijo, permisos y caducidad.
 * @returns La clave, que sólo se conoce ahora, y su registro.
 * @throws {TypeError} Si el cliente, el prefijo, un permiso o la caducidad no son válidos.
 * @since 2.0.0
 * @example
 * ```ts
 * import { createApiKey } from "@meekojs/meeko/server";
 *
 * const { key, record } = await createApiKey(keys, { client: "acme", prefix: "shop", permissions: ["orders:write"] });
 * ```
 */
export async function createApiKey(store: ApiKeyStore, options: CreateApiKeyOptions): Promise<CreatedApiKey> {
	const { client, prefix = defaultPrefix, permissions = [], expiresAt } = options
	const createdAt = Date.now()
	if (typeof client !== 'string' || !clientPattern.test(client)) throw new TypeError('createApiKey: client must start with a letter or a digit and hold at most 128 letters, digits, "_", "." or "-"')
	if (!prefixPattern.test(prefix)) throw new TypeError('createApiKey: prefix must be 1 to 16 lowercase letters and digits, starting with a letter')
	if (!Array.isArray(permissions) || permissions.length > maxPermissions || !permissions.every((permission) => typeof permission === 'string' && permissionPattern.test(permission))) throw new TypeError('createApiKey: permissions must be names such as "orders:write"')
	if (expiresAt !== undefined && (!Number.isSafeInteger(expiresAt) || expiresAt <= createdAt)) throw new TypeError('createApiKey: expiresAt must be a future time in milliseconds')
	const key = `${prefix}_${encodeBase64Url(randomBytes(keyBytes))}`
	const record: ApiKeyRecord = Object.freeze({
		id: crypto.randomUUID(),
		client,
		digest: await apiKeyDigest(key),
		permissions: Object.freeze([...new Set<string>(permissions)]),
		createdAt,
		...(expiresAt === undefined ? {} : { expiresAt }),
	})
	await store.insert(record)
	return { key, record }
}
