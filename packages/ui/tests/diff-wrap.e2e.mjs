import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

/** A paragraph that does not fit the 320 px of the block in one line, between a short one and a heading. */
const diff = `@@ -1,2 +1,2 @@\n-${'Texto anterior muy largo. '.repeat(8)}\n+${'Texto nuevo muy largo. '.repeat(8)}\n sin cambios`
const page = (attributes) => `<template><main style="width: 320px"><UIDiff label="Cambios" ${attributes} diff="${diff.replaceAll('\n', '&#10;')}" /></main></template>\n`

test('UIDiff wrap breaks the long lines inside the block, with the color of each line across all of it', { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, {
		'app/pages/plain.route.ts': route,
		'app/pages/plain.meeko': page(''),
		'app/pages/wrapped.route.ts': route,
		'app/pages/wrapped.meeko': page('wrap'),
	})
	const browser = await launchBrowser()
	t.after(() => browser.close())

	for (const [path, wraps] of [
		['plain', false],
		['wrapped', true],
	])
		await t.test(`${wraps ? 'with' : 'without'} wrap`, async (context) => {
			const tab = await browser.newPage({ viewport: { width: 800, height: 600 } })
			context.after(() => tab.close())
			await tab.goto(`${origin}/${path}`, { waitUntil: 'networkidle' })
			const measure = await tab.locator('pre').evaluate((pre) => {
				const [first, second] = [...pre.querySelectorAll('[data-kind=remove], [data-kind=add]')]
				const box = pre.getBoundingClientRect()
				return { scrolls: pre.scrollWidth > pre.clientWidth, removed: first.getBoundingClientRect(), lineHeight: parseFloat(globalThis.getComputedStyle(first).lineHeight), blockRight: box.right, blockLeft: box.left, addedWidth: second.getBoundingClientRect().width }
			})
			assert.equal(measure.scrolls, !wraps, wraps ? 'nothing scrolls sideways' : 'the long line scrolls the block')
			if (!wraps) return
			assert.ok(measure.removed.height > measure.lineHeight * 1.5, 'the long line takes more than one row')
			// The color is the background of the line: it reaches both edges of the content box of the block, the padding of the line aside.
			assert.ok(Math.abs(measure.removed.width - measure.addedWidth) < 1, 'both lines are as wide as the block')
			assert.ok(measure.removed.right <= measure.blockRight + 0.5 && measure.removed.left >= measure.blockLeft - 0.5)
		})
})
