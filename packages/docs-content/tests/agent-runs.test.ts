// The runs of the maintainer agent: one at a time, and the facts of the last completed one.
// Runs in a temporary schema that the test drops. Skipped without DATABASE_URL.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { AgentRunUsage } from '../src/db/agent-runs'
import type { TestDatabase } from './support/database'

import { AgentRunBusyError, finishAgentRun, getAgentRun, lastCompletedFacts, listAgentRuns, maxRunErrorLength, staleRunMinutes, startAgentRun } from '../src/db/agent-runs'
import { createTestDatabase, skipWithoutDatabase } from './support/database'

describe('runs of the documentation agent', { skip: skipWithoutDatabase }, () => {
	let database: TestDatabase

	before(async () => {
		database = await createTestDatabase()
	})

	after(async () => {
		await database?.drop()
	})

	const start = () => startAgentRun(database.db, { trigger: 'manual', model: 'claude-test' })
	const finishWith = async (result: Parameters<typeof finishAgentRun>[2]) => finishAgentRun(database.db, (await start()).id, result)

	test('only one run goes at a time, and a finished one makes room for the next', async () => {
		const first = await start()
		assert.deepEqual([first.status, first.finishedAt], ['running', null])
		await assert.rejects(start(), AgentRunBusyError)

		const finished = await finishAgentRun(database.db, first.id, { status: 'completed', summary: 'Nothing to change' })
		assert.deepEqual([finished.status, finished.summary, finished.finishedAt instanceof Date], ['completed', 'Nothing to change', true])
		await assert.rejects(finishAgentRun(database.db, first.id, { status: 'failed' }), /already ended/)

		const second = await start()
		await finishAgentRun(database.db, second.id, { status: 'failed', error: 'boom' })
	})

	test('a run that never ended is taken over once it is stale, and recorded as abandoned', async () => {
		const dead = await start()
		await database.db.query('UPDATE docs_agent_runs SET started_at = now() - make_interval(mins => $2) WHERE id = $1', [dead.id, staleRunMinutes + 1])

		const next = await start()
		const abandoned = (await getAgentRun(database.db, dead.id))!
		assert.deepEqual([abandoned.status, abandoned.error, next.status], ['failed', 'abandoned: the run did not finish in time', 'running'])
		await finishAgentRun(database.db, next.id, { status: 'failed' })
	})

	test('the facts of the last completed run come back as stored, ignoring failed runs', async () => {
		assert.equal(await lastCompletedFacts(database.db), null)
		await finishWith({ status: 'completed', facts: { 'export:signal': 'a'.repeat(64) } })
		const latest = { 'export:signal': 'b'.repeat(64), 'cli:dev': 'c'.repeat(64) }
		await finishWith({ status: 'completed', facts: latest })
		await finishWith({ status: 'completed' })
		await finishWith({ status: 'failed', facts: { 'export:signal': 'd'.repeat(64) } })

		assert.deepEqual(await lastCompletedFacts(database.db), latest)
	})

	test('a run keeps its report, usage and snapshot, and the list gives the newest first without the report', async () => {
		const usage: AgentRunUsage = { inputTokens: 1200, outputTokens: 300, cacheReadTokens: 900, cacheWriteTokens: 100, requests: 4 }
		const report = { suggestions: ['Document useForm'], changedFacts: 3 }
		const run = await finishWith({ status: 'completed', report, usage, snapshotId: 42 })

		const found = (await getAgentRun(database.db, run.id))!
		assert.deepEqual([found.report, found.usage, found.snapshotId], [report, usage, 42])
		const [newest] = await listAgentRuns(database.db, { limit: 1 })
		assert.equal(newest!.id, run.id)
		assert.equal('report' in newest!, false)
		assert.equal(await getAgentRun(database.db, 0), null)
	})

	test('an error and a summary are cut, and what looks like a key is never stored', async () => {
		const key = `sk-ant-${'x'.repeat(40)}`
		const run = await finishWith({ status: 'failed', error: `401 for ${key} ${'.'.repeat(maxRunErrorLength * 2)}` })
		assert.ok(run.error!.length <= maxRunErrorLength)
		assert.match(run.error!, /^401 for \[redacted\]/)
	})
})
