import type * as Dns from 'node:dns'

import { detectPlatformName } from '../runtime/platform'
import { ipFamily, isPublicAddress } from './address'
import { builtinModule, nodeTransport } from './node-transport'

/** Default {@link SafeFetchOptions.maxBytes}: 10 MiB. */
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024
/** Default {@link SafeFetchOptions.timeoutMs}. */
const DEFAULT_TIMEOUT_MS = 10_000
/** Default {@link SafeFetchOptions.maxRedirects}, as browsers allow about twenty and APIs need few. */
const DEFAULT_MAX_REDIRECTS = 5
const DEFAULT_PROTOCOLS: readonly ('http:' | 'https:')[] = ['http:', 'https:']
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
/** Statuses whose response has no body (Fetch standard). */
const NULL_BODY_STATUSES = new Set([204, 205, 304])
/** Headers that must not follow a redirect to another origin. */
const CREDENTIAL_HEADERS = ['authorization', 'cookie', 'proxy-authorization']
/** Headers that describe a body the next hop no longer sends. */
const BODY_HEADERS = ['content-type', 'content-length', 'content-encoding', 'content-language', 'content-location']

/**
 * Motivo por el que {@link safeFetch} no hizo o no terminó una petición.
 *
 * - `INVALID_URL`: no es una URL absoluta, lleva credenciales o una redirección apunta a una URL inválida.
 * - `PROTOCOL_NOT_ALLOWED`: el protocolo no es `http:` ni `https:`, o no está en `protocols`.
 * - `HOST_NOT_ALLOWED`: el host no está en `allowedHosts`.
 * - `BLOCKED_ADDRESS`: el host es o resuelve a una dirección que no es de Internet, o es `localhost`.
 * - `DNS_FAILED`: el host no se pudo resolver.
 * - `TOO_MANY_REDIRECTS`: hubo más redirecciones que `maxRedirects`.
 * - `REDIRECT_NOT_ALLOWED`: llegó una redirección con `redirect: "error"`.
 * - `RESPONSE_TOO_LARGE`: la respuesta supera `maxBytes`.
 * - `TIMEOUT`: la petición, con sus redirecciones y la lectura del cuerpo, superó `timeoutMs`.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { SafeFetchErrorCode } from "@meekojs/meeko/server";
 *
 * const userFacing: ReadonlySet<SafeFetchErrorCode> = new Set(["INVALID_URL", "PROTOCOL_NOT_ALLOWED", "BLOCKED_ADDRESS", "DNS_FAILED"]);
 * ```
 */
export type SafeFetchErrorCode = 'INVALID_URL' | 'PROTOCOL_NOT_ALLOWED' | 'HOST_NOT_ALLOWED' | 'BLOCKED_ADDRESS' | 'DNS_FAILED' | 'TOO_MANY_REDIRECTS' | 'REDIRECT_NOT_ALLOWED' | 'RESPONSE_TOO_LARGE' | 'TIMEOUT'

const messages: Readonly<Record<SafeFetchErrorCode, string>> = {
	INVALID_URL: 'La URL no es válida o lleva credenciales.',
	PROTOCOL_NOT_ALLOWED: 'El protocolo de la URL no está permitido.',
	HOST_NOT_ALLOWED: 'El host de la URL no está en la lista de hosts permitidos.',
	BLOCKED_ADDRESS: 'La URL apunta a una dirección que no es pública.',
	DNS_FAILED: 'No se pudo resolver el host de la URL.',
	TOO_MANY_REDIRECTS: 'La URL redirige demasiadas veces.',
	REDIRECT_NOT_ALLOWED: 'La URL redirige y la petición no lo permite.',
	RESPONSE_TOO_LARGE: 'La respuesta supera el tamaño máximo.',
	TIMEOUT: 'La petición superó el tiempo máximo.',
}

