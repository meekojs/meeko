import type { MonitoringIssue, MonitoringIssueDetail, Queryable } from 'meeko-docs-content/db'

// Ingestion of the errors of the Meeko applications: the key of a project authenticates the batch,
// and the batch is stored grouped into issues (meeko-docs-content `recordErrorReports`).
import { ApiError } from '@meekojs/meeko/server'
import { findMonitoringProject, listMonitoringIssues, listMonitoringProjects, monitoringIssueDetail, recordErrorReports, setMonitoringIssueStatus } from 'meeko-docs-content/db'

import type { ErrorBatchInput, IssueDetail, IssueList, IssueListInput, IssueStatus } from '../../shared/schemas/monitoring'

import { issuePageSize } from '../../shared/schemas/monitoring'
import { databaseTask } from './errors'

const bearer = /^Bearer\s+(\S+)$/i

/** The key of `Authorization: Bearer <key>`, or `undefined`. */
export function bearerKey(header: string | null): string | undefined {
	return header ? bearer.exec(header.trim())?.[1] : undefined
}

/**
 * Stores a batch for the project of `key`. An unknown or missing key is `401 INVALID_KEY`, the same
 * answer for both, so the ingestion does not tell which keys exist.
 */
export function ingestErrors(db: Queryable, key: string | undefined, batch: ErrorBatchInput): Promise<{ project: string; issues: number }> {
	return databaseTask(async () => {
		const project = key ? await findMonitoringProject(db, key) : undefined
		if (!project) throw new ApiError('INVALID_KEY', 401, 'Unknown monitoring key')
		const issues = await recordErrorReports(db, project.id, batch)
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
	return { ...issueFields(issue), stack: issue.stack, fingerprint: issue.fingerprint, lastPlatform: issue.lastPlatform, lastRequestId: issue.lastRequestId, resolvedAt: iso(issue.resolvedAt), days: [...issue.days] }
}

/** Opens, resolves or ignores an issue and returns it; `404 ISSUE_NOT_FOUND` if it does not exist. */
export async function changeIssueStatus(db: Queryable, id: number, status: IssueStatus): Promise<IssueDetail> {
	if (!(await setMonitoringIssueStatus(db, id, status))) throw new ApiError('ISSUE_NOT_FOUND', 404, `Issue ${id} does not exist`)
	return readIssue(db, id)
}
