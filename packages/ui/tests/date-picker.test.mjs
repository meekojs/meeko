import assert from 'node:assert/strict'
import test from 'node:test'

import { renderComponent } from './helpers/render-ssr.mjs'

const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]
const tags = (html, pattern) => [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).filter((value) => pattern.test(value))

test('SSR: <UIDatePicker> is a date field of segments with a button that waits invisible and a popover with a calendar', async (context) => {
	const html = await renderComponent(context, 'DatePicker', '<Component name="birthday" model="date" min="2026-01-01" max="2026-12-31" required today="2026-12-04" />', { also: ['Popover'], script: 'const date = signal("2026-12-10")' })
	assert.equal(tags(html, /type="date"/).length, 0, 'no native date field')
	const group = tags(html, /role="group"/)[0]
	// The field is painted as <UIInput>, with room at the end for the button, with every pointer.
	assert.match(attribute(group, 'class'), /rounded-md/)
	assert.match(attribute(group, 'class'), /pe-\(--ui-control-height-md\)/)
	assert.deepEqual(
		tags(html, /role="spinbutton"/).map((segment) => attribute(segment, 'aria-valuenow')),
		['10', '12', '2026'],
	)
	const value = tags(html, /data-meeko-date-field-value/)[0]
	assert.deepEqual([attribute(value, 'name'), attribute(value, 'value'), /\srequired/.test(value)], ['birthday', '2026-12-10', true])

	const button = tags(html, /data-date-picker-trigger/)[0]
	assert.match(html, /role="group"[\s\S]*data-date-picker-trigger[\s\S]*<\/div><input/, 'the button is inside the box of the field')
	assert.equal(attribute(button, 'aria-label'), 'Elegir fecha')
	assert.equal(attribute(button, 'aria-haspopup'), 'dialog')
	assert.equal(attribute(button, 'aria-expanded'), 'false')
	assert.match(attribute(button, 'class'), /\binvisible\b/)
	assert.doesNotMatch(attribute(button, 'class'), /pointer-coarse:hidden/, 'a phone has the button too')
	assert.equal(attribute(button, 'popovertarget'), attribute(button, 'aria-controls'))

	const dialog = tags(html, /role="dialog"/)[0]
	assert.equal(attribute(dialog, 'popover'), 'auto')
	assert.equal(attribute(dialog, 'aria-label'), 'Calendario')
	assert.equal(attribute(dialog, 'id'), attribute(button, 'aria-controls'))
	assert.match(html, />diciembre de 2026</, 'the calendar is on the month of the field')
	assert.equal(tags(html, /<td[^>]*aria-selected="true"/).length, 1)
	assert.equal(attribute(tags(html, /<button[^>]*data-date="2026-12-10"/)[0], 'data-selected'), 'true')
})

test('SSR: <UIDatePicker> takes the label, the options and the field of useForm like <UIInput>', async (context) => {
	const html = await renderComponent(context, 'DatePicker', '<Component id="trip" model="date" size="lg" openLabel="Abrir" calendarLabel="Fechas" bind:describedBy="\'help\'" bind:invalid="true" bind:numberOfMonths="2" today="2026-12-04" />', { also: ['Popover'], script: 'const date = signal("")' })
	const group = tags(html, /role="group"/)[0]
	assert.equal(attribute(group, 'id'), 'trip')
	assert.equal(attribute(group, 'aria-invalid'), 'true')
	assert.match(attribute(group, 'class'), /min-h-\(--ui-control-height-lg\)/)
	assert.match(attribute(group, 'class'), /pe-\(--ui-control-height-lg\)/)
	assert.ok(tags(html, /role="spinbutton"/).every((segment) => attribute(segment, 'aria-describedby') === 'help'))
	assert.equal(attribute(tags(html, /data-date-picker-trigger/)[0], 'aria-label'), 'Abrir')
	assert.equal(attribute(tags(html, /role="dialog"/)[0], 'aria-label'), 'Fechas')
	assert.equal(tags(html, /<table/).length, 2)

	const field = await renderComponent(context, 'DatePicker', '<Component bind:field="field" />', {
		also: ['Popover'],
		script: 'const field = { id: "f-date", name: "when", value: signal("2026-03-02"), error: signal("Mal"), invalid: signal(true), describedBy: signal("f-date-error") }',
	})
	const bound = tags(field, /role="group"/)[0]
	assert.equal(attribute(bound, 'id'), 'f-date')
	assert.equal(attribute(bound, 'aria-invalid'), 'true')
	assert.equal(attribute(tags(field, /data-meeko-date-field-value/)[0], 'name'), 'when')
	assert.equal(attribute(tags(field, /data-meeko-date-field-value/)[0], 'value'), '2026-03-02')
	assert.equal(attribute(tags(field, /role="spinbutton"/)[0], 'aria-describedby'), 'f-date-error')
	assert.match(field, />marzo de 2026</)
})
