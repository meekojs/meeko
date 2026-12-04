// Unpadded base64url for the browser helpers. The server has its own copy: this entry never
// imports server modules.

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** Encodes bytes as unpadded base64url. */
export function toBase64Url(input: ArrayBuffer | ArrayBufferView): string {
	const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
	let output = ''
	let index = 0
	for (; index + 2 < bytes.length; index += 3) {
		const value = (bytes[index]! << 16) | (bytes[index + 1]! << 8) | bytes[index + 2]!
		output += alphabet[value >> 18]! + alphabet[(value >> 12) & 63]! + alphabet[(value >> 6) & 63]! + alphabet[value & 63]!
	}
	const remaining = bytes.length - index
	if (remaining === 1) {
		const value = bytes[index]! << 16
		output += alphabet[value >> 18]! + alphabet[(value >> 12) & 63]!
	} else if (remaining === 2) {
		const value = (bytes[index]! << 16) | (bytes[index + 1]! << 8)
		output += alphabet[value >> 18]! + alphabet[(value >> 12) & 63]! + alphabet[(value >> 6) & 63]!
	}
	return output
}

/**
 * Decodes unpadded base64url into a fresh `ArrayBuffer`, as `parseCreationOptionsFromJSON` does.
 * Padding is tolerated; any other character throws `TypeError`.
 */
export function fromBase64Url(value: string): ArrayBuffer {
	if (typeof value !== 'string') throw new TypeError('Expected a base64url string')
	const text = value.replace(/=+$/, '')
	if (text.length % 4 === 1) throw new TypeError('Invalid base64url length')
	const output = new Uint8Array(Math.floor((text.length * 3) / 4))
	let buffer = 0
	let bits = 0
	let offset = 0
	for (let index = 0; index < text.length; index++) {
		const digit = alphabet.indexOf(text[index]!)
		if (digit < 0) throw new TypeError('Invalid base64url character')
		buffer = ((buffer << 6) | digit) & 0xffffff
		bits += 6
		if (bits >= 8) {
			bits -= 8
			output[offset++] = (buffer >> bits) & 0xff
		}
	}
	return output.buffer
}
