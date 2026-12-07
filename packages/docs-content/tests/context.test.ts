// Each render reads the documents of the database and the code of the repository in its own source
// context: neither its overlay nor its caches reach another render or a reader outside it, a
// document is never read from the working tree, and a later render sees the code again.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { resolve } from 'node:path'
import { test } from 'node:test'

import type { SnapshotPage } from '../src/db/snapshots'

import { stampTranslation, translationFile } from '../src/content/i18n'
import { documentHeadings, renderSource } from '../src/content/markdown'
import { parseWrittenPage, pendingEntries, writtenPages } from '../src/content/reference'
import { taxonomy, taxonomyPath } from '../src/content/reference-taxonomy'
import { createSourceContext, currentOverlay, gitFileExists, pageLocale, readGitFile, readRepositoryFile, refreshSources, repositoryRoot, withSourceContext, withSourceOverlay } from '../src/content/repository'
import { buildSnapshotPages } from '../src/snapshot'
import { contentHash, createOverlay, emptyOverlay } from '../src/sources/overlay'
import { fixtureDocuments } from './support/database'

const reference = 'docs/reference/reactivity/signal.md'
const guide = 'docs/doctor.md'
const documents = fixtureDocuments()

/**
 * Makes the working tree return `change(text)` for `file` until the returned function runs, as an
 * edit on disk would, without writing anything: the readers import `readFileSync` from `node:fs`.
 */
function changeOnDisk(file: string, change: (text: string) => string): () => void {
	const target = resolve(repositoryRoot(), file).toLowerCase()
	const original = fs.readFileSync
	const patched = ((path: fs.PathOrFileDescriptor, options?: unknown) => {
		const text = original(path, options as BufferEncoding)
		return typeof path === 'string' && resolve(path).toLowerCase() === target ? change(String(text)) : text
	}) as typeof fs.readFileSync
	fs.readFileSync = patched
	syncBuiltinESMExports()
	return () => {
		fs.readFileSync = original
		syncBuiltinESMExports()
	}
}

const retitle = (title: string) => (text: string) => text.replace(/^title: .*$/m, `title: ${title}`)

/** The first group of the taxonomy renamed on disk: a change of the code of the repository. */
const renameFirstGroup = (title: string) => (text: string) => text.replace(/"title": "[^"]*"/, `"title": "${title}"`)

const firstGroupTitle = () => taxonomy()[0]!.title

/** The documents with `changes` over the fixture. */
const withDocuments = (changes: Readonly<Record<string, string>>) => createOverlay([...fixtureDocuments(changes)].map(([file, markdown]) => ({ file, markdown })))

function signalTitle(): string | undefined {
	return writtenPages().find((page) => page.file === reference)?.title
}

function pageAt<T>(pages: readonly SnapshotPage[], path: string): T {
	const page = pages.find((candidate) => candidate.path === path)
	assert.ok(page, path)
	return page.payload as T
}

test('two renders read the documents they are given and the code of the working tree as it is then', { timeout: 120_000 }, async () => {
	const before = await buildSnapshotPages({ overlay: documents, locales: ['es'] })
	assert.equal(pageAt<{ written: { title: string } }>(before, '/docs/reference/signal').written.title, 'signal')
	const original = firstGroupTitle()
	const restore = changeOnDisk(taxonomyPath, renameFirstGroup('Grupo cambiado en disco'))
	try {
		const edited = withDocuments({ [reference]: retitle('Título cambiado')(documents.get(reference)!), [guide]: '# Doctor editado\n' })
		const after = await buildSnapshotPages({ overlay: edited, locales: ['es'] })
		assert.equal(pageAt<{ written: { title: string } }>(after, '/docs/reference/signal').written.title, 'Título cambiado', 'the written pages are those of the new documents')
		assert.equal(pageAt<{ doc: { title: string } }>(after, '/docs/doctor').doc.title, 'Doctor editado')
		assert.match(pageAt<{ text: string }>(after, '/llms.txt').text, /Doctor editado/)
		// The render refreshed the caches of callers outside a render: they read the code again.
		assert.equal(firstGroupTitle(), 'Grupo cambiado en disco')
	} finally {
		restore()
	}
	refreshSources()
	assert.equal(firstGroupTitle(), original)
})

