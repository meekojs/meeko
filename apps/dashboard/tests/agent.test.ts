// The documentation agent as the dashboard shows it, against PostgreSQL in a temporary schema that the
// test drops: the history and the detail of a run, the sources that hold its drafts, and what starting
// a run needs (the key of the Claude API and no other run going). The agent itself never runs here.
// Skipped without DATABASE_URL (apps/dashboard/.env is loaded).
import { createRevision, finishAgentRun, getSource, saveDocumentDraft, staleRunMinutes, startAgentRun } from 'meeko-docs-content/db'
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import * as v from 'valibot'

import type { IsolatedDatabase } from './support/database'

import { agentDraftSources, agentDraftStaleSourceIds, assertAgentCanStart, hasAgentKey, readAgentRun, readAgentRuns } from '../server/dashboard/agent'
import { createFromDraft, discardDocumentDraft, readDocumentDraft, readDocumentDrafts } from '../server/dashboard/document-drafts'
import { readOverview, readSources } from '../server/dashboard/reads'
import { saveDraft } from '../server/dashboard/revisions'
import { createDashboard } from '../server/dashboard/services'
import requestRunRpc from '../server/rpc/agent/request'
import startJob from '../server/rpc/jobs/start'
import { agentDraftReviewDays, agentListSchema, agentRunDetailSchema, agentRunRequestSchema, documentDraftSchema, documentDraftsSchema } from '../shared/schemas/dashboard'
import { createIsolatedDatabase, guide, insertDocuments, skipWithoutDatabase } from './support/database'

const code = (expected: string, status: number) => (error: Error & { code?: string; status?: number }) => error.code === expected && error.status === status
const usage = { inputTokens: 1200, outputTokens: 340, cacheReadTokens: 10, cacheWriteTokens: 20, requests: 3 }
const secret = 'sk-ant-test-secret-value'

