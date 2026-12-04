import type { UIMessageTimeFormat } from '../components/Message/theme'

const minute = 60_000
const hour = 60 * minute
const day = 24 * hour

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
