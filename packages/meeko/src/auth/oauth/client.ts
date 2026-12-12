import type { RequestCookies, ResponseHeaders } from '../../server/runtime/cookies'
import type { ProviderMetadata } from './discovery'
import type { Fetcher, HttpOptions } from './http'
import type { IdTokenClaims } from './id-token'
import type { JwsAlgorithm } from './jose'
import type { OAuthProvider, ProviderDefinition } from './providers'
import type { Transaction } from './transaction'
import type { OAuthProfile, OAuthProfileContext, OAuthProfileInput, OAuthTokens } from './types'

import { timingSafeEqual } from '../../shared/timing-safe-equal'
import { DiscoveryCache } from './discovery'
import { base64Ascii, formUrlEncode, randomToken, sha256Base64Url } from './encoding'
import { idTokenError, OAuthError, providerErrorCode, providerErrorText } from './errors'
import { isJsonObject, providerUrl, requestJson } from './http'
import { validateClaims } from './id-token'
import { isSupportedAlgorithm, parseJws } from './jose'
import { JwksCache } from './jwks'
import { definitionOf, reservedAuthorizationParams } from './providers'
import { decodeTransaction, encodeTransaction, isProviderId, isStateShape, prunePendingTransactions, safeNextPath, transactionCookieName, transactionTtlSeconds } from './transaction'

/**
 * Lo que el cliente OAuth necesita de la petición: un `RequestContext` de Meeko lo cumple, así que se
 * pasa el `context` de `defineApiRoute`, de `defineRpc` o de `usePage()`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthRequestContext } from "@meekojs/meeko/auth";
 *
 * export function isSecure(context: OAuthRequestContext): boolean {
 *   return new URL(context.request.url).protocol === "https:";
 * }
 * ```
 */
export interface OAuthRequestContext {
	/** Petición en curso: su URL da el origen, `next` y los parámetros del callback. */
	readonly request: Request
	/** Cookies de la petición, donde vive la transacción. */
	readonly cookies: RequestCookies
	/** Cabeceras de la respuesta: el cliente añade `Cache-Control: no-store` y `Referrer-Policy: no-referrer`. */
	readonly responseHeaders?: ResponseHeaders | undefined
	/** Aborta las peticiones al proveedor de esta petición, como `context.signal`. */
	readonly signal?: AbortSignal | undefined
}

/**
 * Opciones de {@link createOAuthClient}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { createOAuthClient, google, type OAuthClientOptions } from "@meekojs/meeko/auth";
 *
 * const options: OAuthClientOptions = {
 *   providers: { google: google({ clientId: "id", clientSecret: "secret" }) },
 *   redirectUri: "/auth/{provider}/callback",
 *   defaultNext: "/dashboard",
 * };
 * export const oauth = createOAuthClient(options);
 * ```
 */
export interface OAuthClientOptions {
	/** Proveedores por id. El id (letras, dígitos, `-` y `_`, hasta 32) es el segmento `[provider]` de las rutas. */
	readonly providers: Readonly<Record<string, OAuthProvider>>
	/**
	 * URI de redirección registrada en cada proveedor: una ruta de este origen o una URL absoluta, donde
	 * `{provider}` se sustituye por el id. Por defecto, `/api/auth/{provider}/callback`, resuelta con el
	 * origen de la petición (el `MEEKO_PUBLIC_ORIGIN` tras un proxy). Una por proveedor ayuda contra
	 * los ataques de mezcla de proveedores.
	 */
	readonly redirectUri?: string | undefined
	/** Ruta a la que vuelve el callback si el login no recibió un `next` válido. Por defecto, `/`. */
	readonly defaultNext?: string | undefined
	/** Tolerancia entre relojes al comprobar `exp`, `iat`, `nbf` y `auth_time`, en milisegundos. Por defecto, 60 000. */
	readonly clockSkewMs?: number | undefined
	/** Límite de cada petición al proveedor, en milisegundos. Por defecto, 10 000. */
	readonly timeoutMs?: number | undefined
	/** Cuánto se reutiliza un documento de discovery, en milisegundos. Por defecto, una hora. */
	readonly discoveryTtlMs?: number | undefined
	/** Cuánto se reutiliza un JWKS, en milisegundos. Por defecto, diez minutos. */
	readonly jwksTtlMs?: number | undefined
	/**
	 * Tiempo mínimo entre dos descargas del mismo JWKS, también ante un `kid` desconocido (rotación de
	 * claves), en milisegundos. Por defecto, 30 000; no puede superar `jwksTtlMs`.
	 */
	readonly jwksCooldownMs?: number | undefined
	/**
	 * Cuánto tiempo más allá de su caducidad (`jwksTtlMs`, `discoveryTtlMs`) se siguen usando el JWKS
	 * y el documento de discovery ya descargados mientras el proveedor falla al renovarlos, en
	 * milisegundos (_stale-if-error_). Por defecto, 24 horas; `0` lo desactiva. Nunca sirve para un
	 * `kid` que el JWKS guardado no tiene: ese token sigue necesitando una descarga correcta.
	 * @since 1.15.0
	 */
	readonly staleIfErrorMs?: number | undefined
	/**
	 * Si la cookie de la transacción lleva `Secure` y el prefijo `__Host-`. Por defecto, cuando la
	 * petición es `https:`; en `http://localhost` se llama `meeko.oauth.*` sin `Secure`.
	 */
	readonly secureCookies?: boolean | undefined
	/** `fetch` para hablar con los proveedores; por defecto, el global. Útil en pruebas. */
	readonly fetch?: ((input: string, init: RequestInit) => Promise<Response>) | undefined
	/** Reloj en milisegundos desde 1970; por defecto, `Date.now`. Útil en pruebas. */
	readonly now?: (() => number) | undefined
}

