// Error monitoring of the Meeko applications: the projects and their keys, and the batches that
// `MEEKO_MONITORING_URL` sends, grouped into issues by the fingerprint the core computes.
import { createHash, randomBytes } from 'node:crypto'

import type { MonitoringKind, MonitoringStatus } from '../monitoring/shared'
import type { Queryable } from './pool'

import { issueDetailDays, issueTrendDays } from '../monitoring/shared'

/** What prefixes a key, so a leaked one is recognizable in a log or a secret scanner. */
const keyPrefix = 'mk_'
const keyBytes = 32

/** A project that may report errors. */
export interface MonitoringProject {
	readonly id: number
	readonly name: string
}

/** One grouped error of a batch, as {@link recordErrorReports} stores it. */
export interface IncomingErrorReport {
	readonly kind: MonitoringKind
	readonly name: string
	readonly message: string
	readonly stack?: string | undefined
	readonly fingerprint: string
	readonly requestId: string
	/** The page path of a browser error. */
	readonly path?: string | undefined
	readonly count: number
}

/** A batch of a project, without what the project already says (its name). */
export interface IncomingErrorBatch {
	readonly environment: string
	readonly release?: string | undefined
	readonly platform?: string | undefined
	readonly reports: readonly IncomingErrorReport[]
}

const keyHash = (key: string): Buffer => createHash('sha256').update(key).digest()

/**
 * Creates a project and returns its key, the only time it is readable: only its SHA-256 is stored.
 * A name that already exists fails with the unique violation of PostgreSQL (`23505`).
 */
export async function createMonitoringProject(db: Queryable, name: string): Promise<MonitoringProject & { readonly key: string }> {
	const key = keyPrefix + randomBytes(keyBytes).toString('base64url')
	const { rows } = await db.query<{ id: string }>('INSERT INTO monitoring_projects (name, key_hash) VALUES ($1, $2) RETURNING id', [name, keyHash(key)])
	return { id: Number(rows[0]!.id), name, key }
}

/** The project of a key, or `undefined` for an unknown key. */
export async function findMonitoringProject(db: Queryable, key: string): Promise<MonitoringProject | undefined> {
	if (!key.startsWith(keyPrefix)) return undefined
	const { rows } = await db.query<{ id: string; name: string }>('SELECT id, name FROM monitoring_projects WHERE key_hash = $1', [keyHash(key)])
	const row = rows[0]
	return row ? { id: Number(row.id), name: row.name } : undefined
}

/** Reports with the same fingerprint as one, so a batch never updates an issue twice. */
function merged(reports: readonly IncomingErrorReport[]): IncomingErrorReport[] {
	const byFingerprint = new Map<string, IncomingErrorReport>()
	for (const report of reports) {
		const known = byFingerprint.get(report.fingerprint)
		byFingerprint.set(report.fingerprint, known ? { ...report, count: known.count + report.count } : report)
	}
	return [...byFingerprint.values()]
}

/**
 * Stores a batch of a project in one statement: each report adds its count to its issue (created on
 * first sight) and to the issue's day, and keeps the latest sample. A resolved issue that happens
 * again opens again; an ignored one stays ignored. The time is the server's, not the batch's.
 * @returns How many issues the batch touched.
 */
