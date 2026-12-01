import { encodeBase64Url } from '../../server/runtime/base64url'

export { encodeBase64Url }

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const values = new Int8Array(128).fill(-1)
for (let index = 0; index < alphabet.length; index++) values[alphabet.charCodeAt(index)] = index

/**
 * Strict unpadded base64url: only the canonical encoding of some bytes is accepted (no padding,
 * no whitespace, no other alphabet, zero trailing bits), so one value has one meaning. Returns
 * `undefined` for anything else, including strings longer than `maxBytes` once decoded.
 */
export function decodeBase64Url(value: unknown, maxBytes: number): Uint8Array<ArrayBuffer> | undefined {
	if (typeof value !== 'string') return undefined
	const length = value.length
	if (length % 4 === 1 || Math.floor((length * 3) / 4) > maxBytes) return undefined
	const output = new Uint8Array(Math.floor((length * 3) / 4))
	let buffer = 0
	let bits = 0
	let offset = 0
	for (let index = 0; index < length; index++) {
		const code = value.charCodeAt(index)
		const digit = code < 128 ? values[code]! : -1
		if (digit < 0) return undefined
		buffer = ((buffer << 6) | digit) & 0xffffff
		bits += 6
		if (bits >= 8) {
			bits -= 8
			output[offset++] = (buffer >> bits) & 0xff
		}
	}
	// Leftover bits must be zero: `AB` and `AC` cannot both decode to the same byte.
	if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0) return undefined
	return output
}

/** Compares two byte strings without an early exit on the first difference. The length is not secret. */
export function timingSafeEqual(left: Uint8Array, right: Uint8Array): boolean {
	if (left.length !== right.length) return false
	let difference = 0
	for (let index = 0; index < left.length; index++) difference |= left[index]! ^ right[index]!
	return difference === 0
}

/** Concatenates byte strings into a fresh buffer that Web Crypto accepts. */
export function concatBytes(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
	const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
	let offset = 0
	for (const part of parts) {
		output.set(part, offset)
		offset += part.length
	}
	return output
}

/** SHA-256 with Web Crypto. */
export async function sha256(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
	return new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))
}

/** Fresh random bytes from the platform CSPRNG. */
export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
	return crypto.getRandomValues(new Uint8Array(length))
}

const utf8Encoder = new TextEncoder()

/** UTF-8 bytes of a string. */
export function utf8(value: string): Uint8Array<ArrayBuffer> {
	return utf8Encoder.encode(value)
}

/** Strict UTF-8 decoding: `undefined` on an invalid sequence instead of replacement characters. */
export function decodeUtf8(bytes: Uint8Array): string | undefined {
	try {
		return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
	} catch {
		return undefined
	}
}
