import assert from 'node:assert/strict'
import test from 'node:test'

import { element, render } from './helpers/render-basic.mjs'

const page = (context, template) => render(context, ['Skeleton'], template)

/** The opening tags of the bars inside a skeleton. */
const bars = (html) => [...html.matchAll(/<span[^>]*>/g)].map(([tag]) => tag)

test('UISkeleton is one status region named by the loading message, with three hidden bars of full width', async (context) => {
	const html = await page(context, '<UISkeleton />')
	const root = element(html, 'div')
	assert.equal(root.attributes.role, 'status')
	assert.equal(root.attributes['aria-label'], 'Cargando')
	assert.equal(bars(html).length, 3)
	for (const bar of bars(html)) assert.match(bar, /aria-hidden="true"/)
	assert.ok(bars(html).every((bar) => bar.includes('w-full')))
})

test('UISkeleton label names the region, and the widths pick the width of each bar', async (context) => {
	const html = await page(context, `<UISkeleton label="Cargando pedidos" bind:lines="2" bind:widths="['long', 'short']" />`)
	assert.equal(element(html, 'div').attributes['aria-label'], 'Cargando pedidos')
	const [first, second] = bars(html)
	assert.match(first, /w-\(--ui-skeleton-width-long\)/)
	assert.match(second, /w-\(--ui-skeleton-width-short\)/)
})

test('a decorative UISkeleton is hidden from assistive technology: no role, no name', async (context) => {
	const html = await page(context, '<UISkeleton decorative label="ignorada" />')
	const root = element(html, 'div')
	assert.equal(root.attributes['aria-hidden'], 'true')
	assert.equal(root.attributes.role, undefined)
	assert.equal(root.attributes['aria-label'], undefined)
	assert.equal(bars(html).length, 3)
})

for (const [shape, look] of [
	['circle', 'rounded-full'],
	['rect', 'rounded-md'],
]) {
	test(`UISkeleton shape ${shape} is a single block whatever the lines`, async (context) => {
		const html = await page(context, `<UISkeleton shape="${shape}" bind:lines="5" />`)
		assert.equal(bars(html).length, 1)
		assert.ok(element(html, 'span').classes.includes(look))
		assert.equal(element(html, 'div').attributes.role, 'status')
	})
}

test('UISkeleton shape text is the default and keeps the lines', async (context) => {
	const html = await page(context, '<UISkeleton shape="text" bind:lines="2" />')
	assert.equal(bars(html).length, 2)
	assert.ok(element(html, 'span').classes.includes('rounded-sm'))
})
