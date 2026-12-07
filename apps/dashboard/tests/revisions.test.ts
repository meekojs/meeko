// The editing of the site's Markdown against PostgreSQL, in a temporary schema that the test drops
// at the end: drafts, publication, the frontmatter that is refused, archiving and the preview in the
// real worker, for the documents of the database (the guides and the reference), and the comparison
// with Git, the conflicts and the export for the one source Git still owns, the changelog. The tables
// of the database it connects to are never read or written. Skipped without DATABASE_URL
// (apps/dashboard/.env is loaded).
import { readGitFile } from 'meeko-docs-content/content/repository'
import { collectRepositorySources, createRevision, getSource, importSources, listSources } from 'meeko-docs-content/db'
import { publishSnapshot } from 'meeko-docs-content/snapshots'
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import * as v from 'valibot'

import type { IsolatedDatabase } from './support/database'

import { readSourceDetail, readSourceRow } from '../server/dashboard/reads'
import { archive, compare, exportFile, mergeWithGit, publish, readConflict, readEditor, readPending, revisionTask, saveDraft, textHash } from '../server/dashboard/revisions'
import { createDashboard } from '../server/dashboard/services'
import { saveDraftInput } from '../shared/schemas/dashboard'
import { createIsolatedDatabase, databaseUrl, fixtureDocuments, fixtureSources, insertDocuments, skipWithoutDatabase } from './support/database'

const code = (expected: string, status?: number) => (error: Error & { code?: string; status?: number; issues?: readonly { message: string }[] }) => error.code === expected && (status === undefined || error.status === status)

