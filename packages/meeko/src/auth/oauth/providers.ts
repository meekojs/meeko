import type { JwsAlgorithm } from './jose'
import type { OAuthProfileContext, OAuthProfileInput } from './types'

import { idTokenError } from './errors'
import { isJsonObject, providerUrl } from './http'
import { isSupportedAlgorithm } from './jose'

/**
 * Cómo se autentica la aplicación ante el endpoint de tokens (RFC 6749 §2.3): `client_secret_basic`
 * (cabecera `Authorization: Basic` con el id y el secreto codificados como formulario, el valor por
 * defecto con secreto), `client_secret_post` (en el cuerpo, el valor por defecto de GitHub) o `none`
 * (cliente público sin secreto, protegido sólo por PKCE; el valor por defecto sin secreto).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { oidc, type OAuthClientAuthentication } from "@meekojs/meeko/auth";
 *
 * const clientAuthentication: OAuthClientAuthentication = "client_secret_post";
 * export const provider = oidc({ issuer: "https://id.example.com", clientId: "app", clientSecret: "secret", clientAuthentication });
 * ```
 */
export type OAuthClientAuthentication = 'client_secret_basic' | 'client_secret_post' | 'none'

/**
 * Credenciales y opciones comunes a todos los proveedores.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthProviderOptions } from "@meekojs/meeko/auth";
 *
 * export const credentials: OAuthProviderOptions = { clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET };
 * ```
 */
export interface OAuthProviderOptions {
	/** Client id que registró la aplicación en el proveedor. */
	readonly clientId: string
	/** Secreto del cliente; sin él, la aplicación es un cliente público (`none`). Léalo del entorno, nunca del código. */
	readonly clientSecret?: string | undefined
	/** Autenticación ante el endpoint de tokens; véase {@link OAuthClientAuthentication}. */
	readonly clientAuthentication?: OAuthClientAuthentication | undefined
	/** Scopes que se piden; cada preset tiene los suyos por defecto. */
	readonly scopes?: readonly string[] | undefined
	/**
	 * Parámetros extra de la petición de autorización, como `{ prompt: "select_account" }`. Los que
	 * gestiona el cliente (`state`, `nonce`, `code_challenge`, `redirect_uri`…) lanzan `TypeError`.
	 */
	readonly authorizationParams?: Readonly<Record<string, string>> | undefined
}

/**
 * Opciones de un proveedor OpenID Connect genérico, que se configura solo con su discovery
 * (`<issuer>/.well-known/openid-configuration`).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { oidc, type OidcProviderOptions } from "@meekojs/meeko/auth";
 *
 * const options: OidcProviderOptions = { issuer: "https://auth.example.com/realms/main", clientId: "web", clientSecret: process.env.OIDC_SECRET };
 * export const keycloak = oidc(options);
 * ```
 */
export interface OidcProviderOptions extends OAuthProviderOptions {
	/**
	 * Emisor exacto, como lo escribe el proveedor en su discovery y en el `iss` de sus tokens (con o
	 * sin `/` final, tal cual). Debe ser `https:` (o `http:` en `localhost`).
	 */
	readonly issuer: string
	/**
	 * Algoritmos de firma permitidos para el ID token. Por defecto, los del discovery
	 * (`id_token_signing_alg_values_supported`) que el cliente sabe verificar, o `RS256` si no los lista.
	 */
	readonly algorithms?: readonly JwsAlgorithm[] | undefined
	/** Audiencias en las que se confía además del client id; por defecto ninguna, y un `aud` con otras se rechaza. */
	readonly additionalAudiences?: readonly string[] | undefined
	/**
	 * Tras el callback, pide también UserInfo y completa con él los campos que falten del perfil,
	 * comprobando que su `sub` es el del ID token. Por defecto, `false`.
	 */
	readonly userInfo?: boolean | undefined
}

/**
 * Opciones de {@link google}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { google, type GoogleProviderOptions } from "@meekojs/meeko/auth";
 *
 * const options: GoogleProviderOptions = { clientId: "123.apps.googleusercontent.com", clientSecret: "secret", hostedDomain: "example.com" };
 * export const provider = google(options);
 * ```
 */
