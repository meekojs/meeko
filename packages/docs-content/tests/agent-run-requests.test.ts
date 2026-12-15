// The queue of runs requested from the dashboard: one open request, taken once, ended or given back,
// and a request whose job died does not block the next. Runs in a temporary schema that the test
// drops. Skipped without DATABASE_URL.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'

import type { TestDatabase } from './support/database'

import { claimAgentRunRequest, finishAgentRunRequest, latestAgentRunRequest, releaseAgentRunRequest, requestAgentRun } from '../src/db/agent-run-requests'
import { staleRunMinutes } from '../src/db/agent-runs'
import { createTestDatabase, skipWithoutDatabase } from './support/database'

describe('requests of a run of the documentation agent', { skip: skipWithoutDatabase }, () => {
	let database: TestDatabase

	before(async () => {
		database = await createTestDatabase()
	})

	after(async () => {
		await database?.drop()
	})

	beforeEach(async () => {
		await database.db.query('DELETE FROM docs_agent_run_requests')
	})

	test('requesting again while a request is open gives that one back', async () => {
		const first = await requestAgentRun(database.db, { requestedBy: 'ana' })
		const again = await requestAgentRun(database.db, { requestedBy: 'luis' })
		assert.deepEqual([first.created, again.created, again.request.id, again.request.requestedBy], [true, false, first.request.id, 'ana'])
		await claimAgentRunRequest(database.db)
		assert.equal((await requestAgentRun(database.db, { requestedBy: 'luis' })).created, false, 'a running request is open too')
	})

	test('a person who asks for a run takes over the waiting request of a release, without its budget', async () => {
		const factsHash = 'a'.repeat(64)
		const { request: release } = await requestAgentRun(database.db, { requestedBy: 'release', release: { tokenBudget: 500_000, factsHash } })

		const { request, created } = await requestAgentRun(database.db, { requestedBy: 'ana' })

		assert.deepEqual([request.id, request.requestedBy, request.tokenBudget, request.factsHash, created], [release.id, 'ana', null, factsHash, false])
	})

	test('a request is taken once, ended with its run, and then another can be requested', async () => {
		const { request } = await requestAgentRun(database.db, { requestedBy: 'ana' })
		const taken = await claimAgentRunRequest(database.db)
		assert.deepEqual([taken?.id, taken?.status, await claimAgentRunRequest(database.db)], [request.id, 'running', null])
		await finishAgentRunRequest(database.db, request.id, { status: 'completed', runId: 42 })
		const latest = await latestAgentRunRequest(database.db)
		assert.deepEqual([latest?.status, latest?.runId], ['completed', 42])
		assert.equal((await requestAgentRun(database.db, { requestedBy: 'ana' })).created, true)
	})

	test('a request given back waits for the next job, and a failure keeps its reason without secrets', async () => {
		const { request } = await requestAgentRun(database.db, { requestedBy: 'ana' })
		await claimAgentRunRequest(database.db)
		await releaseAgentRunRequest(database.db, request.id)
		assert.equal((await latestAgentRunRequest(database.db))?.status, 'pending')
		await claimAgentRunRequest(database.db)
		await finishAgentRunRequest(database.db, request.id, { status: 'failed', error: 'Error: rejected key sk-ant-0123456789abcdefghij' })
		assert.deepEqual([(await latestAgentRunRequest(database.db))?.status, (await latestAgentRunRequest(database.db))?.error], ['failed', 'Error: rejected key [redacted]'])
	})

	test('a request whose job died is marked failed by the next claim, which makes room for a new one', async () => {
		const { request } = await requestAgentRun(database.db, { requestedBy: 'ana' })
		await claimAgentRunRequest(database.db)
		await database.db.query('UPDATE docs_agent_run_requests SET started_at = now() - make_interval(mins => $1) WHERE id = $2', [staleRunMinutes + 1, request.id])
		assert.equal(await claimAgentRunRequest(database.db), null)
		assert.match((await latestAgentRunRequest(database.db))?.error ?? '', /^abandoned/)
		assert.equal((await requestAgentRun(database.db, { requestedBy: 'ana' })).created, true)
	})
})
