import type { MonitoringIssue, MonitoringIssueDetail, PerformanceHistogram, PerformanceMetric, Queryable } from 'meeko-docs-content/db'

// Ingestion of the errors of the Meeko applications: the key of a project authenticates the batch,
// and the batch is stored grouped into issues (meeko-docs-content `recordErrorReports`).
import { ApiError, performancePercentile } from '@meekojs/meeko/server'
import { findMonitoringProject, listMonitoringIssues, listMonitoringProjects, monitoringIssueDetail, performanceEnvironments, readPerformance, recordErrorReports, recordPerformance, setMonitoringIssuesStatus } from 'meeko-docs-content/db'

import type { ErrorBatchInput, IssueDetail, IssueList, IssueListInput, IssueStatus, PerformanceInput, PerformanceSummary, PerformanceView, RoutePerformance } from '../../shared/schemas/monitoring'
import type { ErrorAlert } from './error-alert'

import { issuePageSize } from '../../shared/schemas/monitoring'
import { databaseTask } from './errors'

const bearer = /^Bearer\s+(\S+)$/i

/** The key of `Authorization: Bearer <key>`, or `undefined`. */
export function bearerKey(header: string | null): string | undefined {
	return header ? bearer.exec(header.trim())?.[1] : undefined
}

/**
 * Stores a batch for the project of `key`. An unknown or missing key is `401 INVALID_KEY`, the same
 * answer for both, so the ingestion does not tell which keys exist. `alert` learns of the errors that open.
 */
export function ingestErrors(db: Queryable, key: string | undefined, batch: ErrorBatchInput, alert: ErrorAlert): Promise<{ project: string; issues: number }> {
	return databaseTask(async () => {
		const project = key ? await findMonitoringProject(db, key) : undefined
		if (!project) throw new ApiError('INVALID_KEY', 401, 'Unknown monitoring key')
		const { issues, opened } = await recordErrorReports(db, project.id, batch)
		alert(project.name, opened)
		await recordPerformance(db, project.id, batch.environment, batch.performance ?? [])
		return { project: project.name, issues }
	})
}

const iso = (date: Date | null) => date?.toISOString() ?? null

function issueFields(issue: MonitoringIssueDetail | MonitoringIssue) {
	return {
		id: issue.id,
		project: issue.project,
		environment: issue.environment,
		kind: issue.kind,
		name: issue.name,
		message: issue.message,
		status: issue.status,
		occurrences: issue.occurrences,
		firstSeen: issue.firstSeen.toISOString(),
		lastSeen: issue.lastSeen.toISOString(),
		firstRelease: issue.firstRelease,
		lastRelease: issue.lastRelease,
		lastPath: issue.lastPath,
	}
}

/** A page of the issues with the projects for the filter. `all` lists every status. */
export async function readIssues(db: Queryable, input: IssueListInput): Promise<IssueList> {
	const [list, projects] = await Promise.all([
		listMonitoringIssues(db, {
			...(input.project ? { project: input.project } : {}),
			...(input.status === 'all' ? {} : { status: input.status }),
			...(input.q.trim() ? { query: input.q } : {}),
			limit: issuePageSize,
			offset: (input.page - 1) * issuePageSize,
		}),
		listMonitoringProjects(db),
	])
	return {
		items: list.items.map((issue) => ({ ...issueFields(issue), trend: [...issue.trend] })),
		total: list.total,
		page: input.page,
		pageSize: issuePageSize,
		projects: projects.map((project) => ({ name: project.name, open: project.open, lastReportAt: iso(project.lastReportAt) })),
	}
}

/** An issue with its sample and days; `404 ISSUE_NOT_FOUND` if it does not exist. */
export async function readIssue(db: Queryable, id: number): Promise<IssueDetail> {
	const issue = await monitoringIssueDetail(db, id)
	if (!issue) throw new ApiError('ISSUE_NOT_FOUND', 404, `Issue ${id} does not exist`)
	return { ...issueFields(issue), stack: issue.stack, fingerprint: issue.fingerprint, lastPlatform: issue.lastPlatform, lastRequestId: issue.lastRequestId, resolvedAt: iso(issue.resolvedAt), statusNote: issue.statusNote, days: [...issue.days] }
}

/**
 * Opens, resolves or ignores an issue with the reason, `null` to clear the previous one, and returns
 * it; `404 ISSUE_NOT_FOUND` if it does not exist.
 */
export async function changeIssueStatus(db: Queryable, id: number, status: IssueStatus, note: string | null = null): Promise<IssueDetail> {
	if ((await changeIssuesStatus(db, [id], status, note)).notFound.length) throw new ApiError('ISSUE_NOT_FOUND', 404, `Issue ${id} does not exist`)
	return readIssue(db, id)
}

/** What {@link changeIssuesStatus} changed, and the ids that do not exist. */
export interface IssuesStatusChange {
	readonly status: IssueStatus
	readonly note: string | null
	readonly updated: readonly number[]
	readonly notFound: readonly number[]
}

/** Opens, resolves or ignores several issues at once with the reason, which their detail keeps. */
export async function changeIssuesStatus(db: Queryable, ids: readonly number[], status: IssueStatus, note: string | null): Promise<IssuesStatusChange> {
	const unique = [...new Set(ids)]
	const updated = await setMonitoringIssuesStatus(db, unique, status, note)
	const found = new Set(updated)
	return { status, note, updated, notFound: unique.filter((id) => !found.has(id)).sort((a, b) => a - b) }
}

const summary = ({ buckets }: PerformanceHistogram): PerformanceSummary => {
	const percentile = (quantile: number) => performancePercentile(buckets, quantile) ?? 0
	return { samples: buckets.reduce((total, [, count]) => total + count, 0), p50: percentile(0.5), p75: percentile(0.75), p95: percentile(0.95) }
}

const metricsOf = (route: RoutePerformance) => [route.server, route.lcp, route.inp, route.cls]
const samplesOf = (route: RoutePerformance) => Math.max(...metricsOf(route).map((metric) => metric?.samples ?? 0))

/** One row per route with the summary of each of its metrics, the most measured first. */
function routeRows(histograms: readonly PerformanceHistogram[]): RoutePerformance[] {
	const routes = new Map<string, Partial<Record<PerformanceMetric, PerformanceSummary>>>()
	for (const histogram of histograms) routes.set(histogram.route, { ...routes.get(histogram.route), [histogram.metric]: summary(histogram) })
	return [...routes].map(([route, { server = null, lcp = null, inp = null, cls = null }]) => ({ route, server, lcp, inp, cls })).sort((a, b) => samplesOf(b) - samplesOf(a))
}

/** The latency and the Web Vitals of a project per route in the last days. */
export async function readProjectPerformance(db: Queryable, input: PerformanceInput): Promise<PerformanceView> {
	const projects = (await listMonitoringProjects(db)).map(({ name }) => name)
	const project = projects.includes(input.project) ? input.project : (projects[0] ?? '')
	const environments = await performanceEnvironments(db, project)
	const environment = [input.environment, 'production'].find((name) => environments.includes(name)) ?? environments[0] ?? ''
	const routes = environment ? routeRows(await readPerformance(db, { project, environment, days: input.days })) : []
	const isPage = ({ route }: RoutePerformance) => route.startsWith('/')
	return { projects, project, environments, environment, days: input.days, pages: routes.filter(isPage), endpoints: routes.filter((route) => !isPage(route)) }
}
