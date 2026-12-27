import type { AuthRequirement } from './runtime/access'
import type { RateLimitOptions } from './runtime/rate-limit'
import type { RequestContext } from './runtime/request-context'
import type { Output, Schema } from './schema'

import { serializeJson } from '../core/server'
import { ApiError, InvalidInputError, normalizeServerError, publicIssues, sentDetails, sentIssues, SessionSecurityError } from './errors'
import { setInvalidationHeader } from './invalidation'
import { enforcePermissions, requiresUser } from './runtime/access'
import { warnOnce } from './runtime/env'
import { countRateLimit, rateLimitKey, rateLimitSettings, rateLimitSubject, retryAfterSeconds } from './runtime/rate-limit'
import { applyResponseState, responseStateOf, sessionOf } from './runtime/request-context'
import { isAuthenticated, isSessionOriginAllowed, type SessionManager, settleSessionOrigin } from './runtime/sessions'

export async function validate<S extends Schema>(schema: S, value: unknown, label: string): Promise<Output<S>> {
	const result = await schema['~standard'].validate(value)
	if ('issues' in result && result.issues) {
		const code = `INVALID_${label.toUpperCase()}`
		// A response that breaks its own schema is a server fault: no detail reaches the client.
		if (label === 'response' || label === 'output') throw new ApiError(code, 500)
		throw new InvalidInputError(code, publicIssues(result.issues))
	}
	return (result as { value: Output<S> }).value
}

export const defaultMaxBodyBytes = 1024 * 1024

/** The most `bodyLimit` accepts: the body is read into memory, and Bun's own default is 128 MiB. */
export const maxBodyLimitBytes = 128 * 1024 * 1024

/** Whether `value` is a valid `bodyLimit`: a positive safe integer of at most {@link maxBodyLimitBytes}. */
export function isBodyLimit(value: unknown): value is number {
	return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= maxBodyLimitBytes
}

/** The body as bytes, or `undefined` without one; more than `maxBytes` is `413 BODY_TOO_LARGE`. */
export async function readBounded(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
	// A declared length over the limit is refused before reading anything.
	const declared = Number(request.headers.get('content-length') ?? '0')
	if (Number.isFinite(declared) && declared > maxBytes) throw new ApiError('BODY_TOO_LARGE', 413)
	const reader = request.body?.getReader()
	if (!reader) return undefined
	let length = 0
	const chunks: Uint8Array[] = []
	try {
		while (true) {
			const next = await reader.read()
			if (next.done) break
			length += next.value.byteLength
			if (length > maxBytes) throw new ApiError('BODY_TOO_LARGE', 413)
			chunks.push(next.value)
		}
	} finally {
		reader.releaseLock()
	}
	const bytes = new Uint8Array(length)
	let position = 0
	for (const chunk of chunks) {
		bytes.set(chunk, position)
		position += chunk.byteLength
	}
	return bytes
}

function requireJsonType(request: Request): void {
	if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new ApiError('UNSUPPORTED_MEDIA_TYPE', 415)
}

function parseJson(bytes: Uint8Array<ArrayBuffer>): unknown {
	try {
		return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown
	} catch {
		throw new ApiError('INVALID_JSON', 400)
	}
}

export async function readJson(request: Request, maxBytes = defaultMaxBodyBytes): Promise<unknown> {
	requireJsonType(request)
	const bytes = await readBounded(request, maxBytes)
	if (!bytes) throw new ApiError('INVALID_JSON', 400)
	return parseJson(bytes)
}

/** The JSON body, or `undefined` without one: an RPC called without input sends no body. */
export async function readOptionalJson(request: Request, maxBytes = defaultMaxBodyBytes): Promise<unknown> {
	const bytes = await readBounded(request, maxBytes)
	if (!bytes?.byteLength) return undefined
	requireJsonType(request)
	return parseJson(bytes)
}
/**
 * Lo que devuelve `authorize` en `defineApiRoute` y `defineRpc`: `true` deja pasar la petición,
 * `false` responde `403 FORBIDDEN` y `{ subject }` (desde `1.18`) la deja pasar y entrega `subject`
 * a `locals` y al handler en `context.auth.subject`, como el cliente de una clave de API. Para
 * responder otro error, como `401` sin credenciales, `authorize` lanza un `ApiError`.
 *
 * @typeParam Subject Tipo del sujeto.
 * @since 1.18.0
 * @example
 * ```ts
 * import type { AuthorizeResult } from "@meekojs/meeko/server";
 *
 * const allowed: AuthorizeResult<{ client: string }> = { subject: { client: "acme" } };
 * ```
 */
