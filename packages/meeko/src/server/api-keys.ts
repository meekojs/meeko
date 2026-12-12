import type { ApiKeyRecord, ApiKeyStore } from './api-key-store'
import type { RequestContext } from './runtime/request-context'

import { sha256, utf8 } from '../auth/webauthn/bytes'
import { timingSafeEqual } from '../shared/timing-safe-equal'
import { apiKeyDigest } from './api-key-store'
import { ApiError } from './errors'

/**
 * Cliente de una API de servidor a servidor, leído con {@link parseApiKeys}. Sólo lleva su nombre:
 * la clave queda fuera del objeto, así que registrarlo o serializarlo no la filtra.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * import { parseApiKeys, type ApiClient } from "@meekojs/meeko/server";
 *
 * const clients: readonly ApiClient[] = parseApiKeys(process.env.PARTNER_API_KEYS ?? "", "PARTNER_API_KEYS");
 * console.log(clients.map((client) => client.name)); // ["acme", "globex"]
 * ```
 */
export interface ApiClient {
	/** Nombre del cliente, como `acme`; es el `client` que entrega {@link apiKeyAuth}. */
	readonly name: string
}

/**
 * Dónde buscan la clave {@link apiClientFor} y {@link apiKeyAuth}.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * import { apiKeyAuth, type ApiKeyOptions } from "@meekojs/meeko/server";
 *
 * const options: ApiKeyOptions = { header: "x-partner-key" };
 * const authorize = apiKeyAuth(clients, options);
 * ```
 */
export interface ApiKeyOptions {
	/**
	 * Cabecera que lleva la clave, entera, como `x-partner-key`. Sin ella se lee `X-API-Key` y, si
	 * falta, `Authorization: Bearer <clave>`.
	 */
	readonly header?: string
}

/**
 * Sujeto que {@link apiKeyAuth} entrega al handler en `context.auth.subject`.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * import type { ApiKeySubject } from "@meekojs/meeko/server";
 *
 * const subject: ApiKeySubject = { client: "acme" };
 * ```
 */
export interface ApiKeySubject {
	/** Nombre del cliente cuya clave llegó en la petición. */
	readonly client: string
}

/**
 * Opciones de {@link apiKeyAuth} con un {@link ApiKeyStore}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import { apiKeyAuth, type ApiKeyStoreOptions } from "@meekojs/meeko/server";
 *
 * const options: ApiKeyStoreOptions = { permissions: ["orders:write"] };
 * const authorize = apiKeyAuth(store, options);
 * ```
 */
export interface ApiKeyStoreOptions extends ApiKeyOptions {
	/** Permisos que la clave debe tener, todos; sin alguno, la petición responde `403 FORBIDDEN`. */
	readonly permissions?: readonly string[]
}

/**
 * Sujeto que {@link apiKeyAuth} entrega al handler cuando las claves vienen de un {@link ApiKeyStore}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { StoredApiKeySubject } from "@meekojs/meeko/server";
 *
 * const canRefund = (subject: StoredApiKeySubject): boolean => subject.permissions.includes("payments:refund");
 * ```
 */
export interface StoredApiKeySubject extends ApiKeySubject {
	/** ID de la clave, para auditar o revocarla; no da acceso. */
	readonly keyId: string
	/** Permisos de la clave. */
	readonly permissions: readonly string[]
}

/** Shortest key accepted: 32 visible characters, as many as 24 random bytes in base64url. */
const minKeyLength = 32
/** Longest key looked up in a store. */
const maxKeyLength = 512
/** A key used again within this time does not write `lastUsedAt` again. */
const touchIntervalMs = 60_000
const visibleAscii = /^[\x21-\x7e]+$/
const clientName = /^[A-Za-z0-9][\w.-]*$/
const bearer = /^Bearer\s+(\S+)\s*$/i

/** The key of each client, until its digest replaces it on first use. */
const secrets = new WeakMap<ApiClient, { key?: string; digest?: Promise<Uint8Array<ArrayBuffer>> }>()

/**
 * Lee las claves de API de los clientes de una variable de entorno con la forma
 * `nombre:clave,nombre:clave`, como `acme:4f9c…,globex:b81e…`. Los espacios alrededor de cada
 * entrada se ignoran. El nombre empieza por una letra o un número y sigue con letras, números, `_`,
 * `.` o `-`; la clave tiene al menos 32 caracteres ASCII visibles, sin espacios ni comas. Una lista
 * vacía, una entrada vacía o mal formada, un nombre repetido o una clave repetida lanzan un error
 * que nombra la variable y la entrada, nunca la clave. Léala una vez, al arrancar, y pase los
 * clientes a {@link apiKeyAuth} o a {@link apiClientFor}.
 *
 * @param value Valor de la variable, como `process.env.PARTNER_API_KEYS`.
 * @param variable Nombre de la variable, para los mensajes de error.
 * @returns Los clientes, en el orden de la lista.
 * @throws {Error} Si la lista no es válida.
 * @since 1.18.0
 * @example
 * ```ts
 * import { parseApiKeys } from "@meekojs/meeko/server";
 *
 * export const partners = parseApiKeys(process.env.PARTNER_API_KEYS ?? "", "PARTNER_API_KEYS");
 * ```
 */
