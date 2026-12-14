import assert from 'node:assert/strict'
import test from 'node:test'

import { inputGroupTheme } from '../dist/app/theme/index.js'
import { validateDefaults } from '../dist/defaults.js'
import { attribute, classes, renderGroup, tag, tags } from './helpers/group-render.mjs'

test('UIInputGroup renders the complements around the control, in order, and only the ones that were given', async (context) => {
	const html = await renderGroup(context, ['InputGroup'], '<UIInputGroup><snippet name="start"><span>https://</span></snippet><input name="site" /><snippet name="end"><span>.com</span></snippet></UIInputGroup>')
	assert.match(html, /<span>https:\/\/<\/span>.*<input name="site">.*<span>\.com<\/span>/)
	assert.equal(tags(html, /^<div/).length, 4)
	const without = await renderGroup(context, ['InputGroup'], '<UIInputGroup><input /></UIInputGroup>')
	assert.equal(tags(without, /^<div/).length, 2)
})

test('UIInputGroup renders the top and bottom rows across the whole width', async (context) => {
	const html = await renderGroup(context, ['InputGroup'], '<UIInputGroup><snippet name="top"><span>T</span></snippet><textarea></textarea><snippet name="bottom"><span>B</span></snippet></UIInputGroup>')
	const rows = tags(html, /^<div/)
	assert.equal(rows.length, 4)
	assert.ok(classes(rows[1]).includes('col-span-full'))
	assert.ok(classes(rows.at(-1)).includes('col-span-full'))
	assert.match(html, /<span>T<\/span>.*<textarea>.*<span>B<\/span>/)
})

test('the group is the field: it paints the border and the ring when the control is focused or invalid, and the control keeps none', () => {
	const slots = inputGroupTheme({})
	const base = slots.base()
	const control = slots.control()
	assert.ok(base.includes('border-ui-border-strong'))
	// The focus, or the open list of a select, which keeps it.
	const focus = ':is(:focus-visible,[role=combobox][aria-expanded=true])'
	assert.ok(base.includes(`${focus}]:ring-`))
	assert.ok(base.includes('aria-invalid=true'))
	assert.ok(base.includes(':disabled'))
	// The inner control loses its own border, background and focus ring: the group paints them.
	for (const entry of [':border-0', ':bg-transparent!', `${focus}]:outline-none`, `${focus}]:ring-0`]) assert.ok(control.includes(entry), entry)
})

test('size is the one of the complements and radius is the one of the box', () => {
	assert.notEqual(inputGroupTheme({ size: 'sm' }).start(), inputGroupTheme({ size: 'lg' }).start())
	assert.ok(inputGroupTheme({ radius: 'full' }).base().includes('rounded-full'))
	assert.ok(inputGroupTheme({}).base().includes('rounded-md'))
})

test('ui.defaults.inputGroup is validated and applied to the root, and the group has no role', async (context) => {
	assert.doesNotThrow(() => validateDefaults({ inputGroup: { class: 'mine' } }))
	assert.throws(() => validateDefaults({ inputGroup: { size: 'sm' } }))
	const html = await renderGroup(context, ['InputGroup'], '<UIInputGroup><input /></UIInputGroup>', { defaults: { inputGroup: { class: 'mine' } } })
	const root = tag(html, /^<div/)
	assert.ok(classes(root).includes('mine'))
	assert.equal(attribute(root, 'role'), undefined)
})
