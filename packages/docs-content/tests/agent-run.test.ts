// A run of the documentation agent with a scripted model and a fake gate, in a temporary schema that
// the test drops: the proposals reach the gate, the limits stop the loop, a failure is recorded and
// a dry run stores nothing. The code facts are given, so no run builds the API model. Skipped
// without DATABASE_URL.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'

import type { ClaudeClient, ClaudeRequest, ClaudeResponse, ContentBlock } from '../src/agent/client'
import type { GateCheck, Proposal, ProposalOutcome } from '../src/agent/gate'
import type { DocsAgentEvent, DocsAgentGate, DocsAgentOptions } from '../src/agent/run'
import type { TestDatabase } from './support/database'

import { ClaudeError } from '../src/agent/client'
import { codeFacts } from '../src/agent/facts'
import { limitNotice } from '../src/agent/prompt'
import { agentAuthor, DocsAgentInterruptedError, maxToolCallsPerTurn, runDocsAgent } from '../src/agent/run'
import { AgentRunBusyError, finishAgentRun, getAgentRun, lastCompletedFacts, startAgentRun } from '../src/db/agent-runs'
import { seedSkillDocuments } from '../src/db/skill'
import { contentHash } from '../src/sources/overlay'
import { skillSourceFile } from '../src/sources/skill'
import { createTestDatabase, guide, insertDocuments, skipWithoutDatabase } from './support/database'
import { createSkillRepository, resetSkillDocuments } from './support/skill'

const text = '# Diagnóstico\n\n`meeko doctor` revisa el proyecto.\n'

/** A response of the model that calls one tool. */
function call(name: string, input: unknown, id = `toolu_${name}`): ClaudeResponse {
	const content: ContentBlock[] = [
		{ type: 'thinking', thinking: 'Next step.', signature: 'sig' },
		{ type: 'tool_use', id, name, input },
	]
	return { id: 'msg', model: 'claude-test', content, stopReason: 'tool_use', usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 50, cacheWriteTokens: 5 } }
}

/** A model that answers with `script` in order (the last one repeats) and records each request. */
function scriptedClient(script: ReadonlyArray<ClaudeResponse | Error>): ClaudeClient & { readonly requests: ClaudeRequest[] } {
	const requests: ClaudeRequest[] = []
	return {
		model: 'claude-test',
		requests,
		async messages(request) {
			requests.push(structuredClone(request))
			const next = script[Math.min(requests.length - 1, script.length - 1)]!
			if (next instanceof Error) throw next
			return next
		},
	}
}

/** A gate that records what it receives and keeps every proposal as a draft. */
function fakeGate(): DocsAgentGate & { readonly checked: Proposal[][]; readonly applied: Proposal[][] } {
	const checked: Proposal[][] = []
	const applied: Proposal[][] = []
	return {
		checked,
		applied,
		async checkProposals(_db, proposals) {
			checked.push([...proposals])
			return proposals.map((proposal): GateCheck => ({ file: proposal.file, problems: ['needs review'], existing: true }))
		},
		async applyProposals(_db, proposals, checks, options) {
			applied.push([...proposals])
			assert.equal(options.author, agentAuthor)
			return proposals.map((proposal, index): ProposalOutcome => ({ file: proposal.file, action: 'draft', problems: checks[index]!.problems, revisionId: index + 1, note: proposal.note }))
		},
	}
}

const edit = call('edit_document', { file: 'docs/doctor.md', old_text: 'revisa el proyecto', new_text: 'revisa el proyecto y su configuración', note: 'Añade la configuración' })
const finish = call('finish', { summary: 'Actualicé el diagnóstico.', suggestions: ['Revisar el ejemplo'] })

