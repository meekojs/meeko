// RFC 4648 base32 (the alphabet of `otpauth://` secrets), without padding.

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const values: ReadonlyMap<string, number> = new Map([...alphabet].map((character, index) => [character, index]))

/** `bytes` in uppercase RFC 4648 base32, without `=` padding. */
export function encodeBase32(bytes: Uint8Array): string {
	let output = ''
	let buffer = 0
	let bits = 0
	for (const byte of bytes) {
		buffer = (buffer << 8) | byte
		bits += 8
		while (bits >= 5) {
			output += alphabet[(buffer >>> (bits - 5)) & 31]!
			bits -= 5
		}
		// Only the low `bits` bits are pending; dropping the rest keeps `buffer` small.
		buffer &= (1 << bits) - 1
	}
	if (bits > 0) output += alphabet[(buffer << (5 - bits)) & 31]!
	return output
}

/**
 * The bytes of an RFC 4648 base32 text, or `undefined` when it is not one. Case, spaces, hyphens and
 * trailing `=` padding are ignored, as authenticator apps and people write secrets that way. Leftover
 * bits that are not zero (a truncated or altered secret) make the text invalid.
 */
export function decodeBase32(text: string): Uint8Array<ArrayBuffer> | undefined {
	const clean = text.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase()
	const bytes: number[] = []
	let buffer = 0
	let bits = 0
	for (const character of clean) {
		const value = values.get(character)
		if (value === undefined) return undefined
		buffer = (buffer << 5) | value
		bits += 5
		if (bits >= 8) {
			bytes.push((buffer >>> (bits - 8)) & 255)
			bits -= 8
		}
		buffer &= (1 << bits) - 1
	}
	// RFC 4648 §3.5: the pad bits of a canonical encoding are zero, and never a whole character.
	if (bits >= 5 || buffer !== 0) return undefined
	return new Uint8Array(bytes)
}
