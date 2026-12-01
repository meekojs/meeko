import type { CborMap } from './cbor'

import { encodeBase64Url } from './bytes'
import { CborError, decodeCbor, isCborBytes, isCborMap } from './cbor'
import { WebAuthnError } from './errors'

/**
 * Algoritmos COSE que Meeko verifica: `-7` ES256 (ECDSA P-256 con SHA-256), `-8` EdDSA (Ed25519) y
 * `-257` RS256 (RSASSA-PKCS1-v1_5 con SHA-256), los que piden los navegadores y los gestores de
 * passkeys.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * import type { WebAuthnAlgorithm } from "@meekojs/meeko/auth";
 *
 * const algorithms: WebAuthnAlgorithm[] = [-8, -7, -257];
 * ```
 */
export type WebAuthnAlgorithm = -7 | -8 | -257

/** Every supported algorithm, in the order the options offer them by default. */
export const supportedAlgorithms: readonly WebAuthnAlgorithm[] = [-8, -7, -257]

const minRsaBits = 2048
const maxRsaBits = 8192

/** Largest COSE public key accepted: an RSA-8192 key with its exponent and labels fits easily. */
export const maxPublicKeyBytes = 2048

/** A COSE public key checked for one of the supported algorithms and imported into Web Crypto. */
export interface ParsedPublicKey {
	readonly algorithm: WebAuthnAlgorithm
	readonly key: CryptoKey
}

function invalidKey(message: string): WebAuthnError {
	return new WebAuthnError('WEBAUTHN_INVALID_PUBLIC_KEY', message)
}

function integerLabel(map: CborMap, label: number): number | undefined {
	const value = map.get(label)
	return typeof value === 'number' ? value : undefined
}

function bytesLabel(map: CborMap, label: number): Uint8Array<ArrayBuffer> | undefined {
	const value = map.get(label)
	return value !== undefined && isCborBytes(value) ? value : undefined
}

/** Whether `alg` is one of the supported COSE algorithms. */
export function isSupportedAlgorithm(alg: unknown): alg is WebAuthnAlgorithm {
	return alg === -7 || alg === -8 || alg === -257
}

/**
 * Parses and validates a COSE_Key map (RFC 9052/9053, RFC 8230) and imports it with Web Crypto:
 * EC2 on P-256 for ES256, OKP on Ed25519 for EdDSA and RSA of 2048 to 8192 bits for RS256. Web
 * Crypto refuses an EC point that is not on the curve.
 */
