// The sources that the database owns (`origin` `database`: every guide, reference page and
// translation) next to the one that Git still owns (the changelog of the package), against PostgreSQL
// in a temporary schema that the test drops: Git is never read for the first (their files are not in
// the working tree), the base text takes its place, the Git actions are refused and the preview renders
// against the database. Skipped without DATABASE_URL (apps/dashboard/.env is loaded).
import { readGitFile } from 'meeko-docs-content/content/repository'
import { getSource, importRepositorySources } from 'meeko-docs-content/db'
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'

import type { IsolatedDatabase } from './support/database'

import { createGuide, readPendingGuides } from '../server/dashboard/documents'
import { readSourceDetail, readSourceRow, readSources, summarize } from '../server/dashboard/reads'
import { compare, exportFile, mergeWithGit, publish, readConflict, readEditor, revisionTask, saveDraft, textHash } from '../server/dashboard/revisions'
import { createDashboard } from '../server/dashboard/services'
import { originalOf, stampSource } from '../server/dashboard/translations'
import { createIsolatedDatabase, fixtureSources, insertDocuments, skipWithoutDatabase, translation } from './support/database'

const code = (expected: string, status: number) => (error: Error & { code?: string; status?: number }) => error.code === expected && error.status === status

describe('sources owned by the database', { skip: skipWithoutDatabase }, () => {
	let isolated: IsolatedDatabase
	let db: IsolatedDatabase['db']
	// docs/solo-base.md is in no working tree: any read of Git for it would fail or report it missing.
	const base = '# Solo en la base\n\nTexto base.\n'
	const own = { site: 'site', path: '/docs/solo-base', kind: 'guide', title: 'Solo base', file: 'docs/solo-base.md', markdown: base } as const
	const changelogFile = 'packages/meeko/CHANGELOG.md'
	const changelog = readGitFile(changelogFile)
	const ids = { own: 0, ownEn: 0, repository: 0 }
	const statusOf = (source: Parameters<typeof readSourceRow>[1]) => readSourceRow(db, source)

	before(async () => {
		isolated = await createIsolatedDatabase('dash_own')
		db = isolated.db
		await insertDocuments(db, own, translation(own, '# Base only\n'))
		// The only guide that Git owns, imported as the dashboard's job does.
		await importRepositorySources(db, ['site'])
		ids.own = (await getSource(db, { site: 'site', path: '/docs/solo-base' }))!.id
		ids.ownEn = (await getSource(db, { site: 'site', locale: 'en', path: '/docs/solo-base' }))!.id
		ids.repository = (await getSource(db, { site: 'site', path: '/docs/changelog' }))!.id
	})

	after(() => isolated?.drop())

	test('the dashboard shows the origin and a state apart from Git for each source, and edits from the base text', async () => {
		const rows = await readSources(db, { site: 'site' })
		assert.deepEqual(
			rows.map((row) => [row.path, row.locale, row.origin, row.state]),
			[
				['/docs/changelog', 'es', 'repository', 'git'],
				['/docs/solo-base', 'es', 'database', 'database'],
				['/docs/solo-base', 'en', 'database', 'database'],
			],
		)
		const [site] = summarize(rows)
		assert.deepEqual([site!.states.database, site!.states.git, site!.importStale], [1, 1, 0], 'only the Spanish originals are counted')

		const editor = await readEditor(db, ids.own, undefined, statusOf)
		assert.deepEqual([editor.start.from, editor.start.markdown, editor.start.baseHash, editor.gitHash], ['base', base, textHash(base), null])
		// A base hash of the working tree makes no sense here: the draft is written from the base text.
		const draft = await revisionTask(() => saveDraft(db, { sourceId: ids.own, markdown: `${base}\nBorrador.\n`, author: 'Ana', baseHash: textHash('Git') }))
		assert.deepEqual([draft.baseHash, draft.conflict], [textHash(base), false])
		await revisionTask(() => publish(db, draft.id))

		const detail = await readSourceDetail(db, ids.own)
		assert.deepEqual([detail.source.state, detail.source.added, detail.source.removed, detail.gitHash, detail.editable, detail.revisions[0]?.conflict], ['database', 2, 0, null, true, false])
		assert.match(detail.diff, /^\+Borrador\.$/m)
		assert.match(detail.diff, /^--- base\/docs\/solo-base\.md$/m)
	})

	test('a comparison with Git, a conflict, a merge and an export are refused for the database and work for the repository', async () => {
		const own = (await readSourceDetail(db, ids.own)).revisions[0]!
		const draft = await revisionTask(() => saveDraft(db, { sourceId: ids.repository, markdown: `${changelog}\nBorrador.\n`, author: 'Ana' }))
		const operations = {
			'compare with Git': (id: number, sourceId: number) => compare(db, sourceId, { kind: 'git' }, { kind: 'revision', id }),
			conflict: (id: number) => readConflict(db, id),
			merge: (id: number) => mergeWithGit(db, id, 'Ana', undefined),
			export: (id: number) => exportFile(db, id),
		}
		for (const [name, run] of Object.entries<(id: number, sourceId: number) => Promise<unknown>>(operations))
			await assert.rejects(
				revisionTask(() => run(own.id, ids.own)),
				code('SOURCE_IN_DATABASE', 409),
				name,
			)
		// The same operations still work for a source of Git.
		assert.equal((await revisionTask(() => operations['compare with Git'](draft.id, ids.repository))).added, 2)
		assert.equal((await revisionTask(() => operations.conflict(draft.id))).state, 'current')
		assert.equal((await revisionTask(() => operations.export(draft.id))).file, changelogFile)

		const comparison = await revisionTask(() => compare(db, ids.own, { kind: 'base' }, { kind: 'revision', id: own.id }))
		assert.deepEqual([comparison.fromLabel, comparison.added, comparison.removed], ['base', 2, 0])
	})

	test('a translation of the database is stamped with the text its original shows now', async () => {
		const original = await originalOf(db, { site: 'site', locale: 'en', path: '/docs/solo-base' })
		const published = (await getSource(db, ids.own))!.publishedRevisionId!
		assert.equal(original?.baseHash, textHash(`${base}\nBorrador.\n`), `the published revision #${published}, not the base text`)
		assert.equal((await stampSource(db, ids.ownEn, '# Base only\n')).sourceHash, original?.baseHash)
	})

	test('a guide that the catalog waits for is created once, and no other file can be created as one', async () => {
		const file = 'docs/benchmarks.md'
		const markdown = '# Rendimiento\n\nTexto nuevo.\n'
		const waits = async () => (await readPendingGuides(db)).some((guide) => guide.file === file)
		assert.equal(await waits(), true)
		await assert.rejects(createGuide(db, file, 'Sin título.\n'), code('INVALID_REVISION', 422))

		const created = await createGuide(db, file, markdown)

		assert.deepEqual([created.kind, created.path, created.title, created.origin], ['guide', '/docs/benchmarks', 'Rendimiento', 'database'])
		assert.equal(await waits(), false)
		for (const refused of [file, 'docs/en/doctor.md', 'docs/inventada.md']) await assert.rejects(createGuide(db, refused, markdown), code('GUIDE_NOT_PENDING', 409), refused)
	})

	test('the preview renders against the documents of the database, with the revisions that are published', { timeout: 180_000 }, async () => {
		// The database also has the documents of the site (the changelog is already there, as Git's), and its framework guide has a section that no file has.
		await insertDocuments(db, ...fixtureSources({ 'docs/benchmarks.md': null }).filter((entry) => entry.file !== changelogFile))
		const framework = (await getSource(db, { site: 'site', path: '/docs/framework' }))!
		const change = await revisionTask(() => saveDraft(db, { sourceId: framework.id, markdown: `${framework.markdown}\n## Solo en la base\n`, author: 'Ana' }))
		await revisionTask(() => publish(db, change.id))
		const dashboard = createDashboard({ DATABASE_URL: process.env.DATABASE_URL, DASHBOARD_DATABASE_SCHEMA: isolated.schema })
		try {
			const text = (await getSource(db, { site: 'site', path: '/docs/doctor' }))!.markdown!
			const issues = async (anchor: string) => (await dashboard.preview.render({ file: 'docs/doctor.md', kind: 'guide', markdown: `${text}\n[ancla](/docs/framework#${anchor})\n` })).issues.map((issue) => issue.kind)
			assert.deepEqual(await issues('solo-en-la-base'), [], 'the published revision of the database has that section')
			assert.deepEqual(await issues('no-existe'), ['link'])
		} finally {
			await dashboard.close()
		}
	})
})