describe('editing revisions', { skip: skipWithoutDatabase }, () => {
	let isolated: IsolatedDatabase
	let db: IsolatedDatabase['db']
	const documents = fixtureDocuments()
	const doctor = documents.get('docs/doctor.md')!
	const signalFile = 'docs/reference/reactivity/signal.md'
	const signal = documents.get(signalFile)!
	// The one guide that Git still owns: the changelog of the package.
	const changelogFile = 'packages/meeko/CHANGELOG.md'
	const changelog = readGitFile(changelogFile)
	const olderTitle = '# Cambios (versión antigua)'
	const ids = { doctor: 0, signal: 0, page: 0, changelog: 0 }
	const statusOf = (source: Parameters<typeof readSourceRow>[1]) => readSourceRow(db, source)

	before(async () => {
		isolated = await createIsolatedDatabase('dash_rev')
		db = isolated.db
		await insertDocuments(db, ...fixtureSources().filter((entry) => entry.file !== changelogFile))
		// An older Git: the import has another first line of the changelog than the working tree.
		const repository = await collectRepositorySources(['site', 'ui'])
		await importSources(
			db,
			repository.map((entry) => (entry.file === changelogFile ? { ...entry, markdown: entry.markdown!.replace(/^.*\n/, `${olderTitle}\n`) } : entry)),
			['site', 'ui'],
		)
		const id = async (key: Parameters<typeof getSource>[1]) => (await getSource(db, key))!.id
		ids.doctor = await id({ site: 'site', path: '/docs/doctor' })
		ids.signal = await id({ site: 'site', path: '/docs/reference/signal' })
		ids.changelog = await id({ site: 'site', path: '/docs/changelog' })
		ids.page = (await listSources(db, { site: 'ui', kind: 'page' }))[0]!.id
	})

	after(() => isolated?.drop())

	test('the editor starts from the base text of a document and from Git for the changelog, a draft is created and saved again, and a stale save is refused', async () => {
		const editor = await readEditor(db, ids.doctor, undefined, statusOf)
		assert.deepEqual([editor.start.from, editor.start.revisionId, editor.start.baseHash, editor.revision], ['base', null, textHash(doctor), null])
		assert.equal(editor.start.markdown, doctor)
		const git = await readEditor(db, ids.changelog, undefined, statusOf)
		assert.deepEqual([git.start.from, git.start.baseHash, git.start.markdown], ['git', textHash(changelog), changelog])
		await assert.rejects(
			revisionTask(() => readEditor(db, ids.page, undefined, statusOf)),
			code('SOURCE_NOT_EDITABLE', 409),
		)

		const created = await revisionTask(() => saveDraft(db, { sourceId: ids.doctor, markdown: `${doctor}\nBorrador uno.\n`, author: 'Ana', note: 'primera', baseHash: editor.start.baseHash! }))
		assert.deepEqual([created.status, created.baseHash, created.conflict, created.pending], ['draft', textHash(doctor), false, false])
		const saved = await revisionTask(() => saveDraft(db, { sourceId: ids.doctor, revisionId: created.id, markdown: `${doctor}\nBorrador dos.\n`, author: 'Luis', expectedHash: textHash(created.markdown) }))
		assert.deepEqual([saved.id, saved.author, saved.note], [created.id, 'Luis', null])
		await assert.rejects(
			revisionTask(() => saveDraft(db, { sourceId: ids.doctor, revisionId: created.id, markdown: '# Pisado\n', author: 'Ana', expectedHash: textHash(created.markdown) })),
			code('DRAFT_CHANGED', 409),
		)
		// The editor reopens the draft as it was saved.
		const reopened = await readEditor(db, ids.doctor, created.id, statusOf)
		assert.deepEqual([reopened.start.from, reopened.revision?.id], ['draft', created.id])
		assert.match(reopened.start.markdown, /Borrador dos/)
		// A revision of another source is not this source's.
		await assert.rejects(
			revisionTask(() => readEditor(db, ids.signal, created.id, statusOf)),
			code('REVISION_NOT_FOUND', 404),
		)
	})

	test('the dashboard always saves human revisions: the kind is not an input and an agent draft is listed as one', async () => {
		// A client that sends `authorKind` gets it dropped by the input schema before the handler sees it.
		const input = v.parse(saveDraftInput, { sourceId: ids.doctor, markdown: `${doctor}\nPersona.\n`, authorKind: 'agent' })
		assert.equal('authorKind' in input, false)
		const saved = await revisionTask(() => saveDraft(db, { ...input, author: 'Ana' }))
		const agent = await createRevision(db, { sourceId: ids.doctor, markdown: `${doctor}\nAgente.\n`, author: 'docs-agent', authorKind: 'agent' })
		try {
			assert.equal(saved.authorKind, 'human')
			const kinds = Object.fromEntries((await readSourceDetail(db, ids.doctor)).revisions.map((revision) => [revision.id, revision.authorKind]))
			assert.deepEqual([kinds[saved.id], kinds[agent.id]], ['human', 'agent'])
			const taken = await revisionTask(() => saveDraft(db, { sourceId: ids.doctor, revisionId: agent.id, markdown: `${doctor}\nRevisada.\n`, author: 'Ana' }))
			assert.equal(taken.authorKind, 'human', 'a person who saves an agent draft takes it over')
		} finally {
			await db.query('DELETE FROM docs_revisions WHERE id = ANY($1::bigint[])', [[saved.id, agent.id]])
		}
	})

	test('publish, compare, pending until a snapshot, export and archive', async () => {
		const draft = (await readSourceDetail(db, ids.doctor)).revisions[0]!
		const published = await revisionTask(() => publish(db, draft.id))
		assert.deepEqual([published.status, published.pending], ['published', true], 'without an active snapshot it is pending')
		assert.deepEqual(
			(await readPending(db)).revisions.map((revision) => [revision.id, revision.path]),
			[[draft.id, '/docs/doctor']],
		)
		const snapshot = await publishSnapshot([{ path: '/docs', payload: { title: 'x' } }], { db, publishedBy: 'test' })
		const pending = await readPending(db)
		assert.deepEqual([pending.activeSnapshotId, pending.revisions.length], [snapshot, 0])
		assert.equal((await readSourceDetail(db, ids.doctor)).revisions[0]?.pending, false)

		const comparison = await revisionTask(() => compare(db, ids.doctor, { kind: 'base' }, { kind: 'revision', id: draft.id }))
		assert.deepEqual([comparison.added, comparison.removed, comparison.fromLabel, comparison.toLabel], [2, 0, 'base', `revision-${draft.id}`])
		// A document of the database has no Git to compare with.
		await assert.rejects(
			revisionTask(() => compare(db, ids.doctor, { kind: 'git' }, { kind: 'base' })),
			code('SOURCE_IN_DATABASE', 409),
		)
		assert.match(comparison.diff, /^\+Borrador dos\.$/m)
		const other = await createRevision(db, { sourceId: ids.doctor, markdown: `${doctor}\nOtra.\n`, author: 'Ana' })
		assert.match((await compare(db, ids.doctor, { kind: 'revision', id: draft.id }, { kind: 'revision', id: other.id })).diff, /^-Borrador dos\.$/m)

		// Exporting to `.md` is for what Git owns: the text of a document of the database stays there.
		await assert.rejects(
			revisionTask(() => exportFile(db, draft.id)),
			code('SOURCE_IN_DATABASE', 409),
		)

		// Archiving the published revision that the active snapshot shows is pending until the next one:
		// the site goes back to the base text only then.
		const archived = await revisionTask(() => archive(db, draft.id))
		assert.deepEqual([archived.status, archived.pending, typeof archived.archivedAt], ['archived', true, 'string'])
		assert.equal((await readSourceDetail(db, ids.doctor)).source.publishedRevisionId, null)
		assert.equal((await readSourceDetail(db, ids.doctor)).revisions.find((revision) => revision.id === draft.id)?.pending, true)
		assert.deepEqual(
			(await readPending(db)).revisions.map((revision) => [revision.id, revision.change, revision.archivedAt === archived.archivedAt]),
			[[draft.id, 'archived', true]],
		)
		// A draft archived after the snapshot changes nothing the site shows.
		await revisionTask(() => archive(db, other.id))
		assert.equal((await readPending(db)).revisions.length, 1)
		await publishSnapshot([{ path: '/docs', payload: { title: 'y' } }], { db, publishedBy: 'test' })
		assert.deepEqual((await readPending(db)).revisions, [], 'the next snapshot has the base text again')
		assert.equal((await readSourceDetail(db, ids.doctor)).revisions.find((revision) => revision.id === draft.id)?.pending, false)
		await assert.rejects(
			revisionTask(() => saveDraft(db, { sourceId: ids.doctor, revisionId: draft.id, markdown: '# x\n', author: 'Ana' })),
			code('REVISION_NOT_DRAFT', 409),
		)
		await assert.rejects(
			revisionTask(() => archive(db, 999_999)),
			code('REVISION_NOT_FOUND', 404),
		)
	})

	test('a reference revision with an incomplete frontmatter is saved as a draft and refused on publish', async () => {
		const draft = await revisionTask(() => saveDraft(db, { sourceId: ids.signal, markdown: signal.replace(/^since:.*\n/m, ''), author: 'Ana' }))
		await assert.rejects(
			revisionTask(() => publish(db, draft.id)),
			(error: Error & { code?: string; status?: number; issues?: readonly { message: string }[] }) => error.code === 'REVISION_REJECTED' && error.status === 422 && /needs since/.test(error.issues?.[0]?.message ?? ''),
		)
		assert.equal((await readSourceDetail(db, ids.signal)).revisions[0]?.status, 'draft')
		// A frontmatter that does not even parse cannot be saved.
		await assert.rejects(
			revisionTask(() => saveDraft(db, { sourceId: ids.signal, markdown: 'sin frontmatter\n', author: 'Ana' })),
			(error: Error & { code?: string; issues?: readonly { message: string }[] }) => error.code === 'INVALID_REVISION' && /frontmatter/.test(error.issues?.[0]?.message ?? ''),
		)
	})

	test('while a publication renders in any process, publishing and archiving are 409 JOB_RUNNING; an archived revision can be published again', async () => {
		const first = await revisionTask(() => saveDraft(db, { sourceId: ids.doctor, markdown: `${doctor}\nPrimera.\n`, author: 'Ana' }))
		const second = await revisionTask(() => saveDraft(db, { sourceId: ids.doctor, markdown: `${doctor}\nSegunda.\n`, author: 'Ana' }))
		await revisionTask(() => publish(db, first.id))
		// Another process (docs:sync or a job of another dashboard) holds the content lock while it
		// renders: lockKeys.content and contentLockKey of meeko-docs-content/src/db/pool.ts.
		const render = await db.connect()
		try {
			await render.query("SELECT pg_advisory_lock($1, hashtext(coalesce(current_schema(), '')))", [1735551798])
			await assert.rejects(
				revisionTask(() => publish(db, second.id)),
				code('JOB_RUNNING', 409),
			)
			await assert.rejects(
				revisionTask(() => archive(db, first.id)),
				code('JOB_RUNNING', 409),
			)
			assert.equal((await readSourceDetail(db, ids.doctor)).source.publishedRevisionId, first.id, 'nothing changed')
		} finally {
			await render.query("SELECT pg_advisory_unlock($1, hashtext(coalesce(current_schema(), '')))", [1735551798])
			render.release()
		}
		await revisionTask(() => publish(db, second.id))
		// Publishing the archived one restores its text and makes it pending again.
		const restored = await revisionTask(() => publish(db, first.id))
		assert.deepEqual([restored.status, restored.pending], ['published', true])
		assert.ok((await readPending(db)).revisions.some((revision) => revision.id === first.id))
		await revisionTask(() => archive(db, first.id))
		await revisionTask(() => archive(db, second.id))
	})

	test('a changelog revision written from an older Git shows the three sides, becomes a new draft when the merge is trivial and exports without writing to Git', async () => {
		const source = (await getSource(db, ids.changelog))!
		assert.ok(source.markdown!.startsWith(`${olderTitle}\n`))
		// Written from the import (the older Git), it adds a line at the end.
		const revision = await createRevision(db, { sourceId: ids.changelog, markdown: `${source.markdown}\nLínea de la revisión.\n`, author: 'Ana' })
		assert.equal((await readSourceDetail(db, ids.changelog)).revisions[0]?.conflict, true)
		const conflict = await revisionTask(() => readConflict(db, revision.id))
		assert.deepEqual([conflict.state, conflict.baseOrigin, conflict.merge], ['conflict', 'import', { clean: true, conflicts: 0 }])
		assert.match(conflict.diffs.baseToGit, /^-# Cambios \(versión antigua\)$/m)
		assert.match(conflict.diffs.baseToRevision, /^\+Línea de la revisión\.$/m)
		const merged = await revisionTask(() => mergeWithGit(db, revision.id, 'Ana', undefined))
		assert.deepEqual([merged.status, merged.baseHash, merged.conflict, merged.markdown], ['draft', textHash(changelog), false, `${changelog}\nLínea de la revisión.\n`])
		await assert.rejects(
			revisionTask(() => mergeWithGit(db, merged.id, 'Ana', undefined)),
			code('NO_CONFLICT', 409),
		)
		// The same first line changed on both sides: only reported.
		const clash = await createRevision(db, { sourceId: ids.changelog, markdown: source.markdown!.replace(/^.*\n/, '# Cambios (de la revisión)\n'), author: 'Ana' })
		assert.deepEqual((await readConflict(db, clash.id)).merge, { clean: false, conflicts: 1 })
		await assert.rejects(
			revisionTask(() => mergeWithGit(db, clash.id, 'Ana', undefined)),
			code('MERGE_NOT_TRIVIAL', 409),
		)
		const exported = await revisionTask(() => exportFile(db, merged.id))
		assert.deepEqual([exported.file, exported.filename, exported.markdown], [changelogFile, 'CHANGELOG.md', merged.markdown])
		assert.equal(readGitFile(changelogFile), changelog, 'exporting never writes to the repository')
	})

	test('the preview renders drafts in one real worker that stops with the dashboard', { timeout: 120_000 }, async () => {
		const dashboard = createDashboard({ DATABASE_URL: databaseUrl, DASHBOARD_DATABASE_SCHEMA: isolated.schema })
		try {
			const preview = await dashboard.preview.render({ file: signalFile, kind: 'reference', markdown: signal.replace(/^since:.*\n/m, '') })
			assert.equal(preview.complete, false)
			assert.deepEqual(
				preview.issues.map((issue) => issue.kind),
				['frontmatter'],
			)
			const guide = await dashboard.preview.render({ file: 'docs/doctor.md', kind: 'guide', markdown: `${doctor}\nVista previa del borrador.\n` })
			assert.match(guide.html, /Vista previa del borrador/)
			assert.equal(dashboard.preview.started, 1, 'one worker for both')
		} finally {
			await dashboard.close()
		}
		assert.equal(dashboard.preview.pid, null, 'closing the dashboard stops the worker')
	})
})