export interface GoogleProviderOptions extends Omit<OidcProviderOptions, 'issuer'> {
	/**
	 * Dominio de Google Workspace al que se limita el acceso: se envía como `hd` y, además, el ID token
	 * debe llevar ese `hd` (el parámetro sólo filtra la pantalla; el claim es la comprobación).
	 */
	readonly hostedDomain?: string | undefined
	/** Pide un refresh token (`access_type=offline` y `prompt=consent`). Por defecto, `false`. */
	readonly offline?: boolean | undefined
}

/**
 * Opciones de {@link microsoftEntraId}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { microsoftEntraId, type MicrosoftEntraIdOptions } from "@meekojs/meeko/auth";
 *
 * const options: MicrosoftEntraIdOptions = { tenant: "organizations", clientId: "app-id", clientSecret: "secret", allowedTenants: ["0d7c8a4e-1b2f-4c3d-9e8f-7a6b5c4d3e2f"] };
 * export const provider = microsoftEntraId(options);
 * ```
 */
export interface MicrosoftEntraIdOptions extends Omit<OidcProviderOptions, 'issuer'> {
	/**
	 * Inquilino: el id (GUID) de uno concreto, `organizations` (cualquier cuenta profesional o
	 * educativa), `consumers` (cuentas personales de Microsoft) o `common` (ambas). Un nombre de
	 * dominio lanza `TypeError`: use el GUID, que es el que aparece en `iss`.
	 */
	readonly tenant: string
	/**
	 * Con `common` u `organizations`, los ids de inquilino (GUID) que pueden entrar; un token de otro se
	 * rechaza con el motivo `tenant`. Sin la opción, entra cualquier organización: decida usted quién
	 * tiene acceso.
	 */
	readonly allowedTenants?: readonly string[] | undefined
}

/**
 * Opciones de {@link github}.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { github, type GitHubProviderOptions } from "@meekojs/meeko/auth";
 *
 * const options: GitHubProviderOptions = { clientId: "Iv1.abc", clientSecret: "secret" };
 * export const provider = github(options);
 * ```
 */
export interface GitHubProviderOptions extends OAuthProviderOptions {
	/** URL de GitHub Enterprise Server, como `https://github.example.com`; por defecto, github.com. */
	readonly enterpriseUrl?: string | undefined
}

/**
 * Opciones de {@link oauth2}, un proveedor OAuth 2 sin OpenID Connect: no hay ID token, así que la
 * identidad sale de `profile`, que llama a la API del proveedor con el access token.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { oauth2, type OAuth2ProviderOptions } from "@meekojs/meeko/auth";
 *
 * const options: OAuth2ProviderOptions = {
 *   issuer: "https://gitlab.example.com",
 *   clientId: "app",
 *   clientSecret: "secret",
 *   authorizationEndpoint: "https://gitlab.example.com/oauth/authorize",
 *   tokenEndpoint: "https://gitlab.example.com/oauth/token",
 *   scopes: ["read_user"],
 *   profile: async ({ fetchJson }) => {
 *     const user = (await fetchJson("https://gitlab.example.com/api/v4/user")) as { id: number; name: string };
 *     return { subject: String(user.id), name: user.name };
 *   },
 * };
 * export const provider = oauth2(options);
 * ```
 */
export interface OAuth2ProviderOptions extends OAuthProviderOptions {
	/** Identificador del proveedor en `OAuthProfile.issuer`, normalmente su URL. Forma la clave de la cuenta con `subject`: no lo cambie después. */
	readonly issuer: string
	/** URL de autorización (`https:`). */
	readonly authorizationEndpoint: string
	/** URL del endpoint de tokens (`https:`). */
	readonly tokenEndpoint: string
	/** URL de revocación (RFC 7009), si el proveedor la tiene. */
	readonly revocationEndpoint?: string | undefined
	/** Lee el usuario con el access token recién emitido. */
	readonly profile: (context: OAuthProfileContext) => Promise<OAuthProfileInput> | OAuthProfileInput
}

