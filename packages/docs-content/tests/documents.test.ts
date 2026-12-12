// Creating documents that exist only in the database: which ones are allowed and what is stored.
// Runs in a temporary schema that the test drops. Skipped without DATABASE_URL.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { TestDatabase } from './support/database'

import { createDocument, DocumentError, listPendingGuides } from '../src/db/documents'
import { readPage } from '../src/db/snapshots'
import { getSource } from '../src/db/sources'
import { publishDocumentation } from '../src/publish'
import { contentHash } from '../src/sources/overlay'
import { createTestDatabase, fixtureSources, guide, insertDocuments, reference, referencePage, skipWithoutDatabase, translation } from './support/database'

describe('creating documents of the database', { skip: skipWithoutDatabase }, () => {
	let database: TestDatabase

	before(async () => {
		database = await createTestDatabase()
	})

	after(async () => {
		await database?.drop()
	})

	const refusal = (code: DocumentError['code']) => (error: unknown) => error instanceof DocumentError && error.code === code

	test('a reference page that the taxonomy waits for becomes a source of the database with its title and path', async () => {
		const markdown = referencePage({ slug: 'signal', group: 'reactivity', symbol: '@meekojs/meeko#signal' })

		const source = await createDocument(database.db, { file: 'docs/reference/reactivity/signal.md', markdown })

		assert.deepEqual([source.origin, source.locale, source.kind, source.path, source.title, source.file], ['database', 'es', 'reference', '/docs/reference/signal', 'signal', 'docs/reference/reactivity/signal.md'])
		const stored = (await getSource(database.db, source.id))!
		assert.deepEqual([stored.markdown, stored.baseHash], [markdown, contentHash(markdown)])
	})

	test('a guide that the catalog lists becomes a source of the database with the path and the title of its text', async () => {
		const markdown = '# Actualizar de 1.18 a 2.0\n\nPasos.\n'

		const source = await createDocument(database.db, { file: 'docs/migration-2.0.md', markdown })

		assert.deepEqual([source.origin, source.locale, source.kind, source.path, source.title], ['database', 'es', 'guide', '/docs/migration-2.0', 'Actualizar de 1.18 a 2.0'])
		await assert.rejects(createDocument(database.db, { file: 'docs/migration-2.0.md', markdown }), refusal('exists'))
	})

	test('the English translation of an existing guide takes its path and declares the original it was made from', async () => {
		const original = guide('docs/doctor.md', '# Doctor\n\nDiagnostica el proyecto.\n')
		await insertDocuments(database.db, original)
		const translated = translation(original, '# Doctor\n\nDiagnoses the project.\n')

		const source = await createDocument(database.db, { file: 'docs/en/doctor.md', markdown: translated.markdown! })

		assert.deepEqual([source.locale, source.path, source.kind, source.title, source.sourceHash], ['en', original.path, 'guide', 'Doctor', contentHash(original.markdown!)])
	})

	test('a removed source of the page is restored with the new text, and its published revision stops being shown', async () => {
		const original = guide('docs/framework.md', '# Framework\n\nTexto.\n')
		const english = translation(original, '# Framework\n\nOld text.\n')
		await insertDocuments(database.db, original, english)
		const old = (await getSource(database.db, { site: 'site', path: original.path, locale: 'en' }))!
		await database.db.query('UPDATE docs_sources SET removed_at = now() WHERE id = $1', [old.id])
		await database.db.query("INSERT INTO docs_revisions (source_id, markdown, author, status, published_at) VALUES ($1, 'x', 'ana', 'published', now())", [old.id])
		const fresh = translation(original, '# Framework\n\nNew text.\n')

		const source = await createDocument(database.db, { file: 'docs/en/framework.md', markdown: fresh.markdown! })

		assert.equal(source.id, old.id)
		assert.deepEqual([source.removedAt, source.publishedRevisionId, (await getSource(database.db, source.id))!.markdown], [null, null, fresh.markdown])
	})

	const refusals: ReadonlyArray<readonly [string, string, string, DocumentError['code']]> = [
		['a new guide, which needs an entry of the catalog', 'docs/guia-nueva.md', '# Nueva\n', 'not-allowed'],
		['a reference page that the taxonomy does not know', 'docs/reference/reactivity/inventada.md', referencePage({ slug: 'inventada', group: 'reactivity', symbol: '@meekojs/meeko#signal' }), 'not-allowed'],
		['a translation of a document that does not exist', 'docs/en/no-existe.md', '# Missing\n', 'not-allowed'],
		['a file outside docs/', 'packages/meeko/README.md', '# Readme\n', 'not-allowed'],
		['a reference page without the frontmatter the render needs', 'docs/reference/reactivity/computed.md', '---\ntitle: computed\n---\n\nTexto.\n', 'invalid'],
		['a guide of the catalog without its title', 'docs/benchmarks.md', 'Texto sin encabezado.\n', 'invalid'],
		['an empty text', 'docs/reference/reactivity/effect.md', '  \n', 'invalid'],
		['a path that leaves the repository', 'docs/../../secret.md', '# x\n', 'invalid'],
	]
	for (const [name, file, markdown, code] of refusals) {
		test(`${name} is refused as ${code}`, async () => {
			await assert.rejects(createDocument(database.db, { file, markdown }), refusal(code))
		})
	}

	test('a page that already exists is refused, so a second creation never overwrites it', async () => {
		const page = reference('reactivity', 'batch', referencePage({ slug: 'batch', group: 'reactivity', symbol: '@meekojs/meeko#batch' }))
		await insertDocuments(database.db, page)

		await assert.rejects(createDocument(database.db, { file: page.file!, markdown: page.markdown! }), refusal('exists'))
	})
})