/**
 * Error de {@link safeFetch}. El mensaje no incluye la URL, que puede llevar datos de quien la dio;
 * `code` dice qué falló.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import { ApiError, safeFetch, SafeFetchError } from "@meekojs/meeko/server";
 *
 * try {
 *   await safeFetch(body.webhookUrl, { method: "POST", body: JSON.stringify(event) });
 * } catch (error) {
 *   if (error instanceof SafeFetchError && error.code === "BLOCKED_ADDRESS") throw new ApiError("INVALID_WEBHOOK", 422);
 *   throw error;
 * }
 * ```
 */
export class SafeFetchError extends Error {
	/** Qué comprobación falló. */
	readonly code: SafeFetchErrorCode

	constructor(code: SafeFetchErrorCode, options?: ErrorOptions) {
		super(messages[code], options)
		this.name = 'SafeFetchError'
		this.code = code
	}
}

/**
 * Opciones de {@link safeFetch} que se añaden a las de `fetch`.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import { safeFetch } from "@meekojs/meeko/server";
 * import type { SafeFetchOptions } from "@meekojs/meeko/server";
 *
 * const avatarLimits: SafeFetchOptions = { maxBytes: 2_000_000, timeoutMs: 3_000, maxRedirects: 2, protocols: ["https:"] };
 * const image = await safeFetch(profile.avatarUrl, avatarLimits);
 * ```
 */
export interface SafeFetchOptions {
	/** Máximo de bytes del cuerpo de la respuesta, ya descomprimido. Por defecto 10 MiB. */
	maxBytes?: number
	/** Milisegundos para toda la petición: conexión, redirecciones y lectura del cuerpo. Por defecto 10 000. */
	timeoutMs?: number
	/** Máximo de redirecciones que se siguen. Por defecto 5; `0` no sigue ninguna. */
	maxRedirects?: number
	/**
	 * Únicos hosts a los que se conecta, también tras una redirección. `*.example.com` admite
	 * cualquier subdominio. No sustituye a la comprobación de direcciones: un host permitido que
	 * resuelve a una IP privada sigue rechazado.
	 */
	allowedHosts?: readonly string[]
	/** Protocolos permitidos. Por defecto `http:` y `https:`. */
	protocols?: readonly ('http:' | 'https:')[]
}

/**
 * Segundo argumento de {@link safeFetch}: el de `fetch` más {@link SafeFetchOptions}.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import { safeFetch } from "@meekojs/meeko/server";
 * import type { SafeFetchInit } from "@meekojs/meeko/server";
 *
 * const init: SafeFetchInit = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(event), allowedHosts: ["hooks.example.com"] };
 * await safeFetch(webhook.url, init);
 * ```
 */
export type SafeFetchInit = RequestInit & SafeFetchOptions

/** A resolver that returns every address of `host`. */
export type SafeFetchLookup = (host: string) => Promise<readonly string[]>

/** One hop, already checked: the transport connects to `address` and must not follow redirects. */
export interface PinnedRequest {
	readonly url: URL
	/** Checked address to connect to; `undefined` only when the runtime cannot resolve names. */
	readonly address?: string | undefined
	readonly method: string
	readonly headers: Headers
	readonly body: Uint8Array<ArrayBuffer> | undefined
	readonly signal: AbortSignal
}

/** Sends one hop. */
export type SafeFetchTransport = (request: PinnedRequest) => Promise<Response>

/** The edges of {@link safeFetch}: name resolution and the connection. */
export interface SafeFetchRuntime {
	/** Without it (workerd) names are not resolved; literal addresses are still checked. */
	readonly lookup?: SafeFetchLookup
	readonly transport: SafeFetchTransport
}

/** Sends one hop with the runtime's `fetch`, which resolves the name again on its own. */
const fetchTransport: SafeFetchTransport = (request) => fetch(request.url, { method: request.method, headers: request.headers, body: request.body ?? null, signal: request.signal, redirect: 'manual' })

/**
 * Node pins the address through `node:http`; Bun and Deno resolve with `node:dns` but connect with
 * their `fetch`, which resolves again; workerd neither resolves nor pins.
 */