/**
 * Proveedor configurado, el valor que devuelven {@link oidc}, {@link google},
 * {@link microsoftEntraId}, {@link github} y {@link oauth2} y que recibe `createOAuthClient` en
 * `providers`. Es inmutable; sólo esas funciones lo crean.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { google, type OAuthProvider } from "@meekojs/meeko/auth";
 *
 * export const provider: OAuthProvider = google({ clientId: "id", clientSecret: "secret" });
 * console.log(provider.type, provider.issuer); // "oidc" "https://accounts.google.com"
 * ```
 */
export interface OAuthProvider {
	/** `"oidc"`, con ID token verificado, u `"oauth2"`, con perfil leído de la API. */
	readonly type: 'oidc' | 'oauth2'
	/** Emisor configurado. En Entra ID con `common` u `organizations`, la plantilla con `{tenantid}`. */
	readonly issuer: string
	/** Client id de la aplicación. */
	readonly clientId: string
}

/** Static endpoints of a plain OAuth 2 provider. */
export interface StaticEndpoints {
	readonly authorizationEndpoint: string
	readonly tokenEndpoint: string
	readonly revocationEndpoint: string | undefined
}

/** Everything the client needs from a provider. Internal: reached only through the registry. */
export interface ProviderDefinition {
	readonly type: 'oidc' | 'oauth2'
	readonly clientId: string
	readonly clientSecret: string | undefined
	readonly clientAuthentication: OAuthClientAuthentication
	readonly scopes: readonly string[]
	readonly authorizationParams: Readonly<Record<string, string>>
	/** OIDC: `issuer` the discovery document must name. OAuth 2: `OAuthProfile.issuer`. */
	readonly issuer: string
	/** OIDC: where the discovery document is. */
	readonly discoveryUrl: string | undefined
	/** OAuth 2: the endpoints. */
	readonly endpoints: StaticEndpoints | undefined
	readonly algorithms: readonly JwsAlgorithm[] | undefined
	readonly additionalAudiences: readonly string[]
	readonly userInfo: boolean
	/** Extra headers of the token endpoint requests. */
	readonly tokenHeaders: Readonly<Record<string, string>>
	/**
	 * Validates the `iss` of an ID token against the discovered `issuer` and returns the issuer of the
	 * account. Throws an ID token error.
	 */
	readonly checkIssuer: (iss: string, claims: Readonly<Record<string, unknown>>, discovered: string) => string
	/** Whether the `iss` parameter of an authorization response (RFC 9207) names this provider. */
	readonly issuerParameterMatches: (iss: string, discovered: string) => boolean
	/** Provider-specific claim checks, such as Google's `hd`. */
	readonly checkClaims: ((claims: Readonly<Record<string, unknown>>) => void) | undefined
	/** OAuth 2: reads the profile. */
	readonly profile: OAuth2ProviderOptions['profile'] | undefined
	/** OIDC: how `email_verified` is read (Entra ID has its own claim). */
	readonly emailVerified: (claims: Readonly<Record<string, unknown>>) => boolean
}

const definitions = new WeakMap<OAuthProvider, ProviderDefinition>()

/** The definition behind a provider object, or `undefined` if it was not made by a preset. */
export function definitionOf(provider: OAuthProvider): ProviderDefinition | undefined {
	return typeof provider === 'object' && provider !== null ? definitions.get(provider) : undefined
}

/** Parameters the client sets itself: an `authorizationParams` entry cannot replace them. */
export const reservedAuthorizationParams: ReadonlySet<string> = new Set(['response_type', 'client_id', 'redirect_uri', 'scope', 'state', 'nonce', 'code_challenge', 'code_challenge_method', 'max_age', 'response_mode', 'request', 'request_uri'])