export async function recordErrorReports(db: Queryable, projectId: number, batch: IncomingErrorBatch): Promise<number> {
	const reports = merged(batch.reports)
	if (!reports.length) return 0
	const { rowCount } = await db.query(
		`WITH input AS (
			SELECT * FROM jsonb_to_recordset($2::jsonb) AS r(fingerprint text, kind text, name text, message text, stack text, "requestId" text, path text, count bigint)
		), project AS (
			UPDATE monitoring_projects SET last_report_at = now() WHERE id = $1
		), issues AS (
			INSERT INTO monitoring_issues AS issue (project_id, environment, fingerprint, kind, name, message, stack, occurrences, first_seen, last_seen, last_release, last_platform, last_request_id, last_path)
			SELECT $1, $3, fingerprint, kind, name, message, stack, count, now(), now(), $4, $5, "requestId", path FROM input
			ON CONFLICT (project_id, environment, fingerprint) DO UPDATE SET
				kind = excluded.kind,
				name = excluded.name,
				message = excluded.message,
				stack = coalesce(excluded.stack, issue.stack),
				occurrences = issue.occurrences + excluded.occurrences,
				last_seen = excluded.last_seen,
				last_release = coalesce(excluded.last_release, issue.last_release),
				last_platform = coalesce(excluded.last_platform, issue.last_platform),
				last_request_id = excluded.last_request_id,
				last_path = excluded.last_path,
				status = CASE WHEN issue.status = 'resolved' THEN 'open' ELSE issue.status END,
				resolved_at = CASE WHEN issue.status = 'resolved' THEN NULL ELSE issue.resolved_at END
			RETURNING issue.id, issue.fingerprint
		)
		INSERT INTO monitoring_issue_days AS days (issue_id, day, occurrences)
		SELECT issues.id, (now() AT TIME ZONE 'UTC')::date, input.count FROM issues JOIN input USING (fingerprint)
		ON CONFLICT (issue_id, day) DO UPDATE SET occurrences = days.occurrences + excluded.occurrences`,
		[projectId, JSON.stringify(reports), batch.environment, batch.release ?? null, batch.platform ?? null],
	)
	return rowCount ?? reports.length
}

/** A project with how many issues it has open. */
export interface MonitoringProjectSummary extends MonitoringProject {
	readonly createdAt: Date
	readonly lastReportAt: Date | null
	readonly open: number
}

/** An issue as the list shows it. */
export interface MonitoringIssue {
	readonly id: number
	readonly project: string
	readonly environment: string
	readonly kind: MonitoringKind
	readonly name: string
	readonly message: string
	readonly status: MonitoringStatus
	readonly occurrences: number
	readonly firstSeen: Date
	readonly lastSeen: Date
	readonly lastRelease: string | null
	readonly lastPath: string | null
	/** Occurrences per UTC day of the last {@link issueTrendDays} days, oldest first. */
	readonly trend: readonly number[]
}

/** An issue with its latest sample and its daily occurrences. */
export interface MonitoringIssueDetail extends Omit<MonitoringIssue, 'trend'> {
	readonly stack: string | null
	readonly fingerprint: string
	readonly lastPlatform: string | null
	readonly lastRequestId: string | null
	readonly resolvedAt: Date | null
	/** Occurrences per UTC day of the last {@link issueDetailDays} days, oldest first. */
	readonly days: readonly { readonly day: string; readonly occurrences: number }[]
}

/** Filter of {@link listMonitoringIssues}. */
export interface MonitoringIssueFilter {
	readonly project?: string | undefined
	readonly status?: MonitoringStatus | undefined
	readonly environment?: string | undefined
	/** Text the name or the message must contain, ignoring case. */
	readonly query?: string | undefined
	readonly limit?: number
	readonly offset?: number
}

/** The projects by name, with their open issues. */
export async function listMonitoringProjects(db: Queryable): Promise<MonitoringProjectSummary[]> {
	const { rows } = await db.query<{ id: string; name: string; created_at: Date; last_report_at: Date | null; open: string }>(
		`SELECT p.id, p.name, p.created_at, p.last_report_at, count(i.id) FILTER (WHERE i.status = 'open') AS open
		FROM monitoring_projects p LEFT JOIN monitoring_issues i ON i.project_id = p.id
		GROUP BY p.id ORDER BY p.name`,
	)
	return rows.map((row) => ({ id: Number(row.id), name: row.name, createdAt: row.created_at, lastReportAt: row.last_report_at, open: Number(row.open) }))
}

interface IssueRow {
	id: string
	project: string
	environment: string
	kind: MonitoringKind
	name: string
	message: string
	status: MonitoringStatus
	occurrences: string
	first_seen: Date
	last_seen: Date
	last_release: string | null
	last_path: string | null
}

const issueColumns = 'i.id, p.name AS project, i.environment, i.kind, i.name, i.message, i.status, i.occurrences, i.first_seen, i.last_seen, i.last_release, i.last_path'

const issue = (row: IssueRow) => ({
	id: Number(row.id),
	project: row.project,
	environment: row.environment,
	kind: row.kind,
	name: row.name,
	message: row.message,
	status: row.status,
	occurrences: Number(row.occurrences),
	firstSeen: row.first_seen,
	lastSeen: row.last_seen,
	lastRelease: row.last_release,
	lastPath: row.last_path,
})

