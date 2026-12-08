import assert from 'node:assert/strict'
import test from 'node:test'

import { checkboxTheme } from '../dist/app/components/Checkbox/theme.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const input = (html) => /<input[^>]*>/.exec(html)[0]
/** The `class` of the `<span>` that holds the text `label`. */
const labelClasses = (html, label) => new RegExp(`<span(?:[^>]*class="([^"]*)")?[^>]*>${label}</span>`).exec(html)?.[1] ?? ''
const contentOf = (html) => /<span[^>]*class="([^"]*)"[^>]*>\s*<span[^>]*>Aceptar/.exec(html)?.[1].split(' ') ?? []

// `indeterminate` is a Checkbox state: the DOM property needs the script, but `aria-checked="mixed"` is rendered with the HTML.
for (const [props, mixed] of [
	['', false],
	['bind:indeterminate="false"', false],
	['bind:indeterminate="true"', true],
	['bind:indeterminate="true" model="signal(true)"', true],
])
	test(`SSR: UICheckbox ${props || 'without indeterminate'} ${mixed ? 'says mixed' : 'has no aria-checked'}`, async (context) => {
		const html = await renderComponent(context, 'Checkbox', `<Component label="Aceptar" ${props} />`)
		if (mixed) assert.match(input(html), /\saria-checked="mixed"/)
		else assert.doesNotMatch(input(html), /aria-checked/)
	})

test('the checkbox draws the dash of an indeterminate state with the accent of its context', () => {
	const classes = checkboxTheme().input()
	for (const name of ['indeterminate:bg-ui-accent', 'indeterminate:border-ui-accent', 'indeterminate:before:bg-ui-accent-foreground']) assert.ok(classes.includes(name), name)
})

// `hideLabel` keeps the label as the name of the control and takes it off the screen, in a checkbox and in a switch.
for (const component of ['Checkbox', 'Switch'])
	for (const [props, hidden, takesRoom] of [
		['', false, true],
		['hideLabel', true, false],
		['hideLabel description="Ayuda"', true, true],
	])
		test(`SSR: UI${component} ${props || 'by default'} ${hidden ? 'hides the label with sr-only' : 'shows the label'}`, async (context) => {
			const html = await renderComponent(context, component, `<Component label="Aceptar" ${props} />`)
			assert.equal(labelClasses(html, 'Aceptar').split(' ').includes('sr-only'), hidden)
			assert.match(html, /<label[^>]*>[\s\S]*Aceptar[\s\S]*<\/label>/, 'the label is still inside the <label> of the input')
			// With nothing else to show, the wrapper of the text takes no box, so the gap of the row leaves no empty space.
			const content = contentOf(html)
			assert.equal(content.includes('contents'), !takesRoom)
			assert.equal(content.includes('grid'), takesRoom)
		})
