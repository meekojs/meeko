// The runs of the agent that a person requested from the dashboard (`docs_agent_run_requests`): the
// dashboard of production has no key of the Claude API, so it only stores a request, and the job
// that has the key takes it (`docs:agent`). A release that changed the public API requests one too,
// with a budget (`agent/release`). There is at most one open request.
import type { Queryable } from './pool'

import { maxRunErrorLength, safeText, staleRunMinutes } from './agent-runs'
import { database } from './pool'

/** Where a request is: waiting, being served by a job, or ended. */
export type AgentRunRequestStatus = 'completed' | 'failed' | 'pending' | 'running'

/** A row of `docs_agent_run_requests`. */
export interface AgentRunRequest {
	readonly id: number
	/** The user of the session that requested it, or `release`. */
	readonly requestedBy: string
	readonly requestedAt: Date
	readonly status: AgentRunRequestStatus
	/** When a job took it, or `null` while it waits. */
	readonly startedAt: Date | null
	readonly finishedAt: Date | null
	/** The run that served it, or `null`. */
	readonly runId: number | null
	/** Why it failed, without secrets, or `null`. */
	readonly error: string | null
	/** For the request of a release, what its run may spend in tokens weighted by their price; `null` for the one of a person. */
	readonly tokenBudget: number | null
	/** For the request of a release, the hash of the code facts it was made for; `null` for the one of a person. */
	readonly factsHash: string | null
}

interface RequestRow {
	id: string
	requested_by: string
	requested_at: Date
	status: AgentRunRequestStatus
	started_at: Date | null
	finished_at: Date | null
	run_id: string | null
	error: string | null
	token_budget: number | null
	facts_hash: string | null
}

const columns = 'id, requested_by, requested_at, status, started_at, finished_at, run_id, error, token_budget, facts_hash'

/** Why a request whose job never ended is marked failed. */
const abandonedError = 'abandoned: the job that took the request did not finish in time'

function request(row: RequestRow): AgentRunRequest {
	return {
		id: Number(row.id),
		requestedBy: row.requested_by,
		requestedAt: row.requested_at,
		status: row.status,
		startedAt: row.started_at,
		finishedAt: row.finished_at,
		runId: row.run_id === null ? null : Number(row.run_id),
		error: row.error,
		tokenBudget: row.token_budget,
		factsHash: row.facts_hash,
	}
}

/** The open request (`pending` or `running`), or `null`. */
async function openRequest(db: Queryable): Promise<AgentRunRequest | null> {
	const result = await db.query<RequestRow>(`SELECT ${columns} FROM docs_agent_run_requests WHERE status IN ('pending', 'running') LIMIT 1`)
	return result.rows[0] ? request(result.rows[0]) : null
}

/**
 * Requests a run of the agent for `requestedBy`, the user of the session. Idempotent: while a
 * request waits or runs, that one is given back with `created: false` and nothing is stored, except
 * that a person takes over the waiting request of a release, whose run then has no budget of its own.
 */
export async function requestAgentRun(db: Queryable, input: { readonly requestedBy: string; readonly release?: { readonly tokenBudget: number; readonly factsHash: string } }): Promise<{ readonly request: AgentRunRequest; readonly created: boolean }> {
	const requestedBy = input.requestedBy.trim()
	if (!requestedBy || requestedBy.length > 200) throw new TypeError('The user of a request has 1 to 200 characters')
	// The unique index of the open request answers a concurrent one: nothing is inserted, and it is read below.
	const inserted = await db.query<RequestRow>(`INSERT INTO docs_agent_run_requests (requested_by, token_budget, facts_hash) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING ${columns}`, [requestedBy, input.release?.tokenBudget ?? null, input.release?.factsHash ?? null])
	if (inserted.rows[0]) return { request: request(inserted.rows[0]), created: true }
	if (!input.release) {
		// The hash stays: the release was already requested.
		const taken = await db.query<RequestRow>(`UPDATE docs_agent_run_requests SET requested_by = $1, token_budget = NULL WHERE status = 'pending' AND token_budget IS NOT NULL RETURNING ${columns}`, [requestedBy])
		if (taken.rows[0]) return { request: request(taken.rows[0]), created: false }
	}
	const open = await openRequest(db)
	if (!open) throw new Error('The open request of the documentation agent ended while it was requested again; request it once more')
	return { request: open, created: false }
}

/** Whether a release already requested a run for the code with that hash of facts, however it ended. */
export async function wasReleaseRequested(db: Queryable, factsHash: string): Promise<boolean> {
	return (await db.query('SELECT 1 FROM docs_agent_run_requests WHERE facts_hash = $1 LIMIT 1', [factsHash])).rows.length > 0
}

/**
 * Takes the pending request, if any: it becomes `running`. A request `running` for longer than
 * {@link staleRunMinutes} is first marked `failed`, since its job died, so it never blocks the next.
 * Two jobs never take the same request.
 */
export async function claimAgentRunRequest(db: Queryable = database()): Promise<AgentRunRequest | null> {
	await db.query("UPDATE docs_agent_run_requests SET status = 'failed', finished_at = now(), error = $2 WHERE status = 'running' AND started_at < now() - make_interval(mins => $1)", [staleRunMinutes, abandonedError])
	const result = await db.query<RequestRow>(`UPDATE docs_agent_run_requests SET status = 'running', started_at = now() WHERE status = 'pending' RETURNING ${columns}`)
	return result.rows[0] ? request(result.rows[0]) : null
}

/** Gives a taken request back to the queue, as when another run was going: the next job takes it. */
export async function releaseAgentRunRequest(db: Queryable, id: number): Promise<void> {
	await db.query("UPDATE docs_agent_run_requests SET status = 'pending', started_at = NULL WHERE id = $1 AND status = 'running'", [id])
}

/** How a request ended: with the run that served it, or with why it failed. */
export type AgentRunRequestResult = { readonly status: 'completed'; readonly runId: number } | { readonly status: 'failed'; readonly error: string; readonly runId?: number }

/** Ends a request that is `running`; one that already ended is left as it is. */
export async function finishAgentRunRequest(db: Queryable, id: number, result: AgentRunRequestResult): Promise<void> {
	const error = result.status === 'failed' ? safeText(result.error, maxRunErrorLength) : null
	await db.query("UPDATE docs_agent_run_requests SET status = $2, finished_at = now(), run_id = $3, error = $4 WHERE id = $1 AND status = 'running'", [id, result.status, result.runId ?? null, error])
}

/** The open request, or else the last one that ended, or `null` without any: what the dashboard shows. */
export async function latestAgentRunRequest(db: Queryable): Promise<AgentRunRequest | null> {
	const result = await db.query<RequestRow>(`SELECT ${columns} FROM docs_agent_run_requests ORDER BY (status IN ('pending', 'running')) DESC, requested_at DESC, id DESC LIMIT 1`)
	return result.rows[0] ? request(result.rows[0]) : null
}