export function parseApiKeys(value: string, variable = 'la lista de claves'): readonly ApiClient[] {
	const fail = (message: string): never => {
		throw new Error(`${variable}: ${message}`)
	}
	if (typeof value !== 'string' || value.trim() === '') fail('está vacía; escribe una lista nombre:clave separada por comas.')
	const clients: ApiClient[] = []
	const names = new Set<string>()
	const owners = new Map<string, string>()
	for (const [index, raw] of value.split(',').entries()) {
		const entry = raw.trim()
		const position = index + 1
		if (entry === '') fail(`la entrada ${position} está vacía.`)
		const separator = entry.indexOf(':')
		if (separator < 0) fail(`la entrada ${position} no tiene la forma nombre:clave.`)
		const name = entry.slice(0, separator)
		const key = entry.slice(separator + 1)
		if (!clientName.test(name)) fail(`la entrada ${position} tiene un nombre de cliente no válido; usa letras, números, «_», «.» o «-».`)
		if (key.length < minKeyLength || !visibleAscii.test(key)) fail(`la clave de «${name}» debe tener al menos ${minKeyLength} caracteres ASCII visibles, sin espacios.`)
		if (names.has(name)) fail(`el cliente «${name}» aparece dos veces.`)
		const owner = owners.get(key)
		if (owner !== undefined) fail(`«${name}» usa la misma clave que «${owner}».`)
		names.add(name)
		owners.set(key, name)
		const client: ApiClient = Object.freeze({ name })
		secrets.set(client, { key })
		clients.push(client)
	}
	return Object.freeze(clients)
}

/** The SHA-256 of a client's key, computed once; the key itself is dropped then. */
function digestOf(client: ApiClient): Promise<Uint8Array<ArrayBuffer>> {
	const secret = secrets.get(client)
	if (!secret) throw new TypeError('apiClientFor() only accepts the clients that parseApiKeys() returned')
	if (!secret.digest) {
		secret.digest = sha256(utf8(secret.key!))
		delete secret.key
	}
	return secret.digest
}

/** The key a request presents, or `undefined`. */
function presentedKey(headers: Headers, options: ApiKeyOptions): string | undefined {
	if (options.header !== undefined) return headers.get(options.header)?.trim() || undefined
	const direct = headers.get('x-api-key')?.trim()
	if (direct) return direct
	return bearer.exec(headers.get('authorization') ?? '')?.[1]
}

/**
 * El cliente cuya clave trae una petición: la de `X-API-Key` o, si falta, la de
 * `Authorization: Bearer <clave>` (o la de `options.header`). Compara el SHA-256 de la clave con
 * el de cada cliente sin salir en la primera diferencia y siempre con todos, así que el tiempo no
 * revela qué cliente ni qué parte de la clave coincide. Para el caso habitual, use
 * {@link apiKeyAuth} en `authorize`.
 *
 * @param source Petición o sus cabeceras.
 * @param clients Clientes de {@link parseApiKeys}.
 * @param options Cabecera propia de la clave.
 * @returns El nombre del cliente, o `null` sin clave o con una que no es de ninguno.
 * @throws {TypeError} Si un cliente no viene de {@link parseApiKeys}.
 * @since 1.18.0
 * @example
 * ```ts
 * import { ApiError, apiClientFor } from "@meekojs/meeko/server";
 *
 * const client = await apiClientFor(context.request, partners);
 * if (!client) throw new ApiError("UNAUTHENTICATED", 401);
 * ```
 */
export async function apiClientFor(source: Request | Headers, clients: readonly ApiClient[], options: ApiKeyOptions = {}): Promise<string | null> {
	const known = await Promise.all(clients.map(digestOf))
	const presented = presentedKey(source instanceof Headers ? source : source.headers, options)
	if (!presented) return null
	const digest = await sha256(utf8(presented))
	let match: string | null = null
	for (const [index, candidate] of known.entries()) {
		if (timingSafeEqual(digest, candidate)) match = clients[index]!.name
	}
	return match
}