function defaultRuntime(): SafeFetchRuntime {
	const platform = detectPlatformName()
	const dns = platform === 'cloudflare' ? undefined : builtinModule<typeof Dns>('node:dns')
	const lookup: SafeFetchLookup | undefined = dns && (async (host) => (await dns.promises.lookup(host, { all: true, verbatim: true })).map((entry) => entry.address))
	return { ...(lookup ? { lookup } : {}), transport: platform === 'node' && dns ? nodeTransport : fetchTransport }
}

/** `localhost` and its subdomains are loopback by definition (RFC 6761), even without a resolver. */
function isLocalhostName(host: string): boolean {
	return host === 'localhost' || host.endsWith('.localhost')
}

function hostAllowed(host: string, allowedHosts: readonly string[]): boolean {
	return allowedHosts.some((allowed) => {
		const pattern = allowed.toLowerCase().replace(/\.$/, '')
		return pattern.startsWith('*.') ? host.endsWith(pattern.slice(1)) : host === pattern
	})
}

function assertNonNegative(name: string, value: number, integer: boolean): void {
	if (!(value >= 0) || (integer && !Number.isInteger(value))) throw new RangeError(`safeFetch: ${name} debe ser un número ${integer ? 'entero ' : ''}no negativo`)
}

function parseUrl(value: string, base?: URL): URL {
	let url: URL
	try {
		url = new URL(value, base)
	} catch (error) {
		throw new SafeFetchError('INVALID_URL', { cause: error })
	}
	if (url.username !== '' || url.password !== '') throw new SafeFetchError('INVALID_URL')
	return url
}

/** Checks one hop and returns the address to connect to. */
async function checkedAddress(url: URL, options: Required<Pick<SafeFetchOptions, 'protocols'>> & SafeFetchOptions, lookup: SafeFetchLookup | undefined): Promise<string | undefined> {
	if (!(options.protocols as readonly string[]).includes(url.protocol)) throw new SafeFetchError('PROTOCOL_NOT_ALLOWED')
	const bracketed = url.hostname.startsWith('[')
	const host = (bracketed ? url.hostname.slice(1, -1) : url.hostname).replace(/\.$/, '')
	if (host === '') throw new SafeFetchError('INVALID_URL')
	if (options.allowedHosts && !hostAllowed(host, options.allowedHosts)) throw new SafeFetchError('HOST_NOT_ALLOWED')
	if (ipFamily(host) !== 0) {
		if (!isPublicAddress(host)) throw new SafeFetchError('BLOCKED_ADDRESS')
		return host
	}
	if (isLocalhostName(host)) throw new SafeFetchError('BLOCKED_ADDRESS')
	if (!lookup) return undefined
	let addresses: readonly string[]
	try {
		addresses = await lookup(host)
	} catch (error) {
		throw new SafeFetchError('DNS_FAILED', { cause: error })
	}
	if (addresses.length === 0) throw new SafeFetchError('DNS_FAILED')
	// Every address must be public: the runtime could pick any of them on a retry.
	if (!addresses.every(isPublicAddress)) throw new SafeFetchError('BLOCKED_ADDRESS')
	return addresses[0]
}

/**
 * The body of `source` that errors with `RESPONSE_TOO_LARGE` past `maxBytes` and with the abort
 * reason when `signal` aborts; `settle` runs once, when it ends in any way.
 */
function limitedBody(source: ReadableStream<Uint8Array>, maxBytes: number, signal: AbortSignal, settle: () => void): ReadableStream<Uint8Array> {
	const reader = source.getReader()
	let received = 0
	let open = true
	let onAbort = () => {}
	const finish = () => {
		if (!open) return false
		open = false
		signal.removeEventListener('abort', onAbort)
		settle()
		return true
	}
	return new ReadableStream<Uint8Array>({
		start(controller) {
			onAbort = () => {
				if (!finish()) return
				controller.error(signal.reason)
				reader.cancel(signal.reason).catch(() => {})
			}
			if (signal.aborted) onAbort()
			else signal.addEventListener('abort', onAbort, { once: true })
		},
		async pull(controller) {
			let chunk: ReadableStreamReadResult<Uint8Array>
			try {
				chunk = await reader.read()
			} catch (error) {
				if (finish()) controller.error(error)
				return
			}
			if (!open) return
			if (chunk.done) {
				finish()
				controller.close()
				return
			}
			received += chunk.value.byteLength
			if (received > maxBytes) {
				finish()
				const error = new SafeFetchError('RESPONSE_TOO_LARGE')
				controller.error(error)
				await reader.cancel(error).catch(() => {})
				return
			}
			controller.enqueue(chunk.value)
		},
		async cancel(reason) {
			finish()
			await reader.cancel(reason)
		},
	})
}

