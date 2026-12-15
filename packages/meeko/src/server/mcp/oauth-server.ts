// The authorization server that an MCP client needs when the application has no provider of its own:
// registration (RFC 7591), authorization code with PKCE over the application's session, rotation of
// refresh tokens and revocation (RFC 7009), published with RFC 8414 and protected by `mcpOAuth`.
// https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
// https://datatracker.ietf.org/doc/html/draft-ietf-oauth-v2-1

import type { ServerErrorObserver } from '../errors'
import type { RateLimitOptions } from '../runtime/rate-limit'
import type { RequestContext } from '../runtime/request-context'
import type { SessionManager } from '../runtime/sessions'
import type { McpConsentRenderer } from './oauth-consent'
import type { McpOAuthClient, McpOAuthGrant, McpOAuthStore } from './oauth-store'

import { randomBytes, sha256Base64Url } from '../../auth/primitives/secure-bytes'
import { timingSafeEqual } from '../../shared/timing-safe-equal'
import { enforceRouteRateLimit, finish, guard, RateLimitedError } from '../contract-runtime'
import { ApiError, normalizeServerError, reportServerError } from '../errors'
import { requestAuth } from '../runtime/auth'
import { encodeBase64Url } from '../runtime/base64url'
import { boundedJson, boundedText } from '../runtime/body'
import { parseDuration } from '../runtime/env'
import { sessionOf } from '../runtime/request-context'
import { isDisabledSession } from '../runtime/sessions'
import { mcpOAuth, metadataResponse } from './oauth'
import { defaultConsent, problemPage } from './oauth-consent'

const metadataPath = '/.well-known/oauth-authorization-server'
const basePath = '/_meeko/oauth'
const paths = { authorize: `${basePath}/authorize`, token: `${basePath}/token`, register: `${basePath}/register`, revoke: `${basePath}/revoke` } as const

/** Claude and ChatGPT, and the programs of the user's own computer. */
const defaultRedirectHosts = ['claude.ai', 'claude.com', 'chatgpt.com', 'localhost', '127.0.0.1', '[::1]'] as const
const loopbackHosts: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]'])

const codeTtlMs = 60_000
const defaultAccessTtl = '1h'
const defaultRefreshTtl = '30d'
/** The connectors of every user of a hosted client arrive from a few addresses, so these are not tight. */
const defaultRateLimits = { authorize: { limit: 60, window: '1m' }, token: { limit: 120, window: '1m' }, register: { limit: 30, window: '1h' }, revoke: { limit: 60, window: '1m' } } as const

const maxBodyBytes = 16 * 1024
const maxIdleClients = 1000
const maxRedirectUris = 10
const maxRedirectUriLength = 2048
const maxClientNameLength = 100
const maxStateLength = 2048

/** The kind is part of the token and of its digest, so one kind never passes for another. */
const tokenPrefixes = { code: 'mcpc', access: 'mcpa', refresh: 'mcpr' } as const
type TokenKind = keyof typeof tokenPrefixes
const tokenPattern = /^(mcp[acr])_([\w-]{22})\.[\w-]{43}$/
const s256Challenge = /^[\w-]{43}$/
const codeVerifier = /^[\w.~-]{43,128}$/
/** The characters RFC 6749 allows in a `client_id`. A NUL, for one, is an error in PostgreSQL. */
const clientIdPattern = /^[\x20-\x7e]{1,255}$/
/** `URL` drops or encodes these, so the registered text would not be the address that was checked. */
const notInUrl = /[\p{Cc}\s]/u
/** Control, format (bidirectional marks included), private and unassigned characters, which disguise a name. */
const disguises = /\p{C}/gu

const noStore = { 'cache-control': 'no-store', pragma: 'no-cache' } as const
/** The endpoints for programs take no cookie, only what the body carries, so any origin may call them from a browser. */
const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'retry-after' } as const
const preflight = { ...cors, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } as const
/** For the person's pages: the form may only go to this site and, after it, to the client's redirect. */
const pagePolicy = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'"

/** @internal What the endpoints need from the application. */
export interface McpOAuthHost {
	readonly sessions: SessionManager<unknown>
	readonly createContext: (request: Request) => Promise<RequestContext>
	readonly onError: ServerErrorObserver
}

/** @internal Under this symbol, what `mcpOAuthServer` returns also answers its endpoints, for `createServerApp`. */
export const mcpOAuthEndpoints: unique symbol = Symbol('meeko.mcpOAuthEndpoints')

/** @internal Answers a request to an endpoint, or passes it on. */
export type McpOAuthEndpoints = (request: Request, host: McpOAuthHost, next: (request: Request) => Promise<Response>) => Promise<Response>

