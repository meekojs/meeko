/**
 * Whether `left` and `right` are the same string or the same bytes, in a time that depends only on
 * their lengths, never on where they differ: the single comparison of secrets (CSRF tokens, OAuth
 * state, digests) for every runtime. The length is not secret. Strings compare by UTF-16 unit, so
 * no encoding makes two different strings equal. Any other value, or a string against bytes, is
 * unequal: an absent secret never matches.
 */
export function timingSafeEqual(left: string | Uint8Array | null | undefined, right: string | Uint8Array | null | undefined): boolean {
	if (typeof left === 'string' && typeof right === 'string') return sameUnits(left.length, right.length, (index) => left.charCodeAt(index) ^ right.charCodeAt(index))
	if (left instanceof Uint8Array && right instanceof Uint8Array) return sameUnits(left.length, right.length, (index) => left[index]! ^ right[index]!)
	return false
}

/** Accumulates every difference, without an early exit once the lengths match. */
function sameUnits(leftLength: number, rightLength: number, differenceAt: (index: number) => number): boolean {
	if (leftLength !== rightLength) return false
	let difference = 0
	for (let index = 0; index < leftLength; index++) difference |= differenceAt(index)
	return difference === 0
}
