import type { ProposalOutcome } from '../agent/gate'
import type { ReviewCandidate } from '../agent/review'
import type { Database, Queryable } from './pool'

/** Where a run of the maintainer agent is: going, or ended well or badly. */
export type AgentRunStatus = 'completed' | 'failed' | 'running'

/** What a run spent, from the usage the Claude API reports. */
export interface AgentRunUsage {
	readonly inputTokens: number
	readonly outputTokens: number
	readonly cacheReadTokens: number
	readonly cacheWriteTokens: number
	readonly requests: number
}

/** A row of `docs_agent_runs`, without its report. */
export interface AgentRunRecord {
	readonly id: number
	/** What started it, such as `manual` or `schedule`. */
	readonly trigger: string
	readonly status: AgentRunStatus
	readonly model: string
	readonly startedAt: Date
	/** When it ended, or `null` while it runs. */
	readonly finishedAt: Date | null
	readonly summary: string | null
	/** Why it failed, without secrets, or `null`. */
	readonly error: string | null
	readonly usage: AgentRunUsage
	/** The snapshot it published, or `null`. The snapshot may be pruned since: there is no foreign key. */
	readonly snapshotId: number | null
}

/** The JSON that a run stores in `report`. */
export interface AgentRunReport {
	/** What the gate did with each proposal. */
	readonly outcomes?: readonly ProposalOutcome[]
	/** Ideas that need a person: what the agent saw but cannot do. */
	readonly suggestions?: readonly string[]
	/** What it did not get to, as the agent told it or as the run before it left it: the next run starts there. */
	readonly remaining?: readonly string[]
	/** How many code facts differ from the last completed run. */
	readonly changedFacts?: number
	/** The files that a review (`agent/review`) covered, whether it changed them or not. */
	readonly reviewed?: readonly string[]
}

/** A run with its report. */
export interface AgentRun extends AgentRunRecord {
	readonly report: AgentRunReport
}

/** Another run is going: there is at most one at a time. */
export class AgentRunBusyError extends Error {
	override readonly name = 'AgentRunBusyError'

	constructor() {
		super('Another run of the documentation agent is going; wait until it ends')
	}
}

/** Minutes after which a run that never ended is taken as dead, so a crashed process does not block the next one. */
export const staleRunMinutes = 90

/** Longest `summary` and `error` stored, in characters: a model can be wordy and an error can carry a whole response. */
export const maxRunSummaryLength = 4000
export const maxRunErrorLength = 2000

/** Most runs {@link listAgentRuns} returns, and how many it returns by default. */
export const maxListedRuns = 100
const defaultListedRuns = 20

const abandonedError = 'abandoned: the run did not finish in time'

interface RunRow {
	id: string
	trigger: string
	status: AgentRunStatus
	model: string
	started_at: Date
	finished_at: Date | null
	summary: string | null
	error: string | null
	report?: AgentRunReport
	usage: Partial<AgentRunUsage> | null
	snapshot_id: string | null
}

const columns = 'id, trigger, status, model, started_at, finished_at, summary, error, usage, snapshot_id'

/** Token counters that a run did not report are zero. */
const emptyUsage: AgentRunUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, requests: 0 }

function record(row: RunRow): AgentRunRecord {
	return {
		id: Number(row.id),
		trigger: row.trigger,
		status: row.status,
		model: row.model,
		startedAt: row.started_at,
		finishedAt: row.finished_at,
		summary: row.summary,
		error: row.error,
		usage: { ...emptyUsage, ...row.usage },
		snapshotId: row.snapshot_id === null ? null : Number(row.snapshot_id),
	}
}

