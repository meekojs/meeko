import assert from 'node:assert/strict'
import test from 'node:test'

import { render } from './helpers/render-basic.mjs'

test('UIDescriptionList renders every item, also when two share a label', async (context) => {
	const items = "[{ label: 'Phone', value: '111' }, { label: 'Phone', value: '222' }, { label: 'Email', value: 'a@b.c' }]"
	const html = await render(context, ['DescriptionList'], `<UIDescriptionList bind:items="${items}" />`)
	assert.deepEqual(
		[...html.matchAll(/<dd[^>]*>([^<]*)<\/dd>/g)].map(([, value]) => value),
		['111', '222', 'a@b.c'],
	)
})
