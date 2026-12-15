// A run of the agent that serves a request of the dashboard, with a fake queue and a fake agent: the
// request is taken, ended with the run that served it or with why it failed, and given back when
// another run is going. No database and no API.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import type { AgentRunRequestStore } from '../src/agent/requests'
import type { AgentRunRequest, AgentRunRequestResult } from '../src/db/agent-run-requests'

import { releaseTrigger, requestTrigger, runWithRequest } from '../src/agent/requests'
import { AgentRunBusyError } from '../src/db/agent-runs'

const pending: AgentRunRequest = { id: 7, requestedBy: 'ana', requestedAt: new Date('2026-12-10T10:00:00Z'), status: 'pending', startedAt: null, finishedAt: null, runId: null, error: null, tokenBudget: null, factsHash: null }

/** A queue with `waiting` as its pending request, which records what is done with it. */
function fakeStore(waiting: AgentRunRequest | null): AgentRunRequestStore & { readonly finished: Array<[number, AgentRunRequestResult]>; readonly released: number[] } {
	const finished: Array<[number, AgentRunRequestResult]> = []
	const released: number[] = []
	let next = waiting
	return {
		finished,
		released,
		async claim() {
			const taken = next && { ...next, status: 'running' as const, startedAt: new Date() }
			next = null
			return taken
		},
		async release(id) {
			released.push(id)
		},
		async finish(id, result) {
			finished.push([id, result])
		},
	}
}

/** An agent that records the triggers of its runs and ends as `outcome` says. */
function fakeAgent(outcome: Error | number) {
	const triggers: string[] = []
	const budgets: Array<number | null> = []
	return {
		triggers,
		budgets,
		run: async (trigger: string, tokenBudget: number | null) => {
			triggers.push(trigger)
			budgets.push(tokenBudget)
			if (outcome instanceof Error) throw outcome
			return { runId: outcome }
		},
	}
}

describe('a run of the agent and the requests of the dashboard', () => {
	test('a pending request is served by the run, which takes its trigger, and ends with that run', async () => {
		const store = fakeStore(pending)
		const agent = fakeAgent(42)
		const served = await runWithRequest({ store, trigger: 'schedule', run: agent.run })
		assert.deepEqual([served?.request?.id, served?.result.runId, agent.triggers], [7, 42, [requestTrigger]])
		assert.deepEqual(store.finished, [[7, { status: 'completed', runId: 42 }]])
	})

	const idle = [
		{ name: 'without a request, a scheduled run still runs with its own trigger', onlyRequested: false, triggers: ['schedule'], ran: true },
		{ name: 'without a request, a job that only serves requests does nothing', onlyRequested: true, triggers: [], ran: false },
	]
	for (const { name, onlyRequested, triggers, ran } of idle) {
		test(name, async () => {
			const agent = fakeAgent(42)
			const served = await runWithRequest({ store: fakeStore(null), trigger: 'schedule', run: agent.run, onlyRequested })
			assert.deepEqual([served !== null, served?.request ?? null, agent.triggers], [ran, null, triggers])
		})
	}

	const release: AgentRunRequest = { ...pending, requestedBy: releaseTrigger, tokenBudget: 500_000, factsHash: 'a'.repeat(64) }
	const served = { finished: [[7, { status: 'completed', runId: 42 }]], released: [] }
	const releases = [
		{ name: 'the request of a release starts a run of its own with its budget', onlyRequested: true, accepted: true, triggers: [releaseTrigger], budgets: [500_000], ...served },
		{ name: 'a daily run serves the request of a release with its own trigger and limits', onlyRequested: false, accepted: true, triggers: ['schedule'], budgets: [null], ...served },
		{ name: 'the request of a release waits while its code is not the one in use', onlyRequested: true, accepted: false, triggers: [], budgets: [], finished: [], released: [7] },
	]
	for (const { name, onlyRequested, accepted, ...expected } of releases) {
		test(name, async () => {
			const store = fakeStore(release)
			const agent = fakeAgent(42)
			await runWithRequest({ store, trigger: 'schedule', run: agent.run, onlyRequested, accepts: async () => accepted })
			assert.deepEqual({ triggers: agent.triggers, budgets: agent.budgets, finished: store.finished, released: store.released }, expected)
		})
	}

	test('a request taken while another run is going goes back to the queue for the next job', async () => {
		const store = fakeStore(pending)
		await assert.rejects(runWithRequest({ store, trigger: 'schedule', run: fakeAgent(new AgentRunBusyError()).run }), AgentRunBusyError)
		assert.deepEqual([store.released, store.finished], [[7], []])
	})

	test('a run that fails ends its request as failed with the reason, and the error still reaches the caller', async () => {
		const store = fakeStore(pending)
		const failure = new Error('The API answered 529')
		await assert.rejects(runWithRequest({ store, trigger: 'schedule', run: fakeAgent(failure).run }), failure)
		assert.deepEqual(store.finished, [[7, { status: 'failed', error: 'Error: The API answered 529' }]])
	})
})
