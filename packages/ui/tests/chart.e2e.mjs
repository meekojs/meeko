import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName as engine, launchBrowser as launch } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const chartPage = `<script lang="ts">
	const sales = [
		{ month: 'Ene', revenue: 120, costs: 80 },
		{ month: 'Feb', revenue: 150, costs: 90 },
		{ month: 'Mar', revenue: 90, costs: 110 },
		{ month: 'Abr', revenue: 160, costs: 70 },
	]
	const series = [
		{ key: 'revenue', label: 'Ingresos' },
		{ key: 'costs', label: 'Gastos' },
	] as const
</script>

<template>
	<main style="padding: 16px; max-width: 48rem;">
		<button id="before" type="button">Antes</button>
		<div id="bars"><UIChart x="month" bind:data="sales" bind:series="series" /></div>
		<div id="lines"><UIChart type="line" x="month" bind:data="sales" bind:series="series" /></div>
		<div id="pie"><UIChart type="pie" x="month" bind:data="sales" bind:series="[series[0]]" /></div>
		<div id="rtl" dir="rtl"><UIChart x="month" bind:data="sales" bind:series="series" /></div>
		<div id="rtl-lines" dir="rtl"><UIChart type="line" x="month" bind:data="sales" bind:series="series" /></div>
		<div id="rtl-horizontal" dir="rtl"><UIChart orientation="horizontal" x="month" bind:data="sales" bind:series="series" /></div>
		<div id="rtl-pie" dir="rtl"><UIChart type="pie" x="month" bind:data="sales" bind:series="[series[0]]" /></div>
	</main>
</template>
`

async function visit(browser, origin, path, options = {}) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options })
	const tab = await context.newPage()
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
	})
	await tab.goto(origin + path, { waitUntil: 'networkidle' })
	await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	return { context, errors, tab }
}

/** The text of the tooltip of a chart, row by row, or `null` without one. */
const tooltip = (tab, id) =>
	tab.evaluate((root) => {
		const box = globalThis.document.querySelector(`#${root} .pointer-events-none.absolute`)
		return box ? [...box.children].map((row) => row.textContent.replace(/\s+/g, ' ').trim()) : null
	}, id)

