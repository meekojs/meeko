import assert from 'node:assert/strict'
import test from 'node:test'

import { inputTheme } from '../dist/app/components/Input/theme.js'
import { numberInputIconSizes, numberInputTheme } from '../dist/app/components/NumberInput/theme.js'
import { builtinMessages } from '../dist/app/utils/messages.js'
import { validateDefaults } from '../dist/defaults.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]
const tags = (html, pattern) => [...html.matchAll(/<[a-z][^>]*>/g)].map(([value]) => value).filter((value) => pattern.test(value))
const classes = (markup) => (attribute(markup, 'class') ?? '').split(' ')
const disabled = (markup) => /\sdisabled(?:=""|[\s>/])/.test(markup)

const page = (context, template, script = 'const quantity = signal(5)') => renderComponent(context, 'NumberInput', template, { script })

test('SSR: <UINumberInput> is a native number field with the value of its model, and the attributes of a number', async (context) => {
	const html = await page(context, '<Component name="quantity" model="quantity" bind:min="0" bind:max="10" bind:step="0.5" required placeholder="0" />')
	const input = tags(html, /<input/)[0]
	assert.equal(attribute(input, 'type'), 'number')
	assert.equal(attribute(input, 'name'), 'quantity')
	assert.equal(attribute(input, 'value'), '5')
	assert.equal(attribute(input, 'min'), '0')
	assert.equal(attribute(input, 'max'), '10')
	assert.equal(attribute(input, 'step'), '0.5')
	assert.equal(attribute(input, 'inputmode'), 'decimal')
	assert.equal(attribute(input, 'placeholder'), '0')
	assert.match(input, /\srequired(?:=""|[\s>/])/)
	// The field is painted as <UIInput>, with the room of the two buttons at its end.
	for (const name of ['rounded-md', 'min-h-(--ui-control-height-md)', 'bg-ui-control', '[font-variant-numeric:tabular-nums]', 'pe-[calc(var(--number-input-step)*2_+_var(--ui-space-2)_+_var(--ui-space-0-5))]', '[appearance:textfield]']) assert.ok(classes(input).includes(name), name)
	assert.ok(!classes(input).includes('pe-3'), 'the room of the buttons wins over the padding of the size')
})

test('SSR: an empty model leaves the field empty, and the default step is 1', async (context) => {
	const html = await page(context, '<Component model="quantity" />', 'const quantity = signal(null)')
	const input = tags(html, /<input/)[0]
	assert.ok([undefined, ''].includes(attribute(input, 'value')), 'no number, no value')
	assert.equal(attribute(input, 'step'), '1')
	assert.equal(attribute(input, 'min'), undefined)
	assert.equal(attribute(input, 'max'), undefined)
})

test('SSR: the buttons are out of the tab order, named, waiting invisible, and point at the field', async (context) => {
	const html = await page(context, '<Component id="qty" model="quantity" />')
	const [decrease, increase] = tags(html, /<button/)
	for (const button of [decrease, increase]) {
		assert.equal(attribute(button, 'type'), 'button')
		assert.equal(attribute(button, 'tabindex'), '-1')
		assert.equal(attribute(button, 'aria-controls'), 'qty')
		assert.ok(classes(button).includes('invisible'), 'they wait for the script')
		assert.equal(disabled(button), false)
	}
	assert.equal(attribute(decrease, 'aria-label'), 'Disminuir')
	assert.equal(attribute(increase, 'aria-label'), 'Aumentar')
	assert.match(html, /<path d="M3\.5 8h9"/)
	assert.match(html, /<path d="M8 3\.5v9M3\.5 8h9"/)
	const custom = await page(context, '<Component model="quantity" decreaseLabel="Menos" increaseLabel="Más" />')
	assert.deepEqual(
		tags(custom, /<button/).map((button) => attribute(button, 'aria-label')),
		['Menos', 'Más'],
	)
})

test('SSR: a button is disabled at its limit, and both when the field is disabled or read-only', async (context) => {
	const atMin = await page(context, '<Component model="quantity" bind:min="5" bind:max="10" />')
	assert.deepEqual(tags(atMin, /<button/).map(disabled), [true, false])
	const atMax = await page(context, '<Component model="quantity" bind:min="0" bind:max="5" />')
	assert.deepEqual(tags(atMax, /<button/).map(disabled), [false, true])
	const empty = await page(context, '<Component model="quantity" bind:min="0" bind:max="5" />', 'const quantity = signal(null)')
	assert.deepEqual(tags(empty, /<button/).map(disabled), [false, false], 'an empty field is at no limit')
	for (const attributeName of ['disabled', 'readonly']) {
		const locked = await page(context, `<Component model="quantity" ${attributeName} />`)
		assert.deepEqual(tags(locked, /<button/).map(disabled), [true, true], attributeName)
	}
	assert.equal(disabled(tags(await page(context, '<Component model="quantity" disabled />'), /<input/)[0]), true)
})

test('SSR: <UINumberInput> takes the size, the invalid mark and the help like <UIInput>', async (context) => {
	const html = await page(context, '<Component model="quantity" size="lg" variant="soft" radius="full" bind:invalid="true" bind:describedBy="\'help\'" />')
	const input = tags(html, /<input/)[0]
	assert.equal(attribute(input, 'aria-invalid'), 'true')
	assert.equal(attribute(input, 'aria-describedby'), 'help')
	for (const name of ['min-h-(--ui-control-height-lg)', 'rounded-full']) assert.ok(classes(input).includes(name), name)
	const base = tags(html, /^<span/)[0]
	assert.ok(classes(base).includes('[--number-input-step:calc(var(--ui-control-height-lg)_-_var(--ui-space-2))]'))
	const plain = tags(await page(context, '<Component model="quantity" />'), /<input/)[0]
	assert.equal(attribute(plain, 'aria-invalid'), undefined)
	assert.equal(attribute(plain, 'aria-describedby'), undefined)
})

