// Byte helpers of the auth building blocks: randomness, SHA-256 and constant-time comparison, all on
// Web Crypto so `@meekojs/meeko/auth` stays portable (Node, Bun, Deno, Workers, browsers).

import { encodeBase64Url } from '../../server/runtime/base64url'

const encoder = new TextEncoder()

/** The UTF-8 bytes of `text`. */
export function utf8(text: string): Uint8Array<ArrayBuffer> {
	return encoder.encode(text)
}

/** `length` bytes from the platform's CSPRNG. */
export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(length)
	// getRandomValues fills at most 65536 bytes per call; every caller here asks for far fewer.
	crypto.getRandomValues(bytes)
	return bytes
}

/** The SHA-256 digest of `input` (a text is hashed as UTF-8). */
export async function sha256(input: string | Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
	const bytes = typeof input === 'string' ? utf8(input) : input
	return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
}

/** The SHA-256 digest of `input` in unpadded base64url: 43 characters. */
export async function sha256Base64Url(input: string | Uint8Array<ArrayBuffer>): Promise<string> {
	return encodeBase64Url(await sha256(input))
}

/**
 * Whether `a` and `b` hold the same bytes, in a time that depends only on their lengths. Callers
 * compare digests of a fixed length, so the length itself is never a secret.
 */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false
	let difference = 0
	for (let index = 0; index < a.length; index++) difference |= a[index]! ^ b[index]!
	return difference === 0
}