describe('a guide that the catalog declares before it is written', { skip: skipWithoutDatabase }, () => {
	const file = 'docs/benchmarks.md'
	const href = '/docs/benchmarks'
	let database: TestDatabase

	before(async () => {
		database = await createTestDatabase()
		await insertDocuments(database.db, ...fixtureSources({ [file]: null }))
	})

	after(async () => {
		await database?.drop()
	})

	/** Whether the active snapshot has the guide, links to it from the sidebar and lists it in `llms.txt`. */
	async function shown(locale: 'en' | 'es') {
		const prefix = locale === 'es' ? '' : '/en'
		const sidebar = (await readPage<{ nav: Array<{ links: Array<{ href: string }> }> }>('/docs/doctor', { db: database.db, locale }))!.nav.flatMap((section) => section.links.map((link) => link.href))
		const llms = (await readPage<{ text: string }>('/llms.txt', { db: database.db, locale }))!.text
		return { page: (await readPage(href, { db: database.db, locale })) !== null, sidebar: sidebar.includes(`${prefix}${href}`), llms: llms.includes(`${prefix}${href})`) }
	}

	test('is left out of the snapshot until it is created, and a document lost afterwards stops the publication', { timeout: 300_000 }, async () => {
		await publishDocumentation(database.db)

		const absent = { page: false, sidebar: false, llms: false }
		assert.deepEqual([await shown('es'), await shown('en')], [absent, absent])
		assert.deepEqual(
			(await listPendingGuides(database.db)).map((entry) => entry.source),
			[file],
		)

		const source = await createDocument(database.db, { file, markdown: '# Rendimiento medido\n\nTexto nuevo.\n' })
		await publishDocumentation(database.db)

		assert.deepEqual([source.kind, source.path, source.title, source.origin], ['guide', href, 'Rendimiento medido', 'database'])
		const present = { page: true, sidebar: true, llms: true }
		assert.deepEqual([await shown('es'), await shown('en')], [present, present])
		assert.deepEqual(await listPendingGuides(database.db), [])

		await database.db.query('UPDATE docs_sources SET removed_at = now() WHERE id = $1', [source.id])
		await assert.rejects(publishDocumentation(database.db), /docs\/benchmarks\.md is not in the documentation database and the active snapshot shows it/)
	})
})