function checkedParams(params: Readonly<Record<string, string>> | undefined, where: string): Readonly<Record<string, string>> {
	const result: Record<string, string> = {}
	for (const [name, value] of Object.entries(params ?? {})) {
		if (reservedAuthorizationParams.has(name)) throw new TypeError(`${where}: ${name} is set by the OAuth client and cannot be in authorizationParams`)
		if (typeof value !== 'string') throw new TypeError(`${where}: authorizationParams.${name} must be a string`)
		result[name] = value
	}
	return Object.freeze(result)
}

function checkedScopes(scopes: readonly string[], where: string): readonly string[] {
	for (const scope of scopes) if (typeof scope !== 'string' || !/^[\x21\x23-\x5b\x5d-\x7e]+$/.test(scope)) throw new TypeError(`${where}: invalid scope ${JSON.stringify(scope)}`)
	return Object.freeze([...new Set(scopes)])
}

function checkedUrl(value: string | undefined, name: string, where: string): string {
	const url = providerUrl(value)
	if (!url) throw new TypeError(`${where}: ${name} must be an https: URL (http: only on localhost) without credentials nor fragment`)
	return url.href
}

function credentials(options: OAuthProviderOptions, where: string, defaultAuthentication?: OAuthClientAuthentication) {
	if (typeof options !== 'object' || options === null) throw new TypeError(`${where}: options are required`)
	if (typeof options.clientId !== 'string' || options.clientId.length === 0) throw new TypeError(`${where}: clientId is required`)
	const secret = options.clientSecret
	if (secret !== undefined && (typeof secret !== 'string' || secret.length === 0)) throw new TypeError(`${where}: clientSecret must be a non-empty string`)
	const clientAuthentication = options.clientAuthentication ?? (secret === undefined ? 'none' : (defaultAuthentication ?? 'client_secret_basic'))
	if (clientAuthentication !== 'none' && clientAuthentication !== 'client_secret_basic' && clientAuthentication !== 'client_secret_post') throw new TypeError(`${where}: unknown clientAuthentication ${String(clientAuthentication)}`)
	if (clientAuthentication !== 'none' && secret === undefined) throw new TypeError(`${where}: ${clientAuthentication} needs a clientSecret`)
	if (clientAuthentication === 'none' && secret !== undefined) throw new TypeError(`${where}: clientAuthentication "none" does not send the clientSecret; remove one of them`)
	return { clientId: options.clientId, clientSecret: secret, clientAuthentication, authorizationParams: checkedParams(options.authorizationParams, where) }
}

function checkedAlgorithms(algorithms: readonly JwsAlgorithm[] | undefined, where: string): readonly JwsAlgorithm[] | undefined {
	if (algorithms === undefined) return undefined
	if (!Array.isArray(algorithms) || algorithms.length === 0) throw new TypeError(`${where}: algorithms must be a non-empty list`)
	for (const alg of algorithms) if (!isSupportedAlgorithm(alg)) throw new TypeError(`${where}: algorithm ${String(alg)} is not supported (none and HS* are never accepted)`)
	return Object.freeze([...algorithms])
}

function stringClaim(claims: Readonly<Record<string, unknown>>, name: string): string | undefined {
	const value = claims[name]
	return typeof value === 'string' && value.length > 0 ? value : undefined
}

function register(definition: ProviderDefinition): OAuthProvider {
	const provider: OAuthProvider = Object.freeze({ type: definition.type, issuer: definition.issuer, clientId: definition.clientId })
	definitions.set(provider, Object.freeze(definition))
	return provider
}

const exactIssuer = (iss: string, _claims: Readonly<Record<string, unknown>>, discovered: string): string => {
	if (iss !== discovered) throw idTokenError('issuer', 'iss is not the issuer of the provider')
	return iss
}

const strictEmailVerified = (claims: Readonly<Record<string, unknown>>): boolean => claims.email_verified === true

interface OidcShape {
	readonly issuer: string
	readonly discoveryUrl?: string
	readonly defaultScopes: readonly string[]
	readonly checkIssuer?: ProviderDefinition['checkIssuer']
	readonly issuerParameterMatches?: ProviderDefinition['issuerParameterMatches']
	readonly checkClaims?: ProviderDefinition['checkClaims']
	readonly emailVerified?: ProviderDefinition['emailVerified']
	readonly extraParams?: Readonly<Record<string, string>>
}

