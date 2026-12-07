import assert from 'node:assert/strict'
import test from 'node:test'

import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

const page = (context, template, options) => render(context, ['Code'], template, options)

test('UICode is a <code> with the colors of the code of UI, its content against the tag and relative to the text', async (context) => {
	const html = await page(context, '<UICode title="Archivo">meeko.config.ts</UICode>')
	assert.match(html, /^<code[^>]*>meeko\.config\.ts<\/code>$/)
	const code = element(html, 'code')
	assert.equal(code.attributes.title, 'Archivo')
	for (const name of ['meeko-ui-component', 'font-mono', 'bg-code-soft', 'text-code-text', 'border-transparent', 'p-(--ui-prose-code-padding)', 'text-(length:--ui-prose-code-size)']) assert.ok(code.classes.includes(name), name)
})

test('UICode outline draws the border, plain only the family, and a color of the catalog paints with its tone', async (context) => {
	const outline = element(await page(context, '<UICode variant="outline">x</UICode>'), 'code')
	for (const name of ['border-code-border', 'text-code-text']) assert.ok(outline.classes.includes(name), name)
	assert.ok(!outline.classes.includes('bg-code-soft'))
	const plain = element(await page(context, '<UICode variant="plain">x</UICode>'), 'code')
	for (const name of ['font-mono', 'border-0', 'p-0']) assert.ok(plain.classes.includes(name), name)
	assert.ok(!plain.classes.some((name) => name.startsWith('bg-code') || name.startsWith('text-code')))
	const primary = element(await page(context, '<UICode color="primary" variant="outline" size="sm">x</UICode>'), 'code')
	for (const name of ['tone-primary', 'border-tone-7', 'text-tone-11', 'text-sm/[inherit]']) assert.ok(primary.classes.includes(name), name)
	const neutral = element(await page(context, '<UICode color="neutral">x</UICode>'), 'code')
	for (const name of ['tone-neutral', 'bg-tone-3', 'text-ui-foreground']) assert.ok(neutral.classes.includes(name), name)
	assert.ok(!neutral.classes.includes('text-tone-11'), 'a neutral fragment has the text of the paragraph')
})

test('UICode takes no pointer state: it is not a control', async (context) => {
	const html = await page(context, '<UICode color="primary">x</UICode><UICode color="danger" variant="outline">y</UICode>')
	assert.doesNotMatch(html, /hover:|active:/)
})

test('ui.defaults.code gives class, variant, color and size, the prop of the instance wins, and it is validated', async (context) => {
	const defaults = { code: { class: 'app-code', color: 'neutral', variant: 'outline', size: 'md' } }
	validateDefaults(defaults)
	const code = element(await page(context, '<UICode>x</UICode>', { defaults }), 'code')
	for (const name of ['app-code', 'tone-neutral', 'border-tone-7', 'text-md/[inherit]']) assert.ok(code.classes.includes(name), name)
	const own = element(await page(context, '<UICode color="code" variant="soft">x</UICode>', { defaults }), 'code')
	assert.ok(own.classes.includes('bg-code-soft'))
	assert.throws(() => validateDefaults({ code: { color: 'brand' } }), /defaults\.code\.color/)
})
