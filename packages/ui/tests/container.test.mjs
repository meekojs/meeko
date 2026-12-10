import assert from 'node:assert/strict'
import test from 'node:test'

import { classes, renderGroup, tags } from './helpers/group-render.mjs'

test('UIContainer centers with a margin by default and with a side padding with center="padding"', async (context) => {
	for (const [attributes, present, absent] of [
		['', ['mx-auto'], ['max-w-none']],
		['center="padding" size="md"', ['mx-0', 'max-w-none', '[--ui-container-size:var(--ui-container-max-width,var(--ui-container-md))]'], ['mx-auto']],
	]) {
		const html = await renderGroup(context, ['Container'], `<UIContainer ${attributes}>Body</UIContainer>`)
		const [root] = tags(html, /^<div\b/)
		for (const name of present) assert.ok(classes(root).includes(name), `${attributes}: ${name}`)
		for (const name of absent) assert.ok(!classes(root).includes(name), `${attributes}: no ${name}`)
	}
})
