import type { JwsAlgorithm } from './jose'

import { timingSafeEqual } from '../../shared/timing-safe-equal'
import { encodeBase64Url, utf8 } from './encoding'
import { idTokenError } from './errors'
import { claimHashOf } from './jose'

/**
 * Claims de un ID token ya verificado (OpenID Connect Core §2): los estándar con su tipo y el resto
 * como `unknown`. `iss`, `sub`, `aud`, `exp` e `iat` siempre están y ya se comprobaron.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { IdTokenClaims } from "@meekojs/meeko/auth";
 *
 * export function accountKey(claims: IdTokenClaims): string {
 *   return JSON.stringify([claims.iss, claims.sub]);
 * }
 * ```
 */
export interface IdTokenClaims {
	/** Emisor del token, tal como lo firmó el proveedor. */
	readonly iss: string
	/** Identificador estable del usuario en ese emisor. */
	readonly sub: string
	/** Audiencia: el client id de la aplicación, solo o con otras audiencias de confianza. */
	readonly aud: string | readonly string[]
	/** Caducidad, en segundos desde 1970. */
	readonly exp: number
	/** Emisión, en segundos desde 1970. */
	readonly iat: number
	/** Momento de la autenticación, en segundos desde 1970, si el proveedor lo incluye. */
	readonly auth_time?: number
	/** El `nonce` de la petición de autorización; en un token de `refresh`, puede faltar. */
	readonly nonce?: unknown
	/** Parte autorizada: el client id cuando hay varias audiencias. */
	readonly azp?: string
	/**
	 * Cualquier otro claim, sin validar, como `email`, `email_verified` o `name`: léalos de
	 * `OAuthProfile`, que comprueba su tipo.
	 */
	readonly [claim: string]: unknown
}

/** What the claims of an ID token are checked against. */
export interface ClaimExpectations {
	readonly clientId: string
	/** Other audiences the client trusts besides its own id (OIDC Core §3.1.3.7, step 3). */
	readonly additionalAudiences: readonly string[]
	/** Validates `iss` and returns the issuer of the account (normalized), or throws. */
	readonly issuer: (iss: string, claims: Readonly<Record<string, unknown>>) => string
	/** Seconds, the current time. */
	readonly now: number
	/** Seconds of tolerance between clocks. */
	readonly skew: number
	/** The `nonce` sent; `undefined` for a refreshed token, which has none to compare. */
	readonly nonce?: string | undefined
	/** `max_age` sent, in seconds: `auth_time` becomes required and must be recent enough. */
	readonly maxAgeSeconds?: number | undefined
	/** The access token issued with the ID token, to check `at_hash` when present. */
	readonly accessToken?: string | undefined
	readonly alg: JwsAlgorithm
}

function numericDate(claims: Readonly<Record<string, unknown>>, name: string): number | undefined {
	const value = claims[name]
	if (value === undefined) return undefined
	if (typeof value !== 'number' || !Number.isFinite(value)) throw idTokenError('malformed', `${name} is not a NumericDate`)
	return value
}

/**
 * Validates the claims of an ID token whose signature already verified (OIDC Core §3.1.3.7): issuer,
 * audience and `azp`, expiry, issue time, `nbf`, `nonce`, `auth_time` with `max_age`, `sub` and
 * `at_hash`. Returns the claims and the issuer of the account.
 */
export async function validateClaims(claims: Readonly<Record<string, unknown>>, expected: ClaimExpectations): Promise<{ readonly claims: IdTokenClaims; readonly issuer: string }> {
	const iss = claims.iss
	if (typeof iss !== 'string' || iss.length === 0) throw idTokenError('issuer', 'iss is missing')
	const issuer = expected.issuer(iss, claims)
	const sub = claims.sub
	if (typeof sub !== 'string' || sub.length === 0 || sub.length > 255) throw idTokenError('subject', 'sub is missing or longer than 255 characters')
	const aud = claims.aud
	const audiences = typeof aud === 'string' ? [aud] : Array.isArray(aud) && aud.length > 0 && aud.every((value) => typeof value === 'string') ? (aud as string[]) : undefined
	if (!audiences) throw idTokenError('audience', 'aud is missing')
	if (!audiences.includes(expected.clientId)) throw idTokenError('audience', 'aud does not include the client id')
	if (audiences.some((value) => value !== expected.clientId && !expected.additionalAudiences.includes(value))) throw idTokenError('audience', 'aud includes an audience the client does not trust')
	const azp = claims.azp
	if (azp !== undefined && azp !== expected.clientId) throw idTokenError('azp', 'azp is not the client id')
	if (audiences.length > 1 && azp === undefined) throw idTokenError('azp', 'azp is required with several audiences')
	const exp = numericDate(claims, 'exp')
	const iat = numericDate(claims, 'iat')
	const nbf = numericDate(claims, 'nbf')
	const authTime = numericDate(claims, 'auth_time')
	if (exp === undefined) throw idTokenError('expired', 'exp is missing')
	if (iat === undefined) throw idTokenError('issued_in_future', 'iat is missing')
	if (expected.now - expected.skew >= exp) throw idTokenError('expired', 'the ID token has expired')
	if (iat > expected.now + expected.skew) throw idTokenError('issued_in_future', 'iat is in the future')
	if (nbf !== undefined && nbf > expected.now + expected.skew) throw idTokenError('not_yet_valid', 'nbf is in the future')
	if (expected.nonce !== undefined) {
		const nonce = claims.nonce
		if (typeof nonce !== 'string' || !timingSafeEqual(nonce, expected.nonce)) throw idTokenError('nonce', 'nonce does not match the transaction')
	}
	if (expected.maxAgeSeconds !== undefined) {
		if (authTime === undefined) throw idTokenError('auth_time', 'auth_time is required with max_age')
		if (expected.now - expected.skew > authTime + expected.maxAgeSeconds) throw idTokenError('auth_time', 'the authentication is older than max_age')
	}
	const atHash = claims.at_hash
	if (atHash !== undefined && expected.accessToken !== undefined) {
		const digest = new Uint8Array(await crypto.subtle.digest(claimHashOf(expected.alg), utf8(expected.accessToken)))
		if (typeof atHash !== 'string' || !timingSafeEqual(atHash, encodeBase64Url(digest.subarray(0, digest.length / 2)))) throw idTokenError('at_hash', 'at_hash does not match the access token')
	}
	return { claims: claims as IdTokenClaims, issuer }
}
