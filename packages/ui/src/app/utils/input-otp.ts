// The logic of <UIInputOTP>: which characters a code accepts, how a typed or pasted text becomes the value, how the
// slots are grouped and which slot the caret of the real <input> is in. The component only paints it.

/** What a code is made of: `numeric` (0 to 9) or `alphanumeric` (letters and digits). */
export type InputOTPType = 'numeric' | 'alphanumeric'

/** The default length of a code. */
export const otpDefaultLength = 6

const classes: Record<InputOTPType, string> = { numeric: '[0-9]', alphanumeric: '[A-Za-z0-9]' }

/**
 * The expression of one character of a code: the `pattern` of the component when it is a valid regular expression,
 * otherwise the class of its `type`. A code never fails to render over a bad pattern.
 */
export function otpCharacterSource(type: InputOTPType = 'numeric', pattern?: string): string {
	if (pattern !== undefined && pattern !== '') {
		try {
			new RegExp(`^(?:${pattern})$`, 'u')
			return pattern
		} catch {
			// Not an expression: the type decides.
		}
	}
	return classes[type]
}

/** Whether one character belongs in the code, for the `type` and the `pattern` of the component. */
export function otpAccepts(type: InputOTPType = 'numeric', pattern?: string): (character: string) => boolean {
	const expression = new RegExp(`^(?:${otpCharacterSource(type, pattern)})$`, 'u')
	return (character) => expression.test(character)
}

/** The `pattern` of the native input: `length` characters of the expression of the code. */
export const otpNativePattern = (length: number, type: InputOTPType = 'numeric', pattern?: string): string => `${otpCharacterSource(type, pattern)}{${length}}`

/** The virtual keyboard of a code: digits for `numeric`, text for `alphanumeric`. */
export const otpInputMode = (type: InputOTPType = 'numeric'): 'numeric' | 'text' => (type === 'numeric' ? 'numeric' : 'text')

/** The characters of `text` that the code accepts, in order, cut at `length`. */
export function otpClean(text: string, accepts: (character: string) => boolean, length: number): string {
	let result = ''
	for (const character of text) {
		if (!accepts(character)) continue
		result += character
		if (result.length >= length) break
	}
	return result
}

/**
 * The value and the caret after pasting `pasted` over the selection `start`..`end`. A paste as long as the code
 * replaces all of it (the usual one: the whole code, with a dash or spaces, over any state of the field); a shorter
 * one goes in the place of the selection and keeps the rest, up to `length`.
 */
export function otpPaste(value: string, pasted: string, start: number, end: number, length: number, accepts: (character: string) => boolean): { readonly value: string; readonly caret: number } {
	const clean = otpClean(pasted, accepts, length)
	if (clean.length >= length) return { value: clean, caret: clean.length }
	const next = (value.slice(0, start) + clean + value.slice(end)).slice(0, length)
	return { value: next, caret: Math.min(start + clean.length, next.length) }
}

/** One group of slots: where it starts in the code and the index of each of its slots. */
export interface OTPGroup {
	readonly start: number
	readonly slots: readonly number[]
}

/**
 * The groups of a code of `length` slots. `groups` lists their sizes (`[3, 3]`); a size that does not fit is cut, and
 * the slots the list leaves out make one last group. Without `groups` there is a single one.
 */
export function otpGroups(length: number, groups?: readonly number[]): readonly OTPGroup[] {
	const result: OTPGroup[] = []
	let start = 0
	for (const size of groups ?? []) {
		const count = Math.min(Math.max(0, Math.floor(size)), length - start)
		if (count <= 0) continue
		result.push({ start, slots: Array.from({ length: count }, (_, index) => start + index) })
		start += count
	}
	if (start < length) result.push({ start, slots: Array.from({ length: length - start }, (_, index) => start + index) })
	return result
}

/** The length of a code: `length`, or the sum of `groups` when only those are given, or six. */
export function otpLength(length: number | undefined, groups: readonly number[] | undefined): number {
	const total = length ?? (groups && groups.length > 0 ? groups.reduce((sum, size) => sum + Math.max(0, Math.floor(size)), 0) : otpDefaultLength)
	return Math.max(1, Math.floor(total))
}

/** What each slot shows of the selection of the input: the slot of the caret, or the slots that are selected. */
export interface OTPSelection {
	readonly active: number | undefined
	readonly from: number
	readonly to: number
}

/**
 * The slots of the selection `start`..`end` of the input. A caret is the active slot (the one it is before, or the
 * last one when the code is full); a range selects the slots it covers.
 */
export function otpSelection(start: number, end: number, length: number): OTPSelection {
	if (end > start) return { active: undefined, from: start, to: Math.min(end, length) }
	return { active: Math.min(start, length - 1), from: 0, to: 0 }
}

/** The slot a point is on, from the boxes of the slots; the nearest one when the point is between them. */
export function otpSlotAt(boxes: readonly { readonly left: number; readonly right: number }[], x: number): number {
	let nearest = 0
	let distance = Number.POSITIVE_INFINITY
	for (const [index, box] of boxes.entries()) {
		if (x >= box.left && x <= box.right) return index
		const gap = x < box.left ? box.left - x : x - box.right
		if (gap < distance) {
			distance = gap
			nearest = index
		}
	}
	return nearest
}

/**
 * The selection a click on slot `index` leaves: a filled slot is selected (typing replaces it) and an empty one, or
 * anything past the end, puts the caret after the last character.
 */
export function otpClickSelection(index: number, valueLength: number): readonly [start: number, end: number] {
	return index < valueLength ? [index, index + 1] : [valueLength, valueLength]
}