test(`UIChart in ${engine}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/chart.meeko': chartPage, 'app/pages/chart.route.ts': route })
	const browser = await launch()
	t.after(() => browser.close())

	await t.test('the keyboard reaches the chart, moves the cursor with the arrows and a live region reads the values', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/chart')
		const frame = tab.locator('#bars [role="img"]')
		assert.match(await frame.getAttribute('aria-label'), /^Gráfico de barras de Ingresos y Gastos: 4 categorías/)
		assert.equal(await tooltip(tab, 'bars'), null, 'no tooltip before the cursor')
		await tab.locator('#before').focus()
		await tab.keyboard.press('Tab')
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.getAttribute('role')), 'img')
		// The focus of the keyboard shows the first category at once.
		await tab.waitForFunction(() => globalThis.document.querySelector('#bars .pointer-events-none.absolute') !== null)
		assert.deepEqual(await tooltip(tab, 'bars'), ['Ene', 'Ingresos 120', 'Gastos 80'])
		await tab.keyboard.press('ArrowRight')
		await tab.keyboard.press('ArrowRight')
		assert.deepEqual(await tooltip(tab, 'bars'), ['Mar', 'Ingresos 90', 'Gastos 110'])
		assert.equal(await tab.locator('#bars [aria-live="polite"]').textContent(), 'Mar: Ingresos 90, Gastos 110')
		// The band of the category is behind its bars.
		assert.equal(await tab.locator('#bars rect.fill-ui-hover').getAttribute('x'), '50%')
		await tab.keyboard.press('End')
		assert.equal((await tooltip(tab, 'bars'))[0], 'Abr')
		await tab.keyboard.press('ArrowRight')
		assert.equal((await tooltip(tab, 'bars'))[0], 'Abr', 'it stops at the last one')
		await tab.keyboard.press('Home')
		assert.equal((await tooltip(tab, 'bars'))[0], 'Ene')
		await tab.keyboard.press('Escape')
		assert.equal(await tooltip(tab, 'bars'), null)
		// Leaving the chart hides the tooltip.
		await tab.keyboard.press('ArrowRight')
		await tab.keyboard.press('Tab')
		assert.equal(await tooltip(tab, 'bars'), null)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the pointer shows the category under it, and the legend dims the other series', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/chart')
		const plot = tab.locator('#lines .h-\\(--ui-chart-height-md\\)')
		const box = await plot.boundingBox()
		// Four points from edge to edge: the pointer at 70 % is nearest the third.
		await tab.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2)
		await tab.waitForFunction(() => globalThis.document.querySelector('#lines .pointer-events-none.absolute') !== null)
		assert.deepEqual(await tooltip(tab, 'lines'), ['Mar', 'Ingresos 90', 'Gastos 110'])
		// A cursor line at the point and a bigger marker on each series.
		assert.equal(await tab.locator('#lines path.stroke-ui-border-strong').getAttribute('d'), 'M66.667,0V100')
		assert.match(await tab.locator('#lines path[class*="marker-active-size"]').first().getAttribute('d'), /^M66\.667,[\d.]+h0$/)
		// No live announcement for the pointer: the region is for the keyboard.
		assert.equal(await tab.locator('#lines [aria-live="polite"]').textContent(), '')
		await tab.mouse.move(box.x + box.width * 0.05, box.y + box.height / 2)
		assert.equal((await tooltip(tab, 'lines'))[0], 'Ene')
		await tab.mouse.move(box.x + box.width / 2, box.y + box.height + 200)
		assert.equal(await tooltip(tab, 'lines'), null)
		// The legend: the series under the pointer stays, the other one dims.
		await tab.locator('#lines li', { hasText: 'Gastos' }).hover()
		const opacity = (index) => tab.evaluate((at) => globalThis.getComputedStyle(globalThis.document.querySelectorAll('#lines svg svg > g')[at]).opacity, index)
		await tab.waitForFunction(() => Number(globalThis.getComputedStyle(globalThis.document.querySelectorAll('#lines svg svg > g')[0]).opacity) < 0.5)
		assert.equal(await opacity(1), '1')
		await tab.mouse.move(0, 0)
		await tab.waitForFunction(() => globalThis.getComputedStyle(globalThis.document.querySelectorAll('#lines svg svg > g')[0]).opacity === '1')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('a pie answers to the pointer by angle and to the keyboard by slice, with the share', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/chart')
		const box = await tab.locator('#pie svg').first().boundingBox()
		// Up and right of the center, at about 60°: Ene (120 of 520, from the top to about 83°) is the slice there.
		await tab.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.3)
		await tab.waitForFunction(() => globalThis.document.querySelector('#pie .pointer-events-none.absolute') !== null)
		assert.deepEqual(await tooltip(tab, 'pie'), ['Ene', 'Ingresos 120', 'Porcentaje 23,1 %'])
		// Outside the circle there is no slice.
		await tab.mouse.move(box.x + 2, box.y + 2)
		assert.equal(await tooltip(tab, 'pie'), null)
		await tab.locator('#pie [role="img"]').focus()
		await tab.keyboard.press('End')
		assert.equal((await tooltip(tab, 'pie'))[0], 'Abr')
		assert.deepEqual(errors, [])
		await context.close()
	})

	/** The boxes of what `selector` matches inside `#id`, as `{ left, right, top, bottom }`. */
	const boxes = (tab, id, selector) =>
		tab.evaluate(
			([root, query]) =>
				[...globalThis.document.querySelectorAll(`#${root} ${query}`)].map((element) => {
					const { left, right, top, bottom } = element.getBoundingClientRect()
					return { left, right, top, bottom, text: element.textContent.trim() }
				}),
			[id, selector],
		)

	await t.test('right to left: the first category, the base of the bars and the axis of the values go to the right', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/chart')
		const [plot] = await boxes(tab, 'rtl', '.h-\\(--ui-chart-height-md\\)')
		const [axis] = await boxes(tab, 'rtl', '[aria-hidden="true"].justify-items-end')
		assert.ok(axis.left >= plot.right, 'the axis of the values is at the right of the plot')
		const labels = await boxes(tab, 'rtl', 'span.absolute.top-0')
		assert.deepEqual(
			labels.map((label) => label.text),
			['Ene', 'Feb', 'Mar', 'Abr'],
		)
		const centers = labels.map((label) => (label.left + label.right) / 2)
		assert.ok(
			centers.every((center, at) => at === 0 || center < centers[at - 1]),
			'the categories go from the right to the left',
		)
		// The first band is at the right edge: its label is centered on a point 1/8 of the plot from it.
		assert.ok(Math.abs(plot.right - centers[0] - (plot.right - plot.left) / 8) < 2)
		// The bars of the first series: each one to the left of the previous one, all on the baseline.
		const bars = await boxes(tab, 'rtl', 'rect[style*="--ui-chart-series"]')
		const first = bars.slice(0, 4)
		assert.ok(
			first.every((bar, at) => at === 0 || bar.right < first[at - 1].left),
			'the bars follow the order of the categories',
		)
		// Two series: the group of the first category, centered on its label, with the first series at the right.
		const group = (bars[4].left + first[0].right) / 2
		assert.ok(Math.abs(group - centers[0]) < 2, 'the bars are over the label of their category')
		assert.ok(bars[4].right < first[0].left + 1, 'the second series is at the left of the first')
		assert.ok(Math.abs(first[3].bottom - first[0].bottom) < 1)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('right to left: the arrows follow the visual order and the pointer measures from the right', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/chart')
		await tab.locator('#rtl').scrollIntoViewIfNeeded()
		await tab.locator('#rtl [role="img"]').focus()
		await tab.keyboard.press('Home')
		await tab.waitForFunction(() => globalThis.document.querySelector('#rtl .pointer-events-none.absolute') !== null)
		assert.equal((await tooltip(tab, 'rtl'))[0], 'Ene')
		// The first category is at the right: the left arrow goes on to the next one, the right arrow goes back.
		await tab.keyboard.press('ArrowLeft')
		assert.equal((await tooltip(tab, 'rtl'))[0], 'Feb')
		await tab.keyboard.press('ArrowLeft')
		assert.equal((await tooltip(tab, 'rtl'))[0], 'Mar')
		await tab.keyboard.press('ArrowRight')
		assert.equal((await tooltip(tab, 'rtl'))[0], 'Feb')
		await tab.keyboard.press('ArrowRight')
		await tab.keyboard.press('ArrowRight')
		assert.equal((await tooltip(tab, 'rtl'))[0], 'Ene', 'it stops at the first one')
		await tab.keyboard.press('End')
		assert.equal((await tooltip(tab, 'rtl'))[0], 'Abr')
		assert.equal(await tab.locator('#rtl [aria-live="polite"]').textContent(), 'Abr: Ingresos 160, Gastos 70')
		// Abr is the leftmost one: the tooltip goes to the right of its cursor, inside the plot.
		const [plot] = await boxes(tab, 'rtl', '.h-\\(--ui-chart-height-md\\)')
		const [box] = await boxes(tab, 'rtl', '.pointer-events-none.absolute')
		assert.ok(box.left >= plot.left + (plot.right - plot.left) * 0.125 && box.right <= plot.right + 1, 'the tooltip is inside the plot, to the right of the last category')
		await tab.keyboard.press('Escape')
		// The pointer: 90 % from the left is 10 % from the right, the first category.
		const [area] = await boxes(tab, 'rtl', '.h-\\(--ui-chart-height-md\\)')
		await tab.mouse.move(area.left + (area.right - area.left) * 0.9, area.top + 40)
		await tab.waitForFunction(() => globalThis.document.querySelector('#rtl .pointer-events-none.absolute') !== null)
		assert.equal((await tooltip(tab, 'rtl'))[0], 'Ene')
		await tab.mouse.move(area.left + (area.right - area.left) * 0.1, area.top + 40)
		assert.equal((await tooltip(tab, 'rtl'))[0], 'Abr')
		// And the band under the cursor is at the same side.
		const [band] = await boxes(tab, 'rtl', 'rect.fill-ui-hover')
		assert.ok(band.right <= area.left + (area.right - area.left) * 0.26, 'the last band is at the left')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('right to left: a line starts at the right, a horizontal bar grows to the left and a pie is not mirrored', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/chart')
		await tab.locator('#rtl-lines').scrollIntoViewIfNeeded()
		const lines = await boxes(tab, 'rtl-lines', 'span.absolute.top-0')
		assert.ok(lines[0].left > lines[3].left, 'the first point is at the right')
		const [area] = await boxes(tab, 'rtl-lines', '.h-\\(--ui-chart-height-md\\)')
		await tab.mouse.move(area.left + (area.right - area.left) * 0.95, area.top + 40)
		await tab.waitForFunction(() => globalThis.document.querySelector('#rtl-lines .pointer-events-none.absolute') !== null)
		assert.equal((await tooltip(tab, 'rtl-lines'))[0], 'Ene')
		const [horizontal] = await boxes(tab, 'rtl-horizontal', '.h-\\(--ui-chart-height-md\\)')
		const bars = await boxes(tab, 'rtl-horizontal', 'rect[style*="--ui-chart-series"]')
		// The box of a bar goes past its base by the rounding that a clip cuts: a few pixels, not the width of the plot.
		assert.ok(Math.abs(bars[0].right - horizontal.right) < 10, 'the base of the bars is at the right')
		assert.ok(bars[0].left < bars[0].right - 50, 'the first bar grows to the left')
		const names = await boxes(tab, 'rtl-horizontal', '[aria-hidden="true"].justify-items-end span')
		assert.ok(
			names.every((name) => name.left >= horizontal.right),
			'the categories are beside the plot, at the right',
		)
		const values = await boxes(tab, 'rtl-horizontal', 'span.absolute.top-0')
		assert.ok(values[0].left > values.at(-1).left, 'the values grow to the left')
		// A pie goes clockwise from the top in both directions: the first slice, Ene, is at the right of the top.
		await tab.locator('#rtl-pie').scrollIntoViewIfNeeded()
		const [pie] = await boxes(tab, 'rtl-pie', 'svg')
		await tab.mouse.move(pie.left + (pie.right - pie.left) * 0.85, pie.top + (pie.bottom - pie.top) * 0.3)
		await tab.waitForFunction(() => globalThis.document.querySelector('#rtl-pie .pointer-events-none.absolute') !== null)
		assert.equal((await tooltip(tab, 'rtl-pie'))[0], 'Ene')
		assert.deepEqual(errors, [])
		await context.close()
	})
	await t.test('a touch keeps its point after the finger lifts, until a tap outside, Escape or another point; the plot lets the page scroll vertically', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/chart', { hasTouch: true })
		const plot = tab.locator('#lines .h-\\(--ui-chart-height-md\\)')
		const box = await plot.boundingBox()
		// Four points from edge to edge: 70 % is nearest the third, 5 % the first.
		await tab.touchscreen.tap(box.x + box.width * 0.7, box.y + box.height / 2)
		await tab.waitForTimeout(300)
		assert.deepEqual(await tooltip(tab, 'lines'), ['Mar', 'Ingresos 90', 'Gastos 110'], 'it stays after the finger lifts')
		await tab.touchscreen.tap(box.x + box.width * 0.05, box.y + box.height / 2)
		await tab.waitForTimeout(150)
		assert.equal((await tooltip(tab, 'lines'))[0], 'Ene', 'another point replaces it')
		await tab.touchscreen.tap(box.x + box.width / 2, box.y + box.height + 200)
		await tab.waitForTimeout(150)
		assert.equal(await tooltip(tab, 'lines'), null, 'a tap outside the plot closes it')
		await tab.touchscreen.tap(box.x + box.width * 0.7, box.y + box.height / 2)
		await tab.waitForTimeout(150)
		assert.notEqual(await tooltip(tab, 'lines'), null)
		await tab.keyboard.press('Escape')
		assert.equal(await tooltip(tab, 'lines'), null, 'Escape closes it')
		assert.equal(await plot.evaluate((element) => globalThis.getComputedStyle(element).touchAction), 'pan-y')
		assert.deepEqual(errors, [])
		await context.close()
	})
})
