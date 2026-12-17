// The run of the agent that a release starts when it changed the public API, so the documentation does
// not wait for the daily run. It spends money on every release that qualifies, so it is off unless
// `DOCS_AGENT_RELEASE_TOKENS` gives it a daily budget. The release only stores a request: the job that
// has the key of the Claude API serves it (`agent/requests`), within what is left of that budget.
import type { AgentRunRequest } from '../db/agent-run-requests'
import type { Queryable } from '../db/pool'
import type { Env } from './budget'

import { requestAgentRun, wasReleaseRequested } from '../db/agent-run-requests'
import { lastCompletedFacts } from '../db/agent-runs'
import { contentHash } from '../sources/overlay'
import { budgetLeft, dailyBudget } from './budget'
import { changedFactCount, diagnosticFactPrefix, diffFacts } from './facts'
import { releaseTrigger } from './requests'

/** The variable with the tokens, weighted by their price, that the runs of the releases may spend in a day. Without it no release requests a run. */
export const releaseTokensVariable = 'DOCS_AGENT_RELEASE_TOKENS'

type Facts = Readonly<Record<string, string>>

/** The daily budget of `DOCS_AGENT_RELEASE_TOKENS`, or `null` when no release requests a run. It throws as {@link dailyBudget}. */
export const releaseTokens = (env: Env): number | null => dailyBudget(env, releaseTokensVariable)

/** The hash of the facts of the public API: the same code gives the same one. The text of a diagnostic is not API. */
export function publicFactsHash(facts: Facts): string {
	return contentHash(JSON.stringify(Object.entries(publicFacts(facts)).sort(([a], [b]) => (a < b ? -1 : 1))))
}

const publicFacts = (facts: Facts): Facts => Object.fromEntries(Object.entries(facts).filter(([id]) => !id.startsWith(diagnosticFactPrefix)))

/** Why a release did not request a run, or that it did. */
export type ReleaseRequestResult = { readonly status: 'requested'; readonly changedFacts: number; readonly tokenBudget: number } | { readonly status: 'already-requested' | 'no-baseline' | 'open-request' | 'over-budget' | 'unchanged' }

/**
 * Requests a run for the release whose code facts are `facts`, if its public API differs from the
 * one that the agent last reviewed. The same code is requested once, and only while the runs of the
 * releases of the last day leave enough of `dailyTokens` ({@link budgetLeft}).
 */
export async function requestReleaseRun(db: Queryable, input: { readonly facts: Facts; readonly dailyTokens: number }): Promise<ReleaseRequestResult> {
	const previous = await lastCompletedFacts(db)
	// Without a baseline nothing can be said to have changed: the daily run sets it.
	if (!previous) return { status: 'no-baseline' }
	const changedFacts = changedFactCount(diffFacts(publicFacts(previous), publicFacts(input.facts)))
	if (!changedFacts) return { status: 'unchanged' }
	const factsHash = publicFactsHash(input.facts)
	if (await wasReleaseRequested(db, factsHash)) return { status: 'already-requested' }
	const tokenBudget = await budgetLeft(db, releaseTrigger, input.dailyTokens)
	if (tokenBudget === null) return { status: 'over-budget' }
	const { created } = await requestAgentRun(db, { requestedBy: releaseTrigger, release: { tokenBudget, factsHash } })
	return created ? { status: 'requested', changedFacts, tokenBudget } : { status: 'open-request' }
}

/** Whether `request` was made for the code with `facts`: a release requests its run before its image is the one in use. */
export const requestedFor = (request: AgentRunRequest, facts: Facts): boolean => request.factsHash === null || request.factsHash === publicFactsHash(facts)
