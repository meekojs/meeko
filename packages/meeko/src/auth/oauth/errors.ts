import { ApiError } from '../../server/errors'

/**
 * Código de un {@link OAuthError}, con su estado HTTP:
 *
 * - `OAUTH_UNKNOWN_PROVIDER` (`404`): el proveedor de la ruta no está configurado.
 * - `OAUTH_INVALID_CALLBACK` (`400`): faltan `code` o `state`, se repiten o son demasiado largos.
 * - `OAUTH_TRANSACTION_MISSING` (`400`): no hay cookie de la transacción para ese `state` (otro
 *   navegador, una cookie caducada o borrada, o un callback repetido).
 * - `OAUTH_TRANSACTION_INVALID` (`400`): la cookie de la transacción no se puede leer.
 * - `OAUTH_TRANSACTION_EXPIRED` (`400`): la transacción tiene más de diez minutos.
 * - `OAUTH_STATE_MISMATCH` (`400`): el `state` no es el de la transacción.
 * - `OAUTH_PROVIDER_MISMATCH` (`400`): la transacción se abrió con otro proveedor.
 * - `OAUTH_ISSUER_MISMATCH` (`400`): el parámetro `iss` de la respuesta (RFC 9207) falta cuando el
 *   proveedor lo anuncia, o no es su emisor.
 * - `OAUTH_ACCESS_DENIED` (`403`): el usuario rechazó el permiso (`error=access_denied`).
 * - `OAUTH_AUTHORIZATION_ERROR` (`400`): el proveedor respondió otro `error=` en el callback.
 * - `OAUTH_TOKEN_ERROR` (`400`): el endpoint de tokens o de revocación respondió un error OAuth,
 *   como `invalid_grant` (código caducado o refresh token revocado).
 * - `OAUTH_INVALID_ID_TOKEN` (`401`): el ID token no supera la verificación; véase `reason`.
 * - `OAUTH_USERINFO_MISMATCH` (`401`): el `sub` de UserInfo no es el del ID token.
 * - `OAUTH_PROVIDER_UNAVAILABLE` (`502`): el proveedor no respondió a tiempo, respondió un `5xx`,
 *   una redirección, otro tipo de contenido o una respuesta demasiado grande.
 * - `OAUTH_INVALID_PROVIDER_RESPONSE` (`502`): la respuesta del proveedor (discovery, JWKS, tokens,
 *   perfil) no tiene la forma esperada, o su `issuer` no es exactamente el configurado.
 * - `OAUTH_UNSUPPORTED` (`500`): la operación no existe para ese proveedor, como revocar sin
 *   `revocation_endpoint`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { OAuthErrorCode } from "@meekojs/meeko/auth";
 *
 * const retryable: readonly OAuthErrorCode[] = ["OAUTH_PROVIDER_UNAVAILABLE", "OAUTH_TRANSACTION_EXPIRED"];
 * ```
 */
export type OAuthErrorCode = 'OAUTH_UNKNOWN_PROVIDER' | 'OAUTH_INVALID_CALLBACK' | 'OAUTH_TRANSACTION_MISSING' | 'OAUTH_TRANSACTION_INVALID' | 'OAUTH_TRANSACTION_EXPIRED' | 'OAUTH_STATE_MISMATCH' | 'OAUTH_PROVIDER_MISMATCH' | 'OAUTH_ISSUER_MISMATCH' | 'OAUTH_ACCESS_DENIED' | 'OAUTH_AUTHORIZATION_ERROR' | 'OAUTH_TOKEN_ERROR' | 'OAUTH_INVALID_ID_TOKEN' | 'OAUTH_USERINFO_MISMATCH' | 'OAUTH_PROVIDER_UNAVAILABLE' | 'OAUTH_INVALID_PROVIDER_RESPONSE' | 'OAUTH_UNSUPPORTED'

/**
 * Por qué se rechazó un ID token (`OAUTH_INVALID_ID_TOKEN`): `malformed` (no es un JWS compacto o
 * sus partes no son JSON), `type` (`typ` distinto de `JWT`), `algorithm` (`none`, `HS*` o un `alg`
 * fuera de la lista permitida), `key` (ninguna clave del JWKS sirve para su `kid` y su `alg`),
 * `signature`, `issuer`, `audience`, `azp`, `expired`, `issued_in_future`, `not_yet_valid`, `nonce`,
 * `auth_time` (falta o es anterior a `max_age`), `subject`, `at_hash`, `tenant` (Entra ID: `tid`
 * fuera de los permitidos o que no corresponde a `iss`) y `hosted_domain` (Google: `hd` distinto).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { IdTokenRejection } from "@meekojs/meeko/auth";
 *
 * const clockProblems: readonly IdTokenRejection[] = ["expired", "issued_in_future", "not_yet_valid"];
 * ```
 */
