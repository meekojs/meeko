// The files of the agent skill as documents of the database: seeding them once, exporting them back
// to disk, and the parts of the system that must never see them (the site, the translations, the
// import). Isolated schemas that the test drops. Skipped without DATABASE_URL.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'

import type { Database } from '../src/db/pool'
import type { TestDatabase } from './support/database'
import type { SkillRepository } from './support/skill'

import { listKnownPages } from '../src/db/moderation'
import { createRevision, publishRevision, renderDocuments } from '../src/db/revisions'
import { bumpSkillVersion, exportSkill, seedSkillDocuments, skillDocuments } from '../src/db/skill'
import { getSource, importSources, listSources } from '../src/db/sources'
import { countTranslations, listTranslations } from '../src/db/translations'
import { renderSourcePreview } from '../src/preview'
import { skillFolder, skillSourceFile } from '../src/sources/skill'
import { createTestDatabase, fixtureSources, guide, insertDocuments, skipWithoutDatabase } from './support/database'
import { createSkillRepository, generatedCatalog, resetSkillDocuments, skillFiles } from './support/skill'

const timeout = 120_000

describe('the skill as documents of the database', { skip: skipWithoutDatabase, timeout }, () => {
	let testDatabase: TestDatabase
	let db: Database
	let repository: SkillRepository
	const folders: string[] = []

	/** An empty folder to export to, removed at the end. */
	const emptyFolder = (): string => {
		const folder = mkdtempSync(join(tmpdir(), 'docs-skill-out-'))
		folders.push(folder)
		return folder
	}
	const read = (folder: string, relative: string): string => readFileSync(join(folder, relative), 'utf8')

	before(async () => {
		testDatabase = await createTestDatabase()
		db = testDatabase.db
	})

	after(async () => {
		await testDatabase?.drop()
		for (const folder of folders) rmSync(folder, { recursive: true, force: true })
	})

	beforeEach(async () => {
		repository = createSkillRepository()
		await resetSkillDocuments(db)
	})

	afterEach(() => {
		repository.remove()
	})

	test('seeding stores every hand-written file once and never the generated catalog', async () => {
		const result = await seedSkillDocuments(db, { folder: repository.folder })

		assert.deepEqual(result, { created: ['SKILL.md', 'references/forms.md', 'references/tooling.md'], skipped: [], ignored: ['references/ui-components.md'] })
		const rows = (await listSources(db, { kind: 'skill' })).map((source) => [source.path, source.file, source.locale, source.origin, source.title])
		assert.deepEqual(rows, [
			['/skill/SKILL', skillSourceFile('SKILL.md'), 'en', 'database', 'Meeko'],
			['/skill/references/forms', skillSourceFile('references/forms.md'), 'en', 'database', 'Meeko forms'],
			['/skill/references/tooling', skillSourceFile('references/tooling.md'), 'en', 'database', 'Tooling (core 1.15.x)'],
		])
		assert.equal((await getSource(db, { site: 'site', locale: 'en', path: '/skill/references/forms' }))?.markdown, skillFiles['references/forms.md'])
	})

	test('seeding again never overwrites a document: the database wins', async () => {
		await seedSkillDocuments(db, { folder: repository.folder })
		const forms = (await getSource(db, { site: 'site', locale: 'en', path: '/skill/references/forms' }))!
		const edited = '# Edited in the database\n\nApplies to `@meekojs/meeko` 1.15.x.\n'
		const published = await createRevision(db, { sourceId: forms.id, markdown: edited, author: 'ana' })
		await publishRevision(db, published.id, { skillRoot: repository.root })
		repository.write('references/forms.md', '# Changed in Git\n')
		repository.write('references/new.md', '# A new file\n')

		const result = await seedSkillDocuments(db, { folder: repository.folder })

		assert.deepEqual([result.created, result.skipped], [['references/new.md'], ['SKILL.md', 'references/forms.md', 'references/tooling.md']])
		assert.equal((await getSource(db, forms.id))?.markdown, skillFiles['references/forms.md'], 'the base text is the first one')
		assert.equal((await skillDocuments(db)).get(forms.file!), edited, 'and the published revision is what is shown')
	})

	test('exporting writes what the database shows, byte for byte, and stays stable through a second seed', async () => {
		await seedSkillDocuments(db, { folder: repository.folder })
		const forms = (await getSource(db, { site: 'site', locale: 'en', path: '/skill/references/forms' }))!
		await publishRevision(db, (await createRevision(db, { sourceId: forms.id, markdown: '# Meeko forms\n\nApplies to `@meekojs/meeko` 1.15.x. Edited', author: 'ana' })).id, { skillRoot: repository.root })

		const first = emptyFolder()
		const result = await exportSkill(db, { outDir: first })

		assert.deepEqual([result.written, result.unchanged, result.differing], [['SKILL.md', 'references/forms.md', 'references/tooling.md'], [], []])
		assert.equal(read(first, 'SKILL.md'), skillFiles['SKILL.md'])
		assert.equal(read(first, 'references/forms.md'), '# Meeko forms\n\nApplies to `@meekojs/meeko` 1.15.x. Edited\n', 'one newline at the end')
		assert.equal(existsSync(join(first, 'references/ui-components.md')), false, 'the generated catalog is never written')

		// Export → seed → export: another database seeded from the export gives the same files.
		const other = await createTestDatabase()
		try {
			await seedSkillDocuments(other.db, { folder: first })
			const second = emptyFolder()
			await exportSkill(other.db, { outDir: second })
			for (const relative of Object.keys(skillFiles)) assert.equal(read(second, relative), read(first, relative), relative)
		} finally {
			await other.drop()
		}
		assert.deepEqual((await exportSkill(db, { outDir: first })).written, [], 'exporting again changes nothing')
	})

	describe('raising the version that the files declare', () => {
		/** Raises the core of the fixture repository, as the release does before the skill follows. */
		const raiseCore = (version: string): void => writeFileSync(join(repository.root, 'packages/meeko/package.json'), `${JSON.stringify({ name: '@meekojs/meeko', version })}\n`)

		test('publishes one revision per file that changes only the declared major and minor, and a second run changes nothing', async () => {
			await seedSkillDocuments(db, { folder: repository.folder })
			raiseCore('1.16.0')

			const result = await bumpSkillVersion(db, { root: repository.root })

			assert.deepEqual(result, { version: '1.16', bumped: ['SKILL.md', 'references/forms.md', 'references/tooling.md'], current: [], undeclared: [] })
			const out = emptyFolder()
			await exportSkill(db, { outDir: out })
			for (const [relative, original] of Object.entries(skillFiles)) assert.equal(read(out, relative), original.replace('1.15', '1.16'), relative)
			assert.deepEqual(await bumpSkillVersion(db, { root: repository.root }), { version: '1.16', bumped: [], current: ['SKILL.md', 'references/forms.md', 'references/tooling.md'], undeclared: [] })
		})

		test('--dry-run lists the files and publishes nothing; a file with no declared version is reported and kept', async () => {
			repository.write('references/new.md', '# A new file\n\nNo version here.\n')
			await seedSkillDocuments(db, { folder: repository.folder })
			raiseCore('1.16.0')

			const result = await bumpSkillVersion(db, { root: repository.root, dryRun: true })

			assert.deepEqual([result.bumped.length, result.undeclared], [3, ['references/new.md']])
			assert.equal((await skillDocuments(db)).get(skillSourceFile('references/forms.md')), skillFiles['references/forms.md'], 'nothing was published')
		})

		test('a core that is not raised yet is refused by the publication and leaves the text as it was', async () => {
			await seedSkillDocuments(db, { folder: repository.folder })

			await assert.rejects(bumpSkillVersion(db, { root: repository.root, version: '1.16.0' }), /cannot be published.*declares @meekojs\/meeko 1\.16 but the package is 1\.15/s)
			assert.equal((await skillDocuments(db)).get(skillSourceFile('SKILL.md')), skillFiles['SKILL.md'])
		})
	})

	test('--check lists the files that differ and writes nothing', async () => {
		await seedSkillDocuments(db, { folder: repository.folder })
		const out = emptyFolder()
		await exportSkill(db, { outDir: out })
		const tooling = (await getSource(db, { site: 'site', locale: 'en', path: '/skill/references/tooling' }))!
		await publishRevision(db, (await createRevision(db, { sourceId: tooling.id, markdown: '# Tooling (core 1.15.x)\n\nNew.\n', author: 'ana' })).id, { skillRoot: repository.root })
		rmSync(join(out, 'references/forms.md'))

		const checked = await exportSkill(db, { outDir: out, check: true })

		assert.deepEqual([checked.written, checked.differing, checked.unchanged], [[], ['references/forms.md', 'references/tooling.md'], ['SKILL.md']])
		assert.equal(existsSync(join(out, 'references/forms.md')), false, 'a missing file stays missing')
		assert.match(read(out, 'references/tooling.md'), /\| `MEEK001` \|/, 'a different file is not rewritten')
		await exportSkill(db, { outDir: out })
		assert.deepEqual((await exportSkill(db, { outDir: out, check: true })).differing, [])
	})

	describe('the files an export refuses', () => {
		/** Inserts a skill document straight into the table, as a hand-edited database could hold it. */
		const insertRaw = (file: string, path: string): Promise<unknown> => db.query("INSERT INTO docs_sources (site, locale, path, kind, title, source_file, base_markdown, base_hash, origin) VALUES ('site', 'en', $1, 'skill', 'Raw', $2, '# Raw\n', $3, 'database')", [path, file, 'a'.repeat(64)])

		for (const { name, file, error } of [
			{ name: 'the generated catalog', file: `${skillFolder}/references/ui-components.md`, error: /not a hand-written file of the skill/ },
			{ name: 'a file outside the skill folder', file: 'docs/guia.md', error: /not a hand-written file of the skill/ },
			{ name: 'a file in another skill folder', file: 'plugins/other/skills/other/SKILL.md', error: /not a hand-written file of the skill/ },
			{ name: 'a nested reference', file: `${skillFolder}/references/deep/file.md`, error: /not a hand-written file of the skill/ },
			{ name: 'a file with an unusual name', file: `${skillFolder}/references/.hidden.md`, error: /not a hand-written file of the skill/ },
		]) {
			test(`${name} is not exported, and nothing else is written either`, async () => {
				await seedSkillDocuments(db, { folder: repository.folder })
				await insertRaw(file, `/skill/raw-${name.length}`)
				const out = emptyFolder()

				await assert.rejects(exportSkill(db, { outDir: out }), error)
				assert.equal(existsSync(join(out, 'SKILL.md')), false, 'it validates every path before it writes one')
			})
		}

		test('a symbolic link in the way is not followed', async () => {
			await seedSkillDocuments(db, { folder: repository.folder })
			const out = emptyFolder()
			const elsewhere = emptyFolder()
			symlinkSync(elsewhere, join(out, 'references'))

			await assert.rejects(exportSkill(db, { outDir: out }), /symbolic link/)
			assert.equal(existsSync(join(elsewhere, 'forms.md')), false)
		})
	})

	describe('what must not see a skill document', () => {
		beforeEach(async () => {
			await insertDocuments(db, ...fixtureSources())
			await seedSkillDocuments(db, { folder: repository.folder })
		})

		afterEach(async () => {
			await db.query("DELETE FROM docs_revisions WHERE source_id IN (SELECT id FROM docs_sources WHERE kind <> 'skill')")
			await db.query("DELETE FROM docs_sources WHERE kind <> 'skill'")
		})

		test('the render of the site reads no skill file, and the listing asks for them by kind', async () => {
			const { documents } = await renderDocuments(db)
			assert.deepEqual(
				[...documents.keys()].filter((file) => file.startsWith('plugins/')),
				[],
			)
			assert.ok(documents.size > 0)
			assert.deepEqual(
				(await listSources(db)).filter((source) => source.kind === 'skill'),
				[],
			)
			assert.equal((await listSources(db, { kind: 'skill' })).length, 3)
		})

		test('translations and the pages a moderation rule can name do not include them', async () => {
			const translations = await listTranslations(db)
			assert.deepEqual(
				translations.filter((entry) => entry.original.kind === 'skill' || entry.translation?.kind === 'skill'),
				[],
			)
			assert.equal(countTranslations(translations).total, translations.length)
			assert.deepEqual(
				(await listKnownPages(db, 'site')).filter((page) => page.path.startsWith('/skill/')),
				[],
			)
		})

		test('an import never updates, removes or restores them, and refuses to bring one', async () => {
			const changelog = { site: 'site' as const, path: '/docs/changelog', kind: 'guide' as const, title: 'Cambios', file: 'packages/meeko/CHANGELOG.md', markdown: '# Cambios\n' }
			const before = await listSources(db, { kind: 'skill' })

			const result = await importSources(db, [changelog], ['site'])

			assert.deepEqual([result.removed, result.restored, result.updated], [0, 0, 0])
			assert.deepEqual(await listSources(db, { kind: 'skill' }), before)
			await assert.rejects(importSources(db, [{ ...guide('docs/doctor.md', '# Doctor\n'), kind: 'skill', path: '/skill/SKILL', file: skillSourceFile('SKILL.md') }], ['site']), /a skill file is not imported from Git/)
		})
	})

	test('the preview of a skill file is plain Markdown without its frontmatter, with no site checks', async () => {
		const preview = await renderSourcePreview({ file: skillSourceFile('SKILL.md'), kind: 'skill', markdown: skillFiles['SKILL.md']!, documents: new Map() })

		assert.deepEqual([preview.title, preview.complete, preview.issues], ['Meeko', true, []])
		assert.match(preview.html, /<h1[^>]*>Meeko<\/h1>/)
		assert.doesNotMatch(preview.html, /description: Write Meeko code/)
		await assert.rejects(renderSourcePreview({ file: skillSourceFile('references/ui-components.md'), kind: 'skill', markdown: generatedCatalog, documents: new Map() }), /not a hand-written file/)
	})
})
