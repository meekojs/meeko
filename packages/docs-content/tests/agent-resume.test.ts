// A run goes on where the last one stopped: with the real gate, a run that fails loses no text and
// the next one finishes it; and what a run says it did not get to reaches the next one. The model is
// scripted and the code facts are given. Skipped without DATABASE_URL.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { DocsAgentOptions } from '../src/agent/run'
import type { TestDatabase } from './support/database'

import { ClaudeError } from '../src/agent/client'
import { unfinishedReason } from '../src/agent/gate'
import { runDocsAgent } from '../src/agent/run'
import { getAgentRun, listAgentRuns } from '../src/db/agent-runs'
import { getDocumentDraft } from '../src/db/document-drafts'
import { renderDocuments } from '../src/db/revisions'
import { call, scriptedClient } from './support/agent'
import { createTestDatabase, guide, insertDocuments, referencePage, skipWithoutDatabase } from './support/database'

const text = '# Diagnóstico\n\n`meeko doctor` revisa el proyecto y explica cada comprobación.\n\n## Uso\n\nEjecuta el comando en la raíz.\n'
const newFile = 'docs/reference/reactivity/signal.md'
const page = referencePage({ slug: 'signal', group: 'reactivity', symbol: '@meekojs/meeko#signal' })

describe('a run of the documentation agent after another that did not end its work', { skip: skipWithoutDatabase, timeout: 240_000 }, () => {
	let database: TestDatabase

	before(async () => {
		database = await createTestDatabase()
		await insertDocuments(database.db, guide('docs/doctor.md', text))
	})
	after(async () => {
		await database?.drop()
	})

	/** A run over the test database that leaves the snapshot for the next publication. */
	const run = (client: DocsAgentOptions['client'], options: Partial<DocsAgentOptions> = {}) => runDocsAgent({ db: database.db, trigger: 'test', root: process.cwd(), publish: false, factTexts: async () => new Map([['cli:doctor', 'meeko doctor']]), ...(client ? { client } : {}), ...options })
	const briefOf = (client: ReturnType<typeof scriptedClient>) => String(client.requests[0]!.messages[0]!.content)
	const edit = call('edit_document', { file: 'docs/doctor.md', old_text: 'revisa el proyecto', new_text: 'revisa el proyecto y su configuración', note: 'Añade la configuración' })
	const write = call('write_document', { file: newFile, markdown: page, note: 'Documenta signal' })

	test('a run that fails keeps every text, and the next one publishes them although its model only finishes', async () => {
		await assert.rejects(run(scriptedClient([edit, write, new ClaudeError('The Claude API answered 529', { status: 529 })])), ClaudeError)
		const [failed] = await listAgentRuns(database.db)
		const kept = (await getAgentRun(database.db, failed!.id))!.report.outcomes!
		const draft = await getDocumentDraft(database.db, newFile)
		const next = scriptedClient([call('finish', { summary: 'Terminé lo pendiente.' })])

		const result = await run(next)

		assert.deepEqual(
			kept.map((outcome) => [outcome.file, outcome.action, outcome.problems, outcome.resumes]),
			[
				['docs/doctor.md', 'draft', [unfinishedReason], true],
				[newFile, 'draft', [unfinishedReason], true],
			],
		)
		assert.equal(draft?.markdown, page)
		assert.match(briefOf(next), /left these proposals unfinished[^]*- docs\/reference\/reactivity\/signal\.md\n- docs\/doctor\.md/)
		assert.deepEqual(
			result.outcomes.map((outcome) => [outcome.file, outcome.action, outcome.note]),
			[
				[newFile, 'created', 'Documenta signal'],
				['docs/doctor.md', 'published', 'Añade la configuración'],
			],
		)
		const { documents } = await renderDocuments(database.db)
		assert.deepEqual([documents.get(newFile), documents.get('docs/doctor.md')], [page, text.replace('revisa el proyecto', 'revisa el proyecto y su configuración')])
	})

	test('a run cut by a limit tells the next one what it published and what remains', async () => {
		const remaining = ['docs/en/doctor.md: traducir la sección Uso']
		const again = call('edit_document', { file: 'docs/doctor.md', old_text: 'en la raíz', new_text: 'en la raíz del proyecto', note: 'Precisa la raíz' })
		const cut = await run(scriptedClient([again, call('finish', { summary: 'Me quedé sin turnos.', remaining })]), { maxTurns: 2 })
		const next = scriptedClient([call('finish', { summary: 'Nada más.' })])

		const result = await run(next)

		assert.deepEqual([cut.limit, cut.remaining], ['turns', remaining])
		assert.match(briefOf(next), /already published[^]*- docs\/doctor\.md[^]*did not get to this[^]*- docs\/en\/doctor\.md: traducir la sección Uso/)
		assert.deepEqual(result.remaining, [], 'a run that finishes without naming anything leaves nothing')
	})
})
