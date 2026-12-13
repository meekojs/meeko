import type { EventParams } from '../../shared/analytics'
import type { AnalyticsDatabase } from './collect'

const MAX_RANGE_DAYS = 400
const LIST_LIMIT = 100
const DAY_MS = 86_400_000

/**
 * Días de un resumen, en UTC y ambos incluidos, como `YYYY-MM-DD`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { AnalyticsRange } from "@meekojs/meeko/analytics/server";
 *
 * const october: AnalyticsRange = { from: "2026-10-01", to: "2026-10-31" };
 * ```
 */
export interface AnalyticsRange {
	/** Primer día. */
	readonly from: string
	/** Último día, a 400 días del primero como mucho. */
	readonly to: string
}

/**
 * Lo que resume `summary` de {@link Analytics}. Los días que ya pasaron a totales mensuales cuentan con
 * su mes entero si el mes empieza dentro del rango.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { AnalyticsSummary } from "@meekojs/meeko/analytics/server";
 *
 * const mostViewed = (summary: AnalyticsSummary) => summary.pages[0]?.page;
 * ```
 */
export interface AnalyticsSummary {
	/** Totales del rango. */
	readonly totals: { readonly views: number; readonly events: number; readonly helpful: number; readonly unhelpful: number }
	/** Vistas de cada día que sigue guardado por días, también los que no tuvieron ninguna. */
	readonly days: readonly { readonly day: string; readonly views: number }[]
	/** Vistas de cada mes que ya sólo se guarda como total, con el día 1 como fecha. */
	readonly months: readonly { readonly month: string; readonly views: number }[]
	/** Las 100 páginas con más vistas, con sus respuestas a «¿Te ha sido útil?». */
	readonly pages: readonly { readonly page: string; readonly views: number; readonly helpful: number; readonly unhelpful: number }[]
	/** Los 100 eventos más frecuentes, uno por combinación de parámetros. */
	readonly events: readonly { readonly name: string; readonly params: EventParams; readonly total: number }[]
	/** Los 100 comentarios más recientes. */
	readonly comments: readonly { readonly day: string; readonly page: string; readonly helpful: boolean; readonly comment: string }[]
}

/** Throws unless the range is two real days in order. */
function checkRange({ from, to }: AnalyticsRange): void {
	const [start, end] = [from, to].map((day) => {
		const time = /^\d{4}-\d\d-\d\d$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN
		if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day) throw new RangeError('An analytics range is two days as YYYY-MM-DD')
		return time
	}) as [number, number]
	if (end < start) throw new RangeError('The analytics range ends before it starts')
	if (end - start >= MAX_RANGE_DAYS * DAY_MS) throw new RangeError(`An analytics range spans at most ${MAX_RANGE_DAYS} days`)
}

/** The totals of the range, of the days and of the months that start in it. */
const totalsOfRange = `(
	SELECT kind, name, params, total FROM meeko_analytics_days WHERE day BETWEEN $1::date AND $2::date
	UNION ALL
	SELECT kind, name, params, total FROM meeko_analytics_months WHERE month BETWEEN $1::date AND $2::date
) AS totals`

const sumOf = (kind: string): string => `coalesce(sum(total) FILTER (WHERE kind = '${kind}'), 0)`
const text = (value: unknown): string => String(value)

export async function readSummary(db: AnalyticsDatabase, range: AnalyticsRange): Promise<AnalyticsSummary> {
	checkRange(range)
	const params = [range.from, range.to]
	const [totals, days, months, pages, events, comments] = await Promise.all([
		db.query(`SELECT ${sumOf('view')} AS views, ${sumOf('event')} AS events, ${sumOf('helpful')} AS helpful, ${sumOf('unhelpful')} AS unhelpful FROM ${totalsOfRange}`, [...params]),
		// Every day from the first one that is still kept per day: before it, the months say it.
		db.query(
			`SELECT to_char(d.day, 'YYYY-MM-DD') AS day, coalesce(sum(v.total), 0) AS views
			FROM generate_series(greatest($1::date, (SELECT (max(month) + interval '1 month')::date FROM meeko_analytics_months)), $2::date, interval '1 day') AS d(day)
			LEFT JOIN meeko_analytics_days AS v ON v.day = d.day::date AND v.kind = 'view'
			GROUP BY d.day ORDER BY d.day`,
			[...params],
		),
		db.query(`SELECT to_char(month, 'YYYY-MM-DD') AS month, sum(total) AS views FROM meeko_analytics_months WHERE kind = 'view' AND month BETWEEN $1::date AND $2::date GROUP BY month ORDER BY month`, [...params]),
		db.query(`SELECT name AS page, ${sumOf('view')} AS views, ${sumOf('helpful')} AS helpful, ${sumOf('unhelpful')} AS unhelpful FROM ${totalsOfRange} WHERE kind <> 'event' GROUP BY name ORDER BY views DESC, name LIMIT ${LIST_LIMIT}`, [...params]),
		db.query(`SELECT name, params, sum(total) AS total FROM ${totalsOfRange} WHERE kind = 'event' GROUP BY name, params ORDER BY total DESC, name, params LIMIT ${LIST_LIMIT}`, [...params]),
		db.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, page, helpful, comment FROM meeko_analytics_comments WHERE day BETWEEN $1::date AND $2::date ORDER BY id DESC LIMIT ${LIST_LIMIT}`, [...params]),
	])
	const [total] = totals.rows
	return {
		totals: { views: Number(total?.views ?? 0), events: Number(total?.events ?? 0), helpful: Number(total?.helpful ?? 0), unhelpful: Number(total?.unhelpful ?? 0) },
		days: days.rows.map((row) => ({ day: text(row.day), views: Number(row.views) })),
		months: months.rows.map((row) => ({ month: text(row.month), views: Number(row.views) })),
		pages: pages.rows.map((row) => ({ page: text(row.page), views: Number(row.views), helpful: Number(row.helpful), unhelpful: Number(row.unhelpful) })),
		events: events.rows.map((row) => ({ name: text(row.name), params: row.params ? (JSON.parse(text(row.params)) as EventParams) : {}, total: Number(row.total) })),
		comments: comments.rows.map((row) => ({ day: text(row.day), page: text(row.page), helpful: row.helpful === true, comment: text(row.comment) })),
	}
}
