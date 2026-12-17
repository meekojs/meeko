// What the MCP server of the site reads: the parts and sections of a document, the pages of
// `/llms-full.txt` and the guides for agents. The part that reads PostgreSQL is skipped without DATABASE_URL.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { TestDatabase } from './support/database'

import { createMarkdownReader, markdownHeadings, markdownPart, markdownSection, readAgentGuides, searchSections, splitLlmsFull } from '../src/agent-docs'
import { createRevision } from '../src/db/revisions'
import { seedSkillDocuments } from '../src/db/skill'
import { activateSnapshot, publishSnapshot } from '../src/db/snapshots'
import { listSources } from '../src/db/sources'
import { createTestDatabase, skipWithoutDatabase } from './support/database'
import { createSkillRepository } from './support/skill'

const document = ['# Forms', 'Intro.', '## Submit', 'Sends it.', '```sh', '# not a heading', '```', '### Errors', 'MEEK146 appears.', '## `useField`', 'One field.', '- `UIInput`: Text field.'].join('\n')

describe('a document in sections and parts', () => {
	test('the lines of a code block are not headings', () => {
		assert.deepEqual(
			markdownHeadings(document).map(({ text }) => text),
			['Forms', 'Submit', 'Errors', '`useField`'],
		)
	})

	for (const [title, heading, expected] of [
		['with its subsections', '## Submit', /^## Submit[\s\S]*MEEK146 appears\.$/],
		['without code marks or case', 'USEFIELD', /^## `useField`\nOne field\./],
		['as an entry of a list', 'UIInput', /^- `UIInput`: Text field\.$/],
		['by a part of its heading', 'err', /^### Errors\nMEEK146 appears\.$/],
	] as const)
		test(`a section is found ${title}`, () => assert.match(markdownSection(document, heading) ?? '', expected))

	test('an unknown section is null', () => assert.equal(markdownSection(document, 'Nothing'), null))

	test('the parts of a document add up to it, whatever its lines', () => {
		for (const text of [document, 'x'.repeat(100)]) {
			let read = ''
			let offset: number | null = 0
			while (offset !== null) {
				const part = markdownPart(text, offset, 30)
				assert.ok(part.text.length > 0 && part.text.length <= 30)
				read += part.text
				offset = part.nextOffset
			}
			assert.equal(read, text)
		}
	})

	test('a search finds the sections with every word, first those that name one', () => {
		assert.deepEqual(
			searchSections(document, 'meek146', 5).map(({ heading }) => heading),
			['Errors'],
		)
		assert.equal(searchSections(document, 'field', 5)[0]?.heading, '`useField`')
		assert.deepEqual(searchSections(document, 'meek146 missing', 5), [])
		assert.match(searchSections(document, 'meek146 missing', 5, 'some')[0]?.excerpt ?? '', /meek146/i, 'with some of the words, the section that has one')
	})
})

const llmsFull = (body: string): string => `# Meeko\n\n---\n\n<!-- https://meekojs.com/en/docs/api -->\n\n${body}\n\n---\n\nStill the page.\n\n---\n\n<!-- https://meekojs.com/en/docs/forms -->\n\n# Forms\n`

test('the pages of llms-full are split by their URL, not by a horizontal rule', () => {
	const pages = splitLlmsFull(llmsFull('# API'))
	assert.deepEqual([...pages.keys()], ['/en/docs/api', '/en/docs/forms'])
	assert.match(pages.get('/en/docs/api') ?? '', /Still the page\.$/)
})

describe('the published documentation in the database', { skip: skipWithoutDatabase, timeout: 120_000 }, () => {
	let testDatabase: TestDatabase

	before(async () => {
		testDatabase = await createTestDatabase()
	})
	after(() => testDatabase?.drop())

	test('the reader follows the active snapshot, also after a rollback', async () => {
		const { db } = testDatabase
		const read = createMarkdownReader(() => db)
		const page = async (): Promise<string | undefined> => (await read('en')).get('/en/docs/api')?.split('\n')[0]
		assert.equal(await page(), undefined)
		const publish = (body: string): Promise<number> => publishSnapshot([{ path: '/llms-full.txt', locale: 'en', payload: { text: llmsFull(body) } }], { db })
		const first = await publish('# First')
		assert.equal(await page(), '# First')
		await publish('# Second')
		assert.equal(await page(), '# Second')
		await activateSnapshot(first, db)
		assert.equal(await page(), '# First')
	})

	test('a guide is its published text, never a draft', async () => {
		const { db } = testDatabase
		const repository = createSkillRepository()
		try {
			await seedSkillDocuments(db, { folder: repository.folder })
		} finally {
			repository.remove()
		}
		const base = (await readAgentGuides(db)).get('SKILL')
		assert.ok(base)
		const source = (await listSources(db, { kind: 'skill' })).find(({ file }) => file?.endsWith('/SKILL.md'))
		assert.ok(source)
		await createRevision(db, { sourceId: source.id, markdown: `${base}\nDraft text.\n`, author: 'test' })
		assert.equal((await readAgentGuides(db)).get('SKILL'), base)
	})
})