/**
 * El registro de la clave que trae una petición, buscado por su SHA-256 en un {@link ApiKeyStore}, o
 * `null` si falta, no existe, está revocada o caducó, sin distinguir el motivo. Lee la clave como
 * {@link apiClientFor} y anota el uso en `lastUsedAt`, como mucho una vez por minuto. Un fallo del
 * store rechaza la promesa. Para el caso habitual, usa {@link apiKeyAuth} en `authorize`.
 *
 * @param source Petición o sus cabeceras.
 * @param store Almacén de las claves.
 * @param options Cabecera propia de la clave.
 * @returns El registro de la clave, o `null`.
 * @since 2.0.0
 * @example
 * ```ts
 * import { ApiError, verifyApiKey } from "@meekojs/meeko/server";
 *
 * const record = await verifyApiKey(context.request, store);
 * if (!record) throw new ApiError("UNAUTHENTICATED", 401);
 * ```
 */
export async function verifyApiKey(source: Request | Headers, store: ApiKeyStore, options: ApiKeyOptions = {}): Promise<ApiKeyRecord | null> {
	const presented = presentedKey(source instanceof Headers ? source : source.headers, options)
	if (!presented || presented.length < minKeyLength || presented.length > maxKeyLength || !visibleAscii.test(presented)) return null
	const digest = await apiKeyDigest(presented)
	const record = await store.find(digest)
	// Compared again here: a store whose lookup ignores case would accept another key.
	if (!record || !timingSafeEqual(utf8(record.digest), utf8(digest))) return null
	const now = Date.now()
	if (record.revokedAt !== undefined || (record.expiresAt !== undefined && record.expiresAt <= now)) return null
	if (record.lastUsedAt === undefined || now - record.lastUsedAt >= touchIntervalMs) await store.touch(record.id, now)
	return record
}

/** An array has its own `find`: the store is what is not one. */
function isStore(source: ApiKeyStore | readonly ApiClient[]): source is ApiKeyStore {
	return !Array.isArray(source)
}

/**
 * Un `authorize` para `defineApiRoute`, `defineRpc` o `defineMcpServer` que exige una clave de API:
 * deja pasar la petición con `{ subject: { client } }`, que el handler lee en
 * `context.auth.subject.client`, y responde `401 UNAUTHENTICATED` sin clave o con una que no vale,
 * antes de leer la entrada. Las claves vienen de una variable de entorno ({@link parseApiKeys}) o,
 * desde `2.0`, de un {@link ApiKeyStore}, que permite revocarlas sin desplegar y exigir permisos: sin
 * alguno de ellos, la respuesta es `403 FORBIDDEN`. Busca la clave como {@link apiClientFor}. Una
 * petición de otro servidor no envía `Origin`: combínalo con `origin: "none"` en las mutaciones.
 *
 * @param source Clientes de {@link parseApiKeys} o un {@link ApiKeyStore}.
 * @param options Cabecera propia de la clave y, con un store, permisos exigidos.
 * @returns La función para `authorize`.
 * @throws {TypeError} Si se piden permisos a clientes de {@link parseApiKeys}, que no los tienen.
 * @since 1.18.0
 * @example
 * ```ts
 * // server/api/payments.post.ts
 * import { apiKeyAuth, defineApiRoute } from "@meekojs/meeko/server";
 * import { keys } from "../utils/api-keys.js";
 *
 * export default defineApiRoute({
 *   origin: "none",
 *   body: payment,
 *   response: receipt,
 *   authorize: apiKeyAuth(keys, { permissions: ["payments:write"] }),
 *   handler: ({ body, context }) => recordPayment(context.auth.subject.client, body),
 * });
 * ```
 */
export function apiKeyAuth(source: ApiKeyStore, options?: ApiKeyStoreOptions): (context: RequestContext<unknown>) => Promise<{ readonly subject: StoredApiKeySubject }>
export function apiKeyAuth(source: readonly ApiClient[], options?: ApiKeyOptions): (context: RequestContext<unknown>) => Promise<{ readonly subject: ApiKeySubject }>
export function apiKeyAuth(source: ApiKeyStore | readonly ApiClient[], options: ApiKeyStoreOptions = {}): (context: RequestContext<unknown>) => Promise<{ readonly subject: ApiKeySubject | StoredApiKeySubject }> {
	const required = options.permissions ?? []
	if (!isStore(source)) {
		if (required.length) throw new TypeError('apiKeyAuth: the clients of parseApiKeys() have no permissions; use an ApiKeyStore')
		return async (context) => {
			const client = await apiClientFor(context.request, source, options)
			if (client === null) throw new ApiError('UNAUTHENTICATED', 401)
			return { subject: { client } }
		}
	}
	return async (context) => {
		const record = await verifyApiKey(context.request, source, options)
		if (!record) throw new ApiError('UNAUTHENTICATED', 401)
		if (!required.every((permission) => record.permissions.includes(permission))) throw new ApiError('FORBIDDEN', 403)
		return { subject: { client: record.client, keyId: record.id, permissions: record.permissions } }
	}
}
