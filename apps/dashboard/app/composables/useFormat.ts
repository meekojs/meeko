import { useI18n } from '@meekojs/i18n'

import { timeZone } from '../utils/i18n'

/**
 * The formats of the dashboard in the language of the document: dates in the time zone of the
 * project, so the server render and the browser write the same, and numbers.
 */
export function useFormat() {
	const i18n = useI18n()
	return {
		/** A date such as «31 oct 2026, 16:40» or «Oct 31, 2026, 4:40 PM»; `—` without one. */
		date(iso: string | null | undefined): string {
			if (!iso) return '—'
			const date = new Date(iso)
			return Number.isNaN(date.getTime()) ? '—' : i18n.date(date, { dateStyle: 'medium', timeStyle: 'short', timeZone })
		},
		/** A measured time, as `320 ms` or `1,25 s`. */
		milliseconds(value: number): string {
			return value < 1000 ? i18n.t('performance.milliseconds', { value: i18n.number(value) }) : i18n.t('performance.seconds', { value: i18n.number(Math.round(value / 10) / 100) })
		},
		/** The time between two instants as «45,2 s» or «3 min 10 s»; `—` while the second one is missing. */
		duration(start: string, end: string | null): string {
			if (!end) return '—'
			const seconds = (new Date(end).getTime() - new Date(start).getTime()) / 1000
			if (!Number.isFinite(seconds)) return '—'
			return seconds < 60 ? i18n.t('job.seconds', { value: i18n.number(seconds, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) : i18n.t('job.minutes', { minutes: Math.floor(seconds / 60), seconds: Math.round(seconds % 60) })
		},
		number(value: number): string {
			return i18n.number(value)
		},
		/** A share from 0 to 1 as «67 %» or «67%». */
		percent(share: number): string {
			return i18n.number(Number.isFinite(share) ? share : 0, { style: 'percent', maximumFractionDigits: 0 })
		},
		/** A UTC day (`YYYY-MM-DD`) such as «1 oct 2026». */
		day(value: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
			return i18n.date(new Date(`${value}T00:00:00Z`), { ...options, timeZone: 'UTC' })
		},
	}
}
