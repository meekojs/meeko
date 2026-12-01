// A minimal, strict and bounded CBOR (RFC 8949) decoder for the structures WebAuthn uses: the
// attestation object, COSE keys and authenticator extension outputs. It accepts only the CTAP2
// canonical subset: definite lengths, shortest-form heads, no tags, no floats, no duplicate map
// keys and integer or text map keys. Everything else is rejected, so a value has one encoding and
// a hostile input cannot make the parser allocate or recurse without limit.

/** A decoded CBOR value. Maps keep their keys, which are integers or text. */
export type CborValue = number | string | boolean | null | undefined | Uint8Array<ArrayBuffer> | CborValue[] | CborMap

/** A decoded CBOR map. */
export type CborMap = Map<number | string, CborValue>

/** Malformed or unsupported CBOR. The message names the problem, never the bytes. */
export class CborError extends Error {
	constructor(message: string) {
		super(message)
		this.name = 'CborError'
	}
}

/** Limits of one decoding. */
export interface CborLimits {
	/** Deepest nesting of arrays and maps. */
	readonly maxDepth: number
	/** Most items in one array or entries in one map. */
	readonly maxItems: number
}

const defaultLimits: CborLimits = { maxDepth: 8, maxItems: 256 }

const textDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

class Reader {
	offset: number
	constructor(
		readonly bytes: Uint8Array,
		offset: number,
		readonly limits: CborLimits,
	) {
		this.offset = offset
	}
	byte(): number {
		if (this.offset >= this.bytes.length) throw new CborError('Unexpected end of CBOR data')
		return this.bytes[this.offset++]!
	}
	take(length: number): Uint8Array<ArrayBuffer> {
		if (length > this.bytes.length - this.offset) throw new CborError('CBOR length exceeds the data')
		const slice = this.bytes.slice(this.offset, this.offset + length)
		this.offset += length
		return slice
	}
	/** The argument of a head, which must use the shortest form (RFC 8949 §4.2.1). */
	argument(info: number): number {
		if (info < 24) return info
		if (info === 24) {
			const value = this.byte()
			if (value < 24) throw new CborError('Non-canonical CBOR integer')
			return value
		}
		if (info === 25) {
			const value = (this.byte() << 8) | this.byte()
			if (value <= 0xff) throw new CborError('Non-canonical CBOR integer')
			return value
		}
		if (info === 26) {
			const value = ((this.byte() << 24) | (this.byte() << 16) | (this.byte() << 8) | this.byte()) >>> 0
			if (value <= 0xffff) throw new CborError('Non-canonical CBOR integer')
			return value
		}
		if (info === 27) {
			const high = ((this.byte() << 24) | (this.byte() << 16) | (this.byte() << 8) | this.byte()) >>> 0
			const low = ((this.byte() << 24) | (this.byte() << 16) | (this.byte() << 8) | this.byte()) >>> 0
			if (high === 0) throw new CborError('Non-canonical CBOR integer')
			// Beyond 2^53 a number loses precision: nothing in WebAuthn needs it.
			if (high > 0x1fffff) throw new CborError('CBOR integer out of range')
			return high * 0x100000000 + low
		}
		// 28-30 are reserved, 31 is the indefinite length, which CTAP2 canonical CBOR forbids.
		throw new CborError(info === 31 ? 'Indefinite-length CBOR is not allowed' : 'Reserved CBOR additional information')
	}
	value(depth: number): CborValue {
		const initial = this.byte()
		const major = initial >> 5
		const info = initial & 0x1f
		switch (major) {
			case 0:
				return this.argument(info)
			case 1:
				return -1 - this.argument(info)
			case 2:
				return this.take(this.argument(info))
			case 3: {
				const bytes = this.take(this.argument(info))
				try {
					return textDecoder.decode(bytes)
				} catch {
					throw new CborError('Invalid UTF-8 in a CBOR text string')
				}
			}
			case 4: {
				const length = this.items(info, depth)
				const items: CborValue[] = []
				for (let index = 0; index < length; index++) items.push(this.value(depth + 1))
				return items
			}
			case 5: {
				const length = this.items(info, depth)
				const map: CborMap = new Map()
				for (let index = 0; index < length; index++) {
					const key = this.value(depth + 1)
					if (typeof key !== 'number' && typeof key !== 'string') throw new CborError('CBOR map keys must be integers or text')
					if (map.has(key)) throw new CborError('Duplicate CBOR map key')
					map.set(key, this.value(depth + 1))
				}
				return map
			}
			case 6:
				throw new CborError('CBOR tags are not allowed')
			default: {
				// Major type 7: only false, true, null and undefined; floats and other simple values are refused.
				if (info === 20) return false
				if (info === 21) return true
				if (info === 22) return null
				if (info === 23) return undefined
				throw new CborError('Unsupported CBOR simple value or float')
			}
		}
	}
	private items(info: number, depth: number): number {
		if (depth >= this.limits.maxDepth) throw new CborError('CBOR nesting is too deep')
		const length = this.argument(info)
		if (length > this.limits.maxItems) throw new CborError('CBOR container has too many items')
		// Every item takes at least one byte: a length beyond the data is malformed, not a reason to allocate.
		if (length > this.bytes.length - this.offset) throw new CborError('CBOR length exceeds the data')
		return length
	}
}

/**
 * Decodes the CBOR item that starts at `offset` and returns it with the offset right after it, so a
 * caller can read an item followed by other data (the COSE key inside authenticator data).
 */
export function decodeCborPrefix(bytes: Uint8Array, offset = 0, limits: CborLimits = defaultLimits): { readonly value: CborValue; readonly end: number } {
	const reader = new Reader(bytes, offset, limits)
	const value = reader.value(0)
	return { value, end: reader.offset }
}

/** Decodes exactly one CBOR item: trailing bytes are an error. */
export function decodeCbor(bytes: Uint8Array, limits: CborLimits = defaultLimits): CborValue {
	const { value, end } = decodeCborPrefix(bytes, 0, limits)
	if (end !== bytes.length) throw new CborError('Trailing bytes after the CBOR item')
	return value
}

/** Whether a decoded value is a CBOR map. */
export function isCborMap(value: CborValue): value is CborMap {
	return value instanceof Map
}

/** Whether a decoded value is a CBOR byte string. */
export function isCborBytes(value: CborValue): value is Uint8Array<ArrayBuffer> {
	return value instanceof Uint8Array
}
