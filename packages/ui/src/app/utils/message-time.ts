import type { ReadonlySignal } from '@meekojs/meeko'

import { signal } from '@meekojs/meeko'

import type { UIMessageTimeFormat } from '../components/Message/theme'

const minute = 60_000
const hour = 60 * minute
const day = 24 * hour

/** How often, in milliseconds, the relative times («hace 5 minutos») are written again: their finest unit is the minute. */
export const messageTimeInterval = minute

const clock = signal(0)

let subscribers = 0
let timer: ReturnType<typeof setInterval> | undefined

// A hidden tab does not need it: it is written again as soon as it is visible.
function refresh(): void {
	if (!document.hidden) clock.value += 1
}

/**
 * The tick that relative times read: a single interval for all the messages of the page, started with the first one that
 * subscribes and cleared with the last one that leaves, and paused while the document is hidden. Reading `value` inside a
 * `computed` or an `effect` makes it depend on the clock; the time itself is read from `Date.now()`.
 */
export const messageClock: ReadonlySignal<number> = clock

/** Subscribes a relative message to `messageClock`. It returns what unsubscribes it; call it in the browser only. */
export function startMessageClock(): () => void {
	if (subscribers++ === 0) {
		timer = setInterval(refresh, messageTimeInterval)
		document.addEventListener('visibilitychange', refresh)
	}
	let active = true
	return () => {
		if (!active) return
		active = false
		if (--subscribers === 0) {
			clearInterval(timer)
			timer = undefined
			document.removeEventListener('visibilitychange', refresh)
		}
	}
}

/** The ISO text of a date for the `datetime` of a `<time>`: a string is kept as it came, a `Date` is written in UTC. */
export function messageDateTime(value: string | Date): string {
	if (typeof value === 'string') return value
	return Number.isNaN(value.getTime()) ? '' : value.toISOString()
}

/**
 * The time of a message written for `locale`, with `Intl`: `time` is the hour and minutes, `date` the day, `datetime` both
 * and `relative` the distance to `now` («hace 5 minutos», «ayer»), which turns into `date` after a week. A value that is not
 * a date is returned as it came. `timeZone` is an IANA zone; without it, that of the browser.
 *
 * @example
 * ```ts
 * formatMessageTime('2026-12-04T14:03:00Z', 'time', 'es', 'UTC') // '14:03'
 * ```
 */
export function formatMessageTime(value: string | Date, format: UIMessageTimeFormat, locale: string, timeZone?: string, now: number = Date.now()): string {
	const date = typeof value === 'string' ? new Date(value) : value
	const time = date.getTime()
	if (Number.isNaN(time)) return typeof value === 'string' ? value : ''
	try {
		if (format === 'relative') {
			const distance = time - now
			const size = Math.abs(distance)
			const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
			if (size < minute) return relative.format(0, 'second')
			if (size < hour) return relative.format(Math.round(distance / minute), 'minute')
			if (size < day) return relative.format(Math.round(distance / hour), 'hour')
			if (size < 7 * day) return relative.format(Math.round(distance / day), 'day')
			return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone }).format(date)
		}
		const options: Intl.DateTimeFormatOptions = format === 'time' ? { timeStyle: 'short' } : format === 'date' ? { dateStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'short' }
		return new Intl.DateTimeFormat(locale, { ...options, timeZone }).format(date)
	} catch {
		// A zone that is not valid: the date as the browser writes it.
		return date.toISOString()
	}
}

/**
 * The time of the last message of a conversation, as a list of them writes it for `locale`: the hour if it is from today,
 * «ayer» if it is from yesterday, the day of the week in the last six days, and the short date before that. The days are
 * those of `timeZone`; without it, those of the browser. A value that is not a date is returned as it came.
 *
 * @example
 * ```ts
 * formatConversationTime('2026-12-04T14:03:00Z', 'es', 'UTC', Date.parse('2026-12-05T09:00:00Z')) // 'ayer'
 * ```
 */
export function formatConversationTime(value: string | Date, locale: string, timeZone?: string, now: number = Date.now()): string {
	const time = typeof value === 'string' ? Date.parse(value) : value.getTime()
	if (Number.isNaN(time)) return typeof value === 'string' ? value : ''
	const distance = dayNumber(now, timeZone) - dayNumber(time, timeZone)
	if (distance === 0) return new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone }).format(time)
	if (distance === 1) return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-1, 'day')
	if (distance > 1 && distance < 7) return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone }).format(time)
	return new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeZone }).format(time)
}

/** The day of an instant in a zone, as a number that counts days, so two of them can be subtracted. */
function dayNumber(time: number, timeZone: string | undefined): number {
	// The Swedish date is the ISO one: YYYY-MM-DD.
	return Date.parse(new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone }).format(time)) / day
}
