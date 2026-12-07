import assert from 'node:assert/strict'
import test from 'node:test'

import { attribute, tag, tags } from './helpers/group-render.mjs'
import { renderComponent } from './helpers/render-ssr.mjs'

const page = (context, attributes = '', content = 'Publicado') => renderComponent(context, 'Badge', `<Component ${attributes}>${content}</Component>`)

test('UIBadge is an inline label with its text, and no dot unless asked', async (context) => {
	const html = await page(context)
	assert.match(html, /^<span[^>]*>\s*Publicado\s*<\/span>$/)
	assert.doesNotMatch(html, /aria-hidden/)
})

test('UIBadge dot adds a decorative indicator before the text', async (context) => {
	const html = await page(context, 'dot')
	const [dot] = tags(html, /aria-hidden="true"/)
	assert.ok(dot, html)
	assert.ok(html.indexOf(dot) < html.indexOf('Publicado'))
})

// Each treatment, color and radius that its types promise paints differently from the default.
for (const [prop, values] of [
	['variant', ['solid', 'surface', 'outline']],
	['color', ['primary', 'secondary', 'success', 'info', 'warning', 'danger', 'auto']],
	['radius', ['none', 'sm', 'md', 'lg']],
]) {
	test(`UIBadge ${prop} changes its look: ${values.join(', ')}`, async (context) => {
		const base = attribute(tag(await page(context), /^<span/), 'class')
		const seen = new Set([base])
		for (const value of values) {
			const own = attribute(tag(await page(context, `${prop}="${value}"`), /^<span/), 'class')
			assert.ok(!seen.has(own), `${prop}="${value}" repeats another look`)
			seen.add(own)
		}
	})
}

test('UIBadge class is added to the root', async (context) => {
	const html = await page(context, 'class="mine"')
	assert.match(attribute(tag(html, /^<span/), 'class'), /(^| )mine( |$)/)
})
