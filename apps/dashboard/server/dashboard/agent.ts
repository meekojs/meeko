// The documentation agent as the dashboard shows it: its history, the detail of a run and the
// sources that hold its drafts. The runs come from `docs_agent_runs` (meeko-docs-content/db); the
// agent itself runs in a child process of the job runner (scripts/content-job.mjs), never here.
import type { AgentRun, AgentRunRecord, AgentRunRequest, Queryable } from 'meeko-docs-content/db'

import { ApiError } from '@meekojs/meeko/server'
import { apiKeyVariable } from 'meeko-docs-content/agent/client'
import { getAgentRun, latestAgentRunRequest, listAgentRuns, requestAgentRun, staleRunMinutes } from 'meeko-docs-content/db'

import type { AgentAction, AgentList, AgentOutcomeCounts, AgentRunDetail, AgentRunRequestView, AgentRunRow } from '../../shared/schemas/dashboard'

import { agentDraftReviewDays } from '../../shared/schemas/dashboard'

/** Runs the history lists. */
export const listedRuns = 30

const actions: readonly AgentAction[] = ['published', 'created', 'draft', 'rejected', 'unchanged']

const emptyCounts = (): AgentOutcomeCounts => ({ published: 0, created: 0, draft: 0, rejected: 0, unchanged: 0 })

/** Why a run that never ended is shown as failed; the package writes the same to a run it takes for dead. */
const abandonedError = 'abandoned: the run did not finish in time'

/** Whether the environment holds the key of the Claude API: only that, never the key. */
export const hasAgentKey = (env: Readonly<Record<string, string | undefined>>): boolean => Boolean(env[apiKeyVariable]?.trim())

/**
 * A run `running` for longer than the package waits is a process that died: the next run will
 * mark it failed, and the history already shows it so.
 */
function runRow(run: AgentRunRecord, counts: AgentOutcomeCounts, now: number): AgentRunRow {
	const abandoned = run.status === 'running' && now - run.startedAt.getTime() > staleRunMinutes * 60_000
	return {
		id: run.id,
		trigger: run.trigger,
		status: abandoned ? 'failed' : run.status,
		model: run.model,
		startedAt: run.startedAt.toISOString(),
		finishedAt: run.finishedAt?.toISOString() ?? null,
		summary: run.summary,
		error: abandoned ? (run.error ?? abandonedError) : run.error,
		usage: { ...run.usage },
		snapshotId: run.snapshotId,
		counts,
	}
}

/** What the gate did with the proposals of each run, in one query over the reports. */
async function outcomeCounts(db: Queryable, ids: readonly number[]): Promise<Map<number, AgentOutcomeCounts>> {
	const counts = new Map<number, AgentOutcomeCounts>()
	if (!ids.length) return counts
	const result = await db.query<{ id: string; action: string; total: string }>(
		`SELECT r.id, o->>'action' AS action, count(*) AS total
		FROM docs_agent_runs AS r CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.report->'outcomes') = 'array' THEN r.report->'outcomes' ELSE '[]'::jsonb END) AS o
		WHERE r.id = ANY($1::bigint[]) GROUP BY r.id, o->>'action'`,
		[ids],
	)
	for (const row of result.rows) {
		const action = actions.find((candidate) => candidate === row.action)
		if (!action) continue
		const current = counts.get(Number(row.id)) ?? emptyCounts()
		current[action] = Number(row.total)
		counts.set(Number(row.id), current)
	}
	return counts
}

/** A request of a run as the screen shows it, with its dates as ISO text. */
function requestView(request: AgentRunRequest): AgentRunRequestView {
	return { ...request, requestedAt: request.requestedAt.toISOString(), startedAt: request.startedAt?.toISOString() ?? null, finishedAt: request.finishedAt?.toISOString() ?? null }
}

/** The history of the agent, newest first, whether this dashboard can start a run, and the last request of one. */
export async function readAgentRuns(db: Queryable, configured: boolean, now = Date.now()): Promise<AgentList> {
	const [runs, request] = await Promise.all([listAgentRuns(db, { limit: listedRuns }), latestAgentRunRequest(db)])
	const counts = await outcomeCounts(
		db,
		runs.map((run) => run.id),
	)
	return { configured, runs: runs.map((run) => runRow(run, counts.get(run.id) ?? emptyCounts(), now)), request: request && requestView(request) }
}

/**
 * Requests a run for the job that has the key of the Claude API, signed by `requestedBy`, the user of
 * the session: the dashboard of production never runs the agent itself. While a request is open,
 * that one is given back.
 */