function oidcProvider(options: Omit<OidcProviderOptions, 'issuer'>, where: string, shape: OidcShape): OAuthProvider {
	const base = credentials(options, where)
	const scopes = options.scopes ?? shape.defaultScopes
	return register({
		type: 'oidc',
		...base,
		authorizationParams: Object.freeze({ ...shape.extraParams, ...base.authorizationParams }),
		// `openid` makes it an OpenID Connect request: without it there is no ID token.
		scopes: checkedScopes(scopes.includes('openid') ? scopes : ['openid', ...scopes], where),
		issuer: shape.issuer,
		discoveryUrl: shape.discoveryUrl ?? `${shape.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`,
		endpoints: undefined,
		algorithms: checkedAlgorithms(options.algorithms, where),
		additionalAudiences: Object.freeze([...(options.additionalAudiences ?? [])]),
		userInfo: options.userInfo === true,
		tokenHeaders: {},
		checkIssuer: shape.checkIssuer ?? exactIssuer,
		issuerParameterMatches: shape.issuerParameterMatches ?? ((iss, discovered) => iss === discovered),
		checkClaims: shape.checkClaims,
		profile: undefined,
		emailVerified: shape.emailVerified ?? strictEmailVerified,
	})
}

/**
 * Proveedor OpenID Connect genérico (Keycloak, Auth0, Okta, Authentik, Zitadel, Cognito…): lee
 * endpoints, JWKS y algoritmos de su discovery, exige que su `issuer` sea exactamente el
 * configurado y verifica el ID token. Pide `openid email profile` por defecto; `openid` se añade
 * siempre.
 *
 * @param options Emisor, credenciales y opciones; véase {@link OidcProviderOptions}.
 * @returns El proveedor, para `createOAuthClient({ providers })`.
 * @throws {TypeError} Si falta el client id, el emisor no es `https:` o una opción no es válida.
 * @since 1.15.0
 * @example
 * ```ts
 * import { createOAuthClient, oidc } from "@meekojs/meeko/auth";
 *
 * export const oauth = createOAuthClient({
 *   providers: {
 *     keycloak: oidc({ issuer: "https://sso.example.com/realms/main", clientId: "web", clientSecret: process.env.KEYCLOAK_SECRET }),
 *   },
 * });
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-oauth.md
 */
export function oidc(options: OidcProviderOptions): OAuthProvider {
	checkedUrl(options?.issuer, 'issuer', 'oidc()')
	// The issuer is compared exactly as written, with or without its final slash, as OIDC requires.
	return oidcProvider(options, 'oidc()', { issuer: options.issuer, defaultScopes: ['openid', 'email', 'profile'] })
}

const googleIssuer = 'https://accounts.google.com'

/**
 * Google (OpenID Connect). Acepta el `iss` `accounts.google.com` sin esquema que Google también
 * emite, y lo normaliza a `https://accounts.google.com` en el perfil, para que la clave de la cuenta
 * no cambie. Con `hostedDomain`, exige el claim `hd`; con `offline`, pide un refresh token.
 *
 * @param options Credenciales y opciones; véase {@link GoogleProviderOptions}.
 * @returns El proveedor.
 * @throws {TypeError} Si falta el client id o una opción no es válida.
 * @since 1.15.0
 * @example
 * ```ts
 * import { createOAuthClient, google } from "@meekojs/meeko/auth";
 *
 * export const oauth = createOAuthClient({
 *   providers: { google: google({ clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET }) },
 * });
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-oauth.md#google
 */
