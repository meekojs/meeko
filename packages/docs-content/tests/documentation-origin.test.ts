// The sources that the database owns instead of Git, in a temporary schema that the test drops: an
// import that leaves them alone, and the operations that compare with Git that they refuse.
// Skipped without DATABASE_URL.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { Database } from '../src/db/pool'
import type { GitVersionReader } from '../src/db/translations'
import type { SourceEntry } from '../src/sources/discover'
import type { TestDatabase } from './support/database'

import { stampTranslation } from '../src/content/i18n'
import { revisionConflict } from '../src/db/conflict'
import { packageMigrations } from '../src/db/migrations'
import { createRevision, exportRevision, publishRevision, RevisionError, sourceDivergence } from '../src/db/revisions'
import { getSource, importSources, listSources } from '../src/db/sources'
import { listSourceStatuses } from '../src/db/status'
import { listTranslations, recordTranslationOrigins, translationDetail } from '../src/db/translations'
import { contentHash } from '../src/sources/overlay'
import { createTestDatabase, insertDocuments, skipWithoutDatabase } from './support/database'

describe('documentation owned by the database', { skip: skipWithoutDatabase }, () => {
	let testDatabase: TestDatabase
	let db: Database

	before(async () => {
		testDatabase = await createTestDatabase()
		db = testDatabase.db
	})

	after(async () => {
		await testDatabase?.drop()
	})

	const guide: SourceEntry = { site: 'site', path: '/docs/guia', kind: 'guide', title: 'Guía', file: 'docs/guia.md', markdown: '# Guía\n\nTexto de Git.\n' }
	const translation: SourceEntry = { site: 'site', locale: 'en', path: '/docs/guia', kind: 'guide', title: 'Guide', file: 'docs/en/guia.md', markdown: '# Guide\n\nText of Git.\n', sourceHash: contentHash(guide.markdown!) }
	const changelog: SourceEntry = { site: 'site', path: '/docs/changelog', kind: 'guide', title: 'Cambios', file: 'packages/meeko/CHANGELOG.md', markdown: '# Cambios\n' }
	const page: SourceEntry = { site: 'ui', path: '/installation', kind: 'page', title: 'Instalación', file: null, markdown: null }

	test('an import leaves a source of the database as it is: no update, no removal, no file taken', async () => {
		// What the migration leaves: the documents of docs/ owned by the database, the changelog and the pages with Git.
		await insertDocuments(db, guide, translation)
		await importSources(db, [changelog, page], ['site', 'ui'])
		assert.deepEqual(Object.fromEntries((await listSources(db)).map((source) => [`${source.site}:${source.locale}:${source.path}`, source.origin])), { 'site:es:/docs/guia': 'database', 'site:en:/docs/guia': 'database', 'site:es:/docs/changelog': 'repository', 'ui:es:/installation': 'repository' })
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
	/** A published revision of a source of `path`, with `markdown` as its text. */
	async function publishedRevision(path: string, markdown: string, locale?: 'en') {
		const source = (await getSource(db, { site: 'site', path, ...(locale ? { locale } : {}) }))!
		const revision = await createRevision(db, { sourceId: source.id, markdown, author: 'ana' })
		await publishRevision(db, revision.id)
		return { source, revision }
	}

	test('a source of the database has no divergence from Git: its file is not read and its revision compares with the base text', async () => {
		// docs/guia.md is not in the working tree: a read of Git would throw or report it missing.
		const { source, revision } = await publishedRevision('/docs/guia', '# Guía\n\nTexto de la base.\n')
		const withGitHash = await createRevision(db, { sourceId: source.id, markdown: '# Guía\n', author: 'ana', baseHash: contentHash('otro texto de Git') })
		assert.equal(revision.baseHash, source.baseHash)
		assert.equal(withGitHash.baseHash, source.baseHash, 'a base hash of the working tree is ignored')

		const divergence = await sourceDivergence(db, source.id)
		assert.deepEqual([divergence.state, divergence.importStale, divergence.added, divergence.removed], ['database', false, 1, 1])
		assert.match(divergence.diff, /^-Texto de Git\.$/m)
		assert.match(divergence.diff, /^\+Texto de la base\.$/m)
		const listed = (await listSourceStatuses(db, { site: 'site' })).find((status) => status.id === source.id)!
		assert.deepEqual([listed.state, listed.importStale, listed.added, listed.removed], ['database', false, 1, 1])
	})

	const gitOperations = {
		conflict: async (id: number) => (await revisionConflict(db, id)).revision.id,
		export: async (id: number) => (await exportRevision(db, id)).revisionId,
	}
	for (const [name, operation] of Object.entries(gitOperations)) {
		test(`${name} with Git is refused for a source of the database and still works for one of the repository`, async () => {
			const own = await publishedRevision('/docs/guia', '# Guía\n\nOtro texto.\n')
			await assert.rejects(operation(own.revision.id), (error) => error instanceof RevisionError && error.code === 'database-origin')
			const repository = await publishedRevision('/docs/changelog', '# Cambios\n\nUna línea más.\n')
			assert.equal(await operation(repository.revision.id), repository.revision.id)
		})
	}

	test('a translation is judged against the text the database shows for its original, not against Git', async () => {
		const original = (await getSource(db, { site: 'site', path: '/docs/guia' }))!
		const shown = '# Guía\n\nTexto vigente.\n'
		const { revision } = await publishedRevision('/docs/guia', shown)
		const statusOf = async () => (await listTranslations(db, { locale: 'en' })).find((entry) => entry.original.id === original.id)!.status

		// Made from the base text, which the published revision has replaced.
		await publishedRevision('/docs/guia', stampTranslation('# Guide\n\nBase text.\n', original.baseHash!), 'en')
		assert.equal(await statusOf(), 'outdated')
		const outdated = (await translationDetail(db, original.id))!
		assert.deepEqual([outdated.status, outdated.originalHash, outdated.translatedFrom?.origin], ['outdated', contentHash(shown), { kind: 'base' }])
		assert.match(outdated.originalChanges, /^\+\+\+ database\/docs\/guia\.md$/m)
		assert.match(outdated.originalChanges, /^\+Texto vigente\.$/m)

		// Stamped with the hash of the text that is shown now.
		await publishedRevision('/docs/guia', stampTranslation('# Guide\n\nCurrent text.\n', contentHash(shown)), 'en')
		assert.equal(await statusOf(), 'translated')
		const translated = (await translationDetail(db, original.id))!
		assert.deepEqual([translated.status, translated.translatedFrom?.origin], ['translated', { kind: 'revision', revisionId: revision.id }])
	})

	test('a translation adopted from an older original of Git finds that original once its version is recorded from the history', async () => {
		const original = (await getSource(db, { site: 'site', path: '/docs/guia' }))!
		const older = '# Guía\n\nTexto anterior a la adopción.\n'
		const commit = 'a'.repeat(40)
		await publishedRevision('/docs/guia', stampTranslation('# Guide\n\nOlder text.\n', contentHash(older)), 'en')
		assert.equal((await translationDetail(db, original.id))!.translatedFrom, null, 'neither the base text nor a revision has it')

		const read: GitVersionReader = (file, hash) => (file === 'docs/guia.md' && hash === contentHash(older) ? { commit, text: older } : null)
		assert.deepEqual(await recordTranslationOrigins(db, { read }), { recorded: ['docs/guia.md'], missing: [], known: 0 })
		const detail = (await translationDetail(db, original.id))!
		assert.deepEqual([detail.status, detail.translatedFrom?.origin], ['outdated', { kind: 'commit', commit }])
		assert.match(detail.originalChanges, /^-Texto anterior a la adopción\.$/m)
		assert.deepEqual(await recordTranslationOrigins(db, { read: () => assert.fail('a recorded version is not looked up again') }), { recorded: [], missing: [], known: 1 })
	})

	test('migration 013 replaces the stored props block of the components guide with its marker, in its base text and its current revisions, once', async () => {
		const stored = '# Componentes\n\nIntro.\n\n<!-- ui-props:start -->\n<!-- Generado -->\n\n### Props de UIButton\n\n| Prop |\n| --- |\n\n<!-- ui-props:end -->\n\nCierre.\n'
		const expected = '# Componentes\n\nIntro.\n\n<!-- ui-props -->\n\nCierre.\n'
		await insertDocuments(db, { site: 'site', path: '/docs/ui-api', kind: 'guide', title: 'Componentes', file: 'docs/ui-api.md', markdown: stored })
		const source = (await getSource(db, { site: 'site', path: '/docs/ui-api' }))!
		const write = (markdown: string) => createRevision(db, { sourceId: source.id, markdown, author: 'ana' })
		const archived = await write(stored)
		await publishRevision(db, archived.id)
		const published = await write(`${stored}\nEditado por una persona.\n`)
		await publishRevision(db, published.id)
		const draft = await write(`Borrador.\n\n${stored}`)
		const migration = packageMigrations().find((candidate) => candidate.name === 'ui_props_marker')!

		await db.query(migration.sql)
		await db.query(migration.sql)

		const migrated = (await getSource(db, source.id))!
		assert.deepEqual([migrated.markdown, migrated.baseHash], [expected, contentHash(expected)])
		const revisions = new Map((await db.query<{ id: string; markdown: string; base_hash: string | null }>('SELECT id, markdown, base_hash FROM docs_revisions WHERE source_id = $1', [source.id])).rows.map((row) => [Number(row.id), row]))
		assert.deepEqual(
			[published, draft, archived].map((revision) => revisions.get(revision.id)!.markdown),
			[`${expected}\nEditado por una persona.\n`, `Borrador.\n\n${expected}`, stored],
			'the published revision and the draft lose the block; the history keeps it',
		)
		assert.deepEqual(
			[published, draft, archived].map((revision) => revisions.get(revision.id)!.base_hash),
			[published.baseHash, draft.baseHash, archived.baseHash],
			'a revision keeps the hash of the text it was written from',
		)
	})
})
