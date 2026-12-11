// The logic of <UIDateField>: a date written in segments (day, month and year) in the order and with the separators of
// the language of the document, which the keyboard edits one by one, as the date fields of the operating systems do.
// The value is the same `YYYY-MM-DD` text (or `''`) of ./date-range.ts and ./calendar.ts; the segments hold what is
// typed while the date is not complete yet. Nothing here reads the clock while rendering: the year that the arrows
// start from is today's, which the component only learns once it is mounted.
import type { ReadonlySignal, Signal } from '@meekojs/meeko'

import { computed, effect, signal, untrack } from '@meekojs/meeko'

import type { UIFormField } from '../types/forms'
import type { LocalizedUIMessages } from './messages'

import { dayNumber, endOfMonth, formatDate, isDate, localToday } from './date-range'
import { fillMessage } from './messages'
import { isComposingKey } from './popover'

/** A segment of a date. */
export type DateSegmentKind = 'day' | 'month' | 'year'

/** What a date field is made of, in the order of its language: its segments and the text between them. */
export type DateFieldPart = { readonly type: 'literal'; readonly text: string } | { readonly type: 'segment'; readonly kind: DateSegmentKind }

/** The numbers of the segments; a segment that is still empty is missing. */
export interface DateSegments {
	readonly day?: number | undefined
	readonly month?: number | undefined
	readonly year?: number | undefined
}

const kinds: readonly DateSegmentKind[] = ['day', 'month', 'year']

/** The digits of each segment: the focus moves on once they are typed. */
const segmentDigits: Readonly<Record<DateSegmentKind, number>> = { day: 2, month: 2, year: 4 }

/** The order of ISO 8601, for a language that `Intl` does not know. */
const isoLayout: readonly DateFieldPart[] = [
	{ type: 'segment', kind: 'year' },
	{ type: 'literal', text: '-' },
	{ type: 'segment', kind: 'month' },
	{ type: 'literal', text: '-' },
	{ type: 'segment', kind: 'day' },
]

const layouts = new Map<string, readonly DateFieldPart[]>()

/**
 * The segments of a date in `locale` and the text between them, as `Intl` writes a numeric date (`dd/mm/aaaa` in
 * Spanish, `mm/dd/yyyy` in American English, `yyyy/mm/dd` in Japanese). ISO 8601 if `Intl` does not know the language.
 */
export function dateFieldLayout(locale: string): readonly DateFieldPart[] {
	const cached = layouts.get(locale)
	if (cached) return cached
	let layout = isoLayout
	try {
		const parts = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' }).formatToParts(new Date(Date.UTC(2026, 10, 22)))
		const found: DateFieldPart[] = []
		for (const part of parts) {
			if (part.type === 'day' || part.type === 'month' || part.type === 'year') found.push({ type: 'segment', kind: part.type })
			else if (part.type === 'literal' && found.length > 0) found.push({ type: 'literal', text: part.value })
		}
		// A literal after the last segment (the final dot of some languages) is kept; one before the first is not.
		const segments = found.filter((part) => part.type === 'segment')
		if (segments.length === 3 && kinds.every((kind) => segments.some((part) => part.kind === kind))) layout = found
	} catch {
		// A language that Intl does not know.
	}
	layouts.set(locale, layout)
	return layout
}

/** The kinds of segment of a layout, in order. */
export const segmentOrder = (layout: readonly DateFieldPart[]): readonly DateSegmentKind[] => layout.flatMap((part) => (part.type === 'segment' ? [part.kind] : []))

const pad = (value: number, length: number): string => String(value).padStart(length, '0')

/** The days of a month; 31 while the month is unknown, and February 29 while the year is unknown. */
function daysIn(month: number | undefined, year: number | undefined): number {
	if (month === undefined) return 31
	return Number(endOfMonth(`${pad(year ?? 2000, 4)}-${pad(month, 2)}-01`).slice(8, 10))
}

/** The values that a segment takes, from what the others hold. */
export function segmentRange(kind: DateSegmentKind, segments: DateSegments): { readonly min: number; readonly max: number } {
	if (kind === 'day') return { min: 1, max: daysIn(segments.month, segments.year) }
	if (kind === 'month') return { min: 1, max: 12 }
	return { min: 1, max: 9999 }
}

/** The text of a segment: two digits for the day and the month, four for the year. */
export const segmentText = (kind: DateSegmentKind, value: number): string => pad(value, segmentDigits[kind])

/** The segments of a date `YYYY-MM-DD`; none if it is not one. */
export function segmentsOf(date: string | undefined): DateSegments {
	if (!isDate(date)) return {}
	return { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), day: Number(date.slice(8, 10)) }
}

