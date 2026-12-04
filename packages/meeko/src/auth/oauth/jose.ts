import { decodeBase64Url, decodeUtf8, utf8 } from './encoding'
import { idTokenError } from './errors'
import { isJsonObject } from './http'

/**
 * Algoritmo de firma JWS que acepta la verificación de ID tokens: RSA PKCS#1 v1.5 (`RS256`,
 * `RS384`, `RS512`), RSA-PSS (`PS256`, `PS384`, `PS512`), ECDSA con P-256 y P-384 (`ES256`,
 * `ES384`) y Ed25519 (`EdDSA`). `none` y los HMAC (`HS*`) se rechazan siempre: un cliente OAuth no
 * debe aceptar un token firmado con su propio secreto ni sin firmar.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import { oidc, type JwsAlgorithm } from "@meekojs/meeko/auth";
 *
 * const algorithms: readonly JwsAlgorithm[] = ["ES256", "RS256"];
 * export const provider = oidc({ issuer: "https://id.example.com", clientId: "app", clientSecret: "secret", algorithms });
 * ```
 */
export type JwsAlgorithm = 'RS256' | 'RS384' | 'RS512' | 'PS256' | 'PS384' | 'PS512' | 'ES256' | 'ES384' | 'EdDSA'

interface AlgorithmSpec {
	readonly kty: 'RSA' | 'EC' | 'OKP'
	readonly crv?: 'P-256' | 'P-384' | 'Ed25519'
	readonly importParams: RsaHashedImportParams | EcKeyImportParams | Algorithm
	readonly verifyParams: AlgorithmIdentifier | RsaPssParams | EcdsaParams
	/** Hash of `at_hash`: the one of the signature, SHA-512 for Ed25519 (OIDC Core §3.1.3.6). */
	readonly hash: 'SHA-256' | 'SHA-384' | 'SHA-512'
	/** Exact signature length in bytes, for the fixed-size ones. */
	readonly signatureBytes?: number
}