export async function importCoseKey(map: CborMap, allowed: readonly WebAuthnAlgorithm[] = supportedAlgorithms): Promise<ParsedPublicKey> {
	const kty = integerLabel(map, 1)
	const alg = integerLabel(map, 3)
	if (!isSupportedAlgorithm(alg) || !allowed.includes(alg)) throw new WebAuthnError('WEBAUTHN_UNSUPPORTED_ALGORITHM', 'Credential public key uses an unsupported COSE algorithm')
	try {
		if (alg === -7) {
			const x = bytesLabel(map, -2)
			const y = bytesLabel(map, -3)
			if (kty !== 2) throw invalidKey('ES256 requires an EC2 key')
			if (integerLabel(map, -1) !== 1) throw invalidKey('ES256 requires the P-256 curve')
			// A compressed point (y as a boolean) is not allowed in WebAuthn credential keys.
			if (x?.length !== 32 || y?.length !== 32) throw invalidKey('P-256 coordinates must be 32 bytes')
			const raw = new Uint8Array(65)
			raw[0] = 0x04
			raw.set(x, 1)
			raw.set(y, 33)
			return { algorithm: alg, key: await crypto.subtle.importKey('raw', raw, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']) }
		}
		if (alg === -8) {
			const x = bytesLabel(map, -2)
			if (kty !== 1) throw invalidKey('EdDSA requires an OKP key')
			if (integerLabel(map, -1) !== 6) throw invalidKey('EdDSA requires the Ed25519 curve')
			if (x?.length !== 32) throw invalidKey('Ed25519 keys must be 32 bytes')
			return { algorithm: alg, key: await crypto.subtle.importKey('raw', x, { name: 'Ed25519' }, false, ['verify']) }
		}
		const n = bytesLabel(map, -1)
		const e = bytesLabel(map, -2)
		if (kty !== 3) throw invalidKey('RS256 requires an RSA key')
		if (!n || !e) throw invalidKey('RSA keys need a modulus and an exponent')
		if (n[0] === 0 || e[0] === 0) throw invalidKey('RSA integers must not have leading zeros')
		const bits = n.length * 8 - Math.clz32(n[0]!) + 24
		if (bits < minRsaBits || bits > maxRsaBits) throw invalidKey(`RSA modulus must have between ${minRsaBits} and ${maxRsaBits} bits`)
		// A small odd public exponent (3 to 2^32 - 1); 65537 in practice.
		if (e.length > 4 || (e[e.length - 1]! & 1) === 0 || (e.length === 1 && e[0]! < 3)) throw invalidKey('Invalid RSA public exponent')
		const jwk: JsonWebKey = { kty: 'RSA', n: encodeBase64Url(n), e: encodeBase64Url(e), alg: 'RS256', ext: true }
		return { algorithm: alg, key: await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']) }
	} catch (error) {
		if (error instanceof WebAuthnError) throw error
		// Web Crypto rejects points off the curve and malformed keys: the reason stays internal.
		throw invalidKey('Credential public key was rejected by Web Crypto')
	}
}

/** Decodes the stored COSE bytes of a credential and imports the key. */
export async function importStoredCoseKey(bytes: Uint8Array, allowed?: readonly WebAuthnAlgorithm[]): Promise<ParsedPublicKey> {
	let map
	try {
		map = decodeCbor(bytes)
	} catch (error) {
		if (error instanceof CborError) throw invalidKey(`Stored public key is not valid CBOR: ${error.message}`)
		throw error
	}
	if (!isCborMap(map)) throw invalidKey('Stored public key is not a COSE map')
	return importCoseKey(map, allowed)
}

/**
 * Converts a strict DER `ECDSA-Sig-Value` (`SEQUENCE { INTEGER r, INTEGER s }`) into the raw
 * `r ‖ s` form Web Crypto verifies, each half `size` bytes. Long-form lengths, negative or
 * zero-padded integers, zero values and trailing bytes are refused.
 */
export function derToRawEcdsa(der: Uint8Array, size = 32): Uint8Array<ArrayBuffer> | undefined {
	// SEQUENCE of two INTEGERs of at most size + 1 bytes: always short-form lengths for P-256.
	if (der.length < 8 || der[0] !== 0x30 || der[1] !== der.length - 2 || der[1]! > 0x7f) return undefined
	const raw = new Uint8Array(size * 2)
	let offset = 2
	for (let part = 0; part < 2; part++) {
		if (der[offset] !== 0x02) return undefined
		const length = der[offset + 1]!
		offset += 2
		if (length === 0 || length > size + 1 || offset + length > der.length) return undefined
		const first = der[offset]!
		// Negative integers are invalid; a leading zero is only allowed before a byte with the top bit set.
		if (first & 0x80) return undefined
		if (first === 0 && (length === 1 || (der[offset + 1]! & 0x80) === 0)) return undefined
		const value = der.subarray(first === 0 ? offset + 1 : offset, offset + length)
		if (value.length > size) return undefined
		raw.set(value, part * size + size - value.length)
		offset += length
	}
	if (offset !== der.length) return undefined
	const zero = (half: Uint8Array) => half.every((byte) => byte === 0)
	if (zero(raw.subarray(0, size)) || zero(raw.subarray(size))) return undefined
	return raw
}

/** Verifies a WebAuthn signature over `data` with an imported key. Malformed signatures are invalid. */
export async function verifySignature(publicKey: ParsedPublicKey, signature: Uint8Array, data: Uint8Array<ArrayBuffer>): Promise<boolean> {
	try {
		if (publicKey.algorithm === -7) {
			const raw = derToRawEcdsa(signature)
			return raw !== undefined && (await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey.key, raw, data))
		}
		if (publicKey.algorithm === -8) return signature.length === 64 && (await crypto.subtle.verify({ name: 'Ed25519' }, publicKey.key, new Uint8Array(signature), data))
		const modulusBytes = ((publicKey.key.algorithm as RsaHashedKeyAlgorithm).modulusLength + 7) >> 3
		return signature.length === modulusBytes && (await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, publicKey.key, new Uint8Array(signature), data))
	} catch {
		return false
	}
}