/**
 * Opciones de `login` y `authorizationUrl`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthLoginOptions } from "@meekojs/meeko/auth";
 *
 * export const reauthenticate: OAuthLoginOptions = { prompt: "login", maxAgeSeconds: 300, next: "/settings/security" };
 * ```
 */
export interface OAuthLoginOptions {
	/**
	 * Ruta de este origen a la que volver tras el callback. Por defecto, el parámetro `?next=` de la
	 * petición. Una URL absoluta, `//otro.example`, `/\otro.example` o una ruta con caracteres de
	 * control se sustituyen por `defaultNext` (protección frente a redirecciones abiertas).
	 */
	readonly next?: string | undefined
	/** Scopes que se añaden a los del proveedor en esta petición. */
	readonly scopes?: readonly string[] | undefined
	/** `prompt` de OIDC, como `"login"`, `"consent"` o `"select_account"`. */
	readonly prompt?: string | undefined
	/** `login_hint`: el correo o usuario que se propone. */
	readonly loginHint?: string | undefined
	/**
	 * `max_age` de OIDC, en segundos: si la sesión del proveedor es más antigua, pide las credenciales
	 * de nuevo, y el callback exige `auth_time` y lo comprueba.
	 */
	readonly maxAgeSeconds?: number | undefined
	/** Parámetros extra de esta petición; los que gestiona el cliente lanzan `TypeError`. */
	readonly authorizationParams?: Readonly<Record<string, string>> | undefined
}

/**
 * Resultado de un callback correcto.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthCallbackResult } from "@meekojs/meeko/auth";
 *
 * export function describe(result: OAuthCallbackResult): string {
 *   return `${result.provider}: ${result.profile.issuer} ${result.profile.subject} → ${result.next}`;
 * }
 * ```
 */
export interface OAuthCallbackResult {
	/** Id del proveedor. */
	readonly provider: string
	/** Perfil normalizado; identifique la cuenta por `(profile.issuer, profile.subject)`. */
	readonly profile: OAuthProfile
	/** Tokens emitidos; no los registre ni los envíe al navegador. */
	readonly tokens: OAuthTokens
	/** Claims del ID token verificado, o `undefined` en OAuth 2 sin OIDC. */
	readonly claims: IdTokenClaims | undefined
	/** Ruta de este origen, ya validada, a la que volver. */
	readonly next: string
	/** Una redirección `303` a `next`, sin caché ni `Referer`, para devolver desde el handler. */
	redirect(): Response
}

/**
 * Opciones de `refresh`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthRefreshOptions } from "@meekojs/meeko/auth";
 *
 * export const options: OAuthRefreshOptions = { subject: "248289761001", signal: AbortSignal.timeout(5000) };
 * ```
 */
export interface OAuthRefreshOptions {
	/** Si la respuesta trae un ID token nuevo, su `sub` debe ser este (OIDC Core §12.2). */
	readonly subject?: string | undefined
	/** Scopes a pedir, si deben ser menos que los concedidos. */
	readonly scopes?: readonly string[] | undefined
	/** Aborta la petición. */
	readonly signal?: AbortSignal | undefined
}

/**
 * Opciones de `revoke`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthRevokeOptions } from "@meekojs/meeko/auth";
 *
 * export const options: OAuthRevokeOptions = { tokenTypeHint: "refresh_token" };
 * ```
 */
export interface OAuthRevokeOptions {
	/** Tipo del token (`token_type_hint` de RFC 7009). */
	readonly tokenTypeHint?: 'access_token' | 'refresh_token' | undefined
	/** Aborta la petición. */
	readonly signal?: AbortSignal | undefined
}

/**
 * Opciones de `userInfo`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthUserInfoOptions } from "@meekojs/meeko/auth";
 *
 * export const options: OAuthUserInfoOptions = { subject: "248289761001" };
 * ```
 */
export interface OAuthUserInfoOptions {
	/** El `sub` del ID token: UserInfo debe devolver el mismo, o lanza `OAUTH_USERINFO_MISMATCH` (OIDC Core §5.3.4). */
	readonly subject: string
	/** Aborta la petición. */
	readonly signal?: AbortSignal | undefined
}

/**
 * Opciones de `verifyIdToken`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthVerifyOptions } from "@meekojs/meeko/auth";
 *
 * export const options: OAuthVerifyOptions = { nonce: "n-0S6_WzA2Mj", maxAgeSeconds: 600 };
 * ```
 */
export interface OAuthVerifyOptions {
	/** `nonce` esperado. Sin él, el claim `nonce` no se comprueba: páselo siempre que lo haya enviado. */
	readonly nonce?: string | undefined
	/** `max_age` enviado, en segundos: exige `auth_time` reciente. */
	readonly maxAgeSeconds?: number | undefined
	/** Access token emitido con el ID token, para comprobar `at_hash`. */
	readonly accessToken?: string | undefined
	/** Aborta la descarga del JWKS. */
	readonly signal?: AbortSignal | undefined
}

/**
 * Opciones de `logoutUrl` (OpenID Connect RP-Initiated Logout 1.0).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthLogoutOptions } from "@meekojs/meeko/auth";
 *
 * export const options: OAuthLogoutOptions = { postLogoutRedirectUri: "https://example.com/goodbye" };
 * ```
 */