export async function requestRun(db: Queryable, requestedBy: string): Promise<AgentRunRequestView> {
	return requestView((await requestAgentRun(db, { requestedBy })).request)
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const id = (value: unknown): number | null => (typeof value === 'number' && Number.isSafeInteger(value) ? value : null)

/** The outcomes, the suggestions and what remains of a stored report, which is JSON: only what has the right shape is kept. */
function readReport(run: AgentRun): Pick<AgentRunDetail, 'changedFacts' | 'outcomes' | 'remaining' | 'suggestions'> {
	const report = run.report
	const outcomes = (Array.isArray(report.outcomes) ? report.outcomes : []).flatMap((outcome) => {
		const action = actions.find((candidate) => candidate === outcome?.action)
		if (!action) return []
		return [{ file: text(outcome.file), action, problems: (Array.isArray(outcome.problems) ? outcome.problems : []).map(text), note: text(outcome.note), revisionId: id(outcome.revisionId), sourceId: id(outcome.sourceId), resumes: outcome.resumes === true }]
	})
	const texts = (value: unknown): string[] => (Array.isArray(value) ? value : []).map(text).filter(Boolean)
	return { changedFacts: id(report.changedFacts), outcomes, suggestions: texts(report.suggestions), remaining: texts(report.remaining) }
}

/** One run with its report, or `404 AGENT_RUN_NOT_FOUND`. */
export async function readAgentRun(db: Queryable, runId: number, now = Date.now()): Promise<AgentRunDetail> {
	const run = await getAgentRun(db, runId)
	if (!run) throw new ApiError('AGENT_RUN_NOT_FOUND', 404, `Run ${runId} of the documentation agent does not exist`)
	const report = readReport(run)
	const counts = emptyCounts()
	for (const outcome of report.outcomes) counts[outcome.action]++
	return { ...runRow(run, counts, now), ...report }
}

/** Whether a draft of the agent written at `since` has waited for a person longer than {@link agentDraftReviewDays}. */
export const agentDraftIsOverdue = (since: Date, now = Date.now()): boolean => now - since.getTime() > agentDraftReviewDays * 24 * 60 * 60_000

/**
 * The current sources that have a draft the agent wrote and nobody has taken over, by id, with since
 * when the oldest one waits: a person who saves that draft takes it over (its `author_kind` becomes
 * `human`), so it leaves the list. Could move to meeko-docs-content/db next to `listRevisions`.
 */
export async function agentDraftSources(db: Queryable): Promise<ReadonlyMap<number, Date>> {
	const result = await db.query<{ source_id: string; since: Date }>("SELECT r.source_id, min(r.created_at) AS since FROM docs_revisions AS r JOIN docs_sources AS s ON s.id = r.source_id WHERE r.status = 'draft' AND r.author_kind = 'agent' AND s.removed_at IS NULL GROUP BY r.source_id")
	return new Map(result.rows.map((row) => [Number(row.source_id), row.since]))
}

/**
 * The ids of the drafts of the agent that are older than the published text of their source: publishing one as it
 * is could put the document back to a previous version. A subset of {@link agentDraftSources}.
 */
export async function agentDraftStaleSourceIds(db: Queryable): Promise<ReadonlySet<number>> {
	const result = await db.query<{ source_id: string }>("SELECT DISTINCT r.source_id FROM docs_revisions AS r JOIN docs_sources AS s ON s.id = r.source_id JOIN docs_revisions AS p ON p.source_id = r.source_id AND p.status = 'published' WHERE r.status = 'draft' AND r.author_kind = 'agent' AND s.removed_at IS NULL AND p.published_at > r.created_at")
	return new Set(result.rows.map((row) => Number(row.source_id)))
}

/** Whether a run is going in any process (the dashboard's, a release step, a terminal) and is not abandoned. */
async function runIsGoing(db: Queryable): Promise<boolean> {
	const result = await db.query("SELECT 1 FROM docs_agent_runs WHERE status = 'running' AND started_at > now() - make_interval(mins => $1) LIMIT 1", [staleRunMinutes])
	return result.rows.length > 0
}

/**
 * Refuses to start a run: `503 AGENT_NOT_CONFIGURED` without the key of the Claude API in the
 * environment, `409 AGENT_RUNNING` while another run is going in any process. The package makes
 * the same check when the run starts (`AgentRunBusyError`); this one answers before a process is spawned.
 */
export async function assertAgentCanStart(db: Queryable, configured: boolean): Promise<void> {
	if (!configured) throw new ApiError('AGENT_NOT_CONFIGURED', 503, `${apiKeyVariable} is not set in the dashboard`)
	if (await runIsGoing(db)) throw new ApiError('AGENT_RUNNING', 409, 'A run of the documentation agent is going')
}