export function google(options: GoogleProviderOptions): OAuthProvider {
	const hostedDomain = options?.hostedDomain
	if (hostedDomain !== undefined && (typeof hostedDomain !== 'string' || !/^[a-z0-9.-]+$/i.test(hostedDomain))) throw new TypeError('google(): hostedDomain must be a domain name')
	const extraParams: Record<string, string> = {}
	if (hostedDomain !== undefined) extraParams.hd = hostedDomain
	if (options?.offline) {
		extraParams.access_type = 'offline'
		extraParams.prompt = 'consent'
	}
	return oidcProvider(options, 'google()', {
		issuer: googleIssuer,
		defaultScopes: ['openid', 'email', 'profile'],
		extraParams,
		checkIssuer: (iss) => {
			if (iss !== googleIssuer && iss !== 'accounts.google.com') throw idTokenError('issuer', 'iss is not Google')
			return googleIssuer
		},
		checkClaims:
			hostedDomain === undefined
				? undefined
				: (claims) => {
						if (typeof claims.hd !== 'string' || claims.hd.toLowerCase() !== hostedDomain.toLowerCase()) throw idTokenError('hosted_domain', 'hd is not the hosted domain')
					},
	})
}

const guidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** The tenant of personal Microsoft accounts. */
const consumersTenant = '9188040d-6c67-4c5b-b112-36a304b66dad'
const entraHost = 'https://login.microsoftonline.com'
const entraTemplate = `${entraHost}/{tenantid}/v2.0`

/**
 * Microsoft Entra ID (antes Azure AD), con el endpoint v2.0. Con un inquilino concreto, el `iss`
 * debe ser exactamente el suyo. Con `common` u `organizations`, el discovery publica el emisor como
 * plantilla (`https://login.microsoftonline.com/{tenantid}/v2.0`): el cliente toma el `tid` del token
 * (que debe ser un GUID), exige que `iss` sea la plantilla con ese `tid` y, con `allowedTenants`, que
 * el inquilino esté en la lista; `organizations` rechaza además las cuentas personales. El emisor
 * del perfil es el del inquilino, así que `(issuer, subject)` identifica la cuenta.
 *
 * `emailVerified` sólo es `true` con el claim opcional `xms_edov` (el dominio del correo lo verificó
 * su organización) o `email_verified`: en Entra ID, `email` lo puede escribir el administrador de
 * cualquier inquilino y no prueba la propiedad del buzón.
 *
 * @param options Inquilino, credenciales y opciones; véase {@link MicrosoftEntraIdOptions}.
 * @returns El proveedor.
 * @throws {TypeError} Si el inquilino no es un GUID, `common`, `organizations` ni `consumers`, o una
 * opción no es válida.
 * @since 1.15.0
 * @example
 * ```ts
 * import { createOAuthClient, microsoftEntraId } from "@meekojs/meeko/auth";
 *
 * export const oauth = createOAuthClient({
 *   providers: {
 *     microsoft: microsoftEntraId({ tenant: process.env.ENTRA_TENANT_ID!, clientId: process.env.ENTRA_CLIENT_ID!, clientSecret: process.env.ENTRA_CLIENT_SECRET }),
 *   },
 * });
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-oauth.md#microsoft-entra-id
 */
