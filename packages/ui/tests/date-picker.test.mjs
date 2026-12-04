import assert from 'node:assert/strict'
import test from 'node:test'

import { renderComponent } from './helpers/render-ssr.mjs'

const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]
const tags = (html, pattern) => [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).filter((value) => pattern.test(value))

test('SSR: <UIDatePicker> is a native date field with a button that waits invisible and a popover with a calendar', async (context) => {
	const html = await renderComponent(context, 'DatePicker', '<Component name="birthday" model="date" min="2026-01-01" max="2026-12-31" required today="2026-12-04" />', { also: ['Popover'], script: 'const date = signal("2026-12-10")' })
	const input = tags(html, /<input/)[0]
	assert.equal(attribute(input, 'type'), 'date')
	assert.equal(attribute(input, 'name'), 'birthday')
	assert.equal(attribute(input, 'value'), '2026-12-10')
	assert.equal(attribute(input, 'min'), '2026-01-01')
	assert.equal(attribute(input, 'max'), '2026-12-31')
	assert.match(input, /\srequired(?:=""|[\s>/])/)
	// The field is painted as <UIInput>, with room at the end for the button but only without a coarse pointer.
	assert.match(attribute(input, 'class'), /rounded-md/)
	assert.match(attribute(input, 'class'), /not-pointer-coarse:pe-\(--ui-control-height-md\)/)
	assert.doesNotMatch(attribute(input, 'class'), /calendar-picker-indicator/, 'the native picker stays until the script arrives')

	const button = tags(html, /data-date-picker-trigger/)[0]
	assert.equal(attribute(button, 'aria-label'), 'Elegir fecha')
	assert.equal(attribute(button, 'aria-haspopup'), 'dialog')
	assert.equal(attribute(button, 'aria-expanded'), 'false')
	assert.match(attribute(button, 'class'), /\binvisible\b/)
	assert.match(attribute(button, 'class'), /pointer-coarse:hidden/)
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
	const input = tags(html, /<input/)[0]
	assert.equal(attribute(input, 'id'), 'trip')
	assert.equal(attribute(input, 'aria-describedby'), 'help')
	assert.equal(attribute(input, 'aria-invalid'), 'true')
	assert.match(attribute(input, 'class'), /min-h-\(--ui-control-height-lg\)/)
	assert.match(attribute(input, 'class'), /not-pointer-coarse:pe-\(--ui-control-height-lg\)/)
	assert.equal(attribute(tags(html, /data-date-picker-trigger/)[0], 'aria-label'), 'Abrir')
	assert.equal(attribute(tags(html, /role="dialog"/)[0], 'aria-label'), 'Fechas')
	assert.equal(tags(html, /<table/).length, 2)

	const field = await renderComponent(context, 'DatePicker', '<Component bind:field="field" />', {
		also: ['Popover'],
		script: 'const field = { id: "f-date", name: "when", value: signal("2026-03-02"), error: signal("Mal"), invalid: signal(true), describedBy: signal("f-date-error") }',
	})
	const bound = tags(field, /<input/)[0]
	assert.equal(attribute(bound, 'id'), 'f-date')
	assert.equal(attribute(bound, 'name'), 'when')
	assert.equal(attribute(bound, 'value'), '2026-03-02')
	assert.equal(attribute(bound, 'aria-invalid'), 'true')
	assert.equal(attribute(bound, 'aria-describedby'), 'f-date-error')
	assert.match(field, />marzo de 2026</)
})
