import assert from 'node:assert/strict'
import test from 'node:test'

import { fieldGroupTheme } from '../dist/app/components/FieldGroup/theme.js'
import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

const page = (context, template, options) => render(context, ['FieldGroup'], template, options)
const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]
const tags = (html, pattern) => [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).filter((value) => pattern.test(value))
const classes = (markup) => (attribute(markup, 'class') ?? '').split(' ')
const disabled = (markup) => /\sdisabled(?:=""|[\s>/])/.test(markup)

test('UIFieldGroup with a legend is a fieldset named by it, with the description as its help and the fields in the grid', async (context) => {
	const html = await page(context, '<UIFieldGroup legend="Contacto" description="Ayuda del grupo"><snippet name="default"><input name="a" /></snippet></UIFieldGroup>')
	const root = element(html, 'fieldset')
	assert.ok(root.classes.includes('flex'))
	assert.ok(!/<div[^>]*>\s*<legend/.test(html), 'the legend is a child of the fieldset')
	assert.match(html, /<legend[^>]*>\s*Contacto\s*<\/legend>/)
	const description = tags(html, /^<p/)[0]
	assert.equal(root.attributes['aria-describedby'], attribute(description, 'id'))
	assert.match(html, /<p[^>]*>\s*Ayuda del grupo\s*<\/p>/)
	assert.equal(disabled(root.tag), false)
	const grid = tags(html, /^<div/)[0]
	for (const name of ['grid', 'grid-cols-1', 'items-start', 'gap-4']) assert.ok(classes(grid).includes(name), name)
	assert.match(html, /<input name="a">/)
})

test('UIFieldGroup without a legend is a div that only lays out, with no legend and no description link', async (context) => {
	const html = await page(context, '<UIFieldGroup description="Sin leyenda"><snippet name="default"><input /></snippet></UIFieldGroup>')
	assert.doesNotMatch(html, /<fieldset|<legend/)
	const root = element(html, 'div')
	assert.ok(root.classes.includes('flex'))
	assert.equal(root.attributes['aria-describedby'], undefined)
	assert.match(html, /Sin leyenda/)
})

test('UIFieldGroup takes a legend with its own content from the snippet, and shows the footer row only when given', async (context) => {
	const html = await page(context, '<UIFieldGroup><snippet name="legend">Datos de <em>contacto</em></snippet><snippet name="default"><input /></snippet><snippet name="footer"><button>Enviar</button></snippet></UIFieldGroup>')
	assert.match(html, /<fieldset/)
	assert.match(html, /<legend[^>]*>\s*Datos de <em>contacto<\/em>\s*<\/legend>/)
	const footer = tags(html, /^<div/).at(-1)
	assert.ok(classes(footer).includes('flex-wrap'))
	assert.match(html, /<button>Enviar<\/button>\s*<\/div>/)
	const without = await page(context, '<UIFieldGroup legend="A"><snippet name="default"><input /></snippet></UIFieldGroup>')
	assert.equal(tags(without, /^<div/).length, 1, 'only the grid of fields')
})

test('UIFieldGroup disabled is a fieldset disabled, with or without a legend, and a plain group is not', async (context) => {
	const withLegend = await page(context, '<UIFieldGroup legend="A" disabled><snippet name="default"><input /></snippet></UIFieldGroup>')
	assert.equal(disabled(element(withLegend, 'fieldset').tag), true)
	const withoutLegend = await page(context, '<UIFieldGroup disabled><snippet name="default"><input /></snippet></UIFieldGroup>')
	assert.equal(disabled(element(withoutLegend, 'fieldset').tag), true)
	assert.doesNotMatch(withoutLegend, /<legend/)
	const enabled = await page(context, '<UIFieldGroup legend="A"><snippet name="default"><input /></snippet></UIFieldGroup>')
	assert.equal(disabled(element(enabled, 'fieldset').tag), false)
})

