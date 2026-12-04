// Well-formed Unicode: a string without unpaired surrogates. `JSON.stringify` writes an unpaired
// surrogate as an escape (`"\ud800"`) that strict decoders refuse, Redis's Lua `cjson` among them,
// and UTF-8 encoders replace it with U+FFFD, so such a string cannot round-trip through a store.

const unpairedSurrogate = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/

type WellFormedCheck = (this: string) => boolean

/** `String.prototype.isWellFormed` (ES2024: Node 20, current Workers), or `undefined` in an older runtime. */
const nativeCheck = (String.prototype as { isWellFormed?: WellFormedCheck }).isWellFormed

/** @internal Whether `value` has no unpaired surrogate. */
export function isWellFormedText(value: string): boolean {
	return typeof nativeCheck === 'function' ? nativeCheck.call(value) : !unpairedSurrogate.test(value)
}
