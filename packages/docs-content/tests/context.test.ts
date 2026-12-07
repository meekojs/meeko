// Each render reads the repository in its own source context: neither its overlay nor its caches
// reach another render or a reader outside it, and a later render sees the working tree again.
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
import { createSourceContext, currentOverlay, pageLocale, readGitFile, readRepositoryFile, refreshSources, repositoryRoot, withSourceContext, withSourceOverlay } from '../src/content/repository'
import { buildSnapshotPages } from '../src/snapshot'
import { contentHash, createOverlay, emptyOverlay } from '../src/sources/overlay'

const reference = 'docs/reference/reactivity/signal.md'
const guide = 'docs/doctor.md'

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

function signalTitle(): string | undefined {
	return writtenPages().find((page) => page.file === reference)?.title
}

function pageAt<T>(pages: readonly SnapshotPage[], path: string): T {
	const page = pages.find((candidate) => candidate.path === path)
	assert.ok(page, path)
	return page.payload as T
}

test('two renders without revisions read the working tree again', async () => {
	const before = await buildSnapshotPages()
	assert.equal(pageAt<{ written: { title: string } }>(before, '/docs/reference/signal').written.title, 'signal')
	const restore = changeOnDisk(reference, retitle('Título cambiado en disco'))
	const restoreGuide = changeOnDisk(guide, (text) => text.replace(/^# .*$/m, '# Doctor en disco'))
	try {
		const after = await buildSnapshotPages()
		assert.equal(pageAt<{ written: { title: string } }>(after, '/docs/reference/signal').written.title, 'Título cambiado en disco', 'the written pages are read again')
		assert.equal(pageAt<{ doc: { title: string } }>(after, '/docs/doctor').doc.title, 'Doctor en disco')
		assert.match(pageAt<{ text: string }>(after, '/llms.txt').text, /Doctor en disco/)
	} finally {
		restoreGuide()
		restore()
	}
	// The second render refreshed the caches of callers outside a render: they read Git again.
	assert.equal(signalTitle(), 'signal')
})

test('a context reads each file once, so a render sees one version of the working tree', async () => {
	await withSourceOverlay(emptyOverlay, async () => {
		const first = signalTitle()
		const restore = changeOnDisk(reference, retitle('Cambio a mitad del render'))
		try {
			assert.equal(readRepositoryFile(reference), readRepositoryFile(reference))
			assert.equal(signalTitle(), first, 'the pages of this render stay as it read them')
			assert.match(readGitFile(reference), /Cambio a mitad del render/, 'Git itself did change')
		} finally {
			restore()
		}
	})
})

test('concurrent contexts and readers outside them do not see each other', async () => {
	const original = await renderSource(guide)
	const gitHeadings = [...(await documentHeadings(guide)).keys()]
	let release!: () => void
	const gate = new Promise<void>((resolve) => {
		release = resolve
	})
	const reader = (name: string) =>
		withSourceOverlay(
			createOverlay([
				{ file: guide, markdown: `# Doctor ${name}\n\n## Sección ${name}\n` },
				{ file: reference, markdown: retitle(`signal ${name}`)(readGitFile(reference)) },
			]),
			async () => {
				const early = { text: readRepositoryFile(guide), title: signalTitle() }
				await gate
				return {
					early,
					text: readRepositoryFile(guide),
					title: signalTitle(),
					doc: (await renderSource(guide)).title,
					headings: [...(await documentHeadings(guide)).keys()],
					overlay: [...currentOverlay().keys()].sort(),
				}
			},
		)
	const one = reader('uno')
	const two = reader('dos')
	// Both renders are suspended inside their context: a reader outside sees Git only.
	await new Promise((resolve) => setImmediate(resolve))
	assert.equal(currentOverlay().size, 0)
	assert.equal(readRepositoryFile(guide), readGitFile(guide))
	assert.equal((await renderSource(guide)).title, original.title)
	assert.deepEqual([...(await documentHeadings(guide)).keys()], gitHeadings)
	assert.equal(signalTitle(), 'signal')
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
		assert.deepEqual(result.overlay, [guide, reference])
	}
})

test('withSourceContext shares one context across calls, apart from callers outside it', async () => {
	const context = createSourceContext()
	const [first, second] = await withSourceContext(context, async () => [writtenPages(), await Promise.resolve().then(writtenPages)])
	assert.equal(first, second, 'the pages are derived once per context')
	assert.notEqual(writtenPages(), first, 'callers outside it have their own caches')
	assert.notEqual(await withSourceOverlay(emptyOverlay, async () => writtenPages()), first, 'and every new context its own')
})

test('outside a render, values derive from Git until refreshSources', () => {
	refreshSources()
	const first = writtenPages()
	assert.equal(writtenPages(), first, 'callers outside a render share them')
	const restore = changeOnDisk(reference, retitle('Título nuevo'))
	try {
		assert.equal(signalTitle(), 'signal', 'until they are refreshed')
		refreshSources()
		assert.equal(signalTitle(), 'Título nuevo')
	} finally {
		restore()
		refreshSources()
	}
	assert.equal(signalTitle(), 'signal')
})

test('the frontmatter validator is the one the render uses', () => {
	const text = readGitFile(reference)
	assert.equal(parseWrittenPage(text, reference).title, 'signal')
	assert.throws(() => parseWrittenPage('---\ntitle: signal\n---\nCuerpo\n', reference), /needs since/)
	assert.throws(() => parseWrittenPage(text.replace(/^---\n/, '---\nauthor: ana\n'), reference), /unknown frontmatter keys: author/)
	assert.throws(() => parseWrittenPage('sin frontmatter', reference), /must start with a frontmatter/)
})

const complete = (documents: readonly { file: string; markdown: string }[], locale: 'en' | 'es' = 'es') => createSourceContext(createOverlay(documents), locale, { complete: true })

test('a complete context reads the documents of docs/ from its overlay only, and everything else from the working tree', () => {
	const context = complete([{ file: guide, markdown: '# Doctor de la base\n' }])
	assert.equal(context.read(guide), '# Doctor de la base\n')
	assert.equal(context.exists('docs/api.md'), false, 'a document of the working tree is not there')
	assert.throws(() => context.read('docs/api.md'), /docs\/api\.md is not in the documentation database/)
	assert.equal(context.readOriginal('packages/meeko/package.json'), readGitFile('packages/meeko/package.json'))
	assert.equal(context.exists(taxonomyPath), true)
	assert.equal(context.read(taxonomyPath), readGitFile(taxonomyPath))
	assert.equal(context.exists(translationFile(taxonomyPath, 'en')!), true)
})

test('in a complete context a translation exists only in the documents and is judged against their original', () => {
	const translation = 'docs/en/doctor.md'
	const translated = (original: string) => ({ file: translation, markdown: stampTranslation('# Doctor in English\n', contentHash(original)) })
	const cases = [
		['made from the original of the documents', [{ file: guide, markdown: '# Doctor\n' }, translated('# Doctor\n')], 'translated'],
		['the original of the documents changed after it', [{ file: guide, markdown: '# Doctor cambiado\n' }, translated('# Doctor\n')], 'outdated'],
		['not in the documents, although the working tree has it', [{ file: guide, markdown: '# Doctor\n' }], 'missing'],
	] as const
	for (const [name, documents, status] of cases) {
		const context = complete(documents, 'en')
		assert.equal(context.translation(guide)?.status ?? 'missing', status, name)
		assert.equal(
			withSourceContext(context, () => pageLocale(guide).status),
			status,
			name,
		)
		assert.equal(context.read(guide), status === 'missing' ? '# Doctor\n' : '# Doctor in English\n', name)
	}
})

test('in a complete context the written pages of the reference are those of its documents', () => {
	const signal = readGitFile(reference)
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

test('in a complete context the pending entries are those whose page its documents lack', async () => {
	const entries = taxonomy().flatMap((group) => group.entries)
	const pendingIn = (documents: readonly { file: string; markdown: string }[]) => withSourceContext(complete(documents), pendingEntries)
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
	const stillPending = names(await pendingIn([{ file: reference, markdown: readGitFile(reference) }]))
	assert.deepEqual(
		names(none).filter((name) => !stillPending.includes(name)),
		['signal'],
		'a document gives its page to exactly one entry',
	)
})