/** How many segments hold a number. */
export const filledSegments = (segments: DateSegments): number => kinds.filter((kind) => segments[kind] !== undefined).length

/**
 * The date of three segments, or `undefined` while one is missing. A day past the end of its month is the last one
 * (February 31 is February 28), as a date picker of the system does when the month changes under the day.
 */
export function dateOfSegments(segments: DateSegments): string | undefined {
	const { day, month, year } = segments
	if (day === undefined || month === undefined || year === undefined || year < 1) return undefined
	return `${pad(year, 4)}-${pad(month, 2)}-${pad(Math.min(day, daysIn(month, year)), 2)}`
}

/** What a digit typed into a segment leaves: the digits typed in it so far, its number and whether it is full. */
export interface TypedDigit {
	readonly typed: string
	/** `undefined` while what was typed is no value yet (a first `0`). */
	readonly value: number | undefined
	/** The segment cannot take another digit: the focus moves on. */
	readonly full: boolean
}

/**
 * A digit typed into a segment that already has `typed` digits since it took the focus. A digit that would pass the
 * largest value starts the segment again («3» and «5» in a month are 3 and then 5); a segment is full when it has all
 * its digits or no further digit could fit («4» in a month).
 */
export function typeDigit(kind: DateSegmentKind, typed: string, digit: string, segments: DateSegments): TypedDigit {
	const { max } = segmentRange(kind, segments)
	const digits = segmentDigits[kind]
	let next = typed + digit
	if (next.length > digits || Number(next) > max) next = digit
	const number = Number(next)
	return { typed: next, value: number === 0 ? undefined : number, full: next.length >= digits || number * 10 > max }
}

/** The text of a segment while it is being typed: what was typed, with the zeros of the day and the month. */
export const typedText = (kind: DateSegmentKind, typed: string): string => (kind === 'year' ? typed : typed.padStart(segmentDigits[kind], '0'))

/** A segment with its last digit erased, or `undefined` if nothing is left. */
export function eraseDigit(value: number | undefined): number | undefined {
	if (value === undefined) return undefined
	const rest = String(value).slice(0, -1)
	return rest === '' || Number(rest) === 0 ? undefined : Number(rest)
}

/**
 * A segment moved `delta` steps by the arrows. The day and the month go round (after 12 comes 1); the year stops at its
 * limits. An empty segment starts at its first value going up and at its last going down; an empty year, at `year`.
 */
export function stepSegment(kind: DateSegmentKind, segments: DateSegments, delta: number, year: number | undefined): number {
	const { min, max } = segmentRange(kind, segments)
	const current = segments[kind]
	if (kind === 'year') return current === undefined ? (year ?? min) : Math.min(max, Math.max(min, current + delta))
	if (current === undefined) return delta > 0 ? min : max
	const span = max - min + 1
	return ((((current - min + delta) % span) + span) % span) + min
}

/**
 * The date of a pasted text: a date `YYYY-MM-DD`, or three numbers in the order of the language (`22/11/2026` in
 * Spanish). `undefined` if it is not a real date.
 */
export function parseDateText(text: string, layout: readonly DateFieldPart[]): string | undefined {
	const trimmed = text.trim()
	if (dayNumber(trimmed) !== undefined) return trimmed
	const numbers = trimmed.match(/\d+/g)
	if (numbers?.length !== 3) return undefined
	const segments: Record<DateSegmentKind, number> = { day: 0, month: 0, year: 0 }
	segmentOrder(layout).forEach((kind, index) => (segments[kind] = Number(numbers[index])))
	const date = `${pad(segments.year, 4)}-${pad(segments.month, 2)}-${pad(segments.day, 2)}`
	return isDate(date) ? date : undefined
}

/** Why a date field is not valid: empty and `required`, half written, or before `min` or after `max`. */
export type DateFieldIssue = 'incomplete' | 'max' | 'min' | 'required'

/** The limits of a date field; a limit that is not a date `YYYY-MM-DD` does not apply. */
export interface DateFieldLimits {
	readonly max?: string | undefined
	readonly min?: string | undefined
	readonly required?: boolean | undefined
}

/** What is wrong with a field, or `undefined` if nothing is. */
export function dateFieldIssue(segments: DateSegments, limits: DateFieldLimits): DateFieldIssue | undefined {
	const filled = filledSegments(segments)
	if (filled === 0) return limits.required === true ? 'required' : undefined
	const date = dateOfSegments(segments)
	if (date === undefined) return 'incomplete'
	// Two dates `YYYY-MM-DD` compare as texts.
	if (isDate(limits.min) && date < limits.min) return 'min'
	if (isDate(limits.max) && date > limits.max) return 'max'
	return undefined
}