test('a context reads each file once, so a render sees one version of the working tree', async () => {
	await withSourceOverlay(emptyOverlay, async () => {
		const first = readRepositoryFile(taxonomyPath)
		const restore = changeOnDisk(taxonomyPath, renameFirstGroup('Cambio a mitad del render'))
		try {
			assert.equal(readRepositoryFile(taxonomyPath), first, 'the render keeps the version it read')
			assert.equal(taxonomy()[0]!.title, JSON.parse(first).groups[0].title)
			assert.match(readGitFile(taxonomyPath), /Cambio a mitad del render/, 'Git itself did change')
		} finally {
			restore()
		}
	})
})

test('concurrent contexts and readers outside them do not see each other', async () => {
	let release!: () => void
	const gate = new Promise<void>((resolve) => {
		release = resolve
	})
	const reader = (name: string) =>
		withSourceOverlay(withDocuments({ [guide]: `# Doctor ${name}\n\n## Sección ${name}\n`, [reference]: retitle(`signal ${name}`)(documents.get(reference)!) }), async () => {
			const early = { text: readRepositoryFile(guide), title: signalTitle() }
			await gate
			return {
				early,
				text: readRepositoryFile(guide),
				title: signalTitle(),
				doc: (await renderSource(guide)).title,
				headings: [...(await documentHeadings(guide)).keys()],
			}
		})
	const one = reader('uno')
	const two = reader('dos')
	// Both renders are suspended inside their context: a reader outside sees no document at all.
	await new Promise((resolve) => setImmediate(resolve))
	assert.equal(currentOverlay().size, 0)
	assert.throws(() => readRepositoryFile(guide), /docs\/doctor\.md is not in the documentation database/)
	assert.deepEqual(writtenPages(), [])
	release()
	const [first, second] = await Promise.all([one, two])
	for (const [result, name] of [
		[first, 'uno'],
		[second, 'dos'],
	] as const) {
		assert.equal(result.early.text, result.text, name)
		assert.match(result.text, new RegExp(`^# Doctor ${name}`))
		assert.equal(result.title, `signal ${name}`)
		assert.equal(result.early.title, result.title)
		assert.equal(result.doc, `Doctor ${name}`)
		assert.deepEqual(result.headings, [`doctor-${name}`, `sección-${name}`])
	}
})

test('withSourceContext shares one context across calls, apart from callers outside it', async () => {
	const context = createSourceContext(documents)
	const [first, second] = await withSourceContext(context, async () => [writtenPages(), await Promise.resolve().then(writtenPages)])
	assert.equal(first, second, 'the pages are derived once per context')
	assert.equal(first.length, 2)
	assert.notEqual(writtenPages(), first, 'callers outside it have their own caches')
	assert.notEqual(await withSourceOverlay(documents, async () => writtenPages()), first, 'and every new context its own')
})

test('outside a render, values derive from the working tree until refreshSources', () => {
	refreshSources()
	const first = taxonomy()
	assert.equal(taxonomy(), first, 'callers outside a render share them')
	const restore = changeOnDisk(taxonomyPath, renameFirstGroup('Título nuevo'))
	try {
		assert.notEqual(firstGroupTitle(), 'Título nuevo', 'until they are refreshed')
		refreshSources()
		assert.equal(firstGroupTitle(), 'Título nuevo')
	} finally {
		restore()
		refreshSources()
	}
	assert.notEqual(firstGroupTitle(), 'Título nuevo')
})

test('a document is never read from the working tree, in a context or outside it', () => {
	assert.throws(() => readGitFile(guide), /docs\/doctor\.md is not in the documentation database/)
	assert.throws(() => readRepositoryFile(guide), /is not in the documentation database/)
	assert.equal(gitFileExists(guide), false)
	assert.throws(() => withSourceContext(createSourceContext(emptyOverlay), () => readRepositoryFile(guide)), /is not in the documentation database/)
	assert.equal(
		withSourceContext(createSourceContext(emptyOverlay), () => readRepositoryFile(taxonomyPath)),
		readGitFile(taxonomyPath),
		'the code still is',
	)
})

