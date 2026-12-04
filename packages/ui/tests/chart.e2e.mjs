import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright-core'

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
	</main>
</template>
`

const launch = () => chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true })

async function visit(browser, origin, path) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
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

test('UIChart in Chromium', { timeout: 240_000 }, async (t) => {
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
})
