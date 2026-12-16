import assert from 'node:assert/strict'
import test from 'node:test'

import { checkboxTheme } from '../dist/app/components/Checkbox/theme.js'
import { dateRangeTheme } from '../dist/app/components/DateRange/theme.js'
import { sliderTheme } from '../dist/app/components/Slider/theme.js'
import { switchTheme } from '../dist/app/components/Switch/theme.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const input = (html) => /<input[^>]*>/.exec(html)[0]
/** The classes of the wrapper of the text: the first `<span>` after the input. */
const contentOf = (html) => /<span[^>]*class="([^"]*)"/.exec(html)?.[1].split(' ') ?? []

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

// `hideLabel` takes the label off the DOM and gives it to the control as its `aria-label`, in a checkbox and in a switch.
for (const component of ['Checkbox', 'Switch'])
	for (const [props, hidden, takesRoom] of [
		['', false, true],
		['hideLabel', true, false],
		['hideLabel description="Ayuda"', true, true],
	])
		test(`SSR: UI${component} ${props || 'by default'} ${hidden ? 'names the input with aria-label and writes no text' : 'shows the label'}`, async (context) => {
			const html = await renderComponent(context, component, `<Component label="Aceptar" ${props} />`)
			assert.equal(/<span[^>]*>Aceptar<\/span>/.test(html), !hidden, 'the text of the label is in the DOM only when it is shown')
			assert.equal(/\saria-label="Aceptar"/.test(input(html)), hidden, 'the hidden label is the name of the input')
			// With nothing else to show, the wrapper of the text takes no box, so the gap of the row leaves no empty space.
			const content = contentOf(html)
			assert.equal(content.includes('contents'), !takesRoom)
			assert.equal(content.includes('grid'), takesRoom)
		})

// The names that the app gives win over what the component derives from `label`, which stays the name otherwise.
for (const component of ['Checkbox', 'Switch'])
	for (const [props, expected] of [
		['aria-label="Usar DATABASE_URL en el build"', { label: 'Usar DATABASE_URL en el build', labelledby: null }],
		['hideLabel aria-label="Usar DATABASE_URL en el build"', { label: 'Usar DATABASE_URL en el build', labelledby: null }],
		['error="Falta" aria-label="Usar DATABASE_URL en el build"', { label: 'Usar DATABASE_URL en el build', labelledby: null }],
		['aria-labelledby="titulo"', { label: null, labelledby: 'titulo' }],
		['error="Falta" aria-labelledby="titulo"', { label: null, labelledby: 'titulo' }],
		['error="Falta"', { label: null, labelledby: /-label$/ }],
	])
		test(`SSR: UI${component} ${props} names the input with the name of the app, or with its label`, async (context) => {
			const html = await renderComponent(context, component, `<Component label="Build" ${props} />`)
			const attribute = (name) => new RegExp(`\\s${name}="([^"]*)"`).exec(input(html))?.[1] ?? null
			for (const [key, name] of [
				['label', 'aria-label'],
				['labelledby', 'aria-labelledby'],
			]) {
				if (expected[key] instanceof RegExp) assert.match(attribute(name), expected[key], name)
				else assert.equal(attribute(name), expected[key], name)
			}
		})

// `size` goes from `xs` to `xl` as in the fields: the row has the height of a control of that size, and `md` is the control of always.
const SIZES = ['xs', 'sm', 'md', 'lg', 'xl']
for (const [name, recipe, slot] of [
	['UICheckbox', checkboxTheme, 'base'],
	['UISwitch', switchTheme, 'base'],
	['UISlider', sliderTheme, 'base'],
])
	test(`${name} takes the height and the text of a control of each size, and md is the default`, () => {
		for (const size of SIZES.filter((size) => size !== 'md')) {
			const row = recipe({ size })[slot]().split(' ')
			assert.ok(row.includes(`min-h-(--ui-control-height-${size})`) && row.includes(`text-control-${size}`), size)
		}
		assert.equal(recipe({ size: 'md' })[slot](), recipe()[slot]())
	})

test('the box of a checkbox, the track of a switch and the thumb of a slider scale with the size', () => {
	assert.ok(checkboxTheme({ size: 'lg' }).input().includes('size-5') && checkboxTheme({ size: 'xs' }).input().includes('checked:before:size-2'))
	assert.ok(switchTheme({ size: 'sm' }).input().includes('[--ui-switch-width:calc(var(--ui-space-1)*8)]') && switchTheme({ size: 'xl' }).input().includes('[--ui-switch-thumb:calc(var(--ui-space-1)*5.5)]'))
	assert.ok(sliderTheme({ size: 'xl' }).input().includes('[--ui-slider-thumb:calc(var(--ui-space-1)*6)]') && sliderTheme({ size: 'xs' }).input().includes('[--ui-slider-track:calc(var(--ui-space-1)*0.5)]'))
})

test('the legend and the labels of a UIDateRange scale with its size', () => {
	assert.ok(dateRangeTheme({ size: 'sm' }).fieldLabel().includes('text-xs/[inherit]') && dateRangeTheme({ size: 'xl' }).legend().includes('text-base/[inherit]'))
})

test('ui.defaults takes the size of the controls and rejects another', () => {
	validateDefaults({ checkbox: { size: 'sm' }, switch: { size: 'lg' }, slider: { size: 'xs' }, dateRange: { size: 'xl' } })
	assert.throws(() => validateDefaults({ checkbox: { size: 'huge' } }), /invalid defaults\.checkbox\.size/)
})
