// The preview of one source with a draft's text: the real render, in a context of its own.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readRepositoryFile } from '../src/content/repository'
import { renderSourcePreview } from '../src/preview'
import { fixtureDocuments } from './support/database'

const documents = fixtureDocuments()
const guide = 'docs/doctor.md'
const signal = 'docs/reference/reactivity/signal.md'

test('a guide renders with the draft text and reports its broken anchors', { timeout: 120_000 }, async () => {
	const markdown = `${documents.get(guide)}\nUna línea de la vista previa.\n\n[roto](#no-existe) y [bien](/docs/framework)\n`
	const preview = await renderSourcePreview({ file: guide, kind: 'guide', markdown, documents })
	assert.equal(preview.complete, true)
	assert.match(preview.html, /Una línea de la vista previa/)
	assert.ok(preview.title)
	assert.deepEqual(
		preview.issues.map((issue) => [issue.kind, issue.line]),
		[['link', markdown.split('\n').findIndex((line) => line.includes('#no-existe')) + 1]],
	)
	// Nothing outside the preview sees the draft, or any document.
	assert.throws(() => readRepositoryFile(guide), /is not in the documentation database/)
})

test('a preview reads the pages around the draft from the documents it is given, and fails for one they lack', { timeout: 120_000 }, async () => {
	const markdown = `${documents.get(guide)}\n[ancla](/docs/framework#solo-en-la-base)\n`
	const issues = async (given: typeof documents) => (await renderSourcePreview({ file: guide, kind: 'guide', markdown, documents: given })).issues.map((issue) => issue.kind)
	assert.deepEqual(await issues(documents), ['link'], 'the documents have no such section')
	assert.deepEqual(await issues(fixtureDocuments({ 'docs/framework.md': `${documents.get('docs/framework.md')}\n## Solo en la base\n` })), [], 'the database has it')
	await assert.rejects(renderSourcePreview({ file: guide, kind: 'guide', markdown, documents: new Map() }), /is not in the documentation database/, 'a document the database lacks is never read from disk')
})

test('a reference page renders with its generated sections, and an incomplete frontmatter is reported', { timeout: 120_000 }, async () => {
	const text = documents.get(signal)!
	const valid = await renderSourcePreview({ file: signal, kind: 'reference', markdown: text.replace('## Uso', '## Uso\n\nTexto del borrador.'), documents })
	assert.equal(valid.complete, true)
	assert.deepEqual(valid.issues, [])
	assert.match(valid.html, /Texto del borrador/)
	assert.match(valid.html, /id="tipo"/, 'the generated «Tipo» section is there')

	const incomplete = await renderSourcePreview({ file: signal, kind: 'reference', markdown: text.replace(/^since:.*\n/m, ''), documents })
	assert.equal(incomplete.complete, false)
	assert.deepEqual(
		incomplete.issues.map((issue) => issue.kind),
		['frontmatter'],
	)
	assert.match(incomplete.issues[0]!.message, /needs since/)
	assert.match(incomplete.html, /<h2/, 'the prose still renders')

	// A symbol the package does not export passes the frontmatter check but not the render.
	const unknown = await renderSourcePreview({ file: signal, kind: 'reference', markdown: text.replace('  - "@meekojs/meeko#signal"', '  - "@meekojs/meeko#noExiste"'), documents })
	assert.equal(unknown.complete, false)
	assert.deepEqual(
		unknown.issues.map((issue) => issue.kind),
		['render'],
	)
	assert.match(unknown.issues[0]!.message, /noExiste/)
})

test('a preview refuses files that are not sources of its kind and paths that leave the repository', async () => {
	await assert.rejects(renderSourcePreview({ file: 'docs/releasing.md', kind: 'guide', markdown: '# x', documents }), /not a guide/)
	await assert.rejects(renderSourcePreview({ file: guide, kind: 'reference', markdown: '# x', documents }), /not a written page/)
	await assert.rejects(renderSourcePreview({ file: '../secret.md', kind: 'guide', markdown: '# x', documents }), /cannot leave the repository/)
})
