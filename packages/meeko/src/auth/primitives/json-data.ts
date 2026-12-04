// Strict JSON for the small payloads that auth records carry: plain objects, arrays, strings,
// finite numbers, booleans and null. `JSON.stringify` alone would silently drop `undefined`,
// functions and symbols, or turn `NaN` into `null`, so a value is checked before it is stored.

/** A JSON value, as stored and read back. */
export type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue }

/** A JSON object. */
export type JsonObject = { readonly [key: string]: JsonValue }

/** Nesting limit of a payload, which also stops a cyclic value. */
const maxDepth = 16

function checkValue(value: unknown, depth: number, label: string): void {
	if (value === null || typeof value === 'string' || typeof value === 'boolean') return
	if (typeof value === 'number') {
		if (Number.isFinite(value)) return
	} else if (typeof value === 'object' && depth < maxDepth) {
		if (Array.isArray(value)) {
			for (const item of value) checkValue(item, depth + 1, label)
			return
		}
		const prototype = Object.getPrototypeOf(value) as unknown
		if (prototype === Object.prototype || prototype === null) {
			for (const item of Object.values(value)) checkValue(item, depth + 1, label)
			return
		}
	}
	throw new TypeError(`${label} must be a plain JSON object: strings, finite numbers, booleans, null, arrays and plain objects, at most ${maxDepth} levels deep`)
}

/**
 * Serializes `value`, a plain JSON object, in at most `maxBytes` UTF-8 bytes.
 * @throws {TypeError} If `value` is not a plain JSON object.
 * @throws {RangeError} If the serialized value is longer than `maxBytes`.
 */
export function serializeJsonObject(value: unknown, maxBytes: number, label: string): string {
	if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label} must be a plain JSON object`)
	checkValue(value, 0, label)
	const text = JSON.stringify(value)
	if (new TextEncoder().encode(text).length > maxBytes) throw new RangeError(`${label} must serialize to at most ${maxBytes} bytes of JSON`)
	return text
}

/** The JSON object of a stored text, or `undefined` when the text is not one. */
export function parseJsonObject(text: string): JsonObject | undefined {
	let value: unknown
	try {
		value = JSON.parse(text) as unknown
	} catch {
		return undefined
	}
	return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : undefined
}
