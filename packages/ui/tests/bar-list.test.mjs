import assert from 'node:assert/strict'
import test from 'node:test'

import { validateDefaults } from '../dist/defaults.js'
import { element, render } from './helpers/render-basic.mjs'

const page = (context, template, options) => render(context, ['BarList'], template, options)

const channels = "[{ key: 'direct', label: 'Direct', value: 40 }, { key: 'search', label: 'Search', value: 20 }, { key: 'mail', label: 'Mail', value: 10 }]"

/** The `<li>` of the markup, each with its text and the width of its bar. */
function rows(html) {
	return [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(([, inner]) => ({
		html: inner,
		text: inner
			.replace(/<[^>]*>/g, ' ')
			.replace(/\s+/g, ' ')
			.trim(),
		width: /style="width: ([^"]*)"/.exec(inner)?.[1],
	}))
}

test('UIBarList is a list named by `label` with a row per item, its value written as text and its bar proportional to the largest', async (context) => {
	const html = await page(context, `<UIBarList label="Sales by channel" bind:items="${channels}" />`)
	assert.equal(element(html, 'ul').attributes['aria-label'], 'Sales by channel')
	const list = rows(html)
	assert.deepEqual(
		list.map((row) => row.text),
		['Direct : 40', 'Search : 20', 'Mail : 10'],
	)
	assert.deepEqual(
		list.map((row) => row.width),
		['100%', '50%', '25%'],
	)
})

test('the bar of a row is decorative: it is hidden from screen readers and has no role of its own', async (context) => {
	const html = await page(context, `<UIBarList label="x" bind:items="${channels}" />`)
	const [first] = rows(html)
	assert.match(first?.html ?? '', /<div[^>]*aria-hidden="true"[^>]*>\s*<div[^>]*style="width: 100%"/)
	assert.doesNotMatch(html, /role="(?:progressbar|meter)"/)
})

test('`max` is the value of a full bar, and a value above it stops at the end of the track', async (context) => {
	const html = await page(context, `<UIBarList label="x" bind:max="80" bind:items="[{ key: 'a', label: 'A', value: 40 }, { key: 'b', label: 'B', value: 200 }]" />`)
	assert.deepEqual(
		rows(html).map((row) => row.width),
		['50%', '100%'],
	)
})

test('the length of a bar is rounded to two decimals', async (context) => {
	const html = await page(context, `<UIBarList label="x" bind:items="[{ key: 'a', label: 'A', value: 3 }, { key: 'b', label: 'B', value: 1 }]" />`)
	assert.equal(rows(html)[1]?.width, '33.33%')
})

test('zero, negative, missing and not finite values give an empty bar and never a NaN', async (context) => {
	const items = "[{ key: 'a', label: 'A', value: 0 }, { key: 'b', label: 'B', value: -5 }, { key: 'c', label: 'C', value: Number.NaN }, { key: 'd', label: 'D', value: Infinity }]"
	const html = await page(context, `<UIBarList label="x" bind:items="${items}" />`)
	assert.deepEqual(
		rows(html).map((row) => row.width),
		['0%', '0%', '0%', '0%'],
	)
	assert.doesNotMatch(html, /NaN|Infinity/)
	const zero = await page(context, `<UIBarList label="x" bind:max="0" bind:items="[{ key: 'a', label: 'A', value: 3 }]" />`)
	assert.equal(rows(zero)[0]?.width, '100%', 'a `max` that is not positive is ignored: the largest value is full')
})

test('a value above zero keeps a visible bar however small, and zero, negative and not finite values do not', async (context) => {
	const items = "[{ key: 'a', label: 'A', value: 100000 }, { key: 'b', label: 'B', value: 1 }, { key: 'c', label: 'C', value: 0 }, { key: 'd', label: 'D', value: -5 }, { key: 'e', label: 'E', value: Number.NaN }]"
	const html = await page(context, `<UIBarList label="x" bind:items="${items}" />`)
	assert.deepEqual(
		rows(html).map((row) => row.html.includes('data-filled=""')),
		[true, true, false, false, false],
	)
	assert.match(html, /data-filled:min-w-\(--ui-progress-height\)/)
})

