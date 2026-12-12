// Performance of the Meeko applications: the histograms that `MEEKO_MONITORING_SAMPLE` adds to the
// batches of the error monitoring, stored per route and day.
import type { PerformanceMetric } from '../monitoring/shared'
import type { Queryable } from './pool'

import { maxPerformanceRoutes, performanceRetentionDays } from '../monitoring/shared'

/** The measures of one metric of a route: pairs of bucket and count. */
export interface PerformanceHistogram {
	readonly metric: PerformanceMetric
	readonly route: string
	readonly buckets: readonly (readonly [bucket: number, count: number])[]
}

/** Filter of {@link readPerformance}. */
export interface PerformanceFilter {
	readonly project: string
	readonly environment: string
	/** Days up to today, included (UTC). */
	readonly days: number
}

const keyOf = (report: Pick<PerformanceHistogram, 'metric' | 'route'>) => `${report.metric} ${report.route}`

/** One dense histogram per metric and route, in the order of their keys, like the reports of errors. */
function dense(reports: readonly PerformanceHistogram[]): { metric: PerformanceMetric; route: string; buckets: number[] }[] {
	const byKey = new Map<string, { metric: PerformanceMetric; route: string; buckets: number[] }>()
	for (const { metric, route, buckets } of reports) {
		const known = byKey.get(keyOf({ metric, route })) ?? { metric, route, buckets: [] }
		for (const [bucket, count] of buckets) {
			while (known.buckets.length <= bucket) known.buckets.push(0)
			known.buckets[bucket]! += count
		}
		byKey.set(keyOf(known), known)
	}
	return [...byKey.values()].filter(({ buckets }) => buckets.length).sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1))
}

/**
 * Adds the histograms of a batch to today's and forgets the days past
 * {@link performanceRetentionDays} of the project. Past {@link maxPerformanceRoutes} metrics and
 * routes in a day, only the known ones add up.
 * @returns How many histograms the batch touched.
 */
export async function recordPerformance(db: Queryable, projectId: number, environment: string, reports: readonly PerformanceHistogram[]): Promise<number> {
	const histograms = dense(reports)
	if (!histograms.length) return 0
	const { rowCount } = await db.query(
		`WITH today AS (
			SELECT (now() AT TIME ZONE 'UTC')::date AS day
		), expired AS (
			DELETE FROM monitoring_performance_days WHERE project_id = $1 AND day <= (SELECT day FROM today) - $5::int
		), project AS (
			UPDATE monitoring_projects SET last_report_at = now() WHERE id = $1
		), given AS (
			SELECT * FROM jsonb_to_recordset($3::jsonb) AS r(metric text, route text, buckets bigint[])
		), stored AS (
			SELECT environment, metric, route FROM monitoring_performance_days WHERE project_id = $1 AND day = (SELECT day FROM today)
		), input AS (
			SELECT given.*, stored.route IS NULL AS is_new, row_number() OVER (PARTITION BY stored.route IS NULL ORDER BY given.metric, given.route) AS place
			FROM given LEFT JOIN stored ON stored.environment = $2 AND stored.metric = given.metric AND stored.route = given.route
		)
		INSERT INTO monitoring_performance_days AS days (project_id, day, environment, metric, route, buckets)
		SELECT $1, (SELECT day FROM today), $2, metric, route, buckets FROM input
		WHERE NOT is_new OR place <= $4::int - (SELECT count(*) FROM stored)
		ORDER BY metric, route
		ON CONFLICT (project_id, day, environment, metric, route) DO UPDATE SET
			buckets = ARRAY(SELECT coalesce(a, 0) + coalesce(b, 0) FROM unnest(days.buckets, excluded.buckets) WITH ORDINALITY AS both_days(a, b, place) ORDER BY place)`,
		[projectId, environment, JSON.stringify(histograms), maxPerformanceRoutes, performanceRetentionDays],
	)
	return rowCount ?? 0
}

/** The environments a project measured in the retained days, by name. */
export async function performanceEnvironments(db: Queryable, project: string): Promise<string[]> {
	const { rows } = await db.query<{ environment: string }>('SELECT DISTINCT m.environment FROM monitoring_performance_days m JOIN monitoring_projects p ON p.id = m.project_id WHERE p.name = $1 ORDER BY m.environment', [project])
	return rows.map((row) => row.environment)
}

/** The histograms of each route and metric of a project, added up over the last days. */
export async function readPerformance(db: Queryable, filter: PerformanceFilter): Promise<PerformanceHistogram[]> {
	const { rows } = await db.query<{ route: string; metric: PerformanceMetric; buckets: [bucket: number, count: number][] }>(
		`SELECT route, metric, json_agg(json_build_array(bucket, total) ORDER BY bucket) AS buckets FROM (
			SELECT m.route, m.metric, b.place - 1 AS bucket, sum(b.count)::bigint AS total
			FROM monitoring_performance_days m JOIN monitoring_projects p ON p.id = m.project_id, unnest(m.buckets) WITH ORDINALITY AS b(count, place)
			WHERE p.name = $1 AND m.environment = $2 AND m.day > (now() AT TIME ZONE 'UTC')::date - $3::int AND b.count > 0
			GROUP BY m.route, m.metric, b.place
		) AS totals GROUP BY route, metric ORDER BY route, metric`,
		[filter.project, filter.environment, filter.days],
	)
	return rows
}