test('UIFieldGroup columns, gap, divided and hideLegend change the classes of their slots', async (context) => {
	const html = await page(context, '<UIFieldGroup legend="A" columns="2" gap="lg" hideLegend><snippet name="default"><input /></snippet></UIFieldGroup>')
	const grid = tags(html, /^<div/)[0]
	assert.ok(classes(grid).includes('sm:grid-cols-2'))
	assert.ok(classes(grid).includes('gap-6'))
	assert.ok(classes(tags(html, /^<legend/)[0]).includes('sr-only'))
	const divided = await page(context, '<UIFieldGroup divided><snippet name="default"><input /></snippet></UIFieldGroup>')
	for (const name of ['-mx-(--card-padding)', 'first:-mt-(--card-padding)!', 'last:-mb-(--card-padding)!']) assert.ok(element(divided, 'div').classes.includes(name), name)
	const rows = classes(tags(divided, /^<div/)[1])
	for (const name of ['divide-y', 'divide-ui-border', '*:p-(--card-padding)', 'gap-0']) assert.ok(rows.includes(name), name)
	assert.ok(!rows.includes('gap-4'), 'divided rows touch')
})

test('the recipe has the slots of the group and its variants, and without them is one column with a gap of md', () => {
	const slots = fieldGroupTheme()
	for (const slot of ['base', 'legend', 'description', 'items', 'footer']) assert.equal(typeof slots[slot], 'function', slot)
	assert.ok(slots.items().includes('gap-4'))
	assert.ok(!slots.items().includes('sm:grid-cols-2'))
	assert.ok(fieldGroupTheme({ hideLegend: true }).legend().includes('sr-only'))
	assert.ok(fieldGroupTheme({ divided: true }).footer().includes('border-t'))
})

test('ui and class add classes to the slots and ui.defaults.fieldGroup is validated and applied', async (context) => {
	const html = await page(context, '<UIFieldGroup legend="A" description="B" class="mine" bind:ui="{ legend: \'my-legend\', description: \'my-description\', items: \'my-items\', footer: \'my-footer\' }"><snippet name="default"><input /></snippet><snippet name="footer"><b>f</b></snippet></UIFieldGroup>')
	assert.ok(element(html, 'fieldset').classes.includes('mine'))
	assert.ok(classes(tags(html, /^<legend/)[0]).includes('my-legend'))
	assert.ok(classes(tags(html, /^<p/)[0]).includes('my-description'))
	assert.ok(classes(tags(html, /^<div/)[0]).includes('my-items'))
	assert.ok(classes(tags(html, /^<div/)[1]).includes('my-footer'))

	const defaults = { fieldGroup: { class: 'app-group', gap: 'sm', ui: { legend: 'app-legend' } } }
	validateDefaults(defaults)
	const applied = await page(context, '<UIFieldGroup legend="A"><snippet name="default"><input /></snippet></UIFieldGroup>', { defaults })
	assert.ok(element(applied, 'fieldset').classes.includes('app-group'))
	assert.ok(classes(tags(applied, /^<legend/)[0]).includes('app-legend'))
	assert.ok(classes(tags(applied, /^<div/)[0]).includes('gap-3'))
	assert.throws(() => validateDefaults({ fieldGroup: { columns: '2' } }), /unknown option defaults\.fieldGroup\.columns/)
})

// `columns` is the number or the text of it, as in <UIDescriptionList>.
for (const [columns, expected] of [
	['columns="2"', 'sm:grid-cols-2'],
	['bind:columns="2"', 'sm:grid-cols-2'],
	['bind:columns="3"', 'lg:grid-cols-3'],
])
	test(`UIFieldGroup with ${columns} lays its fields out in ${expected}`, async (context) => {
		const html = await page(context, `<UIFieldGroup ${columns}><snippet name="default"><input /></snippet></UIFieldGroup>`)
		assert.ok(classes(tags(html, /^<div/)[1]).includes(expected), expected)
	})
