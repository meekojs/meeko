// The resource-server half of MCP authorization: it asks for an access token, checks it and says
// where to get one (RFC 9728). Issuing tokens belongs to an authorization server, the application's
// own or a provider's, behind `verifyToken`.
// https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization

import type { ServerMiddleware } from '../middleware/index'
import type { RequestContext } from '../runtime/request-context'

import { ApiError } from '../errors'

const metadataPath = '/.well-known/oauth-protected-resource'
/** RFC 6749 scope token: it also keeps a scope inside the quotes of `WWW-Authenticate`. */
const scopeToken = /^[\x21\x23-\x5b\x5d-\x7e]+$/
/** RFC 6750 b64token. */
const bearerToken = /^Bearer +([\w.~+/-]+=*) *$/i
const maxTokenLength = 8192

/**
 * Lo que {@link McpOAuthOptions.verifyToken} sabe de un token de acceso válido.
 *
 * @typeParam Subject Quién llama.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpAccessToken } from "@meekojs/meeko/server";
 *
 * const token: McpAccessToken<{ userId: string }> = {
 *   subject: { userId: "u1" },
 *   audience: "https://example.com/api/mcp",
 *   expiresAt: Date.now() + 3_600_000,
 *   scopes: ["orders:read"],
 * };
 * ```
 */
export interface McpAccessToken<Subject = unknown> {
	/** Quién llama; llega a las herramientas como `subject`. */
	readonly subject: Subject
	/** Audiencia del token (`aud`): debe incluir `resource`. */
	readonly audience: string | readonly string[]
	/** Caducidad, en milisegundos desde la época. */
	readonly expiresAt: number
	/** Scopes concedidos. */
	readonly scopes: readonly string[]
}

/**
 * Opciones de {@link mcpOAuth}.
 *
 * @typeParam Subject Quién llama.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpOAuthOptions } from "@meekojs/meeko/server";
 *
 * const options: McpOAuthOptions<{ userId: string }> = {
 *   resource: "https://example.com/api/mcp",
 *   authorizationServers: ["https://example.com"],
 *   scopes: ["mcp"],
 *   verifyToken: (token) => tokens.verify(token),
 * };
 * ```
 */
export interface McpOAuthOptions<Subject = unknown> {
	/** URL pública del servidor MCP, la que escribe el usuario en su cliente. Es la audiencia que deben tener los tokens. */
	readonly resource: string
	/** Emisores (`issuer`) de los servidores de autorización que dan tokens para `resource`. */
	readonly authorizationServers: readonly string[]
	/** Scopes que exige toda petición; el cliente los pide al usuario. */
	readonly scopes?: readonly string[]
	/**
	 * Comprueba la firma o el registro del token y, si el usuario sigue teniendo acceso, devuelve lo que
	 * dice; `null` si no vale. Meeko comprueba después la audiencia, la caducidad y los scopes. Un fallo
	 * (la base de datos no responde) debe rechazar la promesa, no devolver `null`.
	 */
	readonly verifyToken: (token: string, context: RequestContext) => McpAccessToken<Subject> | null | Promise<McpAccessToken<Subject> | null>
}

/**
 * Las dos piezas que devuelve {@link mcpOAuth}.
 *
 * @typeParam Subject Quién llama.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { McpOAuth } from "@meekojs/meeko/server";
 *
 * const check = (oauth: McpOAuth, context: RequestContext) => oauth.authorize(context);
 * ```
 */
export interface McpOAuth<Subject = unknown> {
	/** `authorize` de `defineMcpServer`: exige un token válido. */
	readonly authorize: (context: RequestContext) => Promise<{ readonly subject: Subject }>
	/** Middleware de servidor que publica los metadatos RFC 9728 de `resource`. */
	readonly metadata: ServerMiddleware
}

function absoluteUrl(value: string, label: string): URL {
	let url: URL | undefined
	try {
		url = new URL(value)
	} catch {
		// Reported below.
	}
	const local = url?.hostname === 'localhost' || url?.hostname === '127.0.0.1' || url?.hostname === '[::1]'
	if (!url || !(url.protocol === 'https:' || (local && url.protocol === 'http:')) || url.hash || url.username || url.password) throw new TypeError(`mcpOAuth: ${label} must be an https URL without fragment or credentials`)
	return url
}

