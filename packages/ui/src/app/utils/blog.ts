/**
 * The date of an entry of a blog, written in `locale`. It is read in UTC, so the server and every reader write the same
 * day. `undefined` without a date or with one that is not a date, which is then not painted.
 */
export function blogDate(date: string | undefined, locale: string): string | undefined {
	const time = date ? Date.parse(date) : Number.NaN
	if (Number.isNaN(time)) return undefined
	return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(time)
}