export interface OAuthLogoutOptions {
	/** El ID token de la sesión (`id_token_hint`), que el proveedor usa para saber a quién cerrar la sesión sin preguntar. */
	readonly idTokenHint?: string | undefined
	/** URL absoluta, registrada en el proveedor, a la que vuelve tras cerrar la sesión. */
	readonly postLogoutRedirectUri?: string | undefined
	/** Valor opaco que el proveedor devuelve en esa redirección. */
	readonly state?: string | undefined
}

/**
 * Cliente OAuth 2 / OpenID Connect que devuelve {@link createOAuthClient}. Cree uno por proceso (o por
 * aislado en Workers) y reutilícelo: guarda en memoria los documentos de discovery y los JWKS.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { createOAuthClient, google, type OAuthClient } from "@meekojs/meeko/auth";
 *
 * export const oauth: OAuthClient = createOAuthClient({ providers: { google: google({ clientId: "id", clientSecret: "secret" }) } });
 * console.log(oauth.providers); // ["google"]
 * ```
 */
export interface OAuthClient {
	/** Ids de los proveedores configurados. */
	readonly providers: readonly string[]
	/**
	 * Inicia el login: guarda la transacción (`state`, `code_verifier`, `nonce`, `next`) en una cookie
	 * `HttpOnly` de diez minutos y responde `302` a la URL de autorización del proveedor. Devuélvala
	 * desde un handler con `contentType: "response"`.
	 * @throws {OAuthError} `OAUTH_UNKNOWN_PROVIDER`, o el fallo del discovery.
	 */
	login(context: OAuthRequestContext, provider: string, options?: OAuthLoginOptions): Promise<Response>
	/** Como `login`, pero devuelve la URL de autorización en lugar de la respuesta; la cookie se escribe igual. */
	authorizationUrl(context: OAuthRequestContext, provider: string, options?: OAuthLoginOptions): Promise<URL>
	/**
	 * Completa el login en la ruta de callback: exige y borra la cookie de la transacción, compara
	 * `state` en tiempo constante, comprueba `iss` (RFC 9207), convierte un `error=` en
	 * {@link OAuthError}, canjea el código con el `code_verifier` y verifica el ID token o lee el perfil.
	 * @throws {OAuthError} Si cualquier comprobación falla; la cookie queda borrada igualmente.
	 */
	callback(context: OAuthRequestContext, provider: string): Promise<OAuthCallbackResult>
	/**
	 * Canjea un refresh token por tokens nuevos. Si el proveedor no rota el refresh token, el resultado
	 * conserva el anterior. Un ID token nuevo se verifica (sin `nonce`).
	 * @throws {OAuthError} `OAUTH_TOKEN_ERROR` con `providerError: "invalid_grant"` si el refresh token
	 * caducó o se revocó: pida al usuario que inicie sesión de nuevo.
	 */
	refresh(provider: string, refreshToken: string, options?: OAuthRefreshOptions): Promise<OAuthTokens>
	/**
	 * Revoca un token en el proveedor (RFC 7009). Un token ya inválido no es un error.
	 * @throws {OAuthError} `OAUTH_UNSUPPORTED` si el proveedor no tiene `revocation_endpoint`.
	 */
	revoke(provider: string, token: string, options?: OAuthRevokeOptions): Promise<void>
	/**
	 * Lee el endpoint UserInfo de OIDC con un access token y comprueba que su `sub` es `options.subject`.
	 * @throws {OAuthError} `OAUTH_USERINFO_MISMATCH` si el `sub` no coincide; `OAUTH_UNSUPPORTED` sin
	 * `userinfo_endpoint`.
	 */
	userInfo(provider: string, accessToken: string, options: OAuthUserInfoOptions): Promise<Readonly<Record<string, unknown>>>
	/**
	 * Verifica un ID token del proveedor (firma con su JWKS, algoritmo permitido, `iss`, `aud`, `azp`,
	 * `exp`, `iat`, `nbf` y, si se pasan, `nonce`, `max_age` y `at_hash`). `callback` ya lo hace; úselo
	 * para un ID token recibido por otra vía.
	 * @throws {OAuthError} `OAUTH_INVALID_ID_TOKEN` con su `reason`.
	 */
	verifyIdToken(provider: string, idToken: string, options?: OAuthVerifyOptions): Promise<IdTokenClaims>
	/**
	 * URL de cierre de sesión en el proveedor (`end_session_endpoint`), con `client_id`, `id_token_hint`,
	 * `post_logout_redirect_uri` y `state`; `undefined` si el proveedor no la tiene (OAuth 2, GitHub).
	 * Revoque antes la sesión de Meeko.
	 * @throws {TypeError} Si `postLogoutRedirectUri` no es una URL absoluta `https:` (o `http:` en localhost).
	 */
	logoutUrl(provider: string, options?: OAuthLogoutOptions): Promise<URL | undefined>
}

const maxTokenResponseBytes = 256 * 1024
const maxUserInfoBytes = 256 * 1024
const maxCallbackUrlLength = 8192
const maxCodeLength = 4096
const tokenErrorStatuses: ReadonlySet<number> = new Set([400, 401])

function positive(value: number | undefined, fallback: number, name: string): number {
	if (value === undefined) return fallback
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new TypeError(`createOAuthClient(): ${name} must be a positive number of milliseconds`)
	return value
}

