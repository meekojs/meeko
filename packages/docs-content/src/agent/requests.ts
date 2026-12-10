// A run of the agent that serves the request of the dashboard, if there is one. The dashboard of
// production has no key of the Claude API: it stores a request (`requestAgentRun`), and the job that
// has the key (`docs:agent`) takes it here, runs the agent and ends the request with that run.
import type { AgentRunRequest, AgentRunRequestResult } from '../db/agent-run-requests'
import type { Queryable } from '../db/pool'

import { claimAgentRunRequest, finishAgentRunRequest, releaseAgentRunRequest } from '../db/agent-run-requests'
import { AgentRunBusyError } from '../db/agent-runs'
import { database } from '../db/pool'

/** The trigger of a run that serves a request of the dashboard, as the history shows it. */
export const requestTrigger = 'request'

/** The queue of requests; a test passes a fake one. */
export interface AgentRunRequestStore {
	/** Takes the pending request, which becomes `running`, or `null` without one. */
	claim(): Promise<AgentRunRequest | null>
	/** Gives a taken request back to the queue. */
	release(id: number): Promise<void>
	finish(id: number, result: AgentRunRequestResult): Promise<void>
}

/** The queue of `docs_agent_run_requests` in `db`. */
export function databaseRequestStore(db: Queryable = database()): AgentRunRequestStore {
	return {
		claim: () => claimAgentRunRequest(db),
		release: (id) => releaseAgentRunRequest(db, id),
		finish: (id, result) => finishAgentRunRequest(db, id, result),
	}
}

/** Options of {@link runWithRequest}. */
export interface RunWithRequestOptions<T extends { readonly runId: number }> {
	/** The queue of requests; the one of the database by default. */
	readonly store?: AgentRunRequestStore
	/** Runs the agent with a trigger, such as `runDocsAgent`. */
	readonly run: (trigger: string) => Promise<T>
	/** The trigger of a run that serves no request, such as `schedule`. */
	readonly trigger: string
	/** Only run to serve a request: without one, nothing runs. */
	readonly onlyRequested?: boolean
}

const messageOf = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error))

/**
 * Runs the agent, serving the pending request if there is one: the run takes {@link requestTrigger}
 * and ends the request with its id. Without a request it runs with `trigger`, or does nothing with
 * `onlyRequested` (`null`). A run refused because another is going gives the request back to the
 * queue; one that fails ends it `failed` with the reason. The error of the run is always thrown again.
 */
export async function runWithRequest<T extends { readonly runId: number }>(options: RunWithRequestOptions<T>): Promise<{ readonly request: AgentRunRequest | null; readonly result: T } | null> {
	const store = options.store ?? databaseRequestStore()
	const request = await store.claim()
	if (!request && options.onlyRequested) return null
	if (!request) return { request: null, result: await options.run(options.trigger) }
	let result: T
	try {
		result = await options.run(requestTrigger)
	} catch (error) {
		if (error instanceof AgentRunBusyError) await store.release(request.id)
		else await store.finish(request.id, { status: 'failed', error: messageOf(error) })
		throw error
	}
	await store.finish(request.id, { status: 'completed', runId: result.runId })
	return { request, result }
}