/** @internal A metadata document. Public by definition, and a client in a browser reads it from its own origin. */
export function metadataResponse(request: Request, document: string): Response {
	if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
	return new Response(request.method === 'HEAD' ? null : document, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600', 'access-control-allow-origin': '*' } })
}

/**
 * Protege un servidor MCP con tokens de acceso OAuth 2.1, como pide su especificación: responde `401`
 * o `403` con un `WWW-Authenticate` que dice dónde conseguir el token, comprueba que se emitió para
 * este servidor y publica los metadatos del recurso protegido (RFC 9728). No emite tokens: el
 * registro de clientes, el consentimiento y el canje son del servidor de autorización que declares,
 * tuyo o de un proveedor, y `verifyToken` es el punto de unión. Si la aplicación no tiene ninguno,
 * {@link mcpOAuthServer} hace los dos papeles.
 *
 * @param options Recurso, servidores de autorización, scopes y verificación del token.
 * @returns `authorize`, para `defineMcpServer`, y `metadata`, para `server/middleware`.
 * @throws {TypeError} Si una URL o un scope no son válidos.
 * @since 2.0.0
 * @example
 * ```ts
 * // server/utils/mcp-oauth.ts
 * import { mcpOAuth } from "@meekojs/meeko/server";
 *
 * export const oauth = mcpOAuth({
 *   resource: "https://example.com/api/mcp",
 *   authorizationServers: ["https://example.com"],
 *   scopes: ["mcp"],
 *   verifyToken: (token) => accessTokens.verify(token),
 * });
 *
 * // server/api/mcp.post.ts: defineMcpServer({ authorize: oauth.authorize, … })
 * // server/middleware/mcp-metadata.ts: export default oauth.metadata
 * ```
 * @see https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
 */
export function mcpOAuth<Subject>(options: McpOAuthOptions<Subject>): McpOAuth<Subject> {
	const { authorizationServers, resource, scopes = [], verifyToken } = options
	if (typeof verifyToken !== 'function') throw new TypeError('mcpOAuth requires verifyToken')
	const url = absoluteUrl(resource, 'resource')
	if (!authorizationServers.length) throw new TypeError('mcpOAuth requires at least one authorization server')
	for (const issuer of authorizationServers) absoluteUrl(issuer, 'authorizationServers')
	for (const scope of scopes) if (!scopeToken.test(scope)) throw new TypeError(`mcpOAuth: invalid scope ${JSON.stringify(scope)}`)
	// RFC 9728: the well-known path goes before the path of the resource.
	const pathname = `${metadataPath}${url.pathname === '/' ? '' : url.pathname}`
	const document = JSON.stringify({ resource, authorization_servers: authorizationServers, bearer_methods_supported: ['header'], ...(scopes.length ? { scopes_supported: scopes } : {}) })
	const challenge = (error?: string): string => ['Bearer ' + (error ? `error="${error}", ` : '') + `resource_metadata="${url.origin}${pathname}${url.search}"`, ...(scopes.length ? [`scope="${scopes.join(' ')}"`] : [])].join(', ')
	const refuse = (context: RequestContext, status: 401 | 403, error?: string): never => {
		context.responseHeaders.set('www-authenticate', challenge(error))
		throw new ApiError(status === 401 ? 'UNAUTHENTICATED' : 'FORBIDDEN', status)
	}
	return {
		async authorize(context) {
			const header = context.request.headers.get('authorization')
			if (header === null) return refuse(context, 401)
			const token = header.length <= maxTokenLength ? bearerToken.exec(header)?.[1] : undefined
			const verified = token === undefined ? null : await verifyToken(token, context)
			const audience = verified && (typeof verified.audience === 'string' ? [verified.audience] : verified.audience)
			// `!(… > now)` also refuses a token without a valid expiry.
			if (!verified || !audience?.includes(resource) || !(verified.expiresAt > Date.now())) return refuse(context, 401, 'invalid_token')
			if (!scopes.every((scope) => verified.scopes.includes(scope))) return refuse(context, 403, 'insufficient_scope')
			return { subject: verified.subject }
		},
		metadata: (request, next) => (new URL(request.url).pathname === pathname ? metadataResponse(request, document) : next()),
	}
}