/** @internal The endpoints of `mcpOAuth` of `server/runtime.ts`. */
export function resolveMcpOAuth(value: unknown): McpOAuthEndpoints | undefined {
	if (value === undefined) return undefined
	const endpoints = (value as { readonly [mcpOAuthEndpoints]?: McpOAuthEndpoints } | null)?.[mcpOAuthEndpoints]
	if (!endpoints) throw new TypeError('server/runtime.ts: mcpOAuth must be what mcpOAuthServer({ … }) returns')
	return endpoints
}

/**
 * Límite de peticiones de un endpoint de {@link mcpOAuthServer}, por dirección IP.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpOAuthRateLimit } from "@meekojs/meeko/server";
 *
 * const register: McpOAuthRateLimit = { limit: 100, window: "1h" };
 * ```
 */
export type McpOAuthRateLimit = Pick<RateLimitOptions, 'limit' | 'window'>

/**
 * Opciones de {@link mcpOAuthServer}.
 *
 * @typeParam User Usuario de la aplicación; llega a las herramientas como `subject`.
 * @since 2.0.0
 * @example
 * ```ts
 * import { MemoryMcpOAuthStore } from "@meekojs/meeko/server";
 * import type { McpOAuthServerOptions } from "@meekojs/meeko/server";
 *
 * const options: McpOAuthServerOptions<{ id: string; role: string }> = {
 *   resource: "https://example.com/api/mcp",
 *   store: new MemoryMcpOAuthStore(),
 *   findUser: (id) => users.find(id),
 *   canUseMcp: (user) => user.role === "admin",
 * };
 * ```
 */
export interface McpOAuthServerOptions<User> {
	/** URL pública del servidor MCP, en el mismo origen que la aplicación. Los tokens sólo valen para ella. */
	readonly resource: string
	/** Dónde se guardan los clientes y los accesos: `createSqlDrivers(...).mcpOAuth` o {@link MemoryMcpOAuthStore}. */
	readonly store: McpOAuthStore
	/**
	 * Lee el usuario por su ID; `null` si ya no existe. Se llama en cada petición del cliente, que no
	 * trae la sesión del usuario: devuelve el estado actual, no una copia guardada.
	 */
	readonly findUser: (id: string, context: RequestContext) => User | null | undefined | Promise<User | null | undefined>
	/**
	 * Si el usuario puede usar el servidor MCP. Se comprueba al dar el consentimiento, al emitir o renovar
	 * un token y en cada petición, así que retirar el permiso corta el acceso al momento.
	 */
	readonly canUseMcp: (user: User, context: RequestContext) => boolean | Promise<boolean>
	/**
	 * ID del usuario que ha iniciado sesión. Por defecto, el `subject` de la sesión de Meeko, el que
	 * recibió `session.create(data, { subject })`. Decláralo si la aplicación usa otra sesión.
	 */
	readonly userId?: (context: RequestContext) => string | null | undefined | Promise<string | null | undefined>
	/** Scopes que exige el servidor MCP y la descripción que lee el usuario al concederlos. Por defecto, ninguno. */
	readonly scopes?: Readonly<Record<string, string>>
	/**
	 * Hosts a los que puede volver una autorización, sin subdominios implícitos. `localhost`, `127.0.0.1` y
	 * `[::1]` admiten `http` y cualquier puerto, también uno distinto del registrado (RFC 8252); los demás exigen `https`. Por defecto, los de Claude y
	 * ChatGPT (`claude.ai`, `claude.com` y `chatgpt.com`) y esos tres.
	 */
	readonly redirectHosts?: readonly string[]
	/** Dibuja la página de consentimiento. Por defecto, una mínima y accesible en español. */
	readonly renderConsent?: McpConsentRenderer<User>
	/** Duración del token de acceso, en milisegundos o como `"1h"`, el valor por defecto. */
	readonly accessTtl?: number | string
	/** Tiempo sin uso tras el que hay que volver a conectar, en milisegundos o como `"30d"`, el valor por defecto. */
	readonly refreshTtl?: number | string
	/**
	 * Límites por dirección IP. Por defecto, por minuto, 60 autorizaciones, 120 canjes y 60 revocaciones,
	 * y 30 registros por hora.
	 */
	readonly rateLimits?: Readonly<Partial<Record<'authorize' | 'token' | 'register' | 'revoke', McpOAuthRateLimit>>>
}

/**
 * Lo que devuelve {@link mcpOAuthServer}: va en `mcpOAuth` de `server/runtime.ts`, que atiende sus
 * endpoints, y su `authorize`, en `defineMcpServer`.
 *
 * @typeParam User Usuario de la aplicación.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpOAuthServer } from "@meekojs/meeko/server";
 *
 * const check = (oauth: McpOAuthServer<{ id: string }>, context: RequestContext) => oauth.authorize(context);
 * ```
 */