export type AuthorizeResult<Subject = unknown> =
	| boolean
	| {
			/** Quién hace la petición, como el cliente de una clave de API; llega en `context.auth.subject`. */
			readonly subject: Subject
	  }

/**
 * El sujeto que llega al handler según lo que puede devolver `authorize`: el de `{ subject }` y
 * `undefined` si puede devolver `true` (o no hay `authorize`). `false` nunca llega al handler.
 *
 * @typeParam Result Tipo de retorno de `authorize`, sin la promesa.
 * @since 1.18.0
 * @example
 * ```ts
 * import type { AuthorizedSubject } from "@meekojs/meeko/server";
 *
 * type Client = AuthorizedSubject<false | { subject: { client: string } }>; // { client: string }
 * ```
 */
export type AuthorizedSubject<Result> = Result extends false ? never : Result extends { readonly subject: infer Subject } ? Subject : undefined

/**
 * Contexto que reciben `locals` y el handler de una ruta de API o un RPC (desde `1.18`): el
 * `RequestContext` con `auth.subject`, el sujeto que devolvió `authorize` o `undefined`. Si
 * `authorize` no puede devolver un sujeto, es el `RequestContext` sin más (en ejecución `auth`
 * también está), para que una prueba pueda seguir llamando al handler con un `RequestContext`.
 *
 * @typeParam S Tipo de los servicios.
 * @typeParam Subject Tipo del sujeto.
 * @since 1.18.0
 * @example
 * ```ts
 * import type { AuthorizedContext } from "@meekojs/meeko/server";
 *
 * function clientOf(context: AuthorizedContext<unknown, { client: string }>): string {
 *   return context.auth.subject.client;
 * }
 * ```
 */
export type AuthorizedContext<S = unknown, Subject = undefined> = [Subject] extends [undefined]
	? RequestContext<S>
	: RequestContext<S> & {
			/** Resultado de `authorize`: `subject` es el sujeto que devolvió, o `undefined` si devolvió `true`. */
			readonly auth: { readonly subject: Subject }
		}

type Guarded<S> = {
	auth?: AuthRequirement
	origin?: 'required' | 'none'
	rateLimit?: RateLimitOptions<S> | false
	authorize?: (context: RequestContext<S>) => AuthorizeResult | Promise<AuthorizeResult>
}

/**
 * Demasiadas peticiones: `429 RATE_LIMITED`. La respuesta de error lleva `Retry-After` con
 * `retryAfter` segundos. La lanza {@link enforceRateLimit}, y también la opción `rateLimit`.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * import { enforceRateLimit, RateLimitedError } from "@meekojs/meeko/server";
 *
 * try {
 *   await enforceRateLimit(context, `export:${userId}`, { limit: 3, window: "1h" });
 * } catch (error) {
 *   if (error instanceof RateLimitedError) console.warn(`reintentar en ${error.retryAfter} s`);
 *   throw error;
 * }
 * ```
 */
export class RateLimitedError extends ApiError {
	/**
	 * @param retryAfter Segundos hasta que empieza la siguiente ventana; van en `Retry-After`.
	 */
	constructor(readonly retryAfter: number) {
		super('RATE_LIMITED', 429)
	}
}

/**
 * What the dispatcher knows of a request's rate limit: its counter route (the route pattern, not
 * the pathname) and the runtime's `publicRateLimit`, if any.
 */
const routeLimits = new WeakMap<object, { readonly route: string; readonly publicLimit: Pick<RateLimitOptions, 'limit' | 'window'> | undefined }>()

/**
 * Names the route of a request for its rate limit, so `/users/1` and `/users/2` share a counter,
 * and gives the runtime's limit of public mutations, for a route without its own `rateLimit`.
 */
