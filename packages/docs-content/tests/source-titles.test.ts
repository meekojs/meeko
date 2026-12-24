// The stored title of a source (`docs_sources.title`, what the lists of the dashboard show) follows
// the text the site shows: the published revision, or the base text. Runs in a temporary schema that
// the test drops. Skipped without DATABASE_URL.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { TestDatabase } from './support/database'

import { archiveRevision, createRevision, publishRevision } from '../src/db/revisions'
import { getSource, importSources } from '../src/db/sources'
import { createTestDatabase, guide, insertDocuments, reference, referencePage, skipWithoutDatabase, translation } from './support/database'

describe('titles of the sources', { skip: skipWithoutDatabase }, () => {
	let database: TestDatabase

	before(async () => {
		database = await createTestDatabase()
	})

	after(async () => {
		await database?.drop()
	})

	const doctor = guide('docs/doctor.md', '# Doctor\n\nTexto.\n')
	const page = referencePage({ slug: 'signal', group: 'reactivity', symbol: '@meekojs/meeko#signal' })
	const cases = [
		{ what: 'a guide', entry: doctor, markdown: '# Diagnóstico\n\nTexto.\n', base: 'Doctor', published: 'Diagnóstico' },
		{ what: 'a translation', entry: translation(doctor, '# Doctor in English\n\nText.\n'), markdown: '# Diagnosis\n\nText.\n', base: 'Doctor in English', published: 'Diagnosis' },
		{ what: 'a reference page', entry: reference('reactivity', 'signal', page), markdown: page.replace('title: signal', 'title: signal()'), base: 'signal', published: 'signal()' },
	]

	for (const { what, entry, markdown, base, published } of cases) {
		test(`publishing a revision of ${what} takes its title, and archiving it gives back the base one`, async () => {
			await insertDocuments(database.db, entry)
			const source = (await getSource(database.db, { site: 'site', path: entry.path, locale: entry.locale ?? 'es' }))!
			const revision = await createRevision(database.db, { sourceId: source.id, markdown, author: 'Ana' })
			const title = async () => (await getSource(database.db, source.id))!.title

			await publishRevision(database.db, revision.id)
			const afterPublishing = await title()
			await archiveRevision(database.db, revision.id)

			assert.deepEqual([afterPublishing, await title()], [published, base])
		})
	}

	test('an import keeps the title of the published revision, and corrects one that was stored stale', async () => {
		const changelog = { site: 'site', path: '/docs/changelog', kind: 'guide', title: 'Cambios', file: 'packages/meeko/CHANGELOG.md', markdown: '# Cambios\n' } as const
		await importSources(database.db, [changelog])
		const { id } = (await getSource(database.db, { site: 'site', path: changelog.path }))!
		const revision = await createRevision(database.db, { sourceId: id, markdown: '# Historial\n', author: 'Ana' })
		await publishRevision(database.db, revision.id)
		await database.db.query("UPDATE docs_sources SET title = 'Cambios' WHERE id = $1", [id])

		const result = await importSources(database.db, [changelog])

		assert.equal((await getSource(database.db, id))!.title, 'Historial')
		assert.equal(result.updated, 0)
	})
})
