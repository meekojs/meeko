import assert from 'node:assert/strict'
import test from 'node:test'

import { acceptsFile, splitFiles } from '../dist/app/utils/file-input.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]
const file = (name, type = '') => ({ name, type })

// `accept` is read as the browser reads it, so that what a drop brings is judged as what a dialog offers.
for (const [accept, candidate, expected] of [
	[undefined, file('any.bin'), true],
	['image/*', file('cat.png', 'image/png'), true],
	['image/*', file('notes.txt', 'text/plain'), false],
	['.PDF, text/csv', file('Report.pdf', 'application/pdf'), true],
	['.pdf, text/csv', file('data.csv', 'text/csv'), true],
	['.pdf', file('pdf', 'application/pdf'), false],
	['image/png', file('a.jpg', 'image/jpeg'), false],
])
	test(`acceptsFile(${accept ?? 'no accept'}) ${expected ? 'takes' : 'leaves out'} ${candidate.name}`, () => {
		assert.equal(acceptsFile(candidate, accept), expected)
	})

test('splitFiles leaves out the files of another type and those past the limit, in order, and a rejected type does not use up the limit', () => {
	const files = [file('a.txt', 'text/plain'), file('b.png', 'image/png'), file('c.png', 'image/png'), file('d.png', 'image/png')]
	const { accepted, rejected } = splitFiles(files, 'image/*', 2)
	assert.deepEqual(
		accepted.map((item) => item.name),
		['b.png', 'c.png'],
	)
	assert.deepEqual(
		rejected.map((item) => [item.file.name, item.reason]),
		[
			['a.txt', 'type'],
			['d.png', 'max'],
		],
	)
})

test('SSR: UIFileInput is a native file field inside its label, with the text, the limits and the state of its props', async (context) => {
	const html = await renderComponent(context, 'FileInput', '<Component name="photos" label="Subir fotos" description="PNG o JPG" accept="image/*" multiple error="Demasiado grande" />', { also: ['Spinner'] })
	const input = /<input[^>]*>/.exec(html)[0]
	assert.equal(attribute(input, 'type'), 'file')
	assert.equal(attribute(input, 'name'), 'photos')
	assert.equal(attribute(input, 'accept'), 'image/*')
	assert.match(input, /\smultiple(?:=""|[\s>/])/)
	assert.equal(attribute(input, 'aria-invalid'), 'true')
	assert.equal(attribute(input, 'aria-describedby'), /<p[^>]*role="alert"[^>]*\sid="([^"]*)"|<p[^>]*\sid="([^"]*)"[^>]*role="alert"/.exec(html)?.slice(1).find(Boolean))
	assert.match(html, /<label[^>]*>[\s\S]*<input[\s\S]*Subir fotos[\s\S]*PNG o JPG[\s\S]*<\/label>/, 'the input and the texts are in the label')
})

for (const [props, text, blocked] of [
	['', 'Elige un archivo o suéltalo aquí', false],
	['multiple', 'Elige archivos o suéltalos aquí', false],
	['loading', 'Subiendo…', true],
])
	test(`SSR: UIFileInput ${props || 'by default'} says «${text}»${blocked ? ' and takes no more files' : ''}`, async (context) => {
		const html = await renderComponent(context, 'FileInput', `<Component ${props} />`, { also: ['Spinner'] })
		assert.match(html, new RegExp(`>${text}<`))
		assert.equal(/<input[^>]*\sdisabled(?:=""|[\s>/])/.test(html), blocked)
	})
