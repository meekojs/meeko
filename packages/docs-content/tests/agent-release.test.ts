// The run that a release requests when it changed the public API: off without its variable, once per
// version of the code and never over the budget of a day. Skipped without DATABASE_URL, except the variable.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'

import type { AgentRunUsage } from '../src/db/agent-runs'
import type { TestDatabase } from './support/database'

import { limitsWithin, minRunBudget, outputWeight } from '../src/agent/budget'
import { publicFactsHash, releaseTokens, releaseTokensVariable, requestReleaseRun } from '../src/agent/release'
import { releaseTrigger } from '../src/agent/requests'
import { finishAgentRun, startAgentRun } from '../src/db/agent-runs'
import { createTestDatabase, skipWithoutDatabase } from './support/database'

const dailyTokens = 1_000_000
const reviewed = { 'cli:dev': 'v1', 'diagnostic:MEEK101': 'v1' }
const changed = { ...reviewed, 'cli:dev': 'v2' }
const usage = (outputTokens: number): AgentRunUsage => ({ inputTokens: 0, outputTokens, cacheReadTokens: 0, cacheWriteTokens: 0, requests: 1 })

test('without its variable no release requests a run, and a budget too small to be useful is refused', () => {
	assert.equal(releaseTokens({}), null)
	assert.equal(releaseTokens({ [releaseTokensVariable]: String(dailyTokens) }), dailyTokens)
	for (const value of ['si', '-1', String(minRunBudget - 1)]) assert.throws(() => releaseTokens({ [releaseTokensVariable]: value }), TypeError, value)
})

test('the limits of a run leave room in its budget for the turns that end it', () => {
	const { maxInputTokens, maxOutputTokens } = limitsWithin(dailyTokens)
	assert.ok(maxInputTokens > 0 && maxOutputTokens > 0)
	assert.ok(maxInputTokens + maxOutputTokens * outputWeight < dailyTokens)
})

describe('the request of a release', { skip: skipWithoutDatabase }, () => {
	let database: TestDatabase
	before(async () => {
		database = await createTestDatabase()
	})
	after(async () => {
		await database?.drop()
	})
	beforeEach(async () => {
		await database.db.query('TRUNCATE docs_agent_runs, docs_agent_run_requests')
	})

	const request = (facts: Readonly<Record<string, string>>) => requestReleaseRun(database.db, { facts, dailyTokens })
	const ranWith = async (trigger: string, result: Omit<Parameters<typeof finishAgentRun>[2], 'status'>) => finishAgentRun(database.db, (await startAgentRun(database.db, { trigger, model: 'claude-test' })).id, { status: 'completed', ...result })

	test('a change of the public API is requested once, with what is left of the budget of the day', async () => {
		assert.deepEqual(await request(changed), { status: 'no-baseline' })
		await ranWith('schedule', { facts: reviewed, usage: usage(500_000) })
		await ranWith(releaseTrigger, { usage: usage(50_000) })

		assert.deepEqual(await request({ ...reviewed, 'diagnostic:MEEK101': 'v2' }), { status: 'unchanged' }, 'the text of a diagnostic is not API')
		assert.deepEqual(await request(changed), { status: 'requested', changedFacts: 1, tokenBudget: dailyTokens - 50_000 * outputWeight })
		assert.deepEqual(await request(changed), { status: 'already-requested' })
		assert.deepEqual(await request({ ...changed, 'cli:build': 'v1' }), { status: 'open-request' })

		const { rows } = await database.db.query('SELECT requested_by, status, facts_hash FROM docs_agent_run_requests')
		assert.deepEqual(rows, [{ requested_by: releaseTrigger, status: 'pending', facts_hash: publicFactsHash(changed) }])
	})

	for (const { name, end } of [
		{ name: 'spent the budget of the day', end: (id: number) => finishAgentRun(database.db, id, { status: 'failed', error: 'x', usage: usage(200_000) }) },
		{ name: 'died without saying what it spent', end: (id: number) => database.db.query("UPDATE docs_agent_runs SET status = 'failed', finished_at = now() WHERE id = $1", [id]) },
	]) {
		test(`nothing is requested after a run of a release that ${name}`, async () => {
			await ranWith('schedule', { facts: reviewed })
			await end((await startAgentRun(database.db, { trigger: releaseTrigger, model: 'claude-test' })).id)

			assert.deepEqual(await request(changed), { status: 'over-budget' })
		})
	}
})
