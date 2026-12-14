import assert from 'node:assert/strict'
import test from 'node:test'

import { tourHighlight, tourPanel, tourPosition } from '../dist/app/utils/tour.js'
import { attribute, renderGroup, tag } from './helpers/group-render.mjs'

const view = { width: 1000, height: 800 }
const panel = { width: 300, height: 200 }
const at = (x, y, width = 100, height = 40) => ({ x, y, width, height })

for (const [name, highlight, placement, expected] of [
	['below the target and centered on it by default', at(400, 300), undefined, { x: 300, y: 350 }],
	['on the side and the alignment of the placement', at(400, 300), 'top-start', { x: 400, y: 90 }],
	['on the opposite side when it does not fit', at(400, 740), 'bottom', { x: 300, y: 530 }],
	['on another side when neither of the two has room', at(20, 100, 960), 'left', { x: 350, y: 150 }],
	['inside the window next to an edge', at(940, 300, 50), 'bottom', { x: 688, y: 350 }],
	['over a target as large as the window, at the bottom', at(0, 0, 1000, 800), 'right', { x: 350, y: 588 }],
	['in the center without a target', tourHighlight(undefined, view), 'top', { x: 350, y: 300 }],
]) {
	test(`UITour: the panel goes ${name}`, () => {
		assert.deepEqual(tourPanel(highlight, panel, view, placement), expected)
	})
}

test('UITour: a step that cannot be shown gives way to the next one, or to the last', () => {
	assert.equal(tourPosition([0, 2, 3], 2), 1)
	assert.equal(tourPosition([0, 2, 3], 1), 1)
	assert.equal(tourPosition([0, 2], 9), 1)
})

test('UITour: on the server it is a closed dialog without any step', async (context) => {
	const html = await renderGroup(context, ['Tour'], `<UITour class="own-tour" bind:items="[{ title: 'Hola' }]" />`)
	const dialog = tag(html, /^<dialog/)
	assert.match(attribute(dialog, 'class'), /\bown-tour\b/)
	assert.equal(attribute(dialog, 'open'), undefined)
	assert.doesNotMatch(html, /Hola/)
})