test('SSR: <UINumberInput> takes the field of useForm like <UIInput>', async (context) => {
	const html = await renderComponent(context, 'NumberInput', '<Component bind:field="field" />', {
		script: 'const field = { id: "f-age", name: "age", value: signal(42), error: signal("Mal"), invalid: signal(true), describedBy: signal("f-age-error") }',
	})
	const input = tags(html, /<input/)[0]
	assert.equal(attribute(input, 'id'), 'f-age')
	assert.equal(attribute(input, 'name'), 'age')
	assert.equal(attribute(input, 'value'), '42')
	assert.equal(attribute(input, 'aria-invalid'), 'true')
	assert.equal(attribute(input, 'aria-describedby'), 'f-age-error')
	assert.equal(attribute(tags(html, /<button/)[0], 'aria-controls'), 'f-age')
})

test('SSR: modelAs="string" reads the model as text, and an empty text is an empty field', async (context) => {
	const filled = await page(context, '<Component model="quantity" modelAs="string" bind:max="10" />', "const quantity = signal('5')")
	const input = tags(filled, /<input/)[0]
	assert.equal(attribute(input, 'value'), '5')
	assert.equal(attribute(input, 'modelas'), undefined, 'modelAs is a prop, not an attribute')
	const empty = await page(context, '<Component model="quantity" modelAs="string" bind:min="0" bind:max="5" />', "const quantity = signal('')")
	assert.ok([undefined, ''].includes(attribute(tags(empty, /<input/)[0], 'value')), 'no text, no value')
	assert.deepEqual(tags(empty, /<button/).map(disabled), [false, false], 'an empty text is at no limit')
	const limit = await page(context, '<Component model="quantity" modelAs="string" bind:max="5" />', "const quantity = signal('5')")
	assert.deepEqual(tags(limit, /<button/).map(disabled), [false, true])
})

test('SSR: modelAs="string" takes a useForm field whose value is text', async (context) => {
	const html = await renderComponent(context, 'NumberInput', '<Component modelAs="string" bind:field="field" />', {
		script: 'const field = { id: "f-age", name: "age", value: signal("42"), error: signal(undefined), invalid: signal(false), describedBy: signal(undefined) }',
	})
	const input = tags(html, /<input/)[0]
	assert.equal(attribute(input, 'id'), 'f-age')
	assert.equal(attribute(input, 'name'), 'age')
	assert.equal(attribute(input, 'value'), '42')
})

test('SSR: class goes to the input and ui to the slots', async (context) => {
	const html = await page(context, "<Component model=\"quantity\" class=\"mine\" bind:ui=\"{ base: 'my-base', input: 'my-input', stepper: 'my-stepper', button: 'my-button' }\" />")
	assert.ok(classes(tags(html, /<input/)[0]).includes('mine'))
	assert.ok(classes(tags(html, /<input/)[0]).includes('my-input'))
	assert.ok(classes(tags(html, /^<span/)[0]).includes('my-base'))
	assert.ok(classes(tags(html, /^<span/)[1]).includes('my-stepper'))
	for (const button of tags(html, /<button/)) assert.ok(classes(button).includes('my-button'))
})

test('the recipe gives each size a button as tall as the control minus a margin, and the icons of the two smallest are small', () => {
	for (const size of ['xs', 'sm', 'md', 'lg', 'xl']) assert.ok(numberInputTheme({ size }).base().includes(`--ui-control-height-${size})_-_var(--ui-space-2)`), size)
	assert.deepEqual(numberInputIconSizes, { xs: 'sm', sm: 'sm', md: 'md', lg: 'md', xl: 'md' })
	const slots = numberInputTheme()
	for (const slot of ['base', 'input', 'stepper', 'button']) assert.equal(typeof slots[slot], 'function', slot)
	// The look of the field is the one of <UIInput>: the same recipe, so the same size.
	assert.ok(inputTheme({ size: 'sm' }).includes('min-h-(--ui-control-height-sm)'))
})

test('the texts of the buttons are in every language of the package', () => {
	assert.deepEqual(builtinMessages.es.numberInput, { decrease: 'Disminuir', increase: 'Aumentar' })
	assert.deepEqual(builtinMessages.en.numberInput, { decrease: 'Decrease', increase: 'Increase' })
})

test('ui.defaults.numberInput gives class, ui and size, and is validated', () => {
	assert.doesNotThrow(() => validateDefaults({ numberInput: { class: 'mine', size: 'lg', ui: { button: 'mine' } } }))
	assert.throws(() => validateDefaults({ numberInput: { variant: 'soft' } }), /unknown option defaults\.numberInput\.variant/)
})

// `buttons="split"` puts one button at each side of the number, which is centered between them; the default keeps both at the end.
for (const [props, split] of [
	['', false],
	['buttons="split"', true],
])
	test(`SSR: <UINumberInput ${props}> ${split ? 'splits' : 'groups'} its buttons`, async (context) => {
		const html = await page(context, `<Component model="quantity" ${props} />`)
		const [input] = tags(html, /<input/)
		const stepper = tags(html, /<span/).find((tag) => classes(tag).includes('absolute'))
		assert.equal(classes(input).includes('text-center'), split)
		assert.equal(classes(stepper).includes('justify-between'), split)
		assert.equal(
			classes(input).some((name) => name.startsWith('pe-[calc(var(--number-input-step)*2')),
			!split,
		)
	})