describe('the documentation agent in the dashboard', { skip: skipWithoutDatabase }, () => {
	let isolated: IsolatedDatabase
	let db: IsolatedDatabase['db']
	const doctor = guide('docs/doctor.md', '# Doctor\n\nTexto del doctor.\n')
	const testing = guide('docs/testing.md', '# Pruebas\n\nTexto.\n')
	const ids = { doctor: 0, testing: 0 }
	const runs = { completed: 0, failed: 0 }

	before(async () => {
		isolated = await createIsolatedDatabase('dash_agent')
		db = isolated.db
		await insertDocuments(db, doctor, testing)
		ids.doctor = (await getSource(db, { site: 'site', path: doctor.path }))!.id
		ids.testing = (await getSource(db, { site: 'site', path: testing.path }))!.id
		const completed = await startAgentRun(db, { trigger: 'dashboard', model: 'claude-test' })
		await finishAgentRun(db, completed.id, {
			status: 'completed',
			summary: 'Two pages updated',
			usage,
			snapshotId: 7,
			report: {
				changedFacts: 3,
				suggestions: ['Document the new option', ''],
				remaining: ['Translate the page'],
				outcomes: [
					{ file: 'docs/doctor.md', action: 'published', problems: [], note: 'Updated', revisionId: 11, sourceId: ids.doctor },
					{ file: 'docs/testing.md', action: 'draft', problems: ['needs a person'], note: 'Left as a draft', revisionId: 12, sourceId: ids.testing },
					{ file: 'docs/api.md', action: 'rejected', problems: ['broken link'], note: '' },
					// Not an action of the gate: a report that does not have the shape is not shown.
					{ file: 'docs/x.md', action: 'bogus', problems: [], note: '' } as never,
				],
			},
		})
		runs.completed = completed.id
		const failed = await startAgentRun(db, { trigger: 'release', model: 'claude-test' })
		await finishAgentRun(db, failed.id, { status: 'failed', error: 'The API answered 529' })
		runs.failed = failed.id
	})

	after(() => isolated?.drop())

	test('the history lists the runs newest first with what the gate did', async () => {
		const running = await startAgentRun(db, { trigger: 'manual', model: 'claude-test' })
		try {
			const list = v.parse(agentListSchema, await readAgentRuns(db, true))
			assert.equal(list.configured, true)
			assert.deepEqual(
				list.runs.map((run) => [run.id, run.trigger, run.status]),
				[
					[running.id, 'manual', 'running'],
					[runs.failed, 'release', 'failed'],
					[runs.completed, 'dashboard', 'completed'],
				],
			)
			const completed = list.runs.find((run) => run.id === runs.completed)!
			assert.deepEqual([completed.summary, completed.usage, completed.snapshotId, completed.counts], ['Two pages updated', usage, 7, { published: 1, created: 0, draft: 1, rejected: 1, unchanged: 0 }])
			assert.equal(list.runs.find((run) => run.id === runs.failed)?.error, 'The API answered 529')
			assert.equal((await readAgentRuns(db, false)).configured, false)

			// A run that never ended is shown as failed once the package would take it for dead.
			const later = Date.now() + (staleRunMinutes + 1) * 60_000
			const abandoned = (await readAgentRuns(db, true, later)).runs.find((run) => run.id === running.id)!
			assert.deepEqual([abandoned.status, abandoned.error], ['failed', 'abandoned: the run did not finish in time'])
		} finally {
			await finishAgentRun(db, running.id, { status: 'failed', error: 'test' })
		}
	})

	test('the detail of a run has its outcomes in order, its suggestions and what it ignores of a malformed report', async () => {
		const detail = v.parse(agentRunDetailSchema, await readAgentRun(db, runs.completed))
		assert.deepEqual(
			detail.outcomes.map((outcome) => [outcome.file, outcome.action, outcome.problems, outcome.revisionId, outcome.sourceId]),
			[
				['docs/doctor.md', 'published', [], 11, ids.doctor],
				['docs/testing.md', 'draft', ['needs a person'], 12, ids.testing],
				['docs/api.md', 'rejected', ['broken link'], null, null],
			],
		)
		assert.deepEqual([detail.suggestions, detail.remaining, detail.changedFacts, detail.counts.rejected], [['Document the new option'], ['Translate the page'], 3, 1])
		const failed = await readAgentRun(db, runs.failed)
		assert.deepEqual([failed.outcomes, failed.suggestions, failed.changedFacts], [[], [], null])
		await assert.rejects(readAgentRun(db, 999_999), code('AGENT_RUN_NOT_FOUND', 404))
	})

	test('a draft of the agent is listed and counted until a person takes it over', async () => {
		assert.equal((await agentDraftSources(db)).size, 0)
		const draft = await createRevision(db, { sourceId: ids.doctor, markdown: `${doctor.markdown}\nPropuesta del agente.\n`, author: 'docs-agent', authorKind: 'agent' })
		// A draft of a person is not the agent's.
		await createRevision(db, { sourceId: ids.testing, markdown: `${testing.markdown}\nBorrador de una persona.\n`, author: 'Ana' })
		assert.deepEqual([...(await agentDraftSources(db)).keys()], [ids.doctor])
		const rows = await readSources(db, { site: 'site' })
		assert.deepEqual(
			rows.map((row) => [row.id, row.agentDraft]),
			[
				[ids.doctor, true],
				[ids.testing, false],
			],
		)
		assert.equal((await readOverview(db, { content: null, health: null, agent: null })).agentDrafts, 1)

		await saveDraft(db, { sourceId: ids.doctor, revisionId: draft.id, markdown: `${doctor.markdown}\nRevisada por Ana.\n`, author: 'Ana' })
		assert.equal((await agentDraftSources(db)).size, 0, 'saving the draft takes it over')
		assert.equal((await readOverview(db, { content: null, health: null, agent: null })).agentDrafts, 0)
	})

	test('the drafts of a skill file are listed and counted, and one older than the published text is marked outdated', async () => {
		// A skill file is a source of kind `skill`, which the lists leave out unless it is asked for.
		await db.query("UPDATE docs_sources SET kind = 'skill' WHERE id = $1", [ids.testing])
		try {
			await createRevision(db, { sourceId: ids.testing, markdown: `${testing.markdown}\nPropuesta para el skill.\n`, author: 'docs-agent', authorKind: 'agent' })
			const rows = await readSources(db)
			assert.deepEqual(rows.find((row) => row.id === ids.testing)?.agentDraft, true, 'the skill draft is in the list without a filter')
			assert.deepEqual(
				(await readSources(db, { kind: 'skill' })).map((row) => row.id),
				[ids.testing],
			)
			assert.equal((await readOverview(db, { content: null, health: null, agent: null })).agentDrafts, 1)
			assert.equal((await agentDraftStaleSourceIds(db)).size, 0, 'nothing is published after the draft')
			// A text published after the draft was written makes the draft outdated.
			await db.query("INSERT INTO docs_revisions (source_id, markdown, author, status, published_at) VALUES ($1, $2, 'Ana', 'published', now() + interval '1 minute')", [ids.testing, `${testing.markdown}\nPublicado después.\n`])
			assert.deepEqual([...(await agentDraftStaleSourceIds(db))], [ids.testing])
			assert.equal((await readSources(db, { kind: 'skill' }))[0]?.agentDraftStale, true)
		} finally {
			await db.query('DELETE FROM docs_revisions WHERE source_id = $1', [ids.testing])
			await db.query("UPDATE docs_sources SET kind = 'guide' WHERE id = $1", [ids.testing])
		}
	})

	test('a page that the agent could not publish waits in the overview, is overdue after some days, and a person creates or discards it', async () => {
		const overview = () => readOverview(db, { content: null, health: null, agent: null })
		const file = 'docs/en/doctor.md'
		const markdown = '---\nsource-hash: 0\n---\n\n# Doctor\n\nText.\n'
		const draft = { file, markdown, author: 'meeko-docs-agent', note: 'Translates doctor', problems: ['A link is broken'] }
		await saveDocumentDraft(db, draft)
		assert.deepEqual([(await overview()).agentDrafts, (await overview()).agentDraftsOverdue], [1, 0])
		await db.query('UPDATE docs_document_drafts SET created_at = now() - make_interval(days => $1, mins => 1)', [agentDraftReviewDays])
		// Saving it again does not restart the wait.
		const before = v.parse(documentDraftsSchema, await readDocumentDrafts(db))[0]!
		await saveDocumentDraft(db, draft)
		assert.equal((await overview()).agentDraftsOverdue, 1)

		await assert.rejects(discardDocumentDraft(db, file, before.savedAt), code('DRAFT_CHANGED', 409), 'the agent saved it again since it was read')
		const read = v.parse(documentDraftSchema, await readDocumentDraft(db, file))
		assert.deepEqual([read.markdown, read.problems, read.overdue], [markdown, draft.problems, true])
		await discardDocumentDraft(db, file, read.savedAt)
		await assert.rejects(readDocumentDraft(db, file), code('DOCUMENT_DRAFT_NOT_FOUND', 404))
		await assert.rejects(createFromDraft(db, file, markdown), code('DOCUMENT_DRAFT_NOT_FOUND', 404), 'only the file of a draft is created')

		await saveDocumentDraft(db, draft)
		const created = await createFromDraft(db, file, markdown)
		assert.deepEqual([created.file, created.locale, (await overview()).agentDrafts], [file, 'en', 0])
	})

	test('a run is refused without the key and while another is going, before any process is spawned', async () => {
		await assert.rejects(assertAgentCanStart(db, false), code('AGENT_NOT_CONFIGURED', 503))
		await assertAgentCanStart(db, true)
		const running = await startAgentRun(db, { trigger: 'manual', model: 'claude-test' })
		try {
			await assert.rejects(assertAgentCanStart(db, true), code('AGENT_RUNNING', 409))
		} finally {
			await finishAgentRun(db, running.id, { status: 'failed', error: 'test' })
		}
	})

	test('starting the agent from the screen needs the key; the other jobs do not', async () => {
		const started: unknown[] = []
		const call = async (configured: boolean, input: Parameters<typeof startJob.handler>[0]['input']) =>
			startJob.handler({
				input,
				context: { services: { dashboard: { agentConfigured: configured, database: () => db, jobs: { start: (job: unknown) => started.push(job) } } }, session: { current: { data: { user: 'ana' } } } },
			} as unknown as Parameters<typeof startJob.handler>[0])
		await assert.rejects(call(false, { kind: 'agent', dryRun: true }), code('AGENT_NOT_CONFIGURED', 503))
		assert.deepEqual(started, [], 'nothing was spawned')
		await call(true, { kind: 'agent', dryRun: true })
		await call(false, { kind: 'import' })
		assert.deepEqual(started, [{ kind: 'agent', dryRun: true }, { kind: 'import' }])
	})

	test('a run requested from the screen is stored once, signed by the user, and the history shows it', async () => {
		const call = (user: string) => requestRunRpc.handler({ input: {}, context: { services: { dashboard: { database: () => db } }, session: { current: { data: { user } } } } } as unknown as Parameters<typeof requestRunRpc.handler>[0])
		const first = v.parse(agentRunRequestSchema, await call('ana'))
		const again = await call('luis')
		assert.deepEqual([first.status, first.requestedBy, again.id], ['pending', 'ana', first.id], 'while one is open, requesting again gives it back')
		assert.equal(v.parse(agentListSchema, await readAgentRuns(db, false)).request?.id, first.id)
	})
})

describe('the key of the agent', () => {
	test('the dashboard knows only whether the key is set, and a blank one is not', async () => {
		for (const [value, expected] of [
			[undefined, false],
			['', false],
			['   ', false],
			[secret, true],
		] as const)
			assert.equal(hasAgentKey({ ANTHROPIC_API_KEY: value }), expected, String(value))
		assert.equal(createDashboard({ ANTHROPIC_API_KEY: '' }).agentConfigured, false)
		const configured = createDashboard({ ANTHROPIC_API_KEY: secret })
		assert.equal(configured.agentConfigured, true)
		await configured.close()
	})
})
