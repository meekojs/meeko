import assert from 'node:assert/strict'
import test from 'node:test'

import { colorInputTheme } from '../dist/app/components/ColorInput/theme.js'
import { colorSwatches, normalizeHex } from '../dist/app/utils/color-input.js'
import { builtinMessages } from '../dist/app/utils/messages.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]
const tags = (html, pattern) => [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).filter((value) => pattern.test(value))
const classes = (markup) => (attribute(markup, 'class') ?? '').split(' ')
const flag = (markup, name) => new RegExp(`\\s${name}(?:=""|[\\s>/])`).test(markup)
const picker = (html) => tags(html, /type="color"/)[0]
const radios = (html) => tags(html, /type="radio"/)
const hidden = (html) => tags(html, /type="hidden"/)[0]

const swatches = "[{ value: '#EDE6CF', label: 'Crema' }, { value: '#1b3a4b' }]"
const page = (context, template, script = "const color = signal('#ede6cf')") => renderComponent(context, 'ColorInput', template, { script })

test('normalizeHex gives the lower case #rrggbb of a hex color and nothing for any other text', () => {
	for (const [value, expected] of [
		['#EDE6CF', '#ede6cf'],
		['#ede6cf', '#ede6cf'],
		['  #AbC ', '#aabbcc'],
		['', undefined],
		[undefined, undefined],
		['red', undefined],
		['#ede6cf80', undefined],
		['#12345', undefined],
		['#fff; background: url(x)', undefined],
	])
		assert.equal(normalizeHex(value), expected, String(value))
})

test('colorSwatches names each swatch by its label or its hex, and drops the invalid and the repeated ones', () => {
	assert.deepEqual(colorSwatches([{ value: '#EDE6CF', label: 'Crema' }, { value: '#1B3A4B' }, { value: '#ede6cf', label: 'Otra' }, { value: 'blue' }, { value: '#fff', label: '' }]), [
		{ name: 'Crema', label: 'Crema', value: '#ede6cf' },
		{ name: '#1b3a4b', label: undefined, value: '#1b3a4b' },
		{ name: '#ffffff', label: undefined, value: '#ffffff' },
	])
	assert.deepEqual(colorSwatches(undefined), [])
})