/** `response` with its body limited and the `url` and `redirected` that `fetch` would report. */
function finalResponse(response: Response, url: URL, redirected: boolean, maxBytes: number, signal: AbortSignal, settle: () => void): Response {
	const declared = Number(response.headers.get('content-length'))
	if (!response.headers.has('content-encoding') && Number.isFinite(declared) && declared > maxBytes) {
		settle()
		response.body?.cancel().catch(() => {})
		throw new SafeFetchError('RESPONSE_TOO_LARGE')
	}
	let body: ReadableStream<Uint8Array> | null = null
	if (response.body && !NULL_BODY_STATUSES.has(response.status)) body = limitedBody(response.body, maxBytes, signal, settle)
	else settle()
	const result = new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers })
	Object.defineProperties(result, { url: { value: url.href }, redirected: { value: redirected } })
	return result
}

/** The safe fetch over `runtime`; `undefined` uses the one of the current host. */
export function createSafeFetch(runtime?: SafeFetchRuntime): (input: string | URL | Request, init?: SafeFetchInit) => Promise<Response> {
	let resolved = runtime
	return async (input, init = {}) => {
		const { maxBytes = DEFAULT_MAX_BYTES, timeoutMs = DEFAULT_TIMEOUT_MS, maxRedirects = DEFAULT_MAX_REDIRECTS, allowedHosts, protocols = DEFAULT_PROTOCOLS, ...requestInit } = init
		assertNonNegative('maxBytes', maxBytes, false)
		assertNonNegative('timeoutMs', timeoutMs, false)
		assertNonNegative('maxRedirects', maxRedirects, true)
		const options = { protocols, ...(allowedHosts ? { allowedHosts } : {}) }
		const { lookup, transport } = (resolved ??= defaultRuntime())

		let url = parseUrl(input instanceof Request ? input.url : String(input))
		const request = input instanceof Request ? new Request(input, requestInit) : new Request(url, requestInit)
		const redirectMode = request.redirect
		let method = request.method
		const headers = new Headers(request.headers)
		let body: Uint8Array<ArrayBuffer> | undefined = request.body ? new Uint8Array(await request.arrayBuffer()) : undefined

		const controller = new AbortController()
		const callerSignal = request.signal
		const forwardAbort = () => controller.abort(callerSignal.reason)
		if (callerSignal.aborted) forwardAbort()
		else callerSignal.addEventListener('abort', forwardAbort, { once: true })
		const timer = setTimeout(() => controller.abort(new SafeFetchError('TIMEOUT')), timeoutMs)
		;(timer as { unref?: () => void }).unref?.()
		const settle = () => {
			clearTimeout(timer)
			callerSignal.removeEventListener('abort', forwardAbort)
		}

		try {
			for (let redirects = 0; ; redirects++) {
				const address = await checkedAddress(url, options, lookup)
				if (controller.signal.aborted) throw controller.signal.reason
				let response: Response
				try {
					response = await transport({ url, address, method, headers: new Headers(headers), body, signal: controller.signal })
				} catch (error) {
					throw controller.signal.aborted ? controller.signal.reason : error
				}
				const location = response.headers.get('location')
				if (!REDIRECT_STATUSES.has(response.status) || location === null || redirectMode === 'manual') return finalResponse(response, url, redirects > 0, maxBytes, controller.signal, settle)
				await response.body?.cancel().catch(() => {})
				if (redirectMode === 'error') throw new SafeFetchError('REDIRECT_NOT_ALLOWED')
				if (redirects >= maxRedirects) throw new SafeFetchError('TOO_MANY_REDIRECTS')
				const next = parseUrl(location, url)
				// Fetch standard, "HTTP-redirect fetch": 303, and 301/302 after POST, continue as GET without body.
				if ((response.status === 303 && method !== 'GET' && method !== 'HEAD') || ((response.status === 301 || response.status === 302) && method === 'POST')) {
					method = 'GET'
					body = undefined
					for (const name of BODY_HEADERS) headers.delete(name)
				}
				if (next.origin !== url.origin) for (const name of CREDENTIAL_HEADERS) headers.delete(name)
				url = next
			}
		} catch (error) {
			settle()
			throw error
		}
	}
}

