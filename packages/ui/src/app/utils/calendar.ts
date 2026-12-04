// The logic of <UICalendar>: month arithmetic on `YYYY-MM-DD` texts, the grid of a month, the keys of the grid
// pattern of the APG, the selection of each mode and the texts of the locale. It builds on ./date-range.ts, whose
// dates are day numbers counted in UTC, so neither the time zone of the server nor that of the browser moves a day.
// Nothing here reads the clock: the component gives it "today".
import type { UIDateRangeValue } from '../components/DateRange/types'
import type { DateRangeLimits } from './date-range'

import { addDays, dayNumber, endOfMonth, isDate, validateDateRange } from './date-range'

/** How many dates a calendar selects: one (`single`), a range of days (`range`) or any number of them (`multiple`). */
export type CalendarMode = 'single' | 'range' | 'multiple'

/** The model of a calendar: a date `YYYY-MM-DD` or `''`, a {@link UIDateRangeValue} or a list of dates. */
export type CalendarModel<Mode extends CalendarMode = CalendarMode> = Mode extends 'range' ? UIDateRangeValue : Mode extends 'multiple' ? readonly string[] : string

/** The first day of the week as ISO 8601 numbers: 1 is Monday and 7 is Sunday. */
export type FirstWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7

const monthPattern = /^(\d{4})-(0[1-9]|1[0-2])$/

/** Whether a text is a month `YYYY-MM`. */
export const isMonth = (text: string | undefined): text is string => text !== undefined && monthPattern.test(text)

/** The month `YYYY-MM` of a date. */
export const monthOf = (date: string): string => date.slice(0, 7)

/** `month` moved `count` months, forwards or backwards. */
export function addMonths(month: string, count: number): string {
	const [year, number] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))]
	const index = year * 12 + (number - 1) + count
	return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`
}

/** `date` moved `count` months: the same day, or the last of the month if that one is shorter (January 31 is February 28). */
export function addMonthsToDate(date: string, count: number): string {
	const month = addMonths(monthOf(date), count)
	const day = Math.min(Number(date.slice(8, 10)), Number(endOfMonth(`${month}-01`).slice(8, 10)))
	return `${month}-${String(day).padStart(2, '0')}`
}

/** The weekday of a date, as ISO 8601: 1 is Monday and 7 is Sunday. */
export const weekdayOf = (date: string): FirstWeekday => (((((dayNumber(date)! + 3) % 7) + 7) % 7) + 1) as FirstWeekday

/** The start of the week of `date`, which begins on `first`. */
export const startOfWeek = (date: string, first: FirstWeekday): string => addDays(date, -((weekdayOf(date) - first + 7) % 7))

/** The end of the week of `date`, which begins on `first`. */
export const endOfWeek = (date: string, first: FirstWeekday): string => addDays(startOfWeek(date, first), 6)

/** The regions whose week begins on Sunday; Saturday has its own list and every other region starts on Monday. */
const sundayRegions = new Set(['AG', 'AS', 'BD', 'BR', 'BS', 'BT', 'BW', 'BZ', 'CA', 'CO', 'DM', 'DO', 'ET', 'GT', 'GU', 'HK', 'HN', 'ID', 'IL', 'IN', 'JM', 'JP', 'KE', 'KH', 'KR', 'LA', 'MH', 'MM', 'MO', 'MT', 'MX', 'MZ', 'NI', 'NP', 'PA', 'PE', 'PH', 'PK', 'PR', 'PT', 'PY', 'SA', 'SG', 'SV', 'TH', 'TT', 'TW', 'UM', 'US', 'VE', 'VI', 'WS', 'YE', 'ZA', 'ZW'])
const saturdayRegions = new Set(['AE', 'AF', 'BH', 'DJ', 'DZ', 'EG', 'IQ', 'IR', 'JO', 'KW', 'LY', 'OM', 'QA', 'SD', 'SY'])

/**
 * The first day of the week of a locale. `Intl.Locale#getWeekInfo()` (or the `weekInfo` property of older engines)
 * knows it; an engine without either falls back to the region of the locale, completed from its language (`en` is
 * `en-US`, so Sunday; `es` is `es-ES`, so Monday). Monday if nothing says otherwise.
 */
export function firstWeekdayOf(locale: string): FirstWeekday {
	try {
		const intl = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } }
		const info = intl.getWeekInfo?.() ?? intl.weekInfo
		if (info && info.firstDay >= 1 && info.firstDay <= 7) return info.firstDay as FirstWeekday
		const region = intl.region ?? intl.maximize().region ?? ''
		if (sundayRegions.has(region)) return 7
		if (saturdayRegions.has(region)) return 6
	} catch {
		// A locale that Intl does not know.
	}
	return 1
}

/** The weeks of a month: seven dates each, from the first day of the week that holds its day 1. `fixed` always gives six weeks. */
export function monthWeeks(month: string, first: FirstWeekday, fixed: boolean): readonly (readonly string[])[] {
	const start = startOfWeek(`${month}-01`, first)
	const used = Math.ceil((dayNumber(`${month}-01`)! - dayNumber(start)! + Number(endOfMonth(`${month}-01`).slice(8, 10))) / 7)
	return Array.from({ length: fixed ? 6 : used }, (_, week) => Array.from({ length: 7 }, (_, day) => addDays(start, week * 7 + day)))
}

