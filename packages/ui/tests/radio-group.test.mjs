import assert from 'node:assert/strict'
import test from 'node:test'

import { radioGroupTheme } from '../dist/app/components/RadioGroup/theme.js'
import { renderComponent } from './helpers/render-ssr.mjs'

const script = `const options = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]
const field = { id: 'f', name: 'f', value: signal(''), invalid: signal(true), describedBy: signal(undefined), error: signal('Elige uno') }`
const radios = (html) => [...html.matchAll(/<input[^>]*>/g)].map(([tag]) => tag)
const invalidOf = (tag) => /\saria-invalid="([^"]*)"/.exec(tag)?.[1]

for (const [props, expected] of [
	['', undefined],
	['bind:invalid="false"', undefined],
	['bind:invalid="true"', 'true'],
	['bind:field="field"', 'true'],
])
	test(`SSR: UIRadioGroup ${props || 'without invalid'} puts aria-invalid=${expected} on every radio`, async (context) => {
		const html = await renderComponent(context, 'RadioGroup', `<Component legend="Plan" bind:options="options" ${props} />`, { script })
		assert.equal(radios(html).length, 2)
		for (const tag of radios(html)) assert.equal(invalidOf(tag), expected, tag)
	})

test('an invalid radio group frames its radios, or its segmented track, with the invalid border', () => {
	assert.ok(radioGroupTheme().input().includes('aria-[invalid=true]:not-checked:border-ui-invalid'))
	assert.ok(radioGroupTheme({ layout: 'segmented' }).options().includes('has-aria-invalid:border-ui-invalid'))
})