test('the frontmatter validator is the one the render uses', () => {
	const text = documents.get(reference)!
	assert.equal(parseWrittenPage(text, reference).title, 'signal')
	assert.throws(() => parseWrittenPage('---\ntitle: signal\n---\nCuerpo\n', reference), /needs since/)
	assert.throws(() => parseWrittenPage(text.replace(/^---\n/, '---\nauthor: ana\n'), reference), /unknown frontmatter keys: author/)
	assert.throws(() => parseWrittenPage('sin frontmatter', reference), /must start with a frontmatter/)
})

const complete = (files: readonly { file: string; markdown: string }[], locale: 'en' | 'es' = 'es') => createSourceContext(createOverlay(files), locale)

test('a context reads the documents of docs/ from its overlay only, and everything else from the working tree', () => {
	const context = complete([{ file: guide, markdown: '# Doctor de la base\n' }])
	assert.equal(context.read(guide), '# Doctor de la base\n')
	assert.equal(context.exists('docs/api.md'), false, 'a document that the overlay lacks is not there')
	assert.throws(() => context.read('docs/api.md'), /docs\/api\.md is not in the documentation database/)
	assert.equal(context.readOriginal('packages/meeko/package.json'), readGitFile('packages/meeko/package.json'))
	assert.equal(context.exists(taxonomyPath), true)
	assert.equal(context.read(taxonomyPath), readGitFile(taxonomyPath))
	assert.equal(context.exists(translationFile(taxonomyPath, 'en')!), true)
})

test('in a context a translation exists only in the documents and is judged against their original', () => {
	const translation = 'docs/en/doctor.md'
	const translated = (original: string) => ({ file: translation, markdown: stampTranslation('# Doctor in English\n', contentHash(original)) })
	const cases = [
		['made from the original of the documents', [{ file: guide, markdown: '# Doctor\n' }, translated('# Doctor\n')], 'translated'],
		['the original of the documents changed after it', [{ file: guide, markdown: '# Doctor cambiado\n' }, translated('# Doctor\n')], 'outdated'],
		['not in the documents', [{ file: guide, markdown: '# Doctor\n' }], 'missing'],
	] as const
	for (const [name, files, status] of cases) {
		const context = complete(files, 'en')
		assert.equal(context.translation(guide)?.status ?? 'missing', status, name)
		assert.equal(
			withSourceContext(context, () => pageLocale(guide).status),
			status,
			name,
		)
		assert.equal(context.read(guide), status === 'missing' ? '# Doctor\n' : '# Doctor in English\n', name)
	}
})

test('in a context the written pages of the reference are those of its documents', () => {
	const signal = documents.get(reference)!
	const copy = 'docs/reference/utils/copia.md'
	const context = complete([
		{ file: reference, markdown: signal },
		{ file: copy, markdown: retitle('copia')(signal) },
		{ file: 'docs/reference/README.md', markdown: '# Referencia\n' },
		{ file: guide, markdown: '# Doctor\n' },
	])
	assert.deepEqual(
		withSourceContext(context, () => writtenPages().map((page) => [page.file, page.title])),
		[
			[reference, 'signal'],
			[copy, 'copia'],
		],
	)
})

test('in a context the pending entries are those whose page its documents lack', async () => {
	const entries = taxonomy().flatMap((group) => group.entries)
	const pendingIn = (files: readonly { file: string; markdown: string }[]) => withSourceContext(complete(files), pendingEntries)
	const none = await pendingIn([])
	assert.equal(none.length, entries.length, 'without documents no entry has a page')
	assert.deepEqual(
		none.map((entry) => entry.symbols[0]),
		entries.map((entry) => entry.symbols[0]),
		'in the order of the taxonomy',
	)
	const signal = none.find((entry) => entry.name === 'signal')
	assert.equal(signal?.file, reference, 'the file where its page must be written is the one the pages are read from')
	const names = (list: readonly { name: string }[]) => list.map((entry) => entry.name)
	const stillPending = names(await pendingIn([{ file: reference, markdown: documents.get(reference)! }]))
	assert.deepEqual(
		names(none).filter((name) => !stillPending.includes(name)),
		['signal'],
		'a document gives its page to exactly one entry',
	)
})