export function setRateLimitRoute(context: RequestContext<unknown>, route: string, publicLimit?: Pick<RateLimitOptions, 'limit' | 'window'>): void {
	routeLimits.set(context, { route, publicLimit })
}

/** Whether a request may change state: any method but `GET`, `HEAD` and `OPTIONS`. */
export function isMutation(request: Request): boolean {
	return !['GET', 'HEAD', 'OPTIONS'].includes(request.method)
}

/**
 * The limit a route counts: its own `rateLimit`, none with `rateLimit: false`, or else the runtime's
 * `publicRateLimit` when the request is a mutation that does not require a user.
 */
export function routeRateLimit<S>(definition: Guarded<S>, context: RequestContext<S>, mutating: boolean): RateLimitOptions<S> | undefined {
	if (definition.rateLimit !== undefined) return definition.rateLimit || undefined
	const publicLimit = routeLimits.get(context)?.publicLimit
	return publicLimit && mutating && !requiresUser(definition.auth) ? publicLimit : undefined
}

/** Counts one hit of `key` and throws {@link RateLimitedError} past the limit. */
async function countAndEnforce(settings: { limit: number; windowMs: number }, key: string, sessions: SessionManager | undefined): Promise<void> {
	// Stores without their own counter (and custom managers) count in this instance's memory.
	const counter = typeof (sessions as Partial<SessionManager> | undefined)?.rateLimit === 'function' ? sessions!.rateLimit(key, settings.windowMs) : countRateLimit(undefined, key, settings.windowMs, false)
	const hit = await counter
	if (hit.count > settings.limit) throw new RateLimitedError(retryAfterSeconds(hit.resetInMs))
}

/** The `rateLimit` option of a route: counts the request under its route and subject. */
export async function enforceRouteRateLimit<S>(options: RateLimitOptions<S>, context: RequestContext<S>, sessions: SessionManager): Promise<void> {
	// A misdeclared limit is a server fault, reported before the request does anything.
	const settings = rateLimitSettings(options as RateLimitOptions<never>)
	if (!settings) throw new ApiError('INVALID_RATE_LIMIT', 500)
	const subject = await rateLimitSubject(options, context)
	if (subject === undefined) throw new ApiError('INVALID_RATE_LIMIT', 500)
	const request = context.request
	const route = routeLimits.get(context)?.route ?? `${request.method} ${new URL(request.url).pathname}`
	await countAndEnforce(settings, await rateLimitKey(route, subject), sessions)
}

/**
 * Cuenta una petición en el límite de una clave propia y lanza {@link RateLimitedError} (`429
 * RATE_LIMITED`, con `Retry-After`) cuando la clave ya usó su `limit` en la ventana. Sirve para un
 * segundo límite en un handler, como el de un usuario ya identificado, además del de la opción
 * `rateLimit` de la ruta. Usa el contador del store de sesiones de la aplicación (compartido entre
 * instancias si el store lo implementa) y, sin él, la memoria de la instancia. La clave es propia
 * de la aplicación: no se mezcla con los contadores de `rateLimit`.
 *
 * @param context Contexto de la petición.
 * @param key Clave del contador, como `login:${email}`; no puede estar vacía.
 * @param options `limit`, peticiones permitidas por ventana, y `window`, su duración.
 * @throws {RateLimitedError} Si la clave superó el límite.
 * @throws {ApiError} `INVALID_RATE_LIMIT` (500) si la clave está vacía o el límite no es válido.
 * @since 1.18.0
 * @example
 * ```ts
 * import { defineApiRoute, enforceRateLimit } from "@meekojs/meeko/server";
 *
 * export default defineApiRoute({
 *   rateLimit: { limit: 20, window: "1m" },
 *   handler: async ({ context, body }) => {
 *     await enforceRateLimit(context, `login:${body.email}`, { limit: 5, window: "15m" });
 *     return login(body);
 *   },
 * });
 * ```
 */