export interface McpOAuthServer<User = unknown> {
	/** `authorize` de `defineMcpServer`: exige un token vigente de un usuario que aún puede usar el servidor. */
	readonly authorize: (context: RequestContext) => Promise<{ readonly subject: User }>
	/**
	 * Los accesos vigentes del usuario `userId`, los más recientes primero, para enseñarlos en su pantalla
	 * de cuenta. No lleva ningún secreto.
	 *
	 * @throws {TypeError} Si el almacén no implementa `findGrantsByUser`.
	 * @since 2.1.0
	 */
	readonly listGrants: (userId: string) => Promise<readonly McpOAuthGrantSummary[]>
	/**
	 * Desconecta el acceso `id` del usuario `userId`: sus tokens dejan de valer al momento. Devuelve
	 * `false`, sin borrar nada, si no existe o es de otro usuario.
	 *
	 * @throws {TypeError} Si el almacén no implementa `findGrantsByUser`.
	 * @since 2.1.0
	 */
	readonly revokeGrant: (userId: string, id: string) => Promise<boolean>
}

/**
 * Un acceso de un usuario a su servidor MCP, tal como lo devuelve `listGrants`.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * import type { McpOAuthGrantSummary } from "@meekojs/meeko/server";
 *
 * const label = (grant: McpOAuthGrantSummary) => grant.clientName ?? grant.clientId;
 * ```
 */
export interface McpOAuthGrantSummary {
	/** ID del acceso, el que recibe `revokeGrant`. */
	readonly id: string
	/** Cliente que lo recibió. */
	readonly clientId: string
	/** Nombre que declaró el cliente al registrarse, que nadie comprueba: enséñalo junto a `redirectHost`. */
	readonly clientName?: string | undefined
	/** Host al que vuelve la autorización, si el cliente sigue registrado. */
	readonly redirectHost?: string | undefined
	/** Scopes concedidos. */
	readonly scopes: readonly string[]
	/** Consentimiento, en milisegundos desde la época. */
	readonly createdAt: number
	/** Cuándo caduca si no se usa, en milisegundos desde la época. */
	readonly expiresAt: number
}

/** An error of RFC 6749, RFC 7591 or RFC 8707, with its code. */
class OAuthError extends Error {
	constructor(
		readonly code: string,
		message: string,
		readonly status: 400 | 401 | 413 | 415 = 400,
	) {
		super(message)
	}
}

/** An error the person must read instead of the client, because there is no safe place to send it. */
class PageError extends Error {
	constructor(
		readonly status: 400 | 403 | 405 | 413 | 415,
		readonly title: string,
		message: string,
	) {
		super(message)
	}
}

const invalidGrant = (): OAuthError => new OAuthError('invalid_grant', 'The code or token is invalid, expired or already used')
const invalidClient = (): OAuthError => new OAuthError('invalid_client', 'Unknown client: register again', 401)

/** Each parameter once, as RFC 6749 requires: a repeated one could be read differently by each check. */
function single(params: URLSearchParams, name: string): string | undefined {
	const values = params.getAll(name)
	if (values.length > 1) throw new OAuthError('invalid_request', `${name} is repeated`)
	return values[0] || undefined
}

