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
// A UIField stretched by a taller grid row keeps its label and its control together at the top (`content-start`).
test('SSR: the base of UIField has a column that can shrink and packs its rows at the start', async (context) => {
	const html = await renderComponent(context, 'Field', '<Component label="Modelo"><snippet name="default"><span>x</span></snippet></Component>')
	const classes = /^<[^>]*\sclass="([^"]*)"/.exec(html.trim())?.[1].split(/\s+/) ?? []
	for (const name of ['grid', 'grid-cols-1', 'content-start']) assert.ok(classes.includes(name), `${name} in ${classes.join(' ')}`)
})

// The control inside a UIField takes what describes it by itself, as it takes the id and the error from `field`.
for (const [name, params, control, expected] of [
	['a control that asks for nothing', '', '<Input id="mail" />', 'mail-error mail-hint'],
	['a describedBy of its own, which wins', '', '<Input id="mail" describedBy="own" />', 'own'],
	['the describedBy that the snippet hands out, without repeating ids', 'id, describedBy', '<Input bind:id="id" bind:describedBy="describedBy" />', 'mail-error mail-hint'],
	['a control nested in the field with another id as none of its own', '', '<Input id="other" />', undefined],
	['a select', '', '<Select id="mail" bind:options="[]" />', 'mail-error mail-hint'],
])
	test(`SSR: UIField describes ${name}`, async (context) => {
		const html = await renderComponent(context, 'Field', `<Component id="mail" label="Correo" hint="Ayuda" error="Falta"><snippet name="default" params="${params}">${control}</snippet></Component>`, { also: ['Input', 'Select'] })
		assert.equal(attribute(/<(?:input|button)[^>]*>/.exec(html)[0], 'aria-describedby'), expected)
	})

// `width` limits the control, not the label or the help: it is a class of the box that holds the control and its messages.
for (const [width, expected] of [
	[undefined, undefined],
	['full', undefined],
	['xs', 'max-w-(--ui-field-width-xs)'],
	['md', 'max-w-(--ui-field-width-md)'],
	['auto', 'max-w-(--ui-field-width-sm)'],
])
	test(`SSR: UIField with width ${width ?? 'unset'} ${expected ? 'limits' : 'does not limit'} its control`, async (context) => {
		const html = await renderComponent(context, 'Field', `<Component id="n" label="Edad" ${width ? `width="${width}"` : ''}><snippet name="default"><input /></snippet></Component>`)
		const content = [...html.matchAll(/class="([^"]*)"/g)].map(([, value]) => value).find((value) => value.includes('min-w-0') && value.includes('content-start')) ?? ''
		assert.equal(expected ? content.includes(expected) : !content.includes('max-w-'), true, `${expected ?? 'no max-w'} in ${content}`)
	})