const algorithms: Readonly<Record<JwsAlgorithm, AlgorithmSpec>> = {
	RS256: { kty: 'RSA', importParams: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, verifyParams: { name: 'RSASSA-PKCS1-v1_5' }, hash: 'SHA-256' },
	RS384: { kty: 'RSA', importParams: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-384' }, verifyParams: { name: 'RSASSA-PKCS1-v1_5' }, hash: 'SHA-384' },
	RS512: { kty: 'RSA', importParams: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512' }, verifyParams: { name: 'RSASSA-PKCS1-v1_5' }, hash: 'SHA-512' },
	PS256: { kty: 'RSA', importParams: { name: 'RSA-PSS', hash: 'SHA-256' }, verifyParams: { name: 'RSA-PSS', saltLength: 32 }, hash: 'SHA-256' },
	PS384: { kty: 'RSA', importParams: { name: 'RSA-PSS', hash: 'SHA-384' }, verifyParams: { name: 'RSA-PSS', saltLength: 48 }, hash: 'SHA-384' },
	PS512: { kty: 'RSA', importParams: { name: 'RSA-PSS', hash: 'SHA-512' }, verifyParams: { name: 'RSA-PSS', saltLength: 64 }, hash: 'SHA-512' },
	ES256: { kty: 'EC', crv: 'P-256', importParams: { name: 'ECDSA', namedCurve: 'P-256' }, verifyParams: { name: 'ECDSA', hash: 'SHA-256' }, hash: 'SHA-256', signatureBytes: 64 },
	ES384: { kty: 'EC', crv: 'P-384', importParams: { name: 'ECDSA', namedCurve: 'P-384' }, verifyParams: { name: 'ECDSA', hash: 'SHA-384' }, hash: 'SHA-384', signatureBytes: 96 },
	EdDSA: { kty: 'OKP', crv: 'Ed25519', importParams: { name: 'Ed25519' }, verifyParams: { name: 'Ed25519' }, hash: 'SHA-512', signatureBytes: 64 },
}

/** Every algorithm the client can verify, in the order of preference of a default allowlist. */
export const supportedAlgorithms: readonly JwsAlgorithm[] = Object.keys(algorithms) as JwsAlgorithm[]

/** Whether a value names a supported algorithm. */
export function isSupportedAlgorithm(value: unknown): value is JwsAlgorithm {
	return typeof value === 'string' && Object.hasOwn(algorithms, value)
}

/** Largest compact JWS accepted: generous for Entra ID tokens with group claims, still bounded. */
export const maxJwsLength = 64 * 1024

/** A parsed compact JWS, not yet verified. */
export interface ParsedJws {
	readonly header: Readonly<Record<string, unknown>>
	readonly payload: Readonly<Record<string, unknown>>
	readonly alg: JwsAlgorithm
	readonly kid: string | undefined
	/** `<header>.<payload>` as ASCII bytes: what the signature covers. */
	readonly signingInput: Uint8Array<ArrayBuffer>
	readonly signature: Uint8Array<ArrayBuffer>
}

function decodeJsonPart(part: string, what: string): Record<string, unknown> {
	const bytes = decodeBase64Url(part)
	const text = bytes && decodeUtf8(bytes)
	if (text === undefined) throw idTokenError('malformed', `${what} is not base64url UTF-8`)
	let value: unknown
	try {
		value = JSON.parse(text)
	} catch {
		throw idTokenError('malformed', `${what} is not JSON`)
	}
	if (!isJsonObject(value)) throw idTokenError('malformed', `${what} is not a JSON object`)
	return value
}

/**
 * Parses a compact JWS (`header.payload.signature`) and checks its header: a JWE (five parts), an
 * unsigned token, an unknown or unsupported `alg` (`none`, `HS*`), a `crit` header, an unencoded
 * payload (`b64: false`) and a `typ` other than `JWT` are rejected. Keys embedded in the header
 * (`jwk`, `jku`, `x5u`, `x5c`) are never used: only the provider's JWKS chooses the key.
 */
export function parseJws(token: unknown): ParsedJws {
	if (typeof token !== 'string' || token.length === 0) throw idTokenError('malformed', 'the ID token is not a string')
	if (token.length > maxJwsLength) throw idTokenError('malformed', `the ID token is longer than ${maxJwsLength} characters`)
	const parts = token.split('.')
	if (parts.length !== 3) throw idTokenError('malformed', `a compact JWS has 3 parts, not ${parts.length}`)
	const [headerPart, payloadPart, signaturePart] = parts as [string, string, string]
	const header = decodeJsonPart(headerPart, 'the JOSE header')
	const alg = header.alg
	if (typeof alg !== 'string') throw idTokenError('malformed', 'the JOSE header has no alg')
	if (!isSupportedAlgorithm(alg)) throw idTokenError('algorithm', `alg ${alg.slice(0, 16)} is not accepted`)
	if (header.crit !== undefined) throw idTokenError('malformed', 'crit header parameters are not supported')
	if (header.b64 !== undefined) throw idTokenError('malformed', 'unencoded payloads are not supported')
	if (header.enc !== undefined) throw idTokenError('malformed', 'encrypted ID tokens are not supported')
	if (header.typ !== undefined && (typeof header.typ !== 'string' || header.typ.toLowerCase() !== 'jwt')) throw idTokenError('type', 'typ is not JWT')
	const kid = header.kid
	if (kid !== undefined && (typeof kid !== 'string' || kid.length === 0 || kid.length > 256)) throw idTokenError('malformed', 'kid is not a short string')
	const payload = decodeJsonPart(payloadPart, 'the payload')
	const signature = decodeBase64Url(signaturePart)
	if (!signature || signature.byteLength === 0) throw idTokenError('malformed', 'the signature is not base64url')
	return { header, payload, alg, kid, signingInput: utf8(`${headerPart}.${payloadPart}`), signature: signature as Uint8Array<ArrayBuffer> }
}

/** A public JWK from a JWKS, as published (only the members the client reads). */
export interface PublicJwk {
	readonly kty: string
	readonly kid?: string
	readonly use?: string
	readonly alg?: string
	readonly key_ops?: readonly string[]
	readonly crv?: string
	readonly n?: string
	readonly e?: string
	readonly x?: string
	readonly y?: string
}

/** Smallest RSA modulus accepted, in bits (NIST SP 800-131A). */
const minRsaBits = 2048

/**
 * Whether a JWK may verify a token signed with `alg`: its `kty` and `crv` match the algorithm, its
 * `use` (if any) is `sig`, its `key_ops` (if any) include `verify`, its `alg` (if any) is the same
 * and it carries no private members.
 */
export function keyAccepts(jwk: PublicJwk, alg: JwsAlgorithm): boolean {
	const spec = algorithms[alg]
	if (jwk.kty !== spec.kty) return false
	if (spec.crv !== undefined && jwk.crv !== spec.crv) return false
	if (jwk.use !== undefined && jwk.use !== 'sig') return false
	if (jwk.key_ops !== undefined && !(Array.isArray(jwk.key_ops) && jwk.key_ops.includes('verify'))) return false
	if (jwk.alg !== undefined && jwk.alg !== alg) return false
	const record = jwk as unknown as Record<string, unknown>
	if (record.d !== undefined || record.p !== undefined || record.k !== undefined) return false
	if (spec.kty === 'RSA') {
		const modulus = typeof jwk.n === 'string' ? decodeBase64Url(jwk.n) : undefined
		if (!modulus || typeof jwk.e !== 'string' || !decodeBase64Url(jwk.e)) return false
		// Leading zero bytes do not count towards the size of the modulus.
		let start = 0
		while (start < modulus.length && modulus[start] === 0) start++
		if ((modulus.length - start) * 8 < minRsaBits) return false
	} else if (typeof jwk.x !== 'string' || (spec.kty === 'EC' && typeof jwk.y !== 'string')) {
		return false
	}
	return true
}

/** Imports only the public members of a JWK, as a verification key for `alg`. */
export async function importVerificationKey(jwk: PublicJwk, alg: JwsAlgorithm): Promise<CryptoKey> {
	const spec = algorithms[alg]
	const publicOnly: JsonWebKey = spec.kty === 'RSA' ? { kty: 'RSA', n: jwk.n!, e: jwk.e! } : spec.kty === 'EC' ? { kty: 'EC', crv: jwk.crv!, x: jwk.x!, y: jwk.y! } : { kty: 'OKP', crv: jwk.crv!, x: jwk.x! }
	return crypto.subtle.importKey('jwk', publicOnly, spec.importParams, false, ['verify'])
}

/** Verifies the signature of a parsed JWS with one key. `false` on a bad signature or an unusable key. */
export async function verifySignature(jws: ParsedJws, key: CryptoKey): Promise<boolean> {
	const spec = algorithms[jws.alg]
	if (spec.signatureBytes !== undefined && jws.signature.byteLength !== spec.signatureBytes) return false
	try {
		return await crypto.subtle.verify(spec.verifyParams, key, jws.signature, jws.signingInput)
	} catch {
		return false
	}
}

/** The hash of `at_hash` for an algorithm. */
export function claimHashOf(alg: JwsAlgorithm): 'SHA-256' | 'SHA-384' | 'SHA-512' {
	return algorithms[alg].hash
}
