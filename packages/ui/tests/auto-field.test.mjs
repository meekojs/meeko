import assert from 'node:assert/strict'
import test from 'node:test'

import { autoFieldControl } from '../dist/app/utils/form-control.js'
import { attribute, renderGroup, tag, tags } from './helpers/group-render.mjs'

test('autoFieldControl follows the type of the value: a number, a boolean, and text for the rest', () => {
	for (const [value, control] of [
		['', 'input'],
		[null, 'input'],
		[undefined, 'input'],
		[3, 'number'],
		[false, 'checkbox'],
		[['a'], 'input'],
	])
		assert.equal(autoFieldControl(value), control, String(value))
})

/** A field of `useForm` as the components read it, with a value and a message. */
const script = `
	import { computed } from "@meekojs/meeko"
	const makeField = (name, initial, message) => ({ id: 'f-' + name, name, value: signal(initial), error: computed(() => message), invalid: computed(() => message !== undefined), describedBy: computed(() => (message === undefined ? undefined : 'f-' + name + '-error')) })
`

/** Renders a <UIAutoField> of a field that starts with `initial`. */
const render = (context, initial, attributes = '', message = 'undefined') => renderGroup(context, ['AutoField'], `<UIAutoField bind:field="makeField('x', ${initial}, ${message})" label="Campo" ${attributes} />`, { script })

for (const [initial, attributes, control, pattern] of [
	["''", '', 'input', /^<input\b(?![^>]*type="(?:checkbox|number)")/],
	["''", 'control="textarea"', 'textarea', /^<textarea\b/],
	['3', '', 'number', /^<input\b[^>]*inputmode="(?:decimal|numeric)"/],
	['false', '', 'checkbox', /^<input\b[^>]*type="checkbox"/],
	['false', 'control="switch"', 'switch', /^<input\b[^>]*role="switch"/],
])
	test(`UIAutoField mounts a ${control} for a field that starts with ${initial}${attributes ? ` and ${attributes}` : ''}`, async (context) => {
		const html = await render(context, initial, attributes)
		const control = tag(html, pattern)
		assert.equal(attribute(control, 'id'), 'f-x', 'the control takes the id of the field, which the label names')
		assert.equal(attribute(control, 'name'), 'x')
		assert.equal(attribute(tag(html, /^<label\b/), 'for'), 'f-x')
	})

test('UIAutoField shows the error of the field and marks the control invalid, and an explicit control wins over the value', async (context) => {
	const html = await render(context, "''", 'type="email" placeholder="a@b.c"', "'Falta el correo'")
	const input = tag(html, /^<input\b/)
	assert.equal(attribute(input, 'type'), 'email')
	assert.equal(attribute(input, 'placeholder'), 'a@b.c')
	assert.equal(attribute(input, 'aria-invalid'), 'true')
	assert.match(html, /role="alert"[^>]*>\s*Falta el correo/)
	assert.equal(tags(html, /^<(?:input|textarea)\b/).length, 1, 'one control, only the chosen one')
	const select = await render(context, "''", 'control="select" bind:options="[\'a\', \'b\']"')
	assert.equal(tags(select, /role="combobox"/).length, 1, 'a select, although the value is text')
})

test('UIAutoField passes autocomplete to the text, textarea and number controls, and writes none without it', async (context) => {
	const input = tag(await render(context, "''", 'type="email" autocomplete="email"'), /^<input\b/)
	assert.equal(attribute(input, 'autocomplete'), 'email')
	const textarea = tag(await render(context, "''", 'control="textarea" autocomplete="street-address"'), /^<textarea\b/)
	assert.equal(attribute(textarea, 'autocomplete'), 'street-address')
	const number = tag(await render(context, '3', 'autocomplete="off"'), /^<input\b[^>]*inputmode=/)
	assert.equal(attribute(number, 'autocomplete'), 'off')
	assert.equal(attribute(tag(await render(context, "''"), /^<input\b/), 'autocomplete'), undefined)
})