/**
 * `fetch` para URLs que da un tercero (webhooks, vistas previas de enlaces, importar por URL,
 * imágenes remotas) sin abrir la puerta a SSRF hacia la red interna o los metadatos de la nube.
 * Tiene la firma de `fetch` y, además:
 *
 * - acepta sólo `http:` y `https:` (o los `protocols` que se indiquen), sin credenciales en la URL;
 * - resuelve el host y rechaza la petición si **alguna** de sus direcciones no es de Internet
 *   ({@link isPublicAddress}) o si es `localhost`; con `allowedHosts`, sólo esos hosts;
 * - en Node se conecta a la IP ya comprobada, así que un DNS que cambia entre la comprobación y la
 *   conexión (DNS rebinding) no la desvía. Cada llamada abre su propia conexión, sin reutilizar
 *   sockets de otras peticiones;
 * - sigue las redirecciones a mano, como mucho `maxRedirects`, y comprueba cada salto como el
 *   primero; al cambiar de origen quita `Authorization`, `Cookie` y `Proxy-Authorization`;
 * - corta la respuesta que supera `maxBytes` (10 MiB por defecto, ya descomprimida) y la petición
 *   entera, lectura del cuerpo incluida, a los `timeoutMs` (10 s por defecto).
 *
 * Lo que garantiza cada runtime:
 *
 * - **Node**: todo lo anterior, con la IP fijada en la conexión.
 * - **Bun y Deno**: comprueban las direcciones con `node:dns`, pero se conectan con su `fetch`,
 *   que vuelve a resolver el nombre: queda una ventana de DNS rebinding entre las dos resoluciones.
 * - **workerd (Cloudflare)**: no hay resolución de nombres ni forma de elegir la IP. Se rechazan las
 *   IP literales que no son públicas, `localhost`, los protocolos y hosts no permitidos y cada
 *   redirección que lleva a ellos, pero un nombre que resuelve a una IP privada no se detecta. Usa
 *   `allowedHosts` si la URL puede llevar a servicios propios.
 *
 * Los errores de las comprobaciones son {@link SafeFetchError}; los de red, los de `fetch`, y si se
 * cancela con `signal`, el motivo de esa cancelación.
 *
 * @param input URL o `Request` que se pide.
 * @param init Opciones de `fetch` más {@link SafeFetchOptions}. `redirect: "manual"` devuelve la
 * redirección sin seguirla y `redirect: "error"` la rechaza.
 * @returns La respuesta final, con `url` y `redirected` como los de `fetch`.
 * @throws {SafeFetchError} Si la URL, una redirección o la respuesta no pasan las comprobaciones.
 * @since 2.4.0
 * @example
 * ```ts
 * import { ApiError, defineApiRoute, safeFetch, SafeFetchError } from "@meekojs/meeko/server";
 * import * as v from "valibot";
 *
 * export default defineApiRoute({
 *   auth: "required",
 *   body: v.object({ url: v.pipe(v.string(), v.url()) }),
 *   handler: async ({ body }) => {
 *     try {
 *       const response = await safeFetch(body.url, { maxBytes: 1_000_000, timeoutMs: 5_000 });
 *       return { title: /<title>([^<]*)/i.exec(await response.text())?.[1] ?? null };
 *     } catch (error) {
 *       if (error instanceof SafeFetchError) throw new ApiError("URL_NOT_ALLOWED", 422);
 *       throw error;
 *     }
 *   },
 * });
 * ```
 */
export const safeFetch: (input: string | URL | Request, init?: SafeFetchInit) => Promise<Response> = createSafeFetch()
