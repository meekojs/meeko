import { encodeBase64Url } from '../../server/runtime/base64url'

export { encodeBase64Url }

const base64UrlPattern = /^[A-Za-z0-9_-]*$/
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const decodeTable = new Int16Array(128).fill(-1)
for (let index = 0; index < alphabet.length; index++) decodeTable[alphabet.charCodeAt(index)] = index

/**
 * Strict unpadded base64url (RFC 4648 §5, as JOSE requires): no padding, no whitespace, no `+` or
 * `/`, and no non-zero bits after the last full byte, so each value has a single encoding.
 * `undefined` for anything else.
 */
export function decodeBase64Url(value: string): Uint8Array | undefined {
	if (!base64UrlPattern.test(value) || value.length % 4 === 1) return undefined
	const bytes = new Uint8Array(Math.floor((value.length * 3) / 4))
	let buffer = 0
	let bits = 0
	let offset = 0
	for (let index = 0; index < value.length; index++) {
		buffer = (buffer << 6) | decodeTable[value.charCodeAt(index)]!
		bits += 6
		if (bits >= 8) {
			bits -= 8
			bytes[offset++] = (buffer >> bits) & 0xff
		}
	}
	// The leftover bits must be zero: `AB` and `AC` must not decode to the same byte.
	if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0) return undefined
	return bytes
}

const encoder = new TextEncoder()
const strictDecoder = new TextDecoder('utf-8', { fatal: true })

/** UTF-8 bytes of a string. */
export function utf8(value: string): Uint8Array<ArrayBuffer> {
	return encoder.encode(value)
}

/** Strict UTF-8 text of some bytes, or `undefined` if they are not valid UTF-8. */
export function decodeUtf8(bytes: Uint8Array): string | undefined {
	try {
		return strictDecoder.decode(bytes)
	} catch {
		return undefined
	}
}

/** `byteLength` random bytes from Web Crypto, as unpadded base64url. */
export function randomToken(byteLength = 32): string {
	return encodeBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)))
}

/**
 * Compares two strings in time that depends only on their lengths, never on where they differ.
 * Different lengths are unequal, after the same loop over the longest one.
 */
export function timingSafeEqual(a: string, b: string): boolean {
	const left = encoder.encode(a)
	const right = encoder.encode(b)
	const length = Math.max(left.length, right.length)
	let difference = left.length ^ right.length
	for (let index = 0; index < length; index++) difference |= (left[index] ?? 0) ^ (right[index] ?? 0)
	return difference === 0
}

/** SHA-256 of a string as unpadded base64url: the PKCE `S256` challenge of a verifier. */
export async function sha256Base64Url(value: string): Promise<string> {
	return encodeBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(value))))
}

/**
 * `application/x-www-form-urlencoded` serialization of one value (spaces as `+`, everything but
 * `*-._` and alphanumerics percent-encoded), as RFC 6749 §2.3.1 requires for the client id and
 * secret of HTTP Basic authentication.
 */
export function formUrlEncode(value: string): string {
	return new URLSearchParams({ v: value }).toString().slice(2)
}

/** Standard base64 of an ASCII string, for an `Authorization: Basic` header. */
export function base64Ascii(value: string): string {
	return btoa(value)
}