/** The only value of a query parameter; several values are a malformed callback. */
function single(params: URLSearchParams, name: string): string | undefined {
	const values = params.getAll(name)
	if (values.length > 1) throw new OAuthError('OAUTH_INVALID_CALLBACK', `${name} appears more than once`)
	return values[0]
}

function checkedScopeList(scopes: readonly string[] | undefined): string[] {
	const list = scopes ?? []
	for (const scope of list) if (typeof scope !== 'string' || !/^[\x21\x23-\x5b\x5d-\x7e]+$/.test(scope)) throw new TypeError(`Invalid scope ${JSON.stringify(scope)}`)
	return [...list]
}

function stringOf(record: Readonly<Record<string, unknown>>, name: string): string | undefined {
	const value = record[name]
	return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** Parses a token endpoint response (RFC 6749 §5.1, §5.2). An `error` member wins even with a `200` (GitHub). */
function parseTokens(body: unknown, status: number, now: number): OAuthTokens {
	if (isJsonObject(body) && body.error !== undefined) {
		const providerError = providerErrorCode(body.error)
		throw new OAuthError('OAUTH_TOKEN_ERROR', `the token endpoint responded ${status} ${providerError ?? '(malformed error)'}`, { providerError, providerErrorDescription: providerErrorText(body.error_description) })
	}
	if (status < 200 || status >= 300) throw new OAuthError('OAUTH_PROVIDER_UNAVAILABLE', `the token endpoint responded ${status}`)
	if (!isJsonObject(body)) throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', 'the token response is not a JSON object')
	const accessToken = stringOf(body, 'access_token')
	if (!accessToken) throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', 'the token response has no access_token')
	if (typeof body.token_type !== 'string' || body.token_type.toLowerCase() !== 'bearer') throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', 'the token response is not a Bearer token')
	let expiresAt: number | undefined
	const expiresIn = typeof body.expires_in === 'string' && /^\d{1,9}$/.test(body.expires_in) ? Number(body.expires_in) : body.expires_in
	if (expiresIn !== undefined) {
		if (typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn < 0) throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', 'expires_in is not a number of seconds')
		expiresAt = now + expiresIn * 1000
	}
	for (const name of ['refresh_token', 'id_token', 'scope'] as const) if (body[name] !== undefined && typeof body[name] !== 'string') throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', `${name} is not a string`)
	const scope = stringOf(body, 'scope')
	return {
		accessToken,
		tokenType: 'Bearer',
		expiresAt,
		refreshToken: stringOf(body, 'refresh_token'),
		idToken: stringOf(body, 'id_token'),
		// GitHub separates them with commas.
		scope: scope === undefined ? undefined : scope.split(/[\s,]+/).filter(Boolean),
	}
}

/** Checks what a custom `profile` function returned. */
function checkedProfile(input: OAuthProfileInput, issuer: string): OAuthProfile {
	if (!isJsonObject(input)) throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', 'profile() did not return an object')
	const { subject, email, emailVerified, name, picture, raw } = input
	if (typeof subject !== 'string' || subject.length === 0 || subject.length > 255) throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', 'profile() returned no subject')
	const text = (value: unknown, label: string): string | undefined => {
		if (value === undefined || value === null || value === '') return undefined
		if (typeof value !== 'string' || value.length > 2048) throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', `profile() returned an invalid ${label}`)
		return value
	}
	const checkedEmail = text(email, 'email')
	return { issuer, subject, email: checkedEmail, emailVerified: checkedEmail !== undefined && emailVerified === true, name: text(name, 'name'), picture: text(picture, 'picture'), raw: isJsonObject(raw) ? raw : {} }
}

/**
 * Crea un cliente OAuth 2 / OpenID Connect con PKCE (`S256`), `state` y `nonce` para las rutas de
 * login y callback de la aplicación. Usa sólo Web APIs, `fetch` y Web Crypto, así que funciona igual
 * en Node, Bun, Deno y Cloudflare Workers. Cree el cliente una vez (en un módulo de `server/` o, en
 * Workers, en la fábrica de `server/runtime.ts`) para que reutilice el discovery y los JWKS.
 *
 * @param options Proveedores y opciones; véase {@link OAuthClientOptions}.
 * @returns El cliente; véase {@link OAuthClient}.
 * @throws {TypeError} Si no hay proveedores, un id no es válido, un proveedor no salió de `oidc`,
 * `google`, `microsoftEntraId`, `github` u `oauth2`, o una opción no es válida.
 * @since 1.15.0
 * @example
 * ```ts
 * // server/utils/oauth.ts
 * import { createOAuthClient, github, google } from "@meekojs/meeko/auth";
 *
 * export const oauth = createOAuthClient({
 *   providers: {
 *     google: google({ clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET }),
 *     github: github({ clientId: process.env.GITHUB_CLIENT_ID!, clientSecret: process.env.GITHUB_CLIENT_SECRET }),
 *   },
 * });
 * ```
 * Las dos rutas:
 * ```ts
 * // server/api/auth/[provider]/login.get.ts
 * import { providerParams } from "../../../../shared/schemas/auth.js";
 * import { oauth } from "../../../utils/oauth.js";
 *
 * export default defineApiRoute({
 *   params: providerParams,
 *   contentType: "response",
 *   handler: ({ params, context }) => oauth.login(context, params.provider),
 * });
 * ```
 * ```ts
 * // server/api/auth/[provider]/callback.get.ts
 * import { providerParams } from "../../../../shared/schemas/auth.js";
 * import { oauth } from "../../../utils/oauth.js";
 * import { upsertAccount } from "../../../utils/accounts.js";
 *
 * export default defineApiRoute({
 *   params: providerParams,
 *   contentType: "response",
 *   handler: async ({ params, context }) => {
 *     const result = await oauth.callback(context, params.provider);
 *     const user = await upsertAccount(result.profile); // por (issuer, subject)
 *     await context.session.create({ userId: user.id });
 *     return result.redirect();
 *   },
 * });
 * ```
 * @see https://meekojs.com/docs/framework-auth-oauth
 */
export function createOAuthClient(options: OAuthClientOptions): OAuthClient {
	if (typeof options !== 'object' || options === null || typeof options.providers !== 'object' || options.providers === null) throw new TypeError('createOAuthClient(): providers are required')
	const providers = new Map<string, ProviderDefinition>()
	for (const [id, provider] of Object.entries(options.providers)) {
		if (!isProviderId(id)) throw new TypeError(`createOAuthClient(): invalid provider id ${JSON.stringify(id)} (letters, digits, - and _, up to 32)`)
		const definition = definitionOf(provider)
		if (!definition) throw new TypeError(`createOAuthClient(): provider ${id} was not created with oidc(), google(), microsoftEntraId(), github() or oauth2()`)
		providers.set(id, definition)
	}
	if (providers.size === 0) throw new TypeError('createOAuthClient(): at least one provider is required')
	const redirectTemplate = options.redirectUri ?? '/api/auth/{provider}/callback'
	if (typeof redirectTemplate !== 'string' || !(redirectTemplate.startsWith('/') ? !redirectTemplate.startsWith('//') : providerUrl(redirectTemplate.replaceAll('{provider}', 'p')) !== undefined)) throw new TypeError('createOAuthClient(): redirectUri must be a path or an https: URL')
	const defaultNext = options.defaultNext ?? '/'
	if (safeNextPath(defaultNext, 'http://localhost', '') !== defaultNext) throw new TypeError('createOAuthClient(): defaultNext must be a path of this origin')
	const skewMs = options.clockSkewMs === undefined ? 60_000 : options.clockSkewMs
	if (typeof skewMs !== 'number' || !Number.isFinite(skewMs) || skewMs < 0 || skewMs > 600_000) throw new TypeError('createOAuthClient(): clockSkewMs must be between 0 and 600000')
	const jwksTtlMs = positive(options.jwksTtlMs, 600_000, 'jwksTtlMs')
	const jwksCooldownMs = positive(options.jwksCooldownMs, 30_000, 'jwksCooldownMs')
	if (jwksCooldownMs > jwksTtlMs) throw new TypeError('createOAuthClient(): jwksCooldownMs cannot be longer than jwksTtlMs')
	const injected = options.fetch
	const fetcher: Fetcher = injected ? (input, init) => injected(input, init) : (input, init) => globalThis.fetch(input, init)
	const http: HttpOptions = { fetch: fetcher, timeoutMs: positive(options.timeoutMs, 10_000, 'timeoutMs') }
	const now = options.now ?? Date.now
	const staleIfErrorMs = options.staleIfErrorMs ?? 86_400_000
	if (typeof staleIfErrorMs !== 'number' || !Number.isFinite(staleIfErrorMs) || staleIfErrorMs < 0) throw new TypeError('createOAuthClient(): staleIfErrorMs must be a nonnegative number of milliseconds')
	const discovery = new DiscoveryCache(http, positive(options.discoveryTtlMs, 3_600_000, 'discoveryTtlMs'), now, staleIfErrorMs)
	const jwks = new JwksCache(http, { ttlMs: jwksTtlMs, cooldownMs: jwksCooldownMs, staleIfErrorMs }, now)

	const definitionFor = (id: string): ProviderDefinition => {
		const definition = typeof id === 'string' ? providers.get(id) : undefined
		if (!definition) throw new OAuthError('OAUTH_UNKNOWN_PROVIDER', 'the provider is not configured')
		return definition
	}

	const metadataOf = async (definition: ProviderDefinition): Promise<ProviderMetadata> => {
		if (definition.endpoints) {
			return { issuer: definition.issuer, ...definition.endpoints, jwksUri: undefined, userinfoEndpoint: undefined, endSessionEndpoint: undefined, idTokenAlgorithms: undefined, issuerParameterSupported: false }
		}
		return discovery.get(definition.discoveryUrl!, definition.issuer)
	}

	const secureOf = (context: OAuthRequestContext): boolean => options.secureCookies ?? new URL(context.request.url).protocol === 'https:'

	const redirectUriOf = (id: string, request: Request): string => new URL(redirectTemplate.replaceAll('{provider}', id), new URL(request.url).origin).href

	const noStore = (context: OAuthRequestContext): void => {
		context.responseHeaders?.set('cache-control', 'no-store')
		context.responseHeaders?.set('referrer-policy', 'no-referrer')
	}

	/** Headers and body of a request to the token or revocation endpoint, with client authentication. */
	const clientRequest = (definition: ProviderDefinition, params: Record<string, string>): { headers: Record<string, string>; body: URLSearchParams } => {
		const body = new URLSearchParams(params)
		const headers: Record<string, string> = { ...definition.tokenHeaders, 'content-type': 'application/x-www-form-urlencoded' }
		if (definition.clientAuthentication === 'client_secret_basic') {
			headers.authorization = `Basic ${base64Ascii(`${formUrlEncode(definition.clientId)}:${formUrlEncode(definition.clientSecret!)}`)}`
		} else {
			body.set('client_id', definition.clientId)
			if (definition.clientAuthentication === 'client_secret_post') body.set('client_secret', definition.clientSecret!)
		}
		return { headers, body }
	}

	const requestTokens = async (definition: ProviderDefinition, metadata: ProviderMetadata, params: Record<string, string>, signal: AbortSignal | undefined): Promise<OAuthTokens> => {
		const { headers, body } = clientRequest(definition, params)
		const response = await requestJson(http, { endpoint: 'token', url: metadata.tokenEndpoint, method: 'POST', headers, body, maxBytes: maxTokenResponseBytes, signal, errorStatuses: tokenErrorStatuses })
		return parseTokens(response.body, response.status, now())
	}

	const allowedAlgorithms = (definition: ProviderDefinition, metadata: ProviderMetadata): readonly JwsAlgorithm[] => {
		if (definition.algorithms) return definition.algorithms
		if (metadata.idTokenAlgorithms === undefined) return ['RS256']
		return metadata.idTokenAlgorithms.filter(isSupportedAlgorithm)
	}

	const verifyToken = async (definition: ProviderDefinition, metadata: ProviderMetadata, idToken: string, expected: { nonce?: string | undefined; maxAgeSeconds?: number | undefined; accessToken?: string | undefined }, signal: AbortSignal | undefined): Promise<{ claims: IdTokenClaims; issuer: string }> => {
		if (definition.type !== 'oidc' || metadata.jwksUri === undefined) throw new OAuthError('OAUTH_UNSUPPORTED', 'the provider does not issue ID tokens')
		const jws = parseJws(idToken)
		if (!allowedAlgorithms(definition, metadata).includes(jws.alg)) throw idTokenError('algorithm', `alg ${jws.alg} is not allowed for this provider`)
		// The signature first: no claim of an unverified token is trusted, not even to pick a tenant.
		await jwks.verify(metadata.jwksUri, jws, signal)
		const result = await validateClaims(jws.payload, {
			clientId: definition.clientId,
			additionalAudiences: definition.additionalAudiences,
			issuer: (iss, claims) => definition.checkIssuer(iss, claims, metadata.issuer),
			now: now() / 1000,
			skew: skewMs / 1000,
			nonce: expected.nonce,
			maxAgeSeconds: expected.maxAgeSeconds,
			accessToken: expected.accessToken,
			alg: jws.alg,
		})
		definition.checkClaims?.(jws.payload)
		return result
	}

	const fetchUserInfo = async (metadata: ProviderMetadata, accessToken: string, subject: string, signal: AbortSignal | undefined): Promise<Readonly<Record<string, unknown>>> => {
		if (!metadata.userinfoEndpoint) throw new OAuthError('OAUTH_UNSUPPORTED', 'the provider has no userinfo_endpoint')
		const { body } = await requestJson(http, { endpoint: 'userinfo', url: metadata.userinfoEndpoint, headers: { authorization: `Bearer ${accessToken}` }, maxBytes: maxUserInfoBytes, signal })
		if (!isJsonObject(body)) throw new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', 'the userinfo response is not a JSON object')
		if (typeof body.sub !== 'string' || body.sub !== subject) throw new OAuthError('OAUTH_USERINFO_MISMATCH', 'the sub of userinfo is not the sub of the ID token')
		return body
	}

	const oauth2Profile = async (definition: ProviderDefinition, tokens: OAuthTokens, signal: AbortSignal | undefined): Promise<OAuthProfile> => {
		const profileContext: OAuthProfileContext = {
			tokens,
			signal,
			fetchJson: async (url, headers) => {
				const target = providerUrl(url)
				if (!target) throw new TypeError('fetchJson() needs an https: URL')
				const { body } = await requestJson(http, { endpoint: 'profile', url: target.href, headers: { 'user-agent': 'meeko-oauth', ...headers, authorization: `Bearer ${tokens.accessToken}` }, maxBytes: maxUserInfoBytes, signal })
				return body
			},
		}
		let input: OAuthProfileInput
		try {
			input = await definition.profile!(profileContext)
		} catch (error) {
			if (error instanceof OAuthError) throw error
			if (signal?.aborted) throw signal.reason
			const wrapped = new OAuthError('OAUTH_INVALID_PROVIDER_RESPONSE', 'the profile could not be read')
			Object.defineProperty(wrapped, 'cause', { value: error, configurable: true, writable: true })
			throw wrapped
		}
		return checkedProfile(input, definition.issuer)
	}

	const authorizationUrl = async (context: OAuthRequestContext, id: string, login: OAuthLoginOptions = {}): Promise<URL> => {
		const definition = definitionFor(id)
		const extraScopes = checkedScopeList(login.scopes)
		const extraParams = login.authorizationParams ?? {}
		for (const [name, value] of Object.entries(extraParams)) {
			if (reservedAuthorizationParams.has(name)) throw new TypeError(`${name} is set by the OAuth client and cannot be in authorizationParams`)
			if (typeof value !== 'string') throw new TypeError(`authorizationParams.${name} must be a string`)
		}
		const maxAgeSeconds = login.maxAgeSeconds
		if (maxAgeSeconds !== undefined && (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 0)) throw new TypeError('maxAgeSeconds must be a non-negative integer')
		const metadata = await metadataOf(definition)
		const requestUrl = new URL(context.request.url)
		const next = safeNextPath(login.next ?? requestUrl.searchParams.get('next'), requestUrl.origin, defaultNext)
		const state = randomToken()
		const codeVerifier = randomToken()
		const nonce = definition.type === 'oidc' ? randomToken() : undefined
		const url = new URL(metadata.authorizationEndpoint)
		for (const [name, value] of Object.entries({ ...definition.authorizationParams, ...extraParams })) url.searchParams.set(name, value)
		if (login.prompt !== undefined) url.searchParams.set('prompt', login.prompt)
		if (login.loginHint !== undefined) url.searchParams.set('login_hint', login.loginHint)
		url.searchParams.set('response_type', 'code')
		url.searchParams.set('client_id', definition.clientId)
		url.searchParams.set('redirect_uri', redirectUriOf(id, context.request))
		url.searchParams.set('scope', [...new Set([...definition.scopes, ...extraScopes])].join(' '))
		url.searchParams.set('state', state)
		url.searchParams.set('code_challenge', await sha256Base64Url(codeVerifier))
		url.searchParams.set('code_challenge_method', 'S256')
		if (nonce !== undefined) url.searchParams.set('nonce', nonce)
		if (maxAgeSeconds !== undefined) url.searchParams.set('max_age', String(maxAgeSeconds))
		const secure = secureOf(context)
		const transaction: Transaction = { state, codeVerifier, nonce, provider: id, next, createdAt: now(), maxAgeSeconds }
		prunePendingTransactions(context.cookies, secure)
		context.cookies.set(transactionCookieName(state, secure), encodeTransaction(transaction), { path: '/', httpOnly: true, secure, sameSite: 'Lax', maxAge: transactionTtlSeconds })
		noStore(context)
		return url
	}

	const callback = async (context: OAuthRequestContext, id: string): Promise<OAuthCallbackResult> => {
		noStore(context)
		const definition = definitionFor(id)
		const request = context.request
		if (request.url.length > maxCallbackUrlLength) throw new OAuthError('OAUTH_INVALID_CALLBACK', 'the callback URL is too long')
		const requestUrl = new URL(request.url)
		const params = requestUrl.searchParams
		const state = single(params, 'state')
		if (state === undefined || !isStateShape(state)) throw new OAuthError('OAUTH_INVALID_CALLBACK', 'state is missing or malformed')
		const secure = secureOf(context)
		const cookieName = transactionCookieName(state, secure)
		const stored = context.cookies.get(cookieName)
		// One use only: whatever happens next, this transaction cannot be replayed.
		if (stored !== undefined) context.cookies.delete(cookieName, { path: '/', secure })
		if (stored === undefined) throw new OAuthError('OAUTH_TRANSACTION_MISSING', 'no transaction cookie for this state')
		const transaction = decodeTransaction(stored)
		// An OpenID Connect transaction always carries its nonce: without it the ID token could not be bound.
		if (!transaction || (definition.type === 'oidc' && transaction.nonce === undefined)) throw new OAuthError('OAUTH_TRANSACTION_INVALID', 'the transaction cookie is malformed')
		if (!timingSafeEqual(transaction.state, state)) throw new OAuthError('OAUTH_STATE_MISMATCH', 'state does not match the transaction')
		if (transaction.provider !== id) throw new OAuthError('OAUTH_PROVIDER_MISMATCH', 'the transaction was started with another provider')
		const current = now()
		if (current - transaction.createdAt > transactionTtlSeconds * 1000 || transaction.createdAt - current > skewMs) throw new OAuthError('OAUTH_TRANSACTION_EXPIRED', 'the transaction is older than 10 minutes')
		const metadata = await metadataOf(definition)
		// RFC 9207: mix-up defense. Required when advertised, checked whenever present.
		const iss = single(params, 'iss')
		if (iss !== undefined ? !definition.issuerParameterMatches(iss, metadata.issuer) : metadata.issuerParameterSupported) throw new OAuthError('OAUTH_ISSUER_MISMATCH', iss === undefined ? 'the provider advertises iss but the response has none' : 'iss is not the issuer of the provider')
		const error = single(params, 'error')
		if (error !== undefined) {
			const providerError = providerErrorCode(error)
			const description = providerErrorText(single(params, 'error_description'))
			if (providerError === 'access_denied') throw new OAuthError('OAUTH_ACCESS_DENIED', 'the user denied the authorization', { providerError, providerErrorDescription: description })
			throw new OAuthError('OAUTH_AUTHORIZATION_ERROR', `the provider responded ${providerError ?? '(malformed error)'}`, { providerError, providerErrorDescription: description })
		}
		const code = single(params, 'code')
		if (code === undefined || code.length === 0 || code.length > maxCodeLength) throw new OAuthError('OAUTH_INVALID_CALLBACK', 'code is missing or too long')
		const signal = context.signal
		const tokens = await requestTokens(definition, metadata, { grant_type: 'authorization_code', code, redirect_uri: redirectUriOf(id, request), code_verifier: transaction.codeVerifier }, signal)
		const next = safeNextPath(transaction.next, requestUrl.origin, defaultNext)
		const result = (profile: OAuthProfile, claims: IdTokenClaims | undefined): OAuthCallbackResult => ({
			provider: id,
			profile,
			tokens,
			claims,
			next,
			redirect: () => new Response(null, { status: 303, headers: { location: next, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } }),
		})
		if (definition.type === 'oauth2') return result(await oauth2Profile(definition, tokens, signal), undefined)
		if (!tokens.idToken) throw idTokenError('malformed', 'the token response has no id_token')
		const { claims, issuer } = await verifyToken(definition, metadata, tokens.idToken, { nonce: transaction.nonce, maxAgeSeconds: transaction.maxAgeSeconds, accessToken: tokens.accessToken }, signal)
		// With a templated issuer (Entra ID), the iss parameter must name the tenant of the token.
		if (iss !== undefined) {
			let named: string | undefined
			try {
				named = definition.checkIssuer(iss, claims, metadata.issuer)
			} catch {
				named = undefined
			}
			if (named !== issuer) throw new OAuthError('OAUTH_ISSUER_MISMATCH', 'iss is not the issuer of the ID token')
		}
		let email = stringOf(claims, 'email')
		let emailVerified = email !== undefined && definition.emailVerified(claims)
		let name = stringOf(claims, 'name')
		let picture = stringOf(claims, 'picture')
		if (definition.userInfo && metadata.userinfoEndpoint) {
			const info = await fetchUserInfo(metadata, tokens.accessToken, claims.sub, signal)
			// The email and its verification come from the same source, never one from each.
			if (email === undefined) {
				email = stringOf(info, 'email')
				emailVerified = email !== undefined && definition.emailVerified(info)
			}
			name ??= stringOf(info, 'name')
			picture ??= stringOf(info, 'picture')
		}
		return result({ issuer, subject: claims.sub, email, emailVerified, name, picture, raw: claims }, claims)
	}

	return Object.freeze({
		providers: Object.freeze([...providers.keys()]),
		authorizationUrl,
		login: async (context: OAuthRequestContext, id: string, login?: OAuthLoginOptions) => {
			const url = await authorizationUrl(context, id, login)
			return new Response(null, { status: 302, headers: { location: url.href, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } })
		},
		callback,
		refresh: async (id: string, refreshToken: string, refreshOptions: OAuthRefreshOptions = {}) => {
			if (typeof refreshToken !== 'string' || refreshToken.length === 0) throw new TypeError('refresh() needs a refresh token')
			const definition = definitionFor(id)
			const metadata = await metadataOf(definition)
			const params: Record<string, string> = { grant_type: 'refresh_token', refresh_token: refreshToken }
			const scopes = checkedScopeList(refreshOptions.scopes)
			if (scopes.length > 0) params.scope = scopes.join(' ')
			const tokens = await requestTokens(definition, metadata, params, refreshOptions.signal)
			if (tokens.idToken !== undefined && definition.type === 'oidc') {
				const { claims } = await verifyToken(definition, metadata, tokens.idToken, { accessToken: tokens.accessToken }, refreshOptions.signal)
				if (refreshOptions.subject !== undefined && claims.sub !== refreshOptions.subject) throw idTokenError('subject', 'the refreshed ID token is for another subject')
			}
			return { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken }
		},
		revoke: async (id: string, token: string, revokeOptions: OAuthRevokeOptions = {}) => {
			if (typeof token !== 'string' || token.length === 0) throw new TypeError('revoke() needs a token')
			const definition = definitionFor(id)
			const metadata = await metadataOf(definition)
			if (!metadata.revocationEndpoint) throw new OAuthError('OAUTH_UNSUPPORTED', 'the provider has no revocation_endpoint')
			const params: Record<string, string> = { token }
			if (revokeOptions.tokenTypeHint !== undefined) params.token_type_hint = revokeOptions.tokenTypeHint
			const { headers, body } = clientRequest(definition, params)
			const response = await requestJson(http, { endpoint: 'revocation', url: metadata.revocationEndpoint, method: 'POST', headers, body, maxBytes: 16 * 1024, signal: revokeOptions.signal, errorStatuses: tokenErrorStatuses, ignoreSuccessBody: true })
			if (response.status >= 400) parseTokens(response.body, response.status, now())
		},
		userInfo: async (id: string, accessToken: string, userInfoOptions: OAuthUserInfoOptions) => {
			if (typeof accessToken !== 'string' || accessToken.length === 0) throw new TypeError('userInfo() needs an access token')
			if (typeof userInfoOptions?.subject !== 'string' || userInfoOptions.subject.length === 0) throw new TypeError('userInfo() needs the subject of the ID token')
			const definition = definitionFor(id)
			return fetchUserInfo(await metadataOf(definition), accessToken, userInfoOptions.subject, userInfoOptions.signal)
		},
		verifyIdToken: async (id: string, idToken: string, verifyOptions: OAuthVerifyOptions = {}) => {
			const definition = definitionFor(id)
			const { claims } = await verifyToken(definition, await metadataOf(definition), idToken, verifyOptions, verifyOptions.signal)
			return claims
		},
		logoutUrl: async (id: string, logoutOptions: OAuthLogoutOptions = {}) => {
			const definition = definitionFor(id)
			const metadata = await metadataOf(definition)
			if (!metadata.endSessionEndpoint) return undefined
			const url = new URL(metadata.endSessionEndpoint)
			url.searchParams.set('client_id', definition.clientId)
			if (logoutOptions.idTokenHint !== undefined) url.searchParams.set('id_token_hint', logoutOptions.idTokenHint)
			if (logoutOptions.postLogoutRedirectUri !== undefined) {
				const target = providerUrl(logoutOptions.postLogoutRedirectUri)
				if (!target) throw new TypeError('postLogoutRedirectUri must be an absolute https: URL')
				url.searchParams.set('post_logout_redirect_uri', target.href)
			}
			if (logoutOptions.state !== undefined) url.searchParams.set('state', logoutOptions.state)
			return url
		},
	} satisfies OAuthClient)
}