/** The sentence of a problem, with the limit written in the language of the document. */
export function dateFieldMessage(issue: DateFieldIssue, text: LocalizedUIMessages['dateField'], locale: string, limits: DateFieldLimits): string {
	if (issue === 'min') return fillMessage(text.beforeMin, { min: formatDate(limits.min ?? '', locale) })
	if (issue === 'max') return fillMessage(text.afterMax, { max: formatDate(limits.max ?? '', locale) })
	return text[issue]
}

/** What <UIDateField> reads from its props, read on every access. */
export interface DateFieldSettings extends DateFieldLimits {
	readonly describedBy?: string | undefined
	readonly disabled?: boolean | undefined
	readonly field?: UIFormField<string> | undefined
	readonly readonly?: boolean | undefined
}

/** A part of the field as the template paints it. */
export type DateFieldView =
	| {
			readonly key: string
			readonly type: 'literal'
			readonly text: string
	  }
	| {
			readonly key: string
			readonly type: 'segment'
			readonly kind: DateSegmentKind
			/** The number, the digits being typed or the placeholder (`dd`). */
			readonly text: string
			readonly placeholder: boolean
			readonly label: string
			readonly now: number | undefined
			readonly min: number
			readonly max: number
			/** What a screen reader says: the number, the name of the month, or that it is empty. */
			readonly valueText: string
	  }

/** The segment of an event: the element with `data-segment` it happened in. */
const segmentOf = (target: EventTarget | null): HTMLElement | null => ((target as Element | null)?.closest?.('[data-segment]') as HTMLElement | null) ?? null

/** The characters that move to the next segment, as the separators of the dates of every language. */
const separators = /[\s./,\-،、年月년월:]/

/**
 * What the template of `<UIDateField>` reads and runs. `value` is the signal of the value (the model, or the field of
 * `useForm`); `emit` receives each value the user leaves in it, a complete date or `''`.
 */
