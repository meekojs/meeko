import { OAuthError } from './errors'

/** The `fetch` the client uses: the global one, or one injected for tests and custom transports. */
export type Fetcher = (input: string, init: RequestInit) => Promise<Response>

/** How the client talks to a provider. */
export interface HttpOptions {
	readonly fetch: Fetcher
	/** Milliseconds before a request to the provider is aborted. */
	readonly timeoutMs: number
}

/** One request to a provider endpoint. */
export interface JsonRequest {
	/** Name of the endpoint for error messages: `discovery`, `jwks`, `token`… Never a URL with secrets. */
	readonly endpoint: string
	readonly url: string
	readonly method?: 'GET' | 'POST'
	readonly headers?: Readonly<Record<string, string>>
	readonly body?: URLSearchParams
	/** Largest accepted body, in bytes. */
	readonly maxBytes: number
	/** Aborts the request too, such as `context.signal`. */
	readonly signal?: AbortSignal | undefined
	/**
	 * Status codes whose JSON body is still read, such as `400` and `401` of a token endpoint, which
	 * carry an OAuth error.
	 */
	readonly errorStatuses?: ReadonlySet<number>
	/** Whether a `2xx` may have any body, even empty or not JSON, which is then ignored (revocation). */
	readonly ignoreSuccessBody?: boolean
}

/** The parsed answer of {@link requestJson}. */
export interface JsonResponse {
	readonly status: number
	/** The JSON body, or `undefined` for an ignored success body. */
	readonly body: unknown
}

/** Accepted media types: `application/json` and any `+json` suffix, such as `application/jwk-set+json`. */
function isJsonType(header: string | null): boolean {
	const type = (header ?? '').split(';')[0]!.trim().toLowerCase()
	return type === 'application/json' || /^application\/[a-z0-9.+-]+\+json$/.test(type)
}

/** The signal that aborts a request: the timeout and, if given, the caller's. */
function requestSignal(timeoutMs: number, signal: AbortSignal | undefined): AbortSignal {
	const timeout = AbortSignal.timeout(timeoutMs)
	return signal ? AbortSignal.any([timeout, signal]) : timeout
}

/** Reads at most `maxBytes` of a body, cancelling the stream as soon as it grows larger. */
async function readLimited(response: Response, maxBytes: number, endpoint: string): Promise<Uint8Array> {
	const declared = response.headers.get('content-length')
	if (declared !== null && /^\d+$/.test(declared) && Number(declared) > maxBytes) {
		await response.body?.cancel().catch(() => undefined)
		throw new OAuthError('OAUTH_PROVIDER_UNAVAILABLE', `${endpoint} response is larger than ${maxBytes} bytes`)
	}
	if (!response.body) return new Uint8Array()
	const reader = response.body.getReader()
	const chunks: Uint8Array[] = []
	let total = 0
	for (;;) {
		const { done, value } = await reader.read()
		if (done) break
		total += value.byteLength
		if (total > maxBytes) {
			await reader.cancel().catch(() => undefined)
			throw new OAuthError('OAUTH_PROVIDER_UNAVAILABLE', `${endpoint} response is larger than ${maxBytes} bytes`)
		}
		chunks.push(value)
	}
	const bytes = new Uint8Array(total)
	let offset = 0
	for (const chunk of chunks) {
		bytes.set(chunk, offset)
		offset += chunk.byteLength
	}
	return bytes
}

/**
 * Sends a request to a provider and reads its JSON answer, failing closed: a timeout (combined with
 * the caller's signal), a redirect (never followed: `redirect: "manual"`, which every runtime
 * supports, and any `3xx` rejected), a status outside `2xx` and `errorStatuses`, another media type
 * and a body over `maxBytes` all throw an {@link OAuthError} whose message names only the endpoint
 * and the status, never a body or a token.
 */
export async function requestJson(http: HttpOptions, request: JsonRequest): Promise<JsonResponse> {
	const { endpoint } = request
	let response: Response
	try {
		response = await http.fetch(request.url, {
			method: request.method ?? 'GET',
			headers: { accept: 'application/json', ...request.headers },
			...(request.body ? { body: request.body } : {}),
			redirect: 'manual',
			signal: requestSignal(http.timeoutMs, request.signal),
		})
	} catch (error) {
		// The caller's own abort (the client left, or the session was revoked) is not the provider's fault.
		if (request.signal?.aborted) throw request.signal.reason
		const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
		throw new OAuthError('OAUTH_PROVIDER_UNAVAILABLE', `${endpoint} request ${timedOut ? 'timed out' : 'failed'}`)
	}
	const status = response.status
	const readable = (status >= 200 && status < 300) || (request.errorStatuses?.has(status) ?? false)
	if (response.type === 'opaqueredirect' || (status >= 300 && status < 400) || !readable) {
		await response.body?.cancel().catch(() => undefined)
		throw new OAuthError('OAUTH_PROVIDER_UNAVAILABLE', `${endpoint} responded ${response.type === 'opaqueredirect' ? 'with a redirect' : String(status)}`)
	}
	let bytes: Uint8Array
	try {
		bytes = await readLimited(response, request.maxBytes, endpoint)
	} catch (error) {
		if (error instanceof OAuthError) throw error
		if (request.signal?.aborted) throw request.signal.reason
		throw new OAuthError('OAUTH_PROVIDER_UNAVAILABLE', `${endpoint} response could not be read`)
	}
	if (request.ignoreSuccessBody && status >= 200 && status < 300) return { status, body: undefined }
	if (!isJsonType(response.headers.get('content-type'))) throw new OAuthError('OAUTH_PROVIDER_UNAVAILABLE', `${endpoint} responded ${status} without a JSON content type`)
	let body: unknown
	try {
		body = JSON.parse(new TextDecoder().decode(bytes))
	} catch {
		throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', `${endpoint} responded ${status} with invalid JSON`)
	}
	return { status, body }
}

/** Whether a value is a plain JSON object (not an array nor `null`). */
export function isJsonObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Parses a provider URL: `https:`, or `http:` only on a loopback host (a local IdP in development),
 * without credentials nor fragment. `undefined` for anything else.
 */
export function providerUrl(value: unknown): URL | undefined {
	if (typeof value !== 'string' || value.length > 2048) return undefined
	let url: URL
	try {
		url = new URL(value)
	} catch {
		return undefined
	}
	if (url.username || url.password || url.hash) return undefined
	if (url.protocol === 'https:') return url
	if (url.protocol === 'http:' && (loopbackHosts.has(url.hostname) || url.hostname.endsWith('.localhost'))) return url
	return undefined
}
