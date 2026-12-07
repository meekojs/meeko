// The sources that the database owns instead of Git, in a temporary schema that the test drops:
// adopting the documentation and an import that leaves it alone. Skipped without DATABASE_URL.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, describe, test } from 'node:test'

import type { Database } from '../src/db/pool'
import type { SourceEntry } from '../src/sources/discover'

import { migrate } from '../src/db/migrations'
import { createDatabase } from '../src/db/pool'
import { adoptDocumentation, getSource, importSources, listSources } from '../src/db/sources'
import { contentHash } from '../src/sources/overlay'

const url = process.env.DATABASE_URL
const schema = `docs_test_${process.pid}_${randomBytes(4).toString('hex')}`

describe('documentation owned by the database', { skip: url ? false : 'DATABASE_URL is not set' }, () => {
	let admin: Database
	let db: Database

	before(async () => {
		admin = createDatabase({ connectionString: url! })
		await admin.query(`CREATE SCHEMA ${schema}`)
		db = createDatabase({ connectionString: url!, searchPath: schema })
		await migrate(db)
	})

	after(async () => {
		await db?.end()
		await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
		await admin?.end()
	})

	const guide: SourceEntry = { site: 'site', path: '/docs/guia', kind: 'guide', title: 'Guía', file: 'docs/guia.md', markdown: '# Guía\n\nTexto de Git.\n' }
	const translation: SourceEntry = { site: 'site', locale: 'en', path: '/docs/guia', kind: 'guide', title: 'Guide', file: 'docs/en/guia.md', markdown: '# Guide\n\nText of Git.\n', sourceHash: contentHash(guide.markdown!) }
	const changelog: SourceEntry = { site: 'site', path: '/docs/changelog', kind: 'guide', title: 'Cambios', file: 'packages/meeko/CHANGELOG.md', markdown: '# Cambios\n' }
	const page: SourceEntry = { site: 'ui', path: '/installation', kind: 'page', title: 'Instalación', file: null, markdown: null }
	const entries = [guide, translation, changelog, page]
	const origins = async () => Object.fromEntries((await listSources(db)).map((source) => [`${source.site}:${source.locale}:${source.path}`, source.origin]))

	test('adopting makes the database own the sources of docs/ and nothing else, and it is idempotent', async () => {
		await importSources(db, entries, ['site', 'ui'])
		assert.deepEqual(await origins(), { 'site:es:/docs/guia': 'repository', 'site:en:/docs/guia': 'repository', 'site:es:/docs/changelog': 'repository', 'ui:es:/installation': 'repository' }, 'an import leaves every source with Git')
		assert.equal(await adoptDocumentation(db), 2)
		assert.deepEqual(await origins(), { 'site:es:/docs/guia': 'database', 'site:en:/docs/guia': 'database', 'site:es:/docs/changelog': 'repository', 'ui:es:/installation': 'repository' })
		assert.equal(await adoptDocumentation(db), 0)
	})

	test('an import leaves a source of the database as it is: no update, no removal, no file taken', async () => {
		const edited = { ...guide, title: 'Guía de Git', markdown: '# Guía de Git\n' }
		const moved = { ...changelog, markdown: '# Cambios nuevos\n' }
		// The translation is gone from Git and another page of Git claims the file of the guide.
		const claimant: SourceEntry = { ...guide, path: '/docs/otra', title: 'Otra' }
		const result = await importSources(db, [edited, moved, page, claimant], ['site', 'ui'])
		assert.deepEqual(result, { inserted: 0, updated: 1, unchanged: 1, removed: 0, restored: 0, skipped: 2 })
		const kept = (await getSource(db, { site: 'site', path: '/docs/guia' }))!
		assert.deepEqual([kept.title, kept.markdown, kept.removedAt], ['Guía', guide.markdown, null])
		assert.equal((await getSource(db, { site: 'site', locale: 'en', path: '/docs/guia' }))?.removedAt, null)
		assert.equal(await getSource(db, { site: 'site', path: '/docs/otra' }), null)
		assert.equal((await getSource(db, { site: 'site', path: '/docs/changelog' }))?.markdown, '# Cambios nuevos\n', 'a source outside docs/ still follows Git')
	})
})
