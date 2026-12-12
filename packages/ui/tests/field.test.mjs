import assert from 'node:assert/strict'
import test from 'node:test'

import { renderComponent } from './helpers/render-ssr.mjs'

const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]

// The snippet of <UIField> hands out its id, what describes the control and whether the field has an error, so a control
// that is wired by hand gets `aria-invalid` from a manual `error` without reading the error itself.
for (const [name, props, invalid, describedBy] of [
	['an error', 'error="Falta el correo"', 'true', 'mail-error'],
	['an empty error', 'error=""', undefined, undefined],
	['no error', '', undefined, undefined],
])
	test(`SSR: the snippet of UIField gets invalid=${invalid ?? 'false'} with ${name}`, async (context) => {
		const html = await renderComponent(context, 'Field', `<Component id="mail" label="Correo" ${props}><snippet name="default" params="id, describedBy, invalid"><input bind:id="id" bind:aria-describedby="describedBy" bind:aria-invalid="invalid ? 'true' : undefined" /></snippet></Component>`)
		const input = /<input[^>]*>/.exec(html)[0]
		assert.equal(attribute(input, 'aria-invalid'), invalid)
		assert.equal(attribute(input, 'aria-describedby'), describedBy)
	})

// A grid whose only column is implicit (`auto`) grows to the minimum width of a long control and overflows its container.
test('SSR: the base of UIField has a column that can shrink, so a long control does not overflow it', async (context) => {
	const html = await renderComponent(context, 'Field', '<Component label="Modelo"><snippet name="default"><span>x</span></snippet></Component>')
	const classes = /^<[^>]*\sclass="([^"]*)"/.exec(html.trim())?.[1].split(/\s+/) ?? []
	assert.ok(classes.includes('grid') && classes.includes('grid-cols-1'), classes.join(' '))
})