export function createDateField(settings: () => DateFieldSettings, value: ReadonlySignal<Signal<string>>, messages: LocalizedUIMessages, emit: (date: string) => void) {
	const text = messages.dateField
	const layout = dateFieldLayout(messages.locale)
	const order = segmentOrder(layout)
	const monthNames = (() => {
		try {
			const format = new Intl.DateTimeFormat(messages.locale, { month: 'long', timeZone: 'UTC' })
			return Array.from({ length: 12 }, (_, month) => format.format(new Date(Date.UTC(2000, month, 1))))
		} catch {
			return undefined
		}
	})()

	const segments = signal<DateSegments>(segmentsOf(untrack(() => value.value.value)))
	/** The segment being typed and what was typed in it since it took the focus. */
	const typing = signal<{ readonly kind: DateSegmentKind; readonly typed: string } | undefined>(undefined)
	const ready = signal(false)
	const year = signal<number | undefined>(undefined)
	/** The form found the field invalid: it shows why. */
	const failed = signal(false)
	/** The focus left the field with something written: a half date or one out of its limits shows why. */
	const touched = signal(false)
	/** The focus is in a segment: a half date is not wrong while it is being written. */
	const focused = signal(false)

	// The value the field wrote last, or found: a change of the value from outside replaces the segments. `announced`
	// is the last value `change` carried, or one from outside, which is not announced.
	let written = untrack(() => value.value.value)
	let announced = written
	effect(() => {
		const current = value.value.value
		untrack(() => {
			if (current === written) return
			written = current
			announced = current
			segments.value = segmentsOf(current)
			typing.value = undefined
		})
	})

	const editable = computed(() => ready.value && settings().disabled !== true && settings().readonly !== true)
	const issue = computed(() => dateFieldIssue(segments.value, settings()))
	const message = computed(() => (issue.value ? dateFieldMessage(issue.value, text, messages.locale, settings()) : ''))
	/** Whether the application already shows an error for this field: the field of useForm carries its message. */
	const ownError = computed(() => Boolean(settings().field?.error?.value))
	const showError = computed(() => issue.value !== undefined && !ownError.value && (failed.value || (touched.value && !focused.value && issue.value !== 'required')))

	const parts = computed<readonly DateFieldView[]>(() => {
		const current = segments.value
		const active = typing.value
		return layout.map((part, index): DateFieldView => {
			if (part.type === 'literal') return { key: `literal-${index}`, type: 'literal', text: part.text }
			const { kind } = part
			const now = current[kind]
			const { min, max } = segmentRange(kind, current)
			const typed = active?.kind === kind && active.typed !== '' ? typedText(kind, active.typed) : undefined
			const shown = typed ?? (now === undefined ? undefined : segmentText(kind, now))
			const valueText = now === undefined ? text.empty : kind === 'month' && monthNames ? monthNames[now - 1]! : String(now)
			return { key: kind, type: 'segment', kind, text: shown ?? text[`${kind}Placeholder`], placeholder: shown === undefined, label: text[kind], now, min, max, valueText }
		})
	})

	let root: HTMLElement | null = null
	const segmentElement = (kind: DateSegmentKind): HTMLElement | null | undefined => root?.querySelector<HTMLElement>(`[data-segment="${kind}"]`)
	const focusSegment = (kind: DateSegmentKind | undefined): void => {
		if (kind !== undefined) segmentElement(kind)?.focus()
	}
	/** The segment `step` places after `kind` in the order of the language, if there is one. */
	const neighbor = (kind: DateSegmentKind, step: number): DateSegmentKind | undefined => order[order.indexOf(kind) + step]

	/** Writes the segments, and the value once it is a date or stops being one. */
	function update(next: DateSegments): void {
		const date = dateOfSegments(next)
		// A day past the end of the month is the last one.
		segments.value = date === undefined ? next : segmentsOf(date)
		// A year being typed is no date until it has its four digits or the focus leaves it: «2» is not the year 2.
		const active = untrack(() => typing.value)
		const result = active?.kind === 'year' && active.typed !== '' ? '' : (date ?? '')
		const target = value.value
		if (untrack(() => target.value) !== result) {
			written = result
			target.value = result
		}
		// As the `change` of a native field: the value follows every key, the event waits for the segment being typed to
		// end (full, or left), so «12» in a day announces 12 and not 1 first.
		if (active === undefined || active.typed === '') announce()
	}

	function announce(): void {
		const current = untrack(() => value.value.value)
		if (current === announced) return
		announced = current
		emit(current)
	}

	function setSegment(kind: DateSegmentKind, number: number | undefined): void {
		update({ ...untrack(() => segments.value), [kind]: number })
	}

	/** A character typed into a segment: a digit writes it, a separator moves on. */
	function type(kind: DateSegmentKind, character: string): DateSegmentKind {
		if (/^\d$/.test(character)) {
			const current = untrack(() => typing.value)
			const result = typeDigit(
				kind,
				current?.kind === kind ? current.typed : '',
				character,
				untrack(() => segments.value),
			)
			typing.value = { kind, typed: result.full ? '' : result.typed }
			setSegment(kind, result.value)
			const next = result.full ? neighbor(kind, 1) : undefined
			if (next !== undefined) {
				focusSegment(next)
				return next
			}
			return kind
		}
		const next = neighbor(kind, 1)
		if (separators.test(character) && untrack(() => segments.value[kind]) !== undefined && next !== undefined) {
			focusSegment(next)
			return next
		}
		return kind
	}

	/** Backspace: the last digit goes; in an empty segment, the focus goes back to the previous one. */
	function erase(kind: DateSegmentKind): void {
		const current = untrack(() => segments.value[kind])
		if (current === undefined) {
			focusSegment(neighbor(kind, -1))
			return
		}
		// What is left is being typed: the next digit goes after it, and a shorter year waits for the rest.
		const left = eraseDigit(current)
		typing.value = { kind, typed: left === undefined ? '' : String(left) }
		setSegment(kind, left)
	}

	const rtl = (): boolean => root?.ownerDocument.defaultView?.getComputedStyle(root).direction === 'rtl'

	const keydown = (event: KeyboardEvent): void => {
		if (isComposingKey(event) || event.altKey || event.ctrlKey || event.metaKey) return
		const element = segmentOf(event.target)
		const kind = element?.dataset.segment as DateSegmentKind | undefined
		if (!kind) return
		const canEdit = untrack(() => editable.value)
		switch (event.key) {
			case 'ArrowUp':
			case 'ArrowDown': {
				event.preventDefault()
				if (!canEdit) return
				typing.value = undefined
				setSegment(
					kind,
					stepSegment(
						kind,
						untrack(() => segments.value),
						event.key === 'ArrowUp' ? 1 : -1,
						untrack(() => year.value),
					),
				)
				return
			}
			case 'Home':
			case 'End': {
				event.preventDefault()
				if (!canEdit) return
				typing.value = undefined
				const { min, max } = segmentRange(
					kind,
					untrack(() => segments.value),
				)
				setSegment(kind, event.key === 'Home' ? min : max)
				return
			}
			case 'ArrowLeft':
			case 'ArrowRight': {
				event.preventDefault()
				focusSegment(neighbor(kind, (event.key === 'ArrowRight') === !rtl() ? 1 : -1))
				return
			}
			case 'Backspace': {
				event.preventDefault()
				if (canEdit) erase(kind)
				return
			}
			case 'Delete': {
				// Delete empties the whole segment; Backspace only its last digit.
				event.preventDefault()
				if (!canEdit) return
				typing.value = undefined
				setSegment(kind, undefined)
				return
			}
			case 'Enter': {
				// As in a native field, Enter submits the form.
				event.preventDefault()
				root?.closest('form')?.requestSubmit()
				return
			}
			default: {
				if (event.key.length !== 1) return
				event.preventDefault()
				if (canEdit) type(kind, event.key)
			}
		}
	}

	/** What the keys did not handle: a virtual keyboard or a dictation. The text of the segment is always the field's. */
	const beforeinput = (event: InputEvent): void => {
		let kind = segmentOf(event.target)?.dataset.segment as DateSegmentKind | undefined
		if (!kind) return
		if (event.cancelable) event.preventDefault()
		if (!untrack(() => editable.value)) return
		if (event.inputType.startsWith('delete')) erase(kind)
		else if (event.data) for (const character of event.data) kind = type(kind, character)
	}

	const paste = (event: ClipboardEvent): void => {
		if (!segmentOf(event.target)) return
		event.preventDefault()
		if (!untrack(() => editable.value)) return
		const date = parseDateText(event.clipboardData?.getData('text') ?? '', layout)
		if (date === undefined) return
		typing.value = undefined
		update(segmentsOf(date))
	}

	/** The typing of a segment ends: a year with fewer digits is now the value. */
	function commit(): void {
		if (untrack(() => typing.value) === undefined) return
		typing.value = undefined
		update(untrack(() => segments.value))
	}

	const focusin = (event: FocusEvent): void => {
		const kind = segmentOf(event.target)?.dataset.segment
		if (kind !== undefined) focused.value = true
		if (untrack(() => typing.value)?.kind !== kind) commit()
	}

	const focusout = (event: FocusEvent): void => {
		const next = event.relatedTarget as Node | null
		if (next && root?.contains(next) && segmentOf(next)) return
		focused.value = false
		commit()
		if (filledSegments(untrack(() => segments.value)) > 0) touched.value = true
	}

	/** A press on the field outside its segments: the first empty segment takes the focus, as in a native field. */
	const pointerdown = (event: PointerEvent): void => {
		if (segmentOf(event.target) || !untrack(() => ready.value) || settings().disabled === true) return
		event.preventDefault()
		const current = untrack(() => segments.value)
		focusSegment(order.find((kind) => current[kind] === undefined) ?? order[0])
	}

	/** The form found the field invalid: it shows why and the first segment to fix takes the focus. */
	const reportInvalid = (event: Event): void => {
		event.preventDefault()
		failed.value = true
		const current = untrack(() => segments.value)
		focusSegment(order.find((kind) => current[kind] === undefined) ?? order[0])
	}

	/**
	 * In the browser: today's year for the arrows, the validity of the form, a label that points to the field and the
	 * reset of the form, which brings back the value the field was mounted with.
	 */
	const mount = (element: HTMLElement | null, validity: HTMLInputElement | null): (() => void) => {
		if (!element) return () => {}
		root = element
		year.value = Number(localToday().slice(0, 4))
		ready.value = true
		const stop = effect(() => {
			const current = issue.value
			validity?.setCustomValidity(current === undefined || current === 'required' ? '' : message.value)
		})
		const document = element.ownerDocument
		const label = element.id ? document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(element.id)}"]`) : null
		const labelClick = (): void => {
			const current = untrack(() => segments.value)
			focusSegment(order.find((kind) => current[kind] === undefined) ?? order[0])
		}
		label?.addEventListener('click', labelClick)
		const initial = untrack(() => value.value.value)
		const form = element.closest('form')
		const reset = (event: Event): void => {
			if (event.defaultPrevented) return
			failed.value = false
			touched.value = false
			typing.value = undefined
			update(segmentsOf(initial))
		}
		form?.addEventListener('reset', reset)
		return () => {
			stop()
			label?.removeEventListener('click', labelClick)
			form?.removeEventListener('reset', reset)
			root = null
		}
	}

	return { parts, ready, editable, issue, message, showError, keydown, beforeinput, paste, focusin, focusout, pointerdown, reportInvalid, mount }
}