describe('a run of the documentation agent', { skip: skipWithoutDatabase }, () => {
	let database: TestDatabase

	before(async () => {
		database = await createTestDatabase()
		await insertDocuments(database.db, guide('docs/doctor.md', text))
	})

	after(async () => {
		await database?.drop()
	})

	beforeEach(async () => {
		await database.db.query('DELETE FROM docs_agent_runs')
	})

	/** Runs the agent over the test database with the given facts. */
	const run = (options: Partial<DocsAgentOptions> & Pick<DocsAgentOptions, 'client'>, facts: Readonly<Record<string, string>> = { 'cli:doctor': 'meeko doctor' }) => runDocsAgent({ db: database.db, trigger: 'test', root: process.cwd(), factTexts: async () => new Map(Object.entries(facts)), ...options })

	test('the proposals of the model reach the gate, and a finished run stores its report and its facts', async () => {
		const client = scriptedClient([edit, finish])
		const gate = fakeGate()
		const events: DocsAgentEvent[] = []
		const result = await run({ client, gate, onEvent: (event) => events.push(event) })

		assert.deepEqual(gate.applied, [[{ file: 'docs/doctor.md', markdown: text.replace('revisa el proyecto', 'revisa el proyecto y su configuración'), note: 'Añade la configuración', baseHash: contentHash(text) }]])
		assert.deepEqual([result.stoppedBy, result.turns, result.summary, result.suggestions, result.snapshotId], ['finish', 2, 'Actualicé el diagnóstico.', ['Revisar el ejemplo'], null])
		assert.deepEqual(result.usage, { inputTokens: 200, outputTokens: 20, cacheReadTokens: 100, cacheWriteTokens: 10, requests: 2 })
		assert.ok(
			events.some((event) => event.type === 'tool' && event.name === 'edit_document' && event.files[0] === 'docs/doctor.md'),
			'progress names the tool and the file',
		)

		// The assistant turn goes back unchanged, followed by the result of its tool call.
		const second = client.requests[1]!.messages
		assert.deepEqual(second[1], { role: 'assistant', content: edit.content })
		assert.deepEqual(second[2], { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_edit_document', content: 'Edited docs/doctor.md: the proposal now has 4 lines.' }] })
		assert.equal(client.requests[0]!.system, client.requests[1]!.system, 'the system prompt is the same on every turn')

		const stored = await getAgentRun(database.db, result.runId)
		assert.deepEqual([stored?.status, stored?.summary, stored?.report.suggestions, stored?.report.outcomes?.map((outcome) => outcome.action)], ['completed', 'Actualicé el diagnóstico.', ['Revisar el ejemplo'], ['draft']])
		assert.deepEqual(await lastCompletedFacts(database.db), await codeFacts(new Map([['cli:doctor', 'meeko doctor']])))
	})

	test('the next run reports the facts that changed since the last completed one', async () => {
		await run({ client: scriptedClient([finish]), gate: fakeGate() }, { 'cli:doctor': 'v1', 'cli:dev': 'v1' })
		const client = scriptedClient([call('code_changes', {}), finish])
		const result = await run({ client, gate: fakeGate() }, { 'cli:doctor': 'v2', 'cli:build': 'v1' })
		assert.equal(result.changedFacts, 3)
		const reply = (client.requests[1]!.messages[2]!.content as ContentBlock[])[0] as unknown as { content: string }
		assert.match(reply.content, /Changed \(1\):\n- cli:doctor\nAdded \(1\):\n- cli:build\nRemoved \(1\):\n- cli:dev/)
	})

	test('at the turn limit the model is told once to finish, and the run keeps no facts', async () => {
		const client = scriptedClient([call('list_documents', {})])
		const result = await run({ client, gate: fakeGate(), maxTurns: 3 })
		assert.deepEqual([result.stoppedBy, client.requests.length], ['turns', 3])
		// The notice goes with the tool results of the second turn, so only the last request carries it.
		const notices = client.requests.map((request) => request.messages.filter((message) => Array.isArray(message.content) && message.content.some((block) => block.type === 'text' && block.text === limitNotice)).length)
		assert.deepEqual(notices, [0, 0, 1])
		assert.equal((await getAgentRun(database.db, result.runId))?.status, 'completed')
		assert.equal(await lastCompletedFacts(database.db), null)
	})

	test('a model that finishes only when a limit told it to keeps no facts, so the next run sees the same changes', async () => {
		const client = scriptedClient([call('list_documents', {}), call('list_documents', {}), finish])
		const result = await run({ client, gate: fakeGate(), maxTurns: 3 })
		assert.deepEqual([result.stoppedBy, result.limit, client.requests.length], ['finish', 'turns', 3])
		assert.equal((await getAgentRun(database.db, result.runId))?.status, 'completed')
		assert.equal(await lastCompletedFacts(database.db), null)
	})

	test('the input tokens of the run, weighted by their price, are a limit like the others', async () => {
		// Each turn reads 100 tokens, 50 from the cache and 5 written to it: 111.25 by price, so the second one reaches 220.
		const client = scriptedClient([call('list_documents', {})])
		const result = await run({ client, gate: fakeGate(), maxInputTokens: 220 })
		assert.deepEqual([result.stoppedBy, client.requests.length], ['input', 3])
		assert.equal(await lastCompletedFacts(database.db), null)
	})

	test('a run that mostly reads the cache goes on past the size of its input and ends at another limit', async () => {
		// Each turn reads 10 000 tokens from the cache, 1 000 equivalent: three turns read 30 000, over the
		// limit of 5 000 by size, and weigh 3 000.
		const heavy = call('list_documents', {})
		const client = scriptedClient([{ ...heavy, usage: { ...heavy.usage, inputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 10_000 } }])
		const result = await run({ client, gate: fakeGate(), maxInputTokens: 5000, maxTurns: 3 })
		assert.deepEqual([result.stoppedBy, client.requests.length], ['turns', 3])
	})

	test(`at most ${maxToolCallsPerTurn} tool calls of a turn run, and every other one is answered with an error`, async () => {
		const calls = Array.from({ length: maxToolCallsPerTurn + 2 }, (_, index): ContentBlock => ({ type: 'tool_use', id: `toolu_${index}`, name: 'list_documents', input: {} }))
		const many: ClaudeResponse = { ...call('list_documents', {}), content: calls }
		const client = scriptedClient([many, finish])
		const events: DocsAgentEvent[] = []
		await run({ client, gate: fakeGate(), onEvent: (event) => events.push(event) })

		const results = client.requests[1]!.messages[2]!.content as ContentBlock[]
		assert.deepEqual(
			results.map((block) => block.tool_use_id),
			calls.map((block) => block.id),
			'every call has its result',
		)
		assert.deepEqual(
			results.map((block) => block.is_error === true),
			calls.map((_, index) => index >= maxToolCallsPerTurn),
		)
		assert.match(String(results.at(-1)!.content), /too many tool calls in one turn/)
		assert.equal(events.filter((event) => event.type === 'tool' && event.turn === 1).length, maxToolCallsPerTurn)
	})

	test('an interrupted run stops at the next turn, is recorded as failed and keeps no facts', async () => {
		const controller = new AbortController()
		const client = scriptedClient([edit, finish])
		const interrupting: ClaudeClient = {
			model: client.model,
			async messages(request) {
				const response = await client.messages(request)
				controller.abort(new Error('SIGTERM'))
				return response
			},
		}
		const gate = fakeGate()
		await assert.rejects(run({ client: interrupting, gate, signal: controller.signal }), DocsAgentInterruptedError)
		const [stored] = (await database.db.query<{ id: string }>('SELECT id FROM docs_agent_runs')).rows
		const failed = await getAgentRun(database.db, Number(stored!.id))
		assert.equal(failed?.status, 'failed')
		assert.match(failed?.error ?? '', /interrupted/)
		assert.deepEqual([client.requests.length, gate.checked.length], [1, 0])
		assert.equal(await lastCompletedFacts(database.db), null)
	})

	test('a failure while the proposals are applied keeps the outcomes already stored in the report of the failed run', async () => {
		let whileRunning: unknown
		const gate: DocsAgentGate = {
			...fakeGate(),
			async applyProposals(db, proposals, _checks, options) {
				await options.onOutcome?.({ file: proposals[0]!.file, action: 'published', problems: [], revisionId: 7, note: proposals[0]!.note })
				// What a process killed here leaves: the run is still running, with the outcome in its report.
				const [running] = (await db.query<{ status: string; report: { outcomes?: Array<{ revisionId: number }> } }>('SELECT status, report FROM docs_agent_runs')).rows
				whileRunning = [running?.status, running?.report.outcomes?.map((outcome) => outcome.revisionId)]
				throw new Error('Connection terminated unexpectedly')
			},
		}
		await assert.rejects(run({ client: scriptedClient([edit, finish]), gate }), /Connection terminated/)
		assert.deepEqual(whileRunning, ['running', [7]])
		const [stored] = (await database.db.query<{ id: string }>('SELECT id FROM docs_agent_runs')).rows
		const failed = await getAgentRun(database.db, Number(stored!.id))
		assert.deepEqual([failed?.status, failed?.report.outcomes?.map((outcome) => [outcome.file, outcome.action, outcome.revisionId])], ['failed', [['docs/doctor.md', 'published', 7]]])
	})

	test('a paused turn fails the run: the agent has no server tools to resume', async () => {
		const paused: ClaudeResponse = { ...call('list_documents', {}), content: [{ type: 'text', text: 'Working.' }], stopReason: 'pause_turn' }
		const client = scriptedClient([paused, finish])
		await assert.rejects(run({ client, gate: fakeGate() }), /pause_turn/)
		const [stored] = (await database.db.query<{ id: string }>('SELECT id FROM docs_agent_runs')).rows
		assert.equal((await getAgentRun(database.db, Number(stored!.id)))?.status, 'failed')
		assert.equal(client.requests.length, 1)
	})

	test('a failure of the API marks the run failed, without the key, and is thrown again', async () => {
		const client = scriptedClient([edit, new ClaudeError('The Claude API answered 401 authentication_error: invalid x-api-key', { status: 401 })])
		const gate = fakeGate()
		await assert.rejects(run({ client, gate }), ClaudeError)
		const [stored] = (await database.db.query<{ id: string }>('SELECT id FROM docs_agent_runs')).rows
		const failed = await getAgentRun(database.db, Number(stored!.id))
		assert.deepEqual([failed?.status, failed?.error, gate.applied.length], ['failed', 'ClaudeError: The Claude API answered 401 authentication_error: invalid x-api-key', 0])
		assert.equal(failed?.usage.requests, 1)
		assert.equal(await lastCompletedFacts(database.db), null)
	})

	test('a dry run only checks the proposals: nothing is applied or published, and no facts are kept', async () => {
		const gate = fakeGate()
		const result = await run({ client: scriptedClient([edit, finish]), gate, dryRun: true })
		assert.equal(gate.checked.length, 1)
		assert.equal(gate.applied.length, 0)
		assert.deepEqual([result.dryRun, result.outcomes, result.checks.map((check) => check.file)], [true, [], ['docs/doctor.md']])
		const revisions = await database.db.query('SELECT 1 FROM docs_revisions')
		assert.equal(revisions.rowCount, 0)
		const stored = await getAgentRun(database.db, result.runId)
		assert.match(stored?.summary ?? '', /^Dry run: /)
		assert.equal(await lastCompletedFacts(database.db), null)
	})

	test('a file of the skill is edited like a document, and publishing only skill files renders no snapshot', async () => {
		const repository = createSkillRepository()
		try {
			await seedSkillDocuments(database.db, { folder: repository.folder })
			const file = skillSourceFile('references/forms.md')
			const gate: DocsAgentGate = {
				...fakeGate(),
				async applyProposals(_db, proposals) {
					return proposals.map((proposal): ProposalOutcome => ({ file: proposal.file, action: 'published', problems: [], revisionId: 1, note: proposal.note }))
				},
			}
			const client = scriptedClient([call('edit_document', { file, old_text: 'Forms are state.', new_text: 'Forms are state of a component.', note: 'Clarifies forms' }), finish])

			const result = await run({ client, gate })

			assert.deepEqual(
				result.outcomes.map((outcome) => [outcome.file, outcome.action]),
				[[file, 'published']],
			)
			assert.equal(result.snapshotId, null, 'the site shows nothing of the skill')
		} finally {
			repository.remove()
			await resetSkillDocuments(database.db)
		}
	})

	test('another run in progress is reported as busy and nothing is asked of the model', async () => {
		const going = await startAgentRun(database.db, { trigger: 'other', model: 'claude-test' })
		const client = scriptedClient([finish])
		await assert.rejects(run({ client, gate: fakeGate() }), AgentRunBusyError)
		assert.equal(client.requests.length, 0)
		await finishAgentRun(database.db, going.id, { status: 'completed' })
	})
})