export async function enforceRateLimit(context: RequestContext<unknown>, key: string, options: Pick<RateLimitOptions, 'limit' | 'window'>): Promise<void> {
	const settings = rateLimitSettings(options)
	if (!settings || typeof key !== 'string' || key.length === 0) throw new ApiError('INVALID_RATE_LIMIT', 500)
	const manager = (sessionOf(context) as unknown as { readonly manager?: SessionManager } | undefined)?.manager
	await countAndEnforce(settings, await rateLimitKey('custom', key), manager)
}

/** The request with the CSRF token of a native form's `_csrf` field in `x-meeko-csrf`, for the session check. */
function withCsrfHeader(request: Request, token: string | undefined): Request {
	if (!token || request.headers.has('x-meeko-csrf')) return request
	const headers = new Headers(request.headers)
	headers.set('x-meeko-csrf', token)
	return new Request(request.url, { method: request.method, headers })
}

/** Requests in which a route asked who calls, by the response state that a page shares with its local calls. */
const guardedRequests = new WeakSet<object>()

/** Whether a route with `auth` (`"required"`, `"optional"` or `{ can }`) or `authorize` decided in the request of `context`, also in a local call of a page. */
export function askedWhoCalls(context: RequestContext<unknown, unknown>): boolean {
	return guardedRequests.has(responseStateOf(context) ?? context)
}

/** Requests in which an `authorize` ran, by the same key as `guardedRequests`. */
const authorizedRequests = new WeakSet<object>()

/** Whether an `authorize` decided in the request of `context`: it can read any cookie, also with the Meeko session on. */
export function ranAuthorize(context: RequestContext<unknown, unknown>): boolean {
	return authorizedRequests.has(responseStateOf(context) ?? context)
}

/**
 * `origin: "none"` only exempts a request without a session. One that carries the session cookie (a browser
 * extension's `fetch` while the user is signed in) is refused with `INVALID_ORIGIN`, and production would leave no
 * trace of why: this warns once per Origin, in every environment.
 */
export function warnOriginNoneWithSession(request: Request): void {
	const origin = request.headers.get('origin') ?? 'ninguno'
	warnOnce(`origin-none-session:${origin}`, `[meeko] Mutación rechazada (403 INVALID_ORIGIN) en una ruta con origin: "none": la petición trae la cookie de sesión de Meeko y, con sesión, su Origin (${origin}) debe estar permitido. Un cliente que no sea la propia web (extensión, otra app del navegador) debe llamar con credentials: "omit".`)
}

/**
 * Runs the guards of a route and returns its context with `auth.subject`: what `authorize`
 * returned in `{ subject }`, or `undefined`. It is the same context object, so `getRequestContext()`
 * in the handler sees it too; every dispatch has its own context.
 */
export async function guard<S, Subject = unknown>(definition: Guarded<S>, context: RequestContext<S>, sessions: SessionManager, mutating?: boolean, formCsrf?: string, rateLimited = false): Promise<AuthorizedContext<S, Subject>> {
	const request = context.request
	const session = sessionOf(context)
	// Since 1.8 every mutation, with or without a session, needs an allowed Origin (the
	// session's rule): a missing, `null` or foreign one is 403. SSR clients send the request's
	// own origin, so local dispatch passes. `origin: "required"` is the same as the default.
	// Since 1.10 a browser's `Sec-Fetch-Site: cross-site` or `same-site` is refused first, unless
	// its Origin is one of `allowedOrigins`: the check no longer depends on a Meeko session.
	const mutation = mutating ?? isMutation(request)
	if (definition.origin !== 'none' && mutation) {
		if (!isSessionOriginAllowed(request, sessions)) throw new ApiError('INVALID_ORIGIN', 403)
		session[settleSessionOrigin]?.('verified')
	}
	// An explicit, documented opt-out for webhooks and public APIs: no anonymous Origin check, and
	// session.create() skips its login CSRF check. A request with a session still needs Origin and CSRF.
	if (definition.origin === 'none') session[settleSessionOrigin]?.('exempt')
	try {
		sessions.assertMutationAllowed(withCsrfHeader(request, formCsrf), session, mutating)
	} catch (error) {
		if (definition.origin === 'none' && mutation && error instanceof SessionSecurityError && error.code === 'INVALID_ORIGIN') warnOriginNoneWithSession(request)
		throw error
	}
	// Before auth and authorize: a flood of anonymous requests is limited too. A native form counted
	// it already, before reading its body.
	const limit = rateLimited ? undefined : routeRateLimit(definition, context, mutation)
	if (limit) await enforceRouteRateLimit(limit, context, sessions)
	if (requiresUser(definition.auth) || definition.auth === 'optional' || definition.authorize) guardedRequests.add(responseStateOf(context) ?? context)
	if (requiresUser(definition.auth) && !(await isAuthenticated(context, session, sessions))) throw new ApiError('UNAUTHENTICATED', 401)
	await enforcePermissions(definition.auth, context, sessions)
	if (definition.authorize) authorizedRequests.add(responseStateOf(context) ?? context)
	const verdict = definition.authorize ? await definition.authorize(context) : true
	if (!verdict) throw new ApiError('FORBIDDEN', 403)
	const subject = typeof verdict === 'object' ? verdict.subject : undefined
	Object.defineProperty(context, 'auth', { value: Object.freeze({ subject }), enumerable: true, configurable: true, writable: false })
	return context as AuthorizedContext<S, Subject>
}