/** Keeps the start of a text, with an ellipsis when it cuts. */
function truncate(text: string, limit: number): string {
	return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`
}

/** API keys and bearer tokens that an error message may quote, so the history never keeps one. */
const secretPattern = /\b(?:sk-[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._~+/=-]{16,})/g

/** `text` without API keys or bearer tokens, cut at `limit` characters: what a run stores as its summary or its error. */
export function safeText(text: string, limit: number): string {
	return truncate(text.replace(secretPattern, '[redacted]'), limit)
}

/**
 * Starts a run: a row `running`. A run `running` for more than {@link staleRunMinutes} is first
 * marked `failed` (it died without ending), so a crash does not block every later run.
 * {@link AgentRunBusyError} when another run is going: the database allows one at a time.
 */
export async function startAgentRun(db: Database, input: { readonly trigger: string; readonly model: string }): Promise<AgentRunRecord> {
	const trigger = input.trigger.trim()
	if (!trigger || trigger.length > 64) throw new TypeError('The trigger of a run has 1 to 64 characters')
	if (!input.model.trim()) throw new TypeError('A run needs a model')
	await db.query("UPDATE docs_agent_runs SET status = 'failed', finished_at = now(), error = $2 WHERE status = 'running' AND started_at < now() - make_interval(mins => $1)", [staleRunMinutes, abandonedError])
	try {
		const result = await db.query<RunRow>(`INSERT INTO docs_agent_runs (trigger, model) VALUES ($1, $2) RETURNING ${columns}`, [trigger, input.model.trim()])
		return record(result.rows[0]!)
	} catch (error) {
		// 23505: unique_violation of the index that allows one `running` row.
		if ((error as { code?: string }).code === '23505') throw new AgentRunBusyError()
		throw error
	}
}

/** How a run ended. */
export interface AgentRunResult {
	readonly status: 'completed' | 'failed'
	readonly summary?: string
	readonly error?: string
	readonly report?: AgentRunReport
	/** The code-facts fingerprint of the run, as {@link lastCompletedFacts} gives it back. */
	readonly facts?: Readonly<Record<string, string>>
	readonly usage?: AgentRunUsage
	readonly snapshotId?: number
}

/** Ends a run that is `running`. Throws when it does not exist or it already ended. */
export async function finishAgentRun(db: Queryable, id: number, result: AgentRunResult): Promise<AgentRunRecord> {
	const found = await db.query<RunRow>(
		`UPDATE docs_agent_runs SET status = $2, finished_at = now(), summary = $3, error = $4, report = $5::jsonb, facts = $6::jsonb, usage = $7::jsonb, snapshot_id = $8
		WHERE id = $1 AND status = 'running' RETURNING ${columns}`,
		[
			id,
			result.status,
			result.summary === undefined ? null : safeText(result.summary, maxRunSummaryLength),
			result.error === undefined ? null : safeText(result.error, maxRunErrorLength),
			JSON.stringify(result.report ?? {}),
			result.facts === undefined ? null : JSON.stringify(result.facts),
			JSON.stringify(result.usage ?? emptyUsage),
			result.snapshotId ?? null,
		],
	)
	const row = found.rows[0]
	if (!row) throw new Error(`Agent run ${id} does not exist or already ended`)
	return record(row)
}

/**
 * Replaces the report of a run that is still `running`, so what it already did is recorded before
 * it ends: a run that dies meanwhile is marked failed later with this report. A run that ended is
 * left as it is.
 */
export async function updateAgentRunReport(db: Queryable, id: number, report: AgentRunReport): Promise<void> {
	await db.query("UPDATE docs_agent_runs SET report = $2::jsonb WHERE id = $1 AND status = 'running'", [id, JSON.stringify(report)])
}

/** The code facts of the most recent completed run that stored them, or `null` when none did: the baseline of the next run. */
export async function lastCompletedFacts(db: Queryable): Promise<Readonly<Record<string, string>> | null> {
	const result = await db.query<{ facts: Record<string, string> }>("SELECT facts FROM docs_agent_runs WHERE status = 'completed' AND facts IS NOT NULL ORDER BY id DESC LIMIT 1")
	return result.rows[0]?.facts ?? null
}

/** What each run started by `trigger` in the last `hours` spent: `null` for one that is going or died without saying it. */
export async function usageSince(db: Queryable, trigger: string, hours: number): Promise<ReadonlyArray<AgentRunUsage | null>> {
	const result = await db.query<{ usage: Partial<AgentRunUsage> | null }>('SELECT usage FROM docs_agent_runs WHERE trigger = $1 AND started_at > now() - make_interval(hours => $2)', [trigger, hours])
	return result.rows.map(({ usage }) => (usage && Object.keys(usage).length ? { ...emptyUsage, ...usage } : null))
}

/**
 * The Spanish originals that the database owns, with what a review chooses by: when the last one
 * covered each, the age of its text and how many readers voted it unhelpful since. Only the votes are
 * read, never the comments: anybody can write one, and the text of a reader must not reach the model.
 */
export async function reviewCandidates(db: Queryable): Promise<ReviewCandidate[]> {
	const result = await db.query<{ file: string; reviewed_at: Date | null; changed_at: Date | null; unhelpful: number }>(
		`WITH reviewed AS (
			SELECT file, max(r.started_at) AS at FROM docs_agent_runs AS r CROSS JOIN LATERAL jsonb_array_elements_text(r.report->'reviewed') AS file
			WHERE r.report ? 'reviewed' GROUP BY file
		)
		SELECT s.source_file AS file, v.at AS reviewed_at, p.published_at AS changed_at,
			(SELECT count(*)::int FROM docs_feedback AS f WHERE f.site = s.site AND f.path = s.path AND NOT f.helpful AND f.created_at > COALESCE(v.at, '-infinity')) AS unhelpful
		FROM docs_sources AS s
		LEFT JOIN reviewed AS v ON v.file = s.source_file
		LEFT JOIN docs_revisions AS p ON p.source_id = s.id AND p.status = 'published'
		WHERE s.site = 'site' AND s.locale = 'es' AND s.kind IN ('guide', 'reference') AND s.origin = 'database' AND s.source_file IS NOT NULL AND s.removed_at IS NULL`,
	)
	return result.rows.map((row) => ({ file: row.file, reviewedAt: row.reviewed_at, changedAt: row.changed_at, unhelpful: row.unhelpful }))
}

/** Runs that {@link reportsSinceFacts} reads at most: more than a month of daily ones. */
const maxRecentReports = 50

/**
 * The report of the run whose facts are the baseline ({@link lastCompletedFacts}), and those of the
 * runs that ended after it, newest first: what was already done about the changes since then.
 */
export async function reportsSinceFacts(db: Queryable): Promise<{ readonly baseline: AgentRunReport | null; readonly since: readonly AgentRunReport[] }> {
	const result = await db.query<{ report: AgentRunReport | null; baseline: boolean }>(
		`WITH baseline AS (SELECT max(id) AS id FROM docs_agent_runs WHERE status = 'completed' AND facts IS NOT NULL)
		SELECT r.report, r.id IS NOT DISTINCT FROM b.id AS baseline FROM docs_agent_runs AS r CROSS JOIN baseline AS b
		WHERE r.status <> 'running' AND r.id >= COALESCE(b.id, 0) ORDER BY r.id DESC LIMIT $1`,
		[maxRecentReports],
	)
	return { baseline: result.rows.find((row) => row.baseline)?.report ?? null, since: result.rows.filter((row) => !row.baseline).map((row) => row.report ?? {}) }
}

/** The runs, newest first, without their report: 20 by default and 100 at most. */
export async function listAgentRuns(db: Queryable, options: { readonly limit?: number } = {}): Promise<AgentRunRecord[]> {
	const limit = options.limit ?? defaultListedRuns
	if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('The limit must be a positive integer')
	const result = await db.query<RunRow>(`SELECT ${columns} FROM docs_agent_runs ORDER BY started_at DESC, id DESC LIMIT $1`, [Math.min(limit, maxListedRuns)])
	return result.rows.map(record)
}

/** A run with its report, or `null` when it does not exist. */
export async function getAgentRun(db: Queryable, id: number): Promise<AgentRun | null> {
	const result = await db.query<RunRow>(`SELECT ${columns}, report FROM docs_agent_runs WHERE id = $1`, [id])
	const row = result.rows[0]
	return row ? { ...record(row), report: row.report ?? {} } : null
}