/** `%` and `_` of a user's text as literals of `ILIKE`. */
const likeText = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`

/**
 * A page of the issues, the most recent first, with the total that match and the trend of each.
 * Without `status`, every status.
 */
export async function listMonitoringIssues(db: Queryable, filter: MonitoringIssueFilter = {}): Promise<{ items: MonitoringIssue[]; total: number }> {
	const query = filter.query?.trim()
	const params: unknown[] = [filter.project ?? null, filter.status ?? null, filter.environment ?? null, query ? likeText(query) : null]
	const where = `($1::text IS NULL OR p.name = $1) AND ($2::text IS NULL OR i.status = $2) AND ($3::text IS NULL OR i.environment = $3) AND ($4::text IS NULL OR i.name ILIKE $4 OR i.message ILIKE $4)`
	const { rows } = await db.query<IssueRow & { total: string; trend: number[] }>(
		`SELECT ${issueColumns}, count(*) OVER () AS total,
			ARRAY(
				SELECT coalesce(d.occurrences, 0)::int FROM generate_series((now() AT TIME ZONE 'UTC')::date - ($7::int - 1), (now() AT TIME ZONE 'UTC')::date, '1 day') AS s(day)
				LEFT JOIN monitoring_issue_days d ON d.issue_id = i.id AND d.day = s.day::date ORDER BY s.day
			) AS trend
		FROM monitoring_issues i JOIN monitoring_projects p ON p.id = i.project_id
		WHERE ${where}
		ORDER BY i.last_seen DESC, i.id DESC LIMIT $5 OFFSET $6`,
		[...params, filter.limit ?? 50, filter.offset ?? 0, issueTrendDays],
	)
	// A page past the end has no rows to carry the total: count it apart.
	const total = rows.length ? Number(rows[0]!.total) : Number((await db.query<{ total: string }>(`SELECT count(*) AS total FROM monitoring_issues i JOIN monitoring_projects p ON p.id = i.project_id WHERE ${where}`, params)).rows[0]!.total)
	return { items: rows.map((row) => ({ ...issue(row), trend: row.trend })), total }
}

/** An issue with its sample and its days, or `undefined` if it does not exist. */
export async function monitoringIssueDetail(db: Queryable, id: number): Promise<MonitoringIssueDetail | undefined> {
	const { rows } = await db.query<IssueRow & { stack: string | null; fingerprint: string; last_platform: string | null; last_request_id: string | null; resolved_at: Date | null; days: { day: string; occurrences: number }[] }>(
		`SELECT ${issueColumns}, i.stack, i.fingerprint, i.last_platform, i.last_request_id, i.resolved_at,
			ARRAY(
				SELECT json_build_object('day', to_char(s.day, 'YYYY-MM-DD'), 'occurrences', coalesce(d.occurrences, 0)) FROM generate_series((now() AT TIME ZONE 'UTC')::date - ($2::int - 1), (now() AT TIME ZONE 'UTC')::date, '1 day') AS s(day)
				LEFT JOIN monitoring_issue_days d ON d.issue_id = i.id AND d.day = s.day::date ORDER BY s.day
			) AS days
		FROM monitoring_issues i JOIN monitoring_projects p ON p.id = i.project_id WHERE i.id = $1`,
		[id, issueDetailDays],
	)
	const row = rows[0]
	if (!row) return undefined
	return { ...issue(row), stack: row.stack, fingerprint: row.fingerprint, lastPlatform: row.last_platform, lastRequestId: row.last_request_id, resolvedAt: row.resolved_at, days: row.days.map((day) => ({ day: day.day, occurrences: Number(day.occurrences) })) }
}

/** Marks an issue open, resolved or ignored. @returns Whether the issue exists. */
export async function setMonitoringIssueStatus(db: Queryable, id: number, status: MonitoringStatus): Promise<boolean> {
	const { rowCount } = await db.query(`UPDATE monitoring_issues SET status = $2, resolved_at = CASE WHEN $2 = 'resolved' THEN now() ELSE NULL END WHERE id = $1`, [id, status])
	return rowCount === 1
}