async function readFields(request: Request): Promise<URLSearchParams> {
	if ((request.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase() !== 'application/x-www-form-urlencoded') throw new OAuthError('invalid_request', 'Use application/x-www-form-urlencoded', 415)
	const text = await boundedText(request, maxBodyBytes)
	if (text === undefined) throw new OAuthError('invalid_request', 'The body is too large', 413)
	return new URLSearchParams(text)
}

/** Whether both are `http` addresses of the same loopback host and path, which may differ only in the port. */
function sameLoopback(registered: string, requested: string): boolean {
	if (!URL.canParse(registered) || !URL.canParse(requested)) return false
	const [a, b] = [new URL(registered), new URL(requested)]
	if (a.protocol !== 'http:' || b.protocol !== 'http:' || !loopbackHosts.has(a.hostname) || a.hostname !== b.hostname) return false
	return registered.replace(a.host, a.hostname) === requested.replace(b.host, b.hostname) && a.pathname + a.search === b.pathname + b.search
}

function json(status: number, value: unknown, headers: Record<string, string> = noStore): Response {
	return new Response(value === undefined ? null : JSON.stringify(value), { status, headers: { ...(value === undefined ? {} : { 'content-type': 'application/json; charset=utf-8' }), 'x-content-type-options': 'nosniff', ...headers } })
}

async function issueToken(kind: TokenKind, grantId: string): Promise<{ readonly token: string; readonly digest: string }> {
	const token = `${tokenPrefixes[kind]}_${grantId}.${encodeBase64Url(randomBytes(32))}`
	return { token, digest: await sha256Base64Url(token) }
}

/** The grant a token of `kind` names; its secret is still to be compared. */
function grantIdOf(kind: TokenKind, token: string | undefined): string | undefined {
	const match = token === undefined ? null : tokenPattern.exec(token)
	return match?.[1] === tokenPrefixes[kind] ? match[2] : undefined
}

/** The security headers of a page with a form: no framing, no cache, and no destination but `target`. */
function page(html: string | Response, status: number, target?: string): Response {
	const response = typeof html === 'string' ? new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8' } }) : new Response(html.body, html)
	const { headers } = response
	if (!headers.has('content-security-policy')) headers.set('content-security-policy', pagePolicy)
	// A second policy: the browser applies both, so the application's own cannot loosen this one. Chrome
	// also applies form-action to the redirect that answers the form.
	headers.append('content-security-policy', `frame-ancestors 'none'; base-uri 'none'; form-action 'self'${target === undefined ? '' : ` ${target}`}`)
	headers.set('x-frame-options', 'DENY')
	headers.set('x-content-type-options', 'nosniff')
	// Not `no-referrer`, which makes the form send `Origin: null`.
	headers.set('referrer-policy', 'same-origin')
	headers.set('cache-control', 'no-store')
	return response
}

/**
 * Servidor de autorización OAuth 2.1 para un servidor MCP, para que Claude, ChatGPT y otros clientes se
 * conecten con las cuentas de tu aplicación, sin un proveedor aparte ni dependencias. Publica los
 * metadatos (RFC 9728 y RFC 8414), registra clientes (RFC 7591), pide el consentimiento sobre la sesión
 * de `useAuth`, emite tokens con PKCE S256, los renueva y los revoca (RFC 7009).
 *
 * El código dura un minuto y se usa una vez. Cada renovación cambia los dos tokens; si alguien vuelve a
 * usar un código o un token de renovación, se revoca el acceso entero, porque uno de los dos lo ha
 * copiado. El almacén sólo guarda resúmenes SHA-256. Quien no ha iniciado sesión pasa antes por
 * `auth.loginPath`, con la vuelta en `next`.
 *
 * @param options Recurso, almacén y usuarios.
 * @returns El servidor, para `mcpOAuth` de `server/runtime.ts` y para `defineMcpServer`.
 * @throws {TypeError} Si una opción no es válida.
 * @throws {RangeError} Si una duración no es válida.
 * @since 2.0.0
 * @example
 * ```ts
 * // server/utils/mcp-oauth.ts
 * import { createSqlDrivers, mcpOAuthServer } from "@meekojs/meeko/server";
 *
 * export const oauth = mcpOAuthServer({
 *   resource: "https://example.com/api/mcp",
 *   store: createSqlDrivers(pool).mcpOAuth,
 *   scopes: { mcp: "Consultar tus pedidos" },
 *   findUser: (id) => users.find(id),
 *   canUseMcp: (user) => user.active && user.role === "admin",
 * });
 *
 * // server/runtime.ts: defineServerRuntime(() => ({ mcpOAuth: oauth, … }))
 * // server/api/mcp.post.ts: defineMcpServer({ authorize: oauth.authorize, … })
 * ```
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
 */
export function mcpOAuthServer<User>(options: McpOAuthServerOptions<User>): McpOAuthServer<User> {
	const { canUseMcp, findUser, resource, scopes = {}, store } = options
	if (typeof findUser !== 'function' || typeof canUseMcp !== 'function') throw new TypeError('mcpOAuthServer requires findUser and canUseMcp')
	if (typeof store?.replaceGrant !== 'function') throw new TypeError('mcpOAuthServer requires a store: createSqlDrivers(...).mcpOAuth or new MemoryMcpOAuthStore()')
	const accessTtl = parseDuration(options.accessTtl ?? defaultAccessTtl, 'mcpOAuthServer: accessTtl')
	const refreshTtl = parseDuration(options.refreshTtl ?? defaultRefreshTtl, 'mcpOAuthServer: refreshTtl')
	if (refreshTtl < accessTtl) throw new TypeError('mcpOAuthServer: refreshTtl must not be shorter than accessTtl')
	const limits = { ...defaultRateLimits, ...options.rateLimits }
	const scopeNames = Object.keys(scopes)
	const redirectHosts = new Set<string>(options.redirectHosts ?? defaultRedirectHosts)

	/** The user of a grant, if it still exists and may still use the server. */
	const allowedUser = async (id: string, context: RequestContext): Promise<User | undefined> => {
		const user = await findUser(id, context)
		return user !== null && user !== undefined && (await canUseMcp(user, context)) === true ? user : undefined
	}

	const issuer = URL.canParse(resource) ? new URL(resource).origin : resource
	const protectedResource = mcpOAuth<User>({
		resource,
		authorizationServers: [issuer],
		scopes: scopeNames,
		verifyToken: async (token, context) => {
			const id = grantIdOf('access', token)
			const grant = id === undefined ? undefined : await store.findGrant(id)
			if (!grant?.accessDigest || !timingSafeEqual(grant.accessDigest, await sha256Base64Url(token))) return null
			// Checked before the user is read: an expired token costs no query.
			if (!(grant.accessExpiresAt! > Date.now())) return null
			const user = await allowedUser(grant.userId, context)
			return user === undefined ? null : { subject: user, audience: grant.resource, expiresAt: grant.accessExpiresAt!, scopes: grant.scopes }
		},
	})
	const resourceHref = new URL(resource).href

	const metadata = {
		issuer,
		authorization_endpoint: issuer + paths.authorize,
		token_endpoint: issuer + paths.token,
		registration_endpoint: issuer + paths.register,
		revocation_endpoint: issuer + paths.revoke,
		response_types_supported: ['code'],
		response_modes_supported: ['query'],
		grant_types_supported: ['authorization_code', 'refresh_token'],
		token_endpoint_auth_methods_supported: ['none'],
		revocation_endpoint_auth_methods_supported: ['none'],
		code_challenge_methods_supported: ['S256'],
		authorization_response_iss_parameter_supported: true,
		...(scopeNames.length ? { scopes_supported: scopeNames } : {}),
	}

	/** Whether a client may register `value`: https on a listed host, or http on the user's own computer. */
	const allowedRedirect = (value: unknown): value is string => {
		if (typeof value !== 'string' || value.length > maxRedirectUriLength || notInUrl.test(value) || !URL.canParse(value)) return false
		const url = new URL(value)
		if (url.username || url.password || value.includes('#')) return false
		const loopback = loopbackHosts.has(url.hostname)
		return (url.protocol === 'https:' || (loopback && url.protocol === 'http:')) && redirectHosts.has(loopback ? url.hostname : url.host)
	}

	const checkResource = (params: URLSearchParams): void => {
		const requested = single(params, 'resource')
		// A client of a revision before RFC 8707 sends none; its tokens are bound to this resource all the same.
		if (requested !== undefined && (!URL.canParse(requested) || new URL(requested).href !== resourceHref)) throw new OAuthError('invalid_target', 'These tokens are only for the MCP server of this site')
	}

	/** The scopes to grant: the requested ones this server has, or all of them if it asks for none. */
	const grantedScopes = (requested: string | undefined): string[] => {
		if (requested === undefined) return scopeNames
		const names = new Set(requested.split(' '))
		const granted = scopeNames.filter((name) => names.has(name))
		if (scopeNames.length && !granted.length) throw new OAuthError('invalid_scope', 'None of the scopes exists')
		return granted
	}

	const findClient = async (id: string | undefined): Promise<McpOAuthClient | undefined> => (id !== undefined && clientIdPattern.test(id) ? store.findClient(id) : undefined)

	/** The client and the address of an authorization request. Until both are known, nothing is sent to the client. */
	const destination = async (params: URLSearchParams): Promise<{ readonly client: McpOAuthClient; readonly redirectUri: string }> => {
		const client = await findClient(single(params, 'client_id'))
		if (!client) throw new PageError(400, 'No conocemos esta aplicación', 'Quita la conexión en la aplicación y vuelve a añadirla.')
		const redirectUri = single(params, 'redirect_uri')
		// Compared as text, never as a URL or a prefix. The host is checked again: the list may have changed.
		// Except the port of a loopback address, which a desktop client picks anew each time (RFC 8252, 7.3).
		if (redirectUri === undefined || !client.redirectUris.some((registered) => registered === redirectUri || sameLoopback(registered, redirectUri)) || !allowedRedirect(redirectUri)) throw new PageError(400, 'La dirección de vuelta no es válida', 'La aplicación pide volver a una dirección que no ha registrado. No se ha concedido ningún acceso.')
		return { client, redirectUri }
	}

	const backToClient = (redirectUri: string, values: Readonly<Record<string, string | undefined>>): Response => {
		const url = new URL(redirectUri)
		// RFC 9207: the client checks who answers.
		for (const [name, value] of Object.entries({ ...values, iss: issuer })) if (value !== undefined) url.searchParams.set(name, value)
		return new Response(null, { status: 303, headers: { location: url.href, 'referrer-policy': 'no-referrer', ...noStore } })
	}

	const authorization = async (params: URLSearchParams, context: RequestContext, csrfToken: string | undefined, decision: string | undefined): Promise<Response> => {
		const { client, redirectUri } = await destination(params)
		let state: string | undefined
		let request: { readonly codeChallenge: string; readonly scopes: string[] }
		try {
			state = single(params, 'state')
			if (state !== undefined && state.length > maxStateLength) {
				state = undefined
				throw new OAuthError('invalid_request', 'state is too long')
			}
			if (single(params, 'response_type') !== 'code') throw new OAuthError('unsupported_response_type', 'Use response_type=code')
			const codeChallenge = single(params, 'code_challenge')
			if (single(params, 'code_challenge_method') !== 'S256' || codeChallenge === undefined || !s256Challenge.test(codeChallenge)) throw new OAuthError('invalid_request', 'PKCE with S256 is required')
			checkResource(params)
			request = { codeChallenge, scopes: grantedScopes(single(params, 'scope')) }
		} catch (error) {
			if (error instanceof OAuthError) return backToClient(redirectUri, { error: error.code, error_description: error.message, state })
			throw error
		}

		const auth = requestAuth(context)
		if (!(await auth.load()).loggedIn) {
			const login = new URL(auth.loginPath(), issuer)
			login.searchParams.set('next', `${paths.authorize}?${params}`)
			return new Response(null, { status: 303, headers: { location: `${login.pathname}${login.search}${login.hash}`, ...noStore } })
		}
		const userId = options.userId ? await options.userId(context) : isDisabledSession(sessionOf(context)) ? undefined : sessionOf(context).current?.subject
		if (!userId) throw new ApiError('SESSION_SUBJECT_REQUIRED', 500, 'mcpOAuthServer needs the id of the user: create the session with session.create(data, { subject: user.id }) or declare userId')
		const user = await allowedUser(userId, context)
		if (user === undefined) throw new PageError(403, 'Tu cuenta no puede conectar esta aplicación', 'Pide acceso a quien administra este sitio. No se ha concedido ningún acceso.')

		if (decision === undefined) {
			const fields = Object.fromEntries(['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'].flatMap((name) => (params.get(name) ? [[name, params.get(name)!]] : [])))
			const { host, hostname, origin, protocol } = new URL(redirectUri)
			const consent = { clientName: client.name, redirectHost: host, scopes: request.scopes.map((name) => ({ name, description: scopes[name]! })), user, action: paths.authorize, fields: { ...fields, ...(csrfToken === undefined ? {} : { _csrf: csrfToken }) } }
			// CSP has no syntax for an IPv6 address, so `[::1]` allows its scheme.
			return page(options.renderConsent ? await options.renderConsent(consent, context) : defaultConsent(consent), 200, hostname.startsWith('[') ? protocol : origin)
		}
		if (decision !== 'allow') return backToClient(redirectUri, { error: 'access_denied', state })
		const id = encodeBase64Url(randomBytes(16))
		const code = await issueToken('code', id)
		const now = Date.now()
		await store.insertGrant({ id, clientId: client.id, userId, scopes: request.scopes, resource, digest: code.digest, expiresAt: now + codeTtlMs, redirectUri, codeChallenge: request.codeChallenge, createdAt: now })
		return backToClient(redirectUri, { code: code.token, state })
	}

	const authorizeEndpoint = async (context: RequestContext, host: McpOAuthHost): Promise<Response> => {
		const { request } = context
		const csrfToken = (): string | undefined => requestAuth(context).csrfToken()
		try {
			if (request.method === 'GET') {
				await enforceRouteRateLimit(limits.authorize, context, host.sessions)
				return await authorization(new URL(request.url).searchParams, context, csrfToken(), undefined)
			}
			if (request.method !== 'POST') throw new PageError(405, 'Petición no válida', 'Vuelve a la aplicación y empieza otra vez.')
			await enforceRouteRateLimit(limits.authorize, context, host.sessions)
			const fields = await readFields(request)
			// Another site cannot answer for the user: Origin and the CSRF token of the session.
			await guard({ origin: 'required' }, context, host.sessions, true, single(fields, '_csrf'))
			const decision = single(fields, 'decision') ?? 'deny'
			fields.delete('_csrf')
			fields.delete('decision')
			return await authorization(fields, context, undefined, decision)
		} catch (error) {
			if (error instanceof PageError) return page(problemPage(error.title, error.message), error.status)
			if (error instanceof OAuthError) return page(problemPage('Petición no válida', 'Vuelve a la aplicación y empieza otra vez.'), error.status)
			reportServerError(error, context.requestId, host.onError, request.signal)
			const known = normalizeServerError(error)
			const response = page(known.status === 403 ? problemPage('No se ha podido confirmar', 'La página ha caducado o la petición no viene de este sitio. Vuelve a la aplicación y empieza otra vez.') : known.status === 429 ? problemPage('Demasiados intentos', 'Espera un minuto y vuelve a intentarlo.') : problemPage('Algo ha fallado', `Vuelve a intentarlo en un momento. Referencia: ${context.requestId}`), known.status)
			if (known instanceof RateLimitedError) response.headers.set('retry-after', String(known.retryAfter))
			return response
		}
	}

	const tokenEndpoint = async (context: RequestContext): Promise<Response> => {
		const params = await readFields(context.request)
		const grantType = single(params, 'grant_type')
		if (grantType !== 'authorization_code' && grantType !== 'refresh_token') throw new OAuthError('unsupported_grant_type', 'Use authorization_code or refresh_token')
		const clientId = single(params, 'client_id')
		if (clientId === undefined || !(await findClient(clientId))) throw invalidClient()
		checkResource(params)
		const exchange = grantType === 'authorization_code'
		const token = single(params, exchange ? 'code' : 'refresh_token')
		const id = grantIdOf(exchange ? 'code' : 'refresh', token)
		const grant = id === undefined ? undefined : await store.findGrant(id)
		if (token === undefined || !grant || grant.clientId !== clientId || grant.resource !== resource) throw invalidGrant()
		// The grant is real and this is not its current credential: it was used before, so it was copied.
		if (!timingSafeEqual(grant.digest, await sha256Base64Url(token))) {
			await store.deleteGrant(grant.id)
			throw invalidGrant()
		}
		const now = Date.now()
		if (!(grant.expiresAt > now)) throw invalidGrant()
		if (exchange) {
			const redirectUri = single(params, 'redirect_uri')
			// OAuth 2.1 no longer sends it here; a client that does must send the one of the authorization.
			if (redirectUri !== undefined && redirectUri !== grant.redirectUri) throw invalidGrant()
			const verifier = single(params, 'code_verifier')
			if (verifier === undefined || !codeVerifier.test(verifier) || grant.codeChallenge === undefined || !timingSafeEqual(grant.codeChallenge, await sha256Base64Url(verifier))) throw invalidGrant()
		}
		if ((await allowedUser(grant.userId, context)) === undefined) throw invalidGrant()
		const [access, refresh] = await Promise.all([issueToken('access', grant.id), issueToken('refresh', grant.id)])
		const next: McpOAuthGrant = { id: grant.id, clientId, userId: grant.userId, scopes: grant.scopes, resource, digest: refresh.digest, expiresAt: now + refreshTtl, accessDigest: access.digest, accessExpiresAt: now + accessTtl, createdAt: grant.createdAt }
		if (!(await store.replaceGrant(next, grant.digest))) {
			// Someone exchanged the same credential in between.
			await store.deleteGrant(grant.id)
			throw invalidGrant()
		}
		return json(200, { access_token: access.token, token_type: 'Bearer', expires_in: Math.floor(accessTtl / 1000), refresh_token: refresh.token, ...(grant.scopes.length ? { scope: grant.scopes.join(' ') } : {}) })
	}

	const registerEndpoint = async (context: RequestContext): Promise<Response> => {
		const body = await boundedJson(context.request, maxBodyBytes)
		if (body === undefined) throw new OAuthError('invalid_client_metadata', 'The body is too large', 413)
		if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new OAuthError('invalid_client_metadata', 'The body must be a JSON object')
		const { client_name: clientName, grant_types: grantTypes, redirect_uris: redirectUris, response_types: responseTypes } = body as Record<string, unknown>
		if (!Array.isArray(redirectUris) || !redirectUris.length || redirectUris.length > maxRedirectUris || !redirectUris.every(allowedRedirect)) throw new OAuthError('invalid_redirect_uri', `redirect_uris must be 1 to ${maxRedirectUris} addresses on an allowed host: https, or http on this computer, without fragment`)
		if (clientName !== undefined && typeof clientName !== 'string') throw new OAuthError('invalid_client_metadata', 'client_name must be text')
		if (grantTypes !== undefined && !(Array.isArray(grantTypes) && grantTypes.includes('authorization_code'))) throw new OAuthError('invalid_client_metadata', 'grant_types must include authorization_code')
		if (responseTypes !== undefined && !(Array.isArray(responseTypes) && responseTypes.includes('code'))) throw new OAuthError('invalid_client_metadata', 'response_types must include code')
		const name = clientName?.slice(0, maxClientNameLength).replaceAll(disguises, '').trim() || undefined
		const client: McpOAuthClient = { id: encodeBase64Url(randomBytes(16)), name, redirectUris: [...new Set(redirectUris as string[])], createdAt: Date.now() }
		await store.insertClient(client, maxIdleClients)
		// RFC 7591: the answer says what was registered, whatever was asked. Every client is public.
		return json(201, { client_id: client.id, client_id_issued_at: Math.floor(client.createdAt / 1000), ...(name === undefined ? {} : { client_name: name }), redirect_uris: client.redirectUris, grant_types: metadata.grant_types_supported, response_types: metadata.response_types_supported, token_endpoint_auth_method: 'none' })
	}

	const revokeEndpoint = async (context: RequestContext): Promise<Response> => {
		const params = await readFields(context.request)
		const token = single(params, 'token')
		const clientId = single(params, 'client_id')
		if (token === undefined || clientId === undefined) throw new OAuthError('invalid_request', 'token and client_id are required')
		const id = grantIdOf('refresh', token) ?? grantIdOf('access', token)
		const grant = id === undefined ? undefined : await store.findGrant(id)
		const digest = await sha256Base64Url(token)
		// RFC 7009: a token that is not valid, or of another client, gets the same answer.
		if (grant && grant.clientId === clientId && (timingSafeEqual(grant.digest, digest) || (grant.accessDigest !== undefined && timingSafeEqual(grant.accessDigest, digest)))) await store.deleteGrant(grant.id)
		return json(200, undefined)
	}

	/** An endpoint for programs: `POST`, counted before its body is read, with the errors of RFC 6749. */
	const programAttempt = async (name: 'token' | 'register' | 'revoke', run: (context: RequestContext) => Promise<Response>, context: RequestContext, host: McpOAuthHost): Promise<Response> => {
		const { request } = context
		if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...preflight, vary: 'origin' } })
		if (request.method !== 'POST') return json(405, { error: 'invalid_request', error_description: 'Use POST' }, { allow: 'POST, OPTIONS', ...noStore })
		try {
			await enforceRouteRateLimit(limits[name], context, host.sessions)
			return await run(context)
		} catch (error) {
			if (error instanceof OAuthError) return json(error.status, { error: error.code, error_description: error.message })
			const known = normalizeServerError(error)
			if (known instanceof RateLimitedError) return json(429, { error: 'temporarily_unavailable', error_description: 'Too many requests' }, { 'retry-after': String(known.retryAfter), ...noStore })
			if (known.status < 500) return json(known.status, { error: name === 'register' ? 'invalid_client_metadata' : 'invalid_request', error_description: known.code })
			reportServerError(error, context.requestId, host.onError, request.signal)
			return json(500, { error: 'server_error', error_description: `Reference: ${context.requestId}` })
		}
	}

	const programEndpoint = async (...args: Parameters<typeof programAttempt>): Promise<Response> => {
		const response = await programAttempt(...args)
		// Every answer, errors and limits included: a browser hides the body of one without it.
		if (!response.headers.has('access-control-allow-origin')) for (const [name, value] of Object.entries(cors)) response.headers.set(name, value)
		return response
	}

	const endpoints: Readonly<Record<string, (context: RequestContext, host: McpOAuthHost) => Promise<Response>>> = {
		[paths.authorize]: authorizeEndpoint,
		[paths.token]: (context, host) => programEndpoint('token', tokenEndpoint, context, host),
		[paths.register]: (context, host) => programEndpoint('register', registerEndpoint, context, host),
		[paths.revoke]: (context, host) => programEndpoint('revoke', revokeEndpoint, context, host),
	}
	const published = JSON.stringify(metadata)

	const userGrants = (userId: string): Promise<readonly McpOAuthGrant[]> => {
		if (typeof store.findGrantsByUser !== 'function') throw new TypeError('The store of mcpOAuthServer needs findGrantsByUser to list and revoke the grants of a user')
		return store.findGrantsByUser(userId)
	}

	const server: McpOAuthServer<User> & { readonly [mcpOAuthEndpoints]: McpOAuthEndpoints } = {
		authorize: protectedResource.authorize,
		listGrants: async (userId) => {
			const now = Date.now()
			const live = (await userGrants(userId)).filter((grant) => grant.userId === userId && grant.resource === resource && grant.expiresAt > now)
			return Promise.all(
				live.map(async (grant) => {
					const client = await store.findClient(grant.clientId)
					const redirectHost = client?.redirectUris[0] !== undefined && URL.canParse(client.redirectUris[0]) ? new URL(client.redirectUris[0]).host : undefined
					return { id: grant.id, clientId: grant.clientId, clientName: client?.name, redirectHost, scopes: grant.scopes, createdAt: grant.createdAt, expiresAt: grant.expiresAt }
				}),
			)
		},
		revokeGrant: async (userId, id) => {
			// Looked up among the user's own, so an ID of someone else is the same as one that does not exist.
			const grant = (await userGrants(userId)).find((candidate) => candidate.id === id && candidate.userId === userId && candidate.resource === resource)
			if (!grant) return false
			await store.deleteGrant(grant.id)
			return true
		},
		[mcpOAuthEndpoints]: async (request, host, next) => {
			const { pathname } = new URL(request.url)
			const endpoint = Object.hasOwn(endpoints, pathname) ? endpoints[pathname] : undefined
			if (endpoint) {
				const context = await host.createContext(request)
				return finish(await endpoint(context, host), context)
			}
			if (pathname === metadataPath) return metadataResponse(request, published)
			return protectedResource.metadata(request, () => next(request))
		},
	}
	return server
}
