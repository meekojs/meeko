import assert from 'node:assert/strict'
import test from 'node:test'

import { renderComponent } from './helpers/render-ssr.mjs'

const attribute = (markup, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(markup)?.[1]

// Without a model the slider starts at 50 as always, or at the nearest end of a range that does not hold it.
for (const [range, value, fill] of [
	['', '50', '50%'],
	['bind:min="0" bind:max="10"', '10', '100%'],
	['bind:min="60" bind:max="100"', '60', '0%'],
	['bind:min="0" bind:max="40"', '40', '100%'],
	['bind:min="20" bind:max="80"', '50', '50%'],
])
	test(`SSR: UISlider ${range || 'without a range'} starts at ${value}, and the thumb and the fill agree`, async (context) => {
		const html = await renderComponent(context, 'Slider', `<Component label="Volumen" ${range} />`)
		const input = /<input[^>]*>/.exec(html)[0]
		assert.equal(attribute(input, 'value'), value)
		assert.match(attribute(input, 'style'), new RegExp(`--slider-fill: ${fill}`))
	})

// `invalid` and `describedBy` come by props as in the other controls, and without them the field gives them.
for (const [props, invalid, describedBy] of [
	['', undefined, undefined],
	['bind:invalid="true"', 'true', undefined],
	['describedBy="hint"', undefined, 'hint'],
	['aria-describedby="attr"', undefined, 'attr'],
	['bind:field="field"', 'true', 'field-error'],
	['bind:field="field" describedBy="hint"', 'true', 'hint'],
])
	test(`SSR: UISlider ${props || 'without props'} gives the range aria-invalid=${invalid} and aria-describedby=${describedBy}`, async (context) => {
		const script = `const field = { id: 'f', name: 'f', value: signal(5), invalid: signal(true), describedBy: signal('field-error'), error: signal('No') }`
		const html = await renderComponent(context, 'Slider', `<Component label="Volumen" ${props} />`, { script })
		const input = /<input[^>]*>/.exec(html)[0]
		assert.equal(attribute(input, 'aria-invalid'), invalid)
		assert.equal(attribute(input, 'aria-describedby'), describedBy)
		assert.doesNotMatch(html, /\s(?:invalid|describedby)=/i, 'they are props, not attributes to forward')
	})

// The bubble over the thumb exists only with `showValue`, says the formatted value, and is not for assistive technology (the range already says it).
test('SSR: UISlider showValue holds a hidden bubble with the formatted value after the range, and without it there is none', async (context) => {
	const html = await renderComponent(context, 'Slider', `<Component label="Opacidad" bind:showValue="(value) => value + ' %'" bind:max="200" model="level" />`, { script: 'const level = signal(50)' })
	const bubble = /<span[^>]*--slider-ratio[^>]*>[^<]*<\/span>/.exec(html)[0]
	assert.equal(attribute(bubble, 'aria-hidden'), 'true')
	assert.equal(attribute(bubble, 'style'), '--slider-ratio: 0.25')
	assert.equal(attribute(bubble, 'data-value'), '50 %', 'drawn by CSS: the text of the page holds the value once')
	assert.match(bubble, /><\/span>$/)
	assert.ok(html.indexOf(bubble) > html.indexOf('<input'), 'after the range, which is what `peer-active` needs')
	assert.match(/<input[^>]*>/.exec(html)[0], /class="[^"]*\bpeer\b/)
	assert.doesNotMatch(await renderComponent(context, 'Slider', '<Component label="Opacidad" />'), /slider-ratio/)
})