export type IdTokenRejection = 'malformed' | 'type' | 'algorithm' | 'key' | 'signature' | 'issuer' | 'audience' | 'azp' | 'expired' | 'issued_in_future' | 'not_yet_valid' | 'nonce' | 'auth_time' | 'subject' | 'at_hash' | 'tenant' | 'hosted_domain'

const statuses: Readonly<Record<OAuthErrorCode, number>> = {
	OAUTH_UNKNOWN_PROVIDER: 404,
	OAUTH_INVALID_CALLBACK: 400,
	OAUTH_TRANSACTION_MISSING: 400,
	OAUTH_TRANSACTION_INVALID: 400,
	OAUTH_TRANSACTION_EXPIRED: 400,
	OAUTH_STATE_MISMATCH: 400,
	OAUTH_PROVIDER_MISMATCH: 400,
	OAUTH_ISSUER_MISMATCH: 400,
	OAUTH_ACCESS_DENIED: 403,
	OAUTH_AUTHORIZATION_ERROR: 400,
	OAUTH_TOKEN_ERROR: 400,
	OAUTH_INVALID_ID_TOKEN: 401,
	OAUTH_USERINFO_MISMATCH: 401,
	OAUTH_PROVIDER_UNAVAILABLE: 502,
	OAUTH_INVALID_PROVIDER_RESPONSE: 502,
	OAUTH_UNSUPPORTED: 500,
}

/** Extra fields of an {@link OAuthError}. */
interface OAuthErrorFields {
	readonly reason?: IdTokenRejection | undefined
	readonly providerError?: string | undefined
	readonly providerErrorDescription?: string | undefined
}

/**
 * Error de un flujo OAuth 2 / OpenID Connect. Es un `ApiError`: si escapa de un handler, la respuesta
 * es su estado con `{ code }` y nunca su mensaje. Ningún campo, ni el mensaje interno, contiene
 * tokens, códigos de autorización, `code_verifier` ni secretos, así que se puede registrar tal cual.
 * Su `name` es `"ApiError"`, como el de su clase base, para que Meeko lo reconozca aunque Vite cargue
 * el módulo en otro grafo; distíngalo con `instanceof OAuthError` o por `code`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { OAuthError } from "@meekojs/meeko/auth";
 *
 * export function loginErrorPath(error: unknown): string {
 *   if (error instanceof OAuthError && error.code === "OAUTH_ACCESS_DENIED") return "/login?error=cancelled";
 *   if (error instanceof OAuthError) return `/login?error=${error.code.toLowerCase()}`;
 *   throw error;
 * }
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-auth-oauth.md#errores
 */
export class OAuthError extends ApiError {
	/** Código del fallo; véase {@link OAuthErrorCode}. */
	declare public readonly code: OAuthErrorCode
	/** Con `OAUTH_INVALID_ID_TOKEN`, qué comprobación falló; si no, `undefined`. */
	public readonly reason: IdTokenRejection | undefined
	/**
	 * El `error` que devolvió el proveedor (RFC 6749), como `access_denied` o `invalid_grant`, sólo con
	 * los caracteres que permite el RFC y como mucho 64; si no, `undefined`.
	 */
	public readonly providerError: string | undefined
	/**
	 * El `error_description` del proveedor, sin caracteres de control y como mucho 256 caracteres; si no,
	 * `undefined`. Es texto del proveedor: no lo muestre como HTML.
	 */
	public readonly providerErrorDescription: string | undefined

	/**
	 * @param code Código del fallo.
	 * @param message Mensaje interno, sin tokens; no se envía al cliente.
	 * @param fields `reason`, `providerError` y `providerErrorDescription`.
	 */
	constructor(code: OAuthErrorCode, message: string = code, fields: OAuthErrorFields = {}) {
		super(code, statuses[code], `${code}: ${message}`)
		this.reason = fields.reason
		this.providerError = fields.providerError
		this.providerErrorDescription = fields.providerErrorDescription
	}
}

/** RFC 6749 `error` values: `%x20-21 / %x23-5B / %x5D-7E`, here without the space. */
const errorCodePattern = /^[\x21\x23-\x5b\x5d-\x7e]{1,64}$/

/** The provider's `error` if it is a well-formed RFC 6749 error code, or `undefined`. */
export function providerErrorCode(value: unknown): string | undefined {
	return typeof value === 'string' && errorCodePattern.test(value) ? value : undefined
}

/** The provider's `error_description`, without control characters and at most 256 characters. */
export function providerErrorText(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined

	const clean = value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim()
	return clean ? clean.slice(0, 256) : undefined
}

/** A rejected ID token, with its reason in the message and in `reason`. */
export function idTokenError(reason: IdTokenRejection, message: string): OAuthError {
	return new OAuthError('OAUTH_INVALID_ID_TOKEN', `${reason}: ${message}`, { reason })
}
