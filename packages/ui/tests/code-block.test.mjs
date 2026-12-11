import assert from 'node:assert/strict'
import test from 'node:test'

import { element } from './helpers/render-basic.mjs'
import { renderComponent } from './helpers/render-ssr.mjs'

const page = (context, attributes = '') => renderComponent(context, 'CodeBlock', `<Component ${attributes} code="una línea muy larga" />`)

test('UICodeBlock wrap breaks the lines of its code without turning it into a log', async (context) => {
	const plain = element(await page(context), 'pre')
	assert.ok(!plain.classes.includes('whitespace-pre-wrap'))
	const html = await page(context, 'wrap')
	const pre = element(html, 'pre')
	for (const name of ['whitespace-pre-wrap', 'wrap-anywhere']) assert.ok(pre.classes.includes(name), name)
	assert.equal(pre.attributes.role, undefined)
	assert.match(html, /<button/, 'the copy button stays')
})
