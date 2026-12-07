// The sources that the database owns (`origin` `database`) against PostgreSQL, in a temporary schema
// that the test drops: Git is never read for them (their files are not even in the working tree), the
// base text takes its place, the Git actions are refused and the preview renders against the database.
// Skipped without DATABASE_URL (apps/dashboard/.env is loaded).
import type { Database } from 'meeko-docs-content/db'

import { readGitFile } from 'meeko-docs-content/content/repository'
import { adoptDocumentation, createDatabase, getSource, importRepositorySources, importSources, migrate } from 'meeko-docs-content/db'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { readSourceDetail, readSourceRow, readSources, summarize } from '../server/dashboard/reads'
import { compare, exportFile, mergeWithGit, publish, readConflict, readEditor, revisionTask, saveDraft, textHash } from '../server/dashboard/revisions'
import { createDashboard } from '../server/dashboard/services'
import { originalOf, stampSource } from '../server/dashboard/translations'

const app = fileURLToPath(new URL('../', import.meta.url))
if (!process.env.DATABASE_URL && existsSync(join(app, '.env'))) process.loadEnvFile(join(app, '.env'))
const url = process.env.DATABASE_URL
const schema = `dash_own_${process.pid}_${randomBytes(4).toString('hex')}`

const code = (expected: string, status: number) => (error: Error & { code?: string; status?: number }) => error.code === expected && error.status === status

describe('sources owned by the database', { skip: url ? false : 'DATABASE_URL is not set' }, () => {
	let admin: Database
	let db: Database
	// docs/solo-base.md is not in the working tree: any read of Git for it would fail or report it missing.
	const base = '# Solo en la base\n\nTexto base.\n'
	const doctor = readGitFile('docs/doctor.md')
	const ids = { own: 0, ownEn: 0, repository: 0 }
	const statusOf = (source: Parameters<typeof readSourceRow>[1]) => readSourceRow(db, source)

	before(async () => {
		admin = createDatabase({ connectionString: url! })
		await admin.query(`CREATE SCHEMA ${schema}`)
		db = createDatabase({ connectionString: url!, searchPath: schema })
		await migrate(db)
		const own = { site: 'site', path: '/docs/solo-base', kind: 'guide', title: 'Solo base', file: 'docs/solo-base.md', markdown: base } as const
		const ownEn = { site: 'site', locale: 'en', path: '/docs/solo-base', kind: 'guide', title: 'Base only', file: 'docs/en/solo-base.md', markdown: '# Base only\n' } as const
		await importSources(db, [own, ownEn], ['site'])
		assert.equal(await adoptDocumentation(db), 2)
		// Imported after the adoption, the page of Git stays with Git.
		await importSources(db, [own, ownEn, { site: 'site', path: '/docs/doctor', kind: 'guide', title: 'Doctor', file: 'docs/doctor.md', markdown: doctor }], ['site'])
		ids.own = (await getSource(db, { site: 'site', path: '/docs/solo-base' }))!.id
		ids.ownEn = (await getSource(db, { site: 'site', locale: 'en', path: '/docs/solo-base' }))!.id
		ids.repository = (await getSource(db, { site: 'site', path: '/docs/doctor' }))!.id
	})

	after(async () => {
		await db?.end()
		await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
		await admin?.end()
	})

	test('the dashboard shows the origin and a state apart from Git for each source, and edits from the base text', async () => {
		const rows = await readSources(db, { site: 'site' })
		assert.deepEqual(
			rows.map((row) => [row.path, row.locale, row.origin, row.state]),
			[
				['/docs/doctor', 'es', 'repository', 'git'],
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
		const draft = await revisionTask(() => saveDraft(db, { sourceId: ids.repository, markdown: `${doctor}\nBorrador.\n`, author: 'Ana' }))
		const operations = {
			'compare with Git': (id: number, sourceId: number) => compare(db, sourceId, { kind: 'git' }, { kind: 'revision', id }),
			conflict: (id: number) => readConflict(db, id),
			merge: (id: number) => mergeWithGit(db, id, 'Ana', undefined),
			export: (id: number) => exportFile(db, id),
		}
		for (const [name, run] of Object.entries(operations))
			await assert.rejects(
				revisionTask(() => run(own.id, ids.own)),
				code('SOURCE_IN_DATABASE', 409),
				name,
			)
		// The same operations still work for a source of Git.
		assert.equal((await revisionTask(() => operations['compare with Git'](draft.id, ids.repository))).added, 2)
		assert.equal((await revisionTask(() => operations.conflict(draft.id))).state, 'current')
		assert.equal((await revisionTask(() => operations.export(draft.id))).file, 'docs/doctor.md')

		const comparison = await revisionTask(() => compare(db, ids.own, { kind: 'base' }, { kind: 'revision', id: own.id }))
		assert.deepEqual([comparison.fromLabel, comparison.added, comparison.removed], ['base', 2, 0])
	})

	test('a translation of the database is stamped with the text its original shows now', async () => {
		const original = await originalOf(db, { site: 'site', locale: 'en', path: '/docs/solo-base' })
		const published = (await getSource(db, ids.own))!.publishedRevisionId!
		assert.equal(original?.baseHash, textHash(`${base}\nBorrador.\n`), `the published revision #${published}, not the base text`)
		assert.equal((await stampSource(db, ids.ownEn, '# Base only\n')).sourceHash, original?.baseHash)
	})

	test('the preview of a source of the database renders against the documents of the database', { timeout: 180_000 }, async () => {
		// The database has the documents of the site, and its guide has a section that the working tree lacks.
		await importRepositorySources(db, ['site'])
		assert.ok((await adoptDocumentation(db)) > 0, "the guides and the reference of docs/ are the database's")
		const framework = (await getSource(db, { site: 'site', path: '/docs/framework' }))!
		const text = `${readGitFile('docs/framework.md')}\n## Solo en la base\n`
		const change = await revisionTask(() => saveDraft(db, { sourceId: framework.id, markdown: text, author: 'Ana' }))
		await revisionTask(() => publish(db, change.id))
		const dashboard = createDashboard({ DATABASE_URL: url, DASHBOARD_DATABASE_SCHEMA: schema })
		try {
			const markdown = `${doctor}\n[ancla](/docs/framework#solo-en-la-base)\n`
			const issues = async (origin: 'database' | 'repository') => (await dashboard.preview.render({ file: 'docs/doctor.md', kind: 'guide', markdown, origin })).issues.map((issue) => issue.kind)
			assert.deepEqual(await issues('repository'), ['link'], 'the working tree has no such section')
			assert.deepEqual(await issues('database'), [])
		} finally {
			await dashboard.close()
		}
	})
})
