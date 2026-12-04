import assert from 'node:assert/strict'
import test from 'node:test'

import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

const page = (context, template, options) => render(context, ['Separator'], template, options)

test('UISeparator is a decorative horizontal line by default: role none, no aria and a 1px line of the border', async (context) => {
	const html = await page(context, '<UISeparator />')
	const line = element(html, 'div')
	assert.equal(line.attributes.role, 'none')
	assert.equal(line.attributes['aria-orientation'], undefined)
	assert.equal(line.attributes['aria-label'], undefined)
	for (const name of ['block', 'w-full', 'h-(--ui-border-width)', 'bg-ui-border']) assert.ok(line.classes.includes(name), name)
	assert.doesNotMatch(html, /<span/)
})

test('UISeparator vertical stretches in a flex row with a width of the border', async (context) => {
	const line = element(await page(context, '<UISeparator orientation="vertical" />'), 'div')
	for (const name of ['inline-block', 'self-stretch', 'w-(--ui-border-width)', 'bg-ui-border']) assert.ok(line.classes.includes(name), name)
	assert.ok(!line.classes.includes('h-(--ui-border-width)'))
})

test('UISeparator with decorative false is a role separator with its orientation, and the label is its name', async (context) => {
	const horizontal = element(await page(context, '<UISeparator bind:decorative="false" />'), 'div')
	assert.equal(horizontal.attributes.role, 'separator')
	assert.equal(horizontal.attributes['aria-orientation'], 'horizontal')
	const vertical = element(await page(context, '<UISeparator orientation="vertical" bind:decorative="false" label="Sección" />'), 'div')
	assert.equal(vertical.attributes.role, 'separator')
	assert.equal(vertical.attributes['aria-orientation'], 'vertical')
	assert.equal(vertical.attributes['aria-label'], 'Sección')
})

test('UISeparator with a label paints the text between two pseudo-element lines, from the label or the snippet', async (context) => {
	const byProp = await page(context, '<UISeparator label="o continúa con" bind:ui="{ label: \'my-label\' }" class="mine" />')
	const box = element(byProp, 'div')
	assert.equal(box.attributes.role, 'none')
	for (const name of ['flex', 'items-center', 'before:flex-1', 'after:flex-1', 'before:bg-ui-border', 'mine']) assert.ok(box.classes.includes(name), name)
	assert.ok(!box.classes.includes('bg-ui-border'), 'the box is not the line')
	assert.match(byProp, /<span[^>]*my-label[^>]*>o continúa con<\/span>/)
	assert.ok(element(byProp, 'span').classes.includes('text-ui-muted'))
	const bySnippet = await page(context, '<UISeparator><snippet name="default"><b>o</b></snippet></UISeparator>')
	assert.match(bySnippet, /<span[^>]*><b>o<\/b><\/span>/)
})

test('ui.defaults.separator gives class and ui, and is validated', async (context) => {
	const defaults = { separator: { class: 'app-separator', ui: { label: 'app-label' } } }
	validateDefaults(defaults)
	const html = await page(context, '<UISeparator label="x" />', { defaults })
	assert.ok(element(html, 'div').classes.includes('app-separator'))
	assert.ok(element(html, 'span').classes.includes('app-label'))
	assert.throws(() => validateDefaults({ separator: { orientation: 'vertical' } }), /unknown option defaults\.separator\.orientation/)
})
