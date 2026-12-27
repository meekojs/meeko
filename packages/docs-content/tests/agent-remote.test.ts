// What the documentation MCP server of the dashboard asks of the package, against PostgreSQL: the
// changes of a request go through the editor rules and the gate of the agent, and nothing is stored
// unless all of them can be. The facts of the code are fake: building them takes seconds.
import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, test } from 'node:test'

import type { DocumentChange, RemoteReply, RemoteRequest } from '../src/agent/remote'
import type { TestDatabase } from './support/database'

import { createRemoteDocs, savedAsDraftReason } from '../src/agent/remote'
import { readCoreVersion } from '../src/content/core-code'
import { repositoryRoot } from '../src/content/repository'
import { createRevision, listDrafts } from '../src/db/revisions'
import { seedSkillDocuments } from '../src/db/skill'
import { getSource } from '../src/db/sources'
import { contentHash } from '../src/sources/overlay'
import { skillSourceFile } from '../src/sources/skill'
import { createTestDatabase, fixtureSources, guide, insertDocuments, skipWithoutDatabase, translation } from './support/database'
import { createSkillRepository } from './support/skill'

const author = 'mcp:test'
const file = 'docs/doctor.md'
const english = 'docs/en/doctor.md'
const lines = (word: string): string => Array.from({ length: 10 }, (_, index) => `${word} ${index + 1}.`).join('\n\n')
const original = `# Doctor\n\nTexto original.\n\n${lines('Línea')}\n`

describe('requests of the documentation MCP server', { skip: skipWithoutDatabase, timeout: 240_000 }, () => {
	let database: TestDatabase
	let serve: (request: RemoteRequest) => Promise<RemoteReply>

	before(async () => {
		database = await createTestDatabase()
		serve = createRemoteDocs(database.db, { factTexts: async () => new Map([['cli:doctor', 'meeko doctor']]) })
	})
	after(() => database?.drop())
	beforeEach(async () => {
		await database.db.query('TRUNCATE docs_sources CASCADE')
		const entry = guide(file, original)
		await insertDocuments(database.db, ...fixtureSources().filter((source) => source.file !== file && source.file !== english), entry, translation(entry, `# Doctor\n\nOriginal text.\n\n${lines('Line')}\n`))
	})

	const edit = (old_text: string, new_text: string, target = file): DocumentChange => ({ file: target, note: 'Corrige el texto', edits: [{ old_text, new_text }] })
	const published = async (target: string): Promise<string> => (await serve({ kind: 'read', tool: 'read_document', input: { file: target } })).content

	test('an original and its translation are checked and published together', async () => {
		const spanish = edit('Texto original.', 'Texto nuevo.')
		const translated = (hash: string): DocumentChange => ({
			file: english,
			note: 'Translates the change',
			edits: [
				{ old_text: `source-hash: ${contentHash(original)}`, new_text: `source-hash: ${hash}` },
				{ old_text: 'Original text.', new_text: 'New text.' },
			],
		})
		const check = await serve({ kind: 'check', changes: [spanish] })
		const hash = /source-hash for its English translation: ([0-9a-f]{64})/.exec(check.content)![1]!

		const result = await serve({ kind: 'publish', changes: [spanish, translated(hash)], author })

		assert.deepEqual([result.isError, result.needsPublication], [false, true], result.content)
		assert.match(await published(file), /Texto nuevo\./)
		assert.match(await published(english), /New text\./)
		const { rows } = await database.db.query("SELECT DISTINCT author, author_kind FROM docs_revisions WHERE status = 'published'")
		assert.deepEqual(rows, [{ author, author_kind: 'agent' }])
	})

	for (const { name, changes, problem } of [
		{ name: 'one of them does not pass the gate', changes: [edit('Texto original.', 'Texto nuevo.'), edit('Original text.', 'See [this](https://other.example/).', english)], problem: /other\.example/ },
		{ name: 'the text to replace does not exist', changes: [edit('No está.', 'Texto nuevo.')], problem: /edit 1: old_text was not found/ },
		{ name: 'a rewrite does not say the text it started from', changes: [{ file, note: 'Reescribe', markdown: original }], problem: /base_hash is required/ },
		{ name: 'the document changed since it was read', changes: [{ file, note: 'Reescribe', markdown: original, base_hash: contentHash('otro') }], problem: /changed since you read it/ },
		{ name: 'two changes cover the same file', changes: [edit('Texto original.', 'Uno.'), edit('Línea 1.', 'Dos.')], problem: /already covers this file/ },
	]) {
		test(`nothing is stored when ${name}`, async () => {
			const result = await serve({ kind: 'publish', changes, author })

			assert.deepEqual([result.isError, result.needsPublication], [true, false])
			assert.match(result.content, problem)
			const { rows } = await database.db.query('SELECT id FROM docs_revisions')
			assert.deepEqual(rows, [])
		})
	}

	test('a text added to the skill is published at once, and one that changes it waits for a person', async (t) => {
		// Publishing checks the version of the file against the real core package.
		const repository = createSkillRepository(readCoreVersion(repositoryRoot()))
		t.after(() => repository.remove())
		await seedSkillDocuments(database.db, { folder: repository.folder })
		const forms = skillSourceFile('references/forms.md')
		const added = edit('Use `useForm`.', 'Use `useForm`.\n\nUse `useField` for one field.', forms)
		const changed = edit('Use `useForm`.', 'Never use `useForm`.', forms)

		const publishedNow = await serve({ kind: 'publish', changes: [added], author })
		const checked = await serve({ kind: 'check', changes: [changed] })
		const waiting = await serve({ kind: 'publish', changes: [changed], author })

		assert.deepEqual([publishedNow.isError, publishedNow.needsPublication], [false, false], publishedNow.content)
		assert.match(checked.content, /stays as a draft .*changes, moves or removes text/)
		assert.deepEqual([waiting.isError, (await listDrafts(database.db)).length], [false, 1])
		assert.match(await published(forms), /Use `useForm`\.\n[\s\S]*Use `useField` for one field\./)
	})

	test('a saved draft leaves the site and the drafts of others as they are', async () => {
		const source = (await getSource(database.db, { site: 'site', path: guide(file, original).path }))!
		const other = await createRevision(database.db, { sourceId: source.id, markdown: `${original}\nDe otro agente.\n`, author: 'meeko-docs-agent', authorKind: 'agent' })

		const result = await serve({ kind: 'save', changes: [edit('Texto original.', 'Texto nuevo.')], author })

		assert.deepEqual([result.isError, result.needsPublication], [false, false], result.content)
		const [own, previous] = await listDrafts(database.db)
		assert.deepEqual([own?.author, previous?.id], [author, other.id])
		assert.ok(own?.note?.includes(savedAsDraftReason))
		assert.match(await published(file), /Texto original\./)
		assert.match((await serve({ kind: 'draft', id: own!.id })).content, /^\+Texto nuevo\.$/m)
	})

	test('a key only discards its own drafts', async () => {
		await serve({ kind: 'save', changes: [edit('Texto original.', 'Texto nuevo.')], author })
		const [draft] = await listDrafts(database.db)

		const refused = await serve({ kind: 'discard', id: draft!.id, author: 'mcp:other' })
		const accepted = await serve({ kind: 'discard', id: draft!.id, author })

		assert.deepEqual([refused.isError, accepted.isError], [true, false])
		assert.deepEqual(await listDrafts(database.db), [])
	})
})