export function microsoftEntraId(options: MicrosoftEntraIdOptions): OAuthProvider {
	const tenant = typeof options?.tenant === 'string' ? options.tenant.toLowerCase() : ''
	const multiTenant = tenant === 'common' || tenant === 'organizations'
	if (!multiTenant && tenant !== 'consumers' && !guidPattern.test(tenant)) throw new TypeError('microsoftEntraId(): tenant must be a tenant id (GUID), "common", "organizations" or "consumers"')
	const allowed = options.allowedTenants?.map((id) => String(id).toLowerCase())
	if (allowed !== undefined) {
		if (!multiTenant) throw new TypeError('microsoftEntraId(): allowedTenants only applies to "common" and "organizations"')
		if (allowed.length === 0 || !allowed.every((id) => guidPattern.test(id))) throw new TypeError('microsoftEntraId(): allowedTenants must be a non-empty list of tenant ids (GUID)')
	}
	const fixedTenant = tenant === 'consumers' ? consumersTenant : multiTenant ? undefined : tenant
	const issuer = fixedTenant === undefined ? entraTemplate : `${entraHost}/${fixedTenant}/v2.0`
	const tenantIssuer = (iss: string): string | undefined => {
		const match = /^https:\/\/login\.microsoftonline\.com\/([0-9a-f-]{36})\/v2\.0$/.exec(iss)
		return match && guidPattern.test(match[1]!) ? match[1] : undefined
	}
	const tenantAllowed = (tid: string): boolean => (tenant !== 'organizations' || tid !== consumersTenant) && (allowed === undefined || allowed.includes(tid))
	return oidcProvider(options, 'microsoftEntraId()', {
		issuer,
		discoveryUrl: `${entraHost}/${tenant}/v2.0/.well-known/openid-configuration`,
		defaultScopes: ['openid', 'email', 'profile'],
		checkIssuer: (iss, claims, discovered) => {
			const tid = claims.tid
			if (typeof tid !== 'string' || !guidPattern.test(tid)) throw idTokenError('tenant', 'tid is missing or not a tenant id')
			if (fixedTenant !== undefined) {
				if (iss !== discovered) throw idTokenError('issuer', 'iss is not the issuer of the tenant')
				if (tid !== fixedTenant) throw idTokenError('tenant', 'tid is not the configured tenant')
				return iss
			}
			// `{tenantid}` is replaced with the token's own tid, never with a value from elsewhere.
			if (iss !== discovered.replace('{tenantid}', tid)) throw idTokenError('issuer', 'iss does not match the issuer template with the tid of the token')
			if (!tenantAllowed(tid)) throw idTokenError('tenant', 'the tenant of the token is not allowed')
			return iss
		},
		issuerParameterMatches: (iss, discovered) => {
			if (fixedTenant !== undefined) return iss === discovered
			const tid = tenantIssuer(iss)
			return tid !== undefined && tenantAllowed(tid)
		},
		emailVerified: (claims) => claims.xms_edov === true || claims.email_verified === true,
	})
}

const gitHubApiVersion = '2022-11-28'

interface GitHubEmail {
	readonly email: string
	readonly primary: boolean
	readonly verified: boolean
}

/**
 * GitHub (OAuth 2, sin OpenID Connect ni ID token). El perfil sale de `GET /user` (el `subject` es el
 * id numérico, que no cambia aunque el usuario cambie su login) y el correo del principal verificado
 * de `GET /user/emails`, con la versión de la API fijada en `X-GitHub-Api-Version`; si no hay uno o
 * falta el scope `user:email`, `email` queda `undefined`. Pide `read:user user:email` por defecto y
 * se autentica con `client_secret_post`. GitHub no tiene revocación RFC 7009 ni cierre de sesión.
 *
 * @param options Credenciales y opciones; véase {@link GitHubProviderOptions}.
 * @returns El proveedor.
 * @throws {TypeError} Si falta el client id o `enterpriseUrl` no es `https:`.
 * @since 1.15.0
 * @example
 * ```ts
 * import { createOAuthClient, github } from "@meekojs/meeko/auth";
 *
 * export const oauth = createOAuthClient({
 *   providers: { github: github({ clientId: process.env.GITHUB_CLIENT_ID!, clientSecret: process.env.GITHUB_CLIENT_SECRET }) },
 * });
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-oauth.md#github
 */
export function github(options: GitHubProviderOptions): OAuthProvider {
	const base = options?.enterpriseUrl === undefined ? 'https://github.com' : checkedUrl(options.enterpriseUrl, 'enterpriseUrl', 'github()').replace(/\/$/, '')
	const api = options?.enterpriseUrl === undefined ? 'https://api.github.com' : `${base}/api/v3`
	const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': gitHubApiVersion }
	return oauth2Provider(
		{
			...options,
			issuer: base,
			authorizationEndpoint: `${base}/login/oauth/authorize`,
			tokenEndpoint: `${base}/login/oauth/access_token`,
			scopes: options?.scopes ?? ['read:user', 'user:email'],
			profile: async ({ fetchJson }) => {
				const user = await fetchJson(`${api}/user`, headers)
				if (!isJsonObject(user) || typeof user.id !== 'number' || !Number.isSafeInteger(user.id)) throw new TypeError('GitHub /user has no numeric id')
				let primary: GitHubEmail | undefined
				try {
					const emails = await fetchJson(`${api}/user/emails`, headers)
					if (Array.isArray(emails)) primary = emails.find((entry): entry is GitHubEmail => isJsonObject(entry) && entry.primary === true && entry.verified === true && typeof entry.email === 'string')
				} catch {
					// Without the user:email scope (403) there is simply no verified email.
				}
				const login = stringClaim(user, 'login')
				return { subject: String(user.id), email: primary?.email, emailVerified: primary !== undefined, name: stringClaim(user, 'name') ?? login, picture: stringClaim(user, 'avatar_url'), raw: user }
			},
		},
		'github()',
		'client_secret_post',
	)
}