/** The date that a key of the grid moves the focus to, or `undefined` for a key it does not use (the APG date picker: arrows, `PageUp`, `PageDown`, `Home` and `End`). */
export function calendarKeyTarget(key: string, shift: boolean, date: string, first: FirstWeekday, rtl = false): string | undefined {
	const next = rtl ? -1 : 1
	switch (key) {
		case 'ArrowLeft':
			return addDays(date, -next)
		case 'ArrowRight':
			return addDays(date, next)
		case 'ArrowUp':
			return addDays(date, -7)
		case 'ArrowDown':
			return addDays(date, 7)
		case 'PageUp':
			return addMonthsToDate(date, shift ? -12 : -1)
		case 'PageDown':
			return addMonthsToDate(date, shift ? 12 : 1)
		case 'Home':
			return startOfWeek(date, first)
		case 'End':
			return endOfWeek(date, first)
		default:
			return undefined
	}
}

/** The limits of a calendar: the dates of `min` and `max` and the function of the dates that cannot be chosen. */
export interface CalendarLimits extends DateRangeLimits {
	readonly isDisabled?: ((date: string) => boolean) | undefined
}

/** Whether a date cannot be chosen: outside `min` and `max`, or refused by `isDisabled`. */
export function isDateDisabled(date: string, limits: CalendarLimits): boolean {
	const day = dayNumber(date)!
	const min = limits.min === undefined ? undefined : dayNumber(limits.min)
	const max = limits.max === undefined ? undefined : dayNumber(limits.max)
	if (min !== undefined && day < min) return true
	if (max !== undefined && day > max) return true
	return limits.isDisabled?.(date) === true
}

/** `date` moved into `min` and `max`, which a key never leaves. */
export function clampDate(date: string, limits: DateRangeLimits): string {
	const day = dayNumber(date)!
	const min = limits.min === undefined ? undefined : dayNumber(limits.min)
	const max = limits.max === undefined ? undefined : dayNumber(limits.max)
	if (min !== undefined && day < min) return limits.min!
	if (max !== undefined && day > max) return limits.max!
	return date
}

/** The dates that a model holds, in order. */
export function modelDates(mode: CalendarMode, model: unknown): readonly string[] {
	if (mode === 'multiple') return Array.isArray(model) ? model.filter((date): date is string => typeof date === 'string' && isDate(date)) : []
	if (mode === 'range') {
		const range = (model ?? {}) as Partial<UIDateRangeValue>
		return [range.from, range.to].filter((date): date is string => typeof date === 'string' && isDate(date))
	}
	return typeof model === 'string' && isDate(model) ? [model] : []
}

/** The range of a model of `range` mode, with `''` for what is missing. */
export function modelRange(model: unknown): UIDateRangeValue {
	const range = (model ?? {}) as Partial<UIDateRangeValue>
	return { from: typeof range.from === 'string' && isDate(range.from) ? range.from : '', to: typeof range.to === 'string' && isDate(range.to) ? range.to : '' }
}

/** What a calendar needs to choose a date. */
export interface CalendarSelection {
	readonly mode: CalendarMode
	/** A chosen date cannot be unchosen by choosing it again. */
	readonly required: boolean
	readonly limits: CalendarLimits
}

/**
 * The model after choosing `date`, or `undefined` if nothing changes (the date cannot be chosen).
 *
 * - `single`: the date, or `''` if it was the chosen one and the calendar is not `required`.
 * - `multiple`: adds or removes it, and keeps the dates in order.
 * - `range`: the first choice is the start; the second, the end, unless it comes before the start (it becomes the new
 *   start) or makes an invalid range (`maxDays`, `min`, `max`), which also starts over from the date.
 */
export function chooseDate(model: unknown, date: string, selection: CalendarSelection): CalendarModel | undefined {
	if (isDateDisabled(date, selection.limits)) return undefined
	if (selection.mode === 'single') return model === date && !selection.required ? '' : date
	if (selection.mode === 'multiple') {
		const current = modelDates('multiple', model)
		if (!current.includes(date)) return [...current, date].sort()
		return selection.required && current.length === 1 ? undefined : current.filter((entry) => entry !== date)
	}
	const range = modelRange(model)
	if (range.from !== '' && range.to === '' && date >= range.from) {
		const next = { from: range.from, to: date }
		if (validateDateRange(next, selection.limits) === undefined) return next
	}
	return { from: date, to: '' }
}

/** The formatters of a locale, which the calendar builds once: the title of a month, the names of the days and the number of a day. */
export interface CalendarFormats {
	readonly title: (month: string) => string
	readonly weekday: (first: FirstWeekday, index: number, style: 'short' | 'long') => string
	readonly day: (date: string) => string
	readonly full: (date: string) => string
}

const dayLength = 86_400_000

/** The formats of `locale`, always in UTC; a locale that `Intl` rejects falls back to the default one. */
export function calendarFormats(locale: string): CalendarFormats {
	const make = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => {
		try {
			return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })
		} catch {
			return new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' })
		}
	}
	const title = make({ month: 'long', year: 'numeric' })
	const short = make({ weekday: 'short' })
	const long = make({ weekday: 'long' })
	const day = make({ day: 'numeric' })
	const full = make({ dateStyle: 'full' })
	const at = (date: string): Date => new Date(dayNumber(date)! * dayLength)
	return {
		title: (month) => title.format(at(`${month}-01`)),
		// 2024-01-01 is a Monday.
		weekday: (first, index, style) => (style === 'short' ? short : long).format(at(addDays('2024-01-01', (first - 1 + index) % 7))),
		day: (date) => day.format(at(date)),
		full: (date) => full.format(at(date)),
	}
}
