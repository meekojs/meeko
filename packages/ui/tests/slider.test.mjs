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