test('SSR: <UIColorInput> is a native color field with the value of its model, written in hex', async (context) => {
	const html = await page(context, '<Component id="brand" model="color" />')
	const input = picker(html)
	assert.equal(attribute(input, 'id'), 'brand')
	assert.equal(attribute(input, 'value'), '#ede6cf')
	assert.equal(attribute(input, 'name'), undefined, 'the picker is not what a form sends')
	assert.match(html, /<span[^>]*>#ede6cf<\/span>/)
	assert.equal(radios(html).length, 0, 'no swatches, no group')
	assert.doesNotMatch(html, /radiogroup/)
	assert.doesNotMatch(html, /<button/, 'no clear button without clearable')
	assert.ok(!classes(input).some((name) => name.includes('linear-gradient')), 'a color is not the stroke of «no color»')
})

test('SSR: a form sends the model, empty or not, through a hidden field; the picker and the swatches stay out of it', async (context) => {
	const filled = await page(context, `<Component name="accent" model="color" bind:swatches="${swatches}" />`)
	assert.equal(attribute(hidden(filled), 'name'), 'accent')
	assert.equal(attribute(hidden(filled), 'value'), '#ede6cf')
	const empty = await page(context, '<Component name="accent" model="color" />', "const color = signal('')")
	assert.equal(attribute(hidden(empty), 'name'), 'accent')
	assert.ok([undefined, ''].includes(attribute(hidden(empty), 'value')), 'no color is sent as empty, not as the black of the picker')
	assert.equal(attribute(picker(empty), 'name'), undefined)
	const unnamed = await page(context, '<Component model="color" />')
	assert.equal(hidden(unnamed), undefined, 'a field without name sends nothing')
	// The swatches have the same group name and a form owner that does not exist, so no form sends them.
	const group = radios(filled).map((radio) => [attribute(radio, 'name'), attribute(radio, 'form')])
	assert.equal(group.length, 2)
	assert.ok(group.every(([name, form]) => name && name === form && name === group[0][0]))
})

test('SSR: each swatch is a named radio of a group, and the one that matches the model is checked', async (context) => {
	const html = await page(context, `<Component model="color" bind:swatches="${swatches}" />`)
	assert.equal(attribute(tags(html, /radiogroup/)[0], 'aria-label'), 'Colores sugeridos')
	const [cream, blue] = radios(html)
	assert.equal(attribute(cream, 'aria-label'), 'Crema')
	assert.equal(attribute(cream, 'title'), 'Crema')
	assert.equal(attribute(cream, 'value'), '#ede6cf', 'the value is normalized')
	assert.ok(flag(cream, 'checked'), 'the color of the model')
	assert.equal(attribute(blue, 'aria-label'), '#1b3a4b', 'without label, its hex')
	assert.equal(attribute(blue, 'title'), undefined)
	assert.ok(!flag(blue, 'checked'))
	assert.equal(attribute(cream, 'style'), '--color-input-swatch-color: #ede6cf')
	const named = await page(context, `<Component model="color" bind:swatches="${swatches}" swatchesLabel="Paleta" />`)
	assert.equal(attribute(tags(named, /radiogroup/)[0], 'aria-label'), 'Paleta')
})

test('SSR: a swatch that is not a hex color never reaches the style', async (context) => {
	const html = await page(context, `<Component model="color" bind:swatches="[{ value: 'red; background: url(x)' }, { value: '#abc' }]" />`)
	assert.equal(radios(html).length, 1)
	assert.doesNotMatch(html, /url\(x\)/)
	assert.equal(attribute(radios(html)[0], 'value'), '#aabbcc')
})

test('SSR: with no color the text says so, the picker draws the stroke and no swatch is checked', async (context) => {
	const html = await page(context, `<Component model="color" bind:swatches="${swatches}" clearable />`, "const color = signal('')")
	assert.match(html, /<span[^>]*>Sin color<\/span>/)
	assert.ok(classes(picker(html)).some((name) => name.includes('linear-gradient')))
	// Chromium paints the swatch with an inline style, which only an important declaration overrides.
	assert.ok(classes(picker(html)).includes('[&amp;::-webkit-color-swatch]:bg-transparent!'))
	assert.ok(radios(html).every((radio) => !flag(radio, 'checked')))
	assert.doesNotMatch(html, /<button/, 'there is nothing to clear')
	const unknown = await page(context, '<Component model="color" />', "const color = signal('red')")
	assert.match(unknown, /<span[^>]*>Sin color<\/span>/, 'a text that is not a hex color is no color')
})

test('SSR: clearable adds a named button, tied to the field, while there is a color', async (context) => {
	const html = await page(context, '<Component id="brand" model="color" clearable />')
	const [button] = tags(html, /<button/)
	assert.equal(attribute(button, 'type'), 'button')
	assert.equal(attribute(button, 'aria-label'), 'Quitar el color')
	assert.equal(attribute(button, 'aria-controls'), 'brand')
	const custom = await page(context, '<Component model="color" clearable clearLabel="Borrar" />')
	assert.equal(attribute(tags(custom, /<button/)[0], 'aria-label'), 'Borrar')
})

test('SSR: disabled turns off the picker, the swatches, the button and the hidden field', async (context) => {
	const html = await page(context, `<Component name="accent" model="color" bind:swatches="${swatches}" clearable disabled />`)
	for (const tag of [picker(html), ...radios(html), ...tags(html, /<button/), hidden(html)]) assert.ok(flag(tag, 'disabled'), tag)
	const enabled = await page(context, `<Component name="accent" model="color" bind:swatches="${swatches}" clearable />`)
	for (const tag of [picker(enabled), ...radios(enabled), ...tags(enabled, /<button/), hidden(enabled)]) assert.ok(!flag(tag, 'disabled'), tag)
})

test('SSR: invalid and describedBy go to the picker, and the label of the app names it', async (context) => {
	const html = await page(context, '<Component model="color" bind:invalid="true" bind:describedBy="\'help\'" aria-label="Color de la marca" />')
	assert.equal(attribute(picker(html), 'aria-invalid'), 'true')
	assert.equal(attribute(picker(html), 'aria-describedby'), 'help')
	assert.equal(attribute(picker(html), 'aria-label'), 'Color de la marca')
	const plain = picker(await page(context, '<Component model="color" />'))
	assert.equal(attribute(plain, 'aria-invalid'), undefined)
	assert.equal(attribute(plain, 'aria-describedby'), undefined)
})

test('SSR: <UIColorInput> takes the field of useForm like <UIInput>', async (context) => {
	const html = await renderComponent(context, 'ColorInput', '<Component bind:field="field" />', {
		script: 'const field = { id: "f-color", name: "color", value: signal("#1b3a4b"), error: signal("Mal"), invalid: signal(true), describedBy: signal("f-color-error") }',
	})
	assert.equal(attribute(picker(html), 'id'), 'f-color')
	assert.equal(attribute(picker(html), 'value'), '#1b3a4b')
	assert.equal(attribute(picker(html), 'aria-invalid'), 'true')
	assert.equal(attribute(picker(html), 'aria-describedby'), 'f-color-error')
	assert.equal(attribute(hidden(html), 'name'), 'color')
	assert.equal(attribute(hidden(html), 'value'), '#1b3a4b')
})

test('SSR: <UIField> names the picker and describes it', async (context) => {
	const html = await renderComponent(context, 'ColorInput', '<Field id="brand" label="Color de la marca" description="Se usa en los botones"><snippet name="default" params="id, describedBy"><Component bind:id="id" model="color" bind:swatches="' + swatches + '" /></snippet></Field>', {
		also: ['Field'],
		script: "const color = signal('#ede6cf')",
	})
	assert.match(html, /<label[^>]*for="brand"[^>]*>\s*Color de la marca/)
	assert.equal(attribute(picker(html), 'id'), 'brand')
	assert.equal(attribute(picker(html), 'aria-describedby'), 'brand-description')
})

test('SSR: class goes to the row and ui to the slots', async (context) => {
	const html = await page(context, `<Component model="color" bind:swatches="${swatches}" clearable class="mine" bind:ui="{ swatches: 'my-swatches', swatch: 'my-swatch', custom: 'my-custom', picker: 'my-picker', value: 'my-value', clear: 'my-clear' }" />`)
	assert.ok(classes(tags(html, /^<div/)[0]).includes('mine'))
	assert.ok(classes(tags(html, /radiogroup/)[0]).includes('my-swatches'))
	for (const radio of radios(html)) assert.ok(classes(radio).includes('my-swatch'))
	assert.ok(classes(picker(html)).includes('my-picker'))
	assert.ok(classes(tags(html, /<button/)[0]).includes('my-clear'))
	assert.match(html, /class="[^"]*my-value[^"]*"/)
})

test('the recipe measures the box with the height of a control of its size, and has the slots of the component', () => {
	for (const size of ['xs', 'sm', 'md', 'lg', 'xl']) assert.ok(colorInputTheme({ size }).base().includes(`[--color-input-height:var(--ui-control-height-${size})]`), size)
	const slots = colorInputTheme()
	for (const slot of ['base', 'swatches', 'swatch', 'custom', 'pick', 'picker', 'value', 'clear']) assert.equal(typeof slots[slot], 'function', slot)
})

test('the texts are in every language of the package', () => {
	assert.deepEqual(builtinMessages.es.colorInput, { swatches: 'Colores sugeridos', clear: 'Quitar el color', empty: 'Sin color' })
	assert.deepEqual(builtinMessages.en.colorInput, { swatches: 'Suggested colors', clear: 'Remove the color', empty: 'No color' })
})

test('ui.defaults.colorInput gives class, ui and size, and is validated', () => {
	assert.doesNotThrow(() => validateDefaults({ colorInput: { class: 'mine', size: 'lg', ui: { swatch: 'mine' } } }))
	assert.throws(() => validateDefaults({ colorInput: { variant: 'soft' } }), /unknown option defaults\.colorInput\.variant/)
})