function oauth2Provider(options: OAuth2ProviderOptions, where: string, defaultAuthentication?: OAuthClientAuthentication): OAuthProvider {
	const base = credentials(options, where, defaultAuthentication)
	if (typeof options.issuer !== 'string' || options.issuer.length === 0 || options.issuer.length > 255) throw new TypeError(`${where}: issuer is required`)
	if (typeof options.profile !== 'function') throw new TypeError(`${where}: profile is required`)
	return register({
		type: 'oauth2',
		...base,
		scopes: checkedScopes(options.scopes ?? [], where),
		issuer: options.issuer,
		discoveryUrl: undefined,
		endpoints: {
			authorizationEndpoint: checkedUrl(options.authorizationEndpoint, 'authorizationEndpoint', where),
			tokenEndpoint: checkedUrl(options.tokenEndpoint, 'tokenEndpoint', where),
			revocationEndpoint: options.revocationEndpoint === undefined ? undefined : checkedUrl(options.revocationEndpoint, 'revocationEndpoint', where),
		},
		algorithms: undefined,
		additionalAudiences: [],
		userInfo: false,
		// GitHub answers form-encoded without it.
		tokenHeaders: { accept: 'application/json' },
		checkIssuer: exactIssuer,
		issuerParameterMatches: (iss) => iss === options.issuer,
		checkClaims: undefined,
		profile: options.profile,
		emailVerified: strictEmailVerified,
	})
}

/**
 * Proveedor OAuth 2 genérico sin OpenID Connect: endpoints fijos y una función `profile` que lee el
 * usuario de la API del proveedor con el access token. Úselo sólo si el proveedor no ofrece OIDC;
 * si lo ofrece, {@link oidc} verifica la identidad con una firma en vez de confiar en una llamada.
 *
 * @param options Emisor, endpoints, credenciales y `profile`; véase {@link OAuth2ProviderOptions}.
 * @returns El proveedor.
 * @throws {TypeError} Si falta el emisor, un endpoint no es `https:` o falta `profile`.
 * @since 1.15.0
 * @example
 * ```ts
 * import { createOAuthClient, oauth2 } from "@meekojs/meeko/auth";
 *
 * export const oauth = createOAuthClient({
 *   providers: {
 *     discord: oauth2({
 *       issuer: "https://discord.com",
 *       clientId: process.env.DISCORD_CLIENT_ID!,
 *       clientSecret: process.env.DISCORD_CLIENT_SECRET,
 *       authorizationEndpoint: "https://discord.com/oauth2/authorize",
 *       tokenEndpoint: "https://discord.com/api/oauth2/token",
 *       revocationEndpoint: "https://discord.com/api/oauth2/token/revoke",
 *       scopes: ["identify", "email"],
 *       profile: async ({ fetchJson }) => {
 *         const user = (await fetchJson("https://discord.com/api/users/@me")) as { id: string; email?: string; verified?: boolean; global_name?: string };
 *         return { subject: user.id, email: user.email, emailVerified: user.verified === true, name: user.global_name };
 *       },
 *     }),
 *   },
 * });
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-oauth.md#otros-proveedores-oauth-2
 */
export function oauth2(options: OAuth2ProviderOptions): OAuthProvider {
	return oauth2Provider(options, 'oauth2()')
}
