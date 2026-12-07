// The reads and actions of the dashboard against PostgreSQL. Every table lives in a temporary schema
// that the test drops at the end, as in packages/docs-content: the tables of the database it connects
// to are never read or written. Skipped without DATABASE_URL (apps/dashboard/.env is loaded).
import { collectRepositorySources, createRevision, getSource, importSources, migrate, publishRevision } from 'meeko-docs-content/db'
import { activateSnapshot, publishSnapshot } from 'meeko-docs-content/snapshots'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import type { IsolatedDatabase } from './support/database'

import { databaseTask } from '../server/dashboard/errors'
import { readOverview, readSnapshots, readSourceDetail, readSources } from '../server/dashboard/reads'
import { createDashboard } from '../server/dashboard/services'
import { createIsolatedDatabase, databaseUrl, insertDocuments, skipWithoutDatabase } from './support/database'

const app = fileURLToPath(new URL('../', import.meta.url))

describe('dashboard server', { skip: skipWithoutDatabase }, () => {
	let isolated: IsolatedDatabase
	let db: IsolatedDatabase['db']
	const noJobs = { content: null, health: null, agent: null }
	// A guide that only the database has (docs/ is not in the working tree) and the changelog, which Git owns.
	const base = '# Solo en la base\n\nTexto base.\n'
	const own = { site: 'site', path: '/docs/solo-base', kind: 'guide', title: 'Solo base', file: 'docs/solo-base.md', markdown: base } as const
	const changelogFile = 'packages/meeko/CHANGELOG.md'

	before(async () => {
		// Without tables: the first test is what a database that was never migrated answers.
		isolated = await createIsolatedDatabase('dash_test', { migrated: false })
		db = isolated.db
	})

	after(() => isolated?.drop())

	test('a schema without the tables is SCHEMA_MISSING, not a 500', async () => {
		await assert.rejects(
			databaseTask(() => readSources(db)),
			(error: Error & { code?: string; status?: number }) => error.code === 'SCHEMA_MISSING' && error.status === 503,
		)
	})

	test('the overview counts sources by web, kind and state, and the detail has the diff', async () => {
		await migrate(db)
		await insertDocuments(db, own)
		// The import of Git: the changelog of an older Git, and the pages of the other webs.
		const repository = await collectRepositorySources(['site', 'ui'])
		await importSources(
			db,
			repository.map((entry) => (entry.file === changelogFile ? { ...entry, markdown: '# Una versión antigua\n' } : entry)),
			['site', 'ui'],
		)
		const source = (await getSource(db, { site: 'site', path: '/docs/solo-base' }))!
		const revision = await createRevision(db, { sourceId: source.id, markdown: `${base}\nUna línea editada desde el dashboard.\n`, author: 'test', note: 'prueba' })
		await publishRevision(db, revision.id)

		const overview = await readOverview(db, noJobs)
		const site = overview.sites.find((summary) => summary.site === 'site')!
		assert.deepEqual(site.kinds, { guide: 2, reference: 0, page: 0 })
		assert.deepEqual([site.states.edited, site.states.git, site.states.database], [0, 1, 1], 'a document of the database is never `edited`: Git is not its text')
		assert.equal(site.importStale, 1, 'the changelog differs from the imported Markdown')
		assert.ok((overview.sites.find((summary) => summary.site === 'ui')?.kinds.page ?? 0) > 0)
		assert.equal(overview.activeSnapshot, null)
		assert.equal(overview.agentDrafts, 0)

		const rows = await readSources(db, { site: 'site' })
		assert.deepEqual(
			rows.map((row) => [row.path, row.origin, row.state]),
			[
				['/docs/changelog', 'repository', 'git'],
				['/docs/solo-base', 'database', 'database'],
			],
		)

		const detail = await readSourceDetail(db, source.id)
		assert.equal(detail.source.state, 'database')
		assert.equal(detail.revisions[0]?.status, 'published')
		assert.match(detail.diff, /^\+Una línea editada desde el dashboard\.$/m)
		assert.equal(detail.gitHash, null, 'a document of the database has no Git text')
		await assert.rejects(readSourceDetail(db, 999_999), (error: Error & { code?: string }) => error.code === 'SOURCE_NOT_FOUND')
	})

	test('snapshots are listed newest first and an older one can be activated', async () => {
		const first = await publishSnapshot([{ path: '/docs', payload: { title: 'uno' } }], { db, publishedBy: 'test' })
		const second = await publishSnapshot([{ path: '/docs', payload: { title: 'dos' } }], { db, publishedBy: 'test', note: 'segunda' })
		let snapshots = await readSnapshots(db)
		assert.deepEqual(
			snapshots.map((snapshot) => [snapshot.id, snapshot.active, snapshot.note]),
			[
				[second, true, 'segunda'],
				[first, false, null],
			],
		)
		await activateSnapshot(first, db)
		snapshots = await readSnapshots(db)
		assert.equal(snapshots.find((snapshot) => snapshot.active)?.id, first)
		assert.equal((await readOverview(db, noJobs)).activeSnapshot?.id, first)
	})

	test('the import job runs the real script in a child process, in the schema of the dashboard', { timeout: 240_000 }, async () => {
		const dashboard = createDashboard({ DATABASE_URL: databaseUrl, DASHBOARD_DATABASE_SCHEMA: isolated.schema })
		try {
			assert.equal(dashboard.database().options.options, `-c search_path=${isolated.schema}`)
			dashboard.jobs.start({ kind: 'import' })
			await dashboard.jobs.settled('import')
			const job = dashboard.jobs.status().content!
			assert.equal(job.status, 'succeeded', job.output.join('\n'))
			assert.match(job.summary ?? '', / new, /)
			assert.equal(job.facts?.kind, 'import', 'the screen says the result in its language from the facts')
			assert.equal(job.facts?.kind === 'import' ? job.facts.skipped : null, 0, 'the facts carry the sources that the database owns and the import left out')
			const overview = await readOverview(dashboard.database(), dashboard.jobs.status())
			assert.ok(
				overview.sites.every((summary) => summary.total > 0),
				'every web has imported sources',
			)
			// The document of the database and its published revision are still there: an import never touches them.
			assert.equal(overview.sites.find((summary) => summary.site === 'site')?.states.database, 1)
		} finally {
			await dashboard.close()
		}
	})

	test('the scripts of the jobs are found from ServerRuntimeContext.root, not from the working directory', { timeout: 60_000 }, async () => {
		// A root without scripts/ makes the job fail although the working directory (apps/dashboard) has them.
		const elsewhere = createDashboard({ DATABASE_URL: databaseUrl, DASHBOARD_DATABASE_SCHEMA: isolated.schema }, { root: join(app, 'tests', 'fixtures') })
		try {
			elsewhere.jobs.start({ kind: 'health' })
			await elsewhere.jobs.settled('health')
			const job = elsewhere.jobs.status().health!
			assert.equal(job.status, 'failed')
			assert.match(job.output.join('\n'), /content-job\.mjs/)
		} finally {
			await elsewhere.close()
		}
	})

	test('without DATABASE_URL the database is DATABASE_UNAVAILABLE', () => {
		const dashboard = createDashboard({ DATABASE_URL: '' })
		assert.throws(
			() => dashboard.database(),
			(error: Error & { code?: string; status?: number }) => error.code === 'DATABASE_UNAVAILABLE' && error.status === 503,
		)
		assert.throws(() => createDashboard({ DATABASE_URL: databaseUrl, DASHBOARD_DATABASE_SCHEMA: 'x; drop' }), /not a schema name/)
		return dashboard.close()
	})
})