test('an empty list paints nothing, not a list without items', async (context) => {
	assert.equal((await page(context, '<UIBarList label="x" bind:items="[]" />')).trim(), '')
})

test('`format` writes each value, and without it the value follows the locale of the document', async (context) => {
	const items = "[{ key: 'a', label: 'A', value: 1500 }, { key: 'b', label: 'B', value: 750 }]"
	const custom = await page(context, `<UIBarList label="x" bind:format="(value) => value + ' EUR'" bind:items="${items}" />`)
	assert.deepEqual(
		rows(custom).map((row) => row.text),
		['A : 1500 EUR', 'B : 750 EUR'],
	)
	const plain = await page(context, `<UIBarList label="x" bind:items="[{ key: 'a', label: 'A', value: 12.5 }]" />`)
	assert.equal(rows(plain)[0]?.text, 'A : 12,5')
	const grouped = await page(context, `<UIBarList label="x" bind:items="[{ key: 'a', label: 'A', value: 4200 }, { key: 'b', label: 'B', value: 100000 }]" />`)
	assert.deepEqual(
		rows(grouped).map((row) => row.text),
		['A : 4.200', 'B : 100.000'],
		'four digits are grouped too, so the figures of a column compare at a glance',
	)
})

test('a row shows its note, and an item with `href` links its label', async (context) => {
	const html = await page(context, `<UIBarList label="x" bind:items="[{ key: 'a', label: 'Laptop', value: 3, note: 'Since May', href: '/laptops' }, { key: 'b', label: 'Phone', value: 1 }]" />`)
	const [linked, plain] = rows(html)
	assert.match(linked?.html ?? '', /<a[^>]*href="\/laptops"[^>]*>\s*Laptop\s*<\/a>/)
	assert.match(linked?.text ?? '', /Since May/)
	assert.doesNotMatch(plain?.html ?? '', /<a[\s>]/)
})

test('a long label and note wrap instead of widening the row, and the bar does not animate with reduced motion', async (context) => {
	const html = await page(context, `<UIBarList label="x" bind:items="[{ key: 'a', label: 'A very long label', value: 3, note: 'A very long note' }]" />`)
	const label = element(html.slice(html.indexOf('<li')), 'span').classes
	assert.ok(label.includes('wrap-anywhere') && label.includes('min-w-0'), 'the label wraps')
	assert.match(html, /transition-\[width\][^"]*motion-reduce:transition-none/)
})

test('color, size and variant paint the bar with the steps of the tone, as UIProgress does', async (context) => {
	const html = await page(context, `<UIBarList label="x" color="success" size="lg" variant="soft" bind:items="${channels}" />`)
	for (const name of ['tone-success', 'bg-tone-3', 'h-[calc(var(--ui-progress-height)*1.5)]', 'bg-tone-8']) assert.ok(html.includes(name), name)
	assert.ok((await page(context, `<UIBarList label="x" bind:items="${channels}" />`)).includes('tone-primary'), 'primary by default')
})

test('class and ui reach the list and its slots, and ui.defaults.barList gives the rest and is validated', async (context) => {
	const mine = await page(context, `<UIBarList label="x" class="mine" bind:ui="{ item: 'my-item', value: 'my-value', note: 'my-note', bar: 'my-bar', indicator: 'my-indicator' }" bind:items="[{ key: 'a', label: 'A', value: 1, note: 'n' }]" />`)
	for (const name of ['mine', 'my-item', 'my-value', 'my-note', 'my-bar', 'my-indicator']) assert.ok(mine.includes(name), name)

	const defaults = { barList: { color: 'info', size: 'sm', variant: 'soft', class: 'app-list' } }
	validateDefaults(defaults)
	const themed = await page(context, `<UIBarList label="x" bind:items="${channels}" />`, { defaults })
	for (const name of ['tone-info', 'bg-tone-3', 'app-list']) assert.ok(themed.includes(name), name)
	assert.throws(() => validateDefaults({ barList: { size: 'xl' } }), /invalid defaults\.barList\.size/)
})