/**
 * Convierte un error en la respuesta JSON pública `{ code, status, requestId }` con la cabecera
 * `x-request-id`. Un `ApiError` conserva su código y estado; cualquier otro error es
 * `INTERNAL_ERROR`/`500`, sin su mensaje. Desde `1.2`, la entrada que no supera su schema
 * (`INVALID_PARAMS`, `INVALID_QUERY`, `INVALID_BODY`, `INVALID_INPUT`) añade
 * `issues: [{ path, message }]`, con como mucho 20 mensajes del schema, y `429 RATE_LIMITED`
 * lleva `Retry-After` con los segundos que faltan. Desde `1.10`, un `ApiError` `4xx` con `details`
 * los añade en `details`.
 *
 * @param error Error capturado.
 * @param requestId ID de la petición.
 * @returns La respuesta de error.
 * @example
 * ```ts
 * import { ApiError, errorResponse } from "@meekojs/meeko/server";
 *
 * const response = errorResponse(new ApiError("NOT_FOUND", 404), crypto.randomUUID());
 * // 404 {"code":"NOT_FOUND","status":404,"requestId":"..."}
 * ```
 */
export function errorResponse(error: unknown, requestId: string): Response {
	const known = normalizeServerError(error)
	const issues = sentIssues(known)
	const details = sentDetails(known)
	const headers: Record<string, string> = { 'content-type': 'application/json; charset=utf-8', 'x-request-id': requestId }
	if (known instanceof RateLimitedError) headers['retry-after'] = String(known.retryAfter)
	return new Response(serializeJson({ code: known.code, status: known.status, requestId, ...(issues ? { issues } : {}), ...(details ? { details } : {}) }), { status: known.status, headers })
}

export function finish(response: Response, context: RequestContext): Response {
	// Fetch-created responses such as Response.redirect have immutable headers.
	// Wrap the response to preserve its status, body, and headers before adding
	// request metadata and session changes.
	const finished = new Response(response.body, response)
	addRequestHeaders(finished.headers, finished.status, context)
	return finished
}

/** The JSON answer of a route with what {@link finish} adds, built once instead of wrapped. */
export function finishedJson(json: string, status: number, context: RequestContext): Response {
	const headers = new Headers({ 'content-type': 'application/json; charset=utf-8' })
	addRequestHeaders(headers, status, context)
	return new Response(json, { status, headers })
}

/** The request ID, the cookies and headers the request wrote, its invalidations and its session changes. */
function addRequestHeaders(headers: Headers, status: number, context: RequestContext): void {
	const session = sessionOf(context)
	// The cookies and headers the request wrote join those of the response, which keeps its own.
	applyResponseState(headers, status, context)
	headers.set('x-request-id', context.requestId)
	setInvalidationHeader(headers, status >= 200 && status < 300, context)
	if (session.cookieHeader) headers.append('set-cookie', session.cookieHeader)
	if (session.current) headers.set('x-meeko-csrf-token', session.current.csrfToken)
	else if (session.cookieHeader) headers.set('x-meeko-csrf-token', '')
}
