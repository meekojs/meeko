import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser } from './helpers/browser.mjs'
import { startDemo } from './helpers/demo.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

/** The role and accessible name that Chromium computes for the element of `selector`. */
async function accessible(page, selector) {
	const client = await page.context().newCDPSession(page)
	try {
		const { root } = await client.send('DOM.getDocument', { depth: 0 })
		const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector })
		const { nodes } = await client.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false })
		const node = nodes.find((entry) => !entry.ignored) ?? nodes[0]
		return { role: node.role?.value, name: node.name?.value ?? '' }
	} finally {
		await client.detach()
	}
}

/** The boxes of the parts of the stat number `index` of `group`. */
const layout = (page, group, index) =>
	page
		.locator(`#${group} > dl`)
		.nth(index)
		.evaluate((stat) => {
			const box = (element) => {
				const { left, top, right, bottom, width, height } = element.getBoundingClientRect()
				return { left, top, right, bottom, width, height }
			}
			const value = stat.querySelector('dt + dd')
			const change = [...stat.querySelectorAll('dd')].find((dd) => dd.querySelector('.sr-only'))
			const trend = [...stat.querySelectorAll('dd')].find((dd) => dd.querySelector('svg[role="img"]'))
			const svg = trend?.querySelector('svg')
			const line = svg?.querySelector('path:last-child')
			return {
				stat: box(stat),
				value: box(value),
				valueSize: globalThis.getComputedStyle(value).fontSize,
				change: change && box(change),
				trend: trend && box(trend),
				svg: svg && box(svg),
				stroke: line && globalThis.getComputedStyle(line).strokeWidth,
				animation: svg && globalThis.getComputedStyle(svg).animationName,
				container: globalThis.getComputedStyle(stat).containerType,
				rem: parseFloat(globalThis.getComputedStyle(globalThis.document.documentElement).fontSize),
			}
		})

test('UIStat as a key figure and UISparkline: SSR without JavaScript, compact by the width of the stat, named and focusable in Chromium', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)

	// Without JavaScript: the server already names the change, the trend and the link, and sizes the sparkline.
	const ssr = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } })
	await ssr.goto(`${origin}/components/stat`)
	const wide = ssr.locator('#kpi-wide')
	assert.equal(await wide.getByRole('link', { name: 'Ver detalle: Ingresos', exact: true }).getAttribute('href'), '/components/table')
	assert.equal(await wide.getByRole('img', { name: 'Tendencia: mínimo 8,2, máximo 12,4, último 12,4', exact: true }).count(), 1)
	assert.equal(await wide.locator('.sr-only').first().textContent(), 'Sube 12,5\u00a0%')
	const before = await layout(ssr, 'kpi-wide', 0)
	assert.equal(before.svg.height, 2 * before.rem, 'the height of --ui-sparkline-height comes from CSS')
	await ssr.close()

	const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' })
	const errors = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text())
	})
	await page.goto(`${origin}/components/stat`, { waitUntil: 'networkidle' })

	// Wide (the stat is wider than 20rem): the sparkline goes beside the value, as wide as its token.
	const large = await layout(page, 'kpi-wide', 0)
	assert.equal(large.container, 'inline-size')
	assert.ok(large.stat.width >= 20 * large.rem, `a wide stat: ${large.stat.width}`)
	assert.deepEqual(large.svg, before.svg, 'hydration does not move the sparkline')
	assert.equal(large.trend.width, 7 * large.rem, 'the width of --ui-stat-trend-width')
	assert.ok(large.trend.left > large.value.right - 1, 'beside the value')
	assert.ok(large.trend.top < large.value.bottom && large.trend.bottom > large.value.top, 'on the row of the value')
	assert.ok(large.trend.right <= large.stat.right + 0.5, 'inside the stat')
	assert.equal(large.stroke, '1.5px', 'the stroke keeps its width when the box stretches')
	assert.equal(large.animation, 'ui-sparkline-draw')

	// Compact (each stat of the row of three is narrower than 20rem): the same viewport, another layout.
	const small = await layout(page, 'kpi-compact', 0)
	assert.ok(small.stat.width < 20 * small.rem, `a narrow stat: ${small.stat.width}`)
	assert.ok(small.trend.top >= small.change.bottom - 0.5, 'under the change')
	assert.equal(Math.round(small.trend.width), Math.round(small.stat.width), 'as wide as the stat')
	assert.ok(small.svg.right <= small.stat.right + 0.5, 'without overflowing')
	assert.ok(parseFloat(small.valueSize) < parseFloat(large.valueSize), `a smaller value: ${small.valueSize} < ${large.valueSize}`)

	// The tones: up is good by default, down is good with good="down", and zero is neutral.
	const tones = await page.locator('#kpi-wide > dl').evaluateAll((stats) => stats.map((stat) => globalThis.getComputedStyle(stat.querySelector('.sr-only').parentElement).color))
	const expected = await page.evaluate(() =>
		['--ui-color-success-text', '--ui-color-success-text', '--ui-color-text'].map((name) => {
			const probe = globalThis.document.createElement('span')
			probe.style.color = `var(${name})`
			globalThis.document.body.append(probe)
			const color = globalThis.getComputedStyle(probe).color
			probe.remove()
			return color
		}),
	)
	assert.deepEqual(tones, expected)
	assert.equal(await page.locator('#kpi-wide .sr-only').nth(1).textContent(), 'Baja 8\u00a0%')
	assert.equal(await page.locator('#kpi-wide .sr-only').nth(2).textContent(), 'Sin cambios')

	// The names that Chromium computes, and the link reached with the keyboard with a visible ring.
	// The standalone sparkline has its own page now.
	const sparkline = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' })
	sparkline.on('pageerror', (error) => errors.push(error.message))
	sparkline.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text())
	})
	await sparkline.goto(`${origin}/components/sparkline`, { waitUntil: 'networkidle' })
	assert.deepEqual(await accessible(sparkline, '#sparkline-visits svg'), { role: 'image', name: 'Tendencia: mínimo 1200, máximo 1890, último 1890' })
	await sparkline.close()
	assert.deepEqual(await accessible(page, '#kpi-compact > dl:nth-child(3) a'), { role: 'link', name: 'Ver las altas' })
	const link = page.locator('#kpi-wide').getByRole('link', { name: 'Ver detalle: Ingresos' })
	await link.focus()
	await page.keyboard.press('Shift+Tab')
	await page.keyboard.press('Tab')
	assert.equal(await link.evaluate((element) => element === globalThis.document.activeElement && element.matches(':focus-visible')), true)
	assert.notEqual(await link.evaluate((element) => globalThis.getComputedStyle(element).outlineStyle), 'none')
	// A route: the click navigates in the client.
	await link.click()
	await page.waitForURL(`${origin}/components/table`)

	// In a row of flex items that gives it no width, a key figure keeps its intrinsic width instead of collapsing.
	await page.goto(`${origin}/components/stat`, { waitUntil: 'networkidle' })
	const flexWidth = await page
		.locator('#kpi-wide > dl')
		.first()
		.evaluate((stat) => {
			const row = globalThis.document.createElement('div')
			row.style.display = 'flex'
			stat.before(row)
			row.append(stat)
			return stat.getBoundingClientRect().width / parseFloat(globalThis.getComputedStyle(globalThis.document.documentElement).fontSize)
		})
	assert.equal(flexWidth, 12, 'the width of --ui-stat-intrinsic-width, in rem')

	// On a phone, nothing overflows the page.
	await page.setViewportSize({ width: 390, height: 844 })
	await page.goto(`${origin}/components/stat`, { waitUntil: 'networkidle' })
	assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
	await page.close()

	// Reduced motion: the line does not draw itself.
	const calm = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' })
	await calm.goto(`${origin}/components/stat`, { waitUntil: 'networkidle' })
	assert.equal((await layout(calm, 'kpi-wide', 0)).animation, 'none')
	await calm.close()

	// In English, the texts and the numbers of English.
	const english = await browser.newPage({ viewport: { width: 1280, height: 900 } })
	await english.goto(`${origin}/en/components/stat`, { waitUntil: 'networkidle' })
	assert.equal(await english.locator('#kpi-wide .sr-only').first().textContent(), 'Up 12.5%')
	assert.equal(await english.locator('#kpi-wide').getByRole('link', { name: 'View details: Revenue', exact: true }).getAttribute('href'), '/en/components/table')
	assert.equal(await english.locator('#kpi-wide').getByRole('img', { name: 'Trend: minimum 8.2, maximum 12.4, latest 12.4', exact: true }).count(), 1)
	await english.close()

	assert.deepEqual(errors, [])
})

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const effectsPage = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const low = signal(50)
	const high = signal(100)
	const big = signal(0)
	const days = ['lun', 'mar', 'mié', 'jue', 'vie']
</script>

<template>
	<main style="padding: 0; margin: 0; display: grid; gap: 24px; width: 100%;">
		<UISlider id="s-mid" label="Volumen" bind:showValue="(value) => value + ' %'" model="low" />
		<UISlider id="s-end" label="Brillo" bind:showValue="true" model="high" />
		<UISlider id="s-start" label="Zoom" size="xl" bind:showValue="(value) => value + ' veces'" model="big" />
		<UISlider id="s-none" label="Sin valor" />
		<div id="spark" style="width: 160px;">
			<UISparkline interactive area bind:values="[3, 5, Number.NaN, 8, 4]" bind:pointLabels="days" bind:format="{ maximumFractionDigits: 0 }" />
		</div>
		<div id="spark-edge" style="width: 112px; margin-inline-start: auto;">
			<UISparkline interactive bind:values="[1, 2, 3]" bind:pointLabels="days" />
		</div>
		<div id="spark-one"><UISparkline interactive bind:values="[7]" /></div>
		<div id="spark-empty"><UISparkline interactive bind:values="[]" /></div>
	</main>
</template>
`

test('UISlider showValue shows its bubble only while the thumb is dragged, and UISparkline interactive marks the point of the pointer and the keyboard', { timeout: 180_000 }, async (context) => {
	const { origin } = await createNativeApp(context, { 'app/pages/effects.meeko': effectsPage, 'app/pages/effects.route.ts': route })
	const browser = await launchBrowser()
	context.after(() => browser.close())
	const tab = await browser.newPage({ viewport: { width: 390, height: 800 } })
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
	})
	await tab.goto(`${origin}/effects`, { waitUntil: 'networkidle' })
	await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)

	// The bubble: invisible at rest and when the slider has no `showValue`; with the thumb pressed it shows over the thumb.
	const geometry = (id) =>
		tab.locator(`#${id}`).evaluate((input) => {
			const label = input.closest('label')
			const bubble = label.lastElementChild
			const box = (element) => element.getBoundingClientRect()
			const [range, bubbleBox, labelBox] = [box(input), box(bubble), box(label)]
			const thumb = parseFloat(globalThis.getComputedStyle(input).getPropertyValue('--ui-slider-thumb')) || 16
			return { range, bubble: bubbleBox, label: labelBox, opacity: globalThis.getComputedStyle(bubble).opacity, thumb, pointerEvents: globalThis.getComputedStyle(bubble).pointerEvents, text: globalThis.getComputedStyle(bubble, '::before').content.replaceAll('"', ''), scroll: globalThis.document.documentElement.scrollWidth, width: globalThis.innerWidth }
		})
	assert.equal((await geometry('s-mid')).opacity, '0')
	assert.equal(await tab.locator('#s-none').evaluate((input) => input.closest('label').lastElementChild === input), true, 'no bubble without showValue')
	const mid = await tab.locator('#s-mid').boundingBox()
	await tab.mouse.move(mid.x + mid.width / 2, mid.y + mid.height / 2)
	await tab.mouse.down()
	await tab.waitForFunction(() => globalThis.getComputedStyle(globalThis.document.querySelector('#s-mid').closest('label').lastElementChild).opacity === '1')
	const held = await geometry('s-mid')
	assert.equal(held.text, '50 %')
	assert.equal(held.pointerEvents, 'none')
	assert.ok(Math.abs(held.bubble.left + held.bubble.width / 2 - (held.range.left + held.range.width / 2)) <= 1, 'centered over the thumb in the middle')
	assert.ok(held.bubble.bottom <= held.range.top + held.range.height / 2, 'above the thumb')
	await tab.mouse.up()
	await tab.waitForFunction(() => globalThis.getComputedStyle(globalThis.document.querySelector('#s-mid').closest('label').lastElementChild).opacity === '0')

	// At the ends, in a label that touches the edges of the page, it stays inside it: the page does not widen. Both ways of writing.
	for (const dir of ['ltr', 'rtl'])
		for (const [id, value] of [
			['s-end', '100'],
			['s-start', '0'],
		]) {
			await tab.evaluate((direction) => (globalThis.document.documentElement.dir = direction), dir)
			const box = await tab.locator(`#${id}`).boundingBox()
			await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
			await tab.mouse.down()
			// Drag to the end that the value asks for: the maximum is at the right in a document from the left, and at the left in the other.
			await tab.mouse.move((value === '100') === (dir === 'ltr') ? box.x + box.width + 20 : box.x - 20, box.y + box.height / 2, { steps: 4 })
			await tab.waitForFunction((name) => globalThis.getComputedStyle(globalThis.document.querySelector(name).closest('label').lastElementChild).opacity === '1', `#${id}`)
			const end = await geometry(id)
			assert.equal(String(parseFloat(end.text)), value, `${dir} ${id}: dragged to its end`)
			assert.ok(end.bubble.left >= end.label.left - 0.5 && end.bubble.right <= end.label.right + 0.5, `${dir} ${id}=${value}: inside its label (${end.bubble.left}..${end.bubble.right} in ${end.label.left}..${end.label.right})`)
			assert.ok(end.scroll <= end.width, `${dir} ${id}: the page does not widen`)
			await tab.mouse.up()
			await tab.waitForFunction((name) => globalThis.getComputedStyle(globalThis.document.querySelector(name).closest('label').lastElementChild).opacity === '0', `#${id}`)
		}
	await tab.evaluate(() => (globalThis.document.documentElement.dir = 'ltr'))

	// The sparkline: the pointer marks the nearest point and says its value with its label; the last label is the one of the original series.
	const frame = tab.locator('#spark [role="img"]')
	assert.equal(await frame.getAttribute('tabindex'), '0', 'a stop of Tab once hydrated')
	assert.equal(await tab.locator('#spark [aria-hidden="true"][style]').count(), 0, 'nothing is marked at rest')
	const spark = await frame.boundingBox()
	await tab.mouse.move(spark.x + spark.width - 2, spark.y + spark.height / 2)
	const tooltip = tab.locator('#spark span.absolute').last()
	await tooltip.waitFor()
	assert.equal((await tooltip.textContent()).replace(/\s+/g, ' ').trim(), 'vie 4', 'the fifth value is the label of the fifth day, though the third value was left out')
	const dot = await tab.locator('#spark span.absolute').first().boundingBox()
	assert.ok(Math.abs(dot.x + dot.width / 2 - (spark.x + spark.width)) <= 1 && Math.abs(dot.width - dot.height) < 0.5, 'a round dot on the last point')
	const tip = await tooltip.boundingBox()
	assert.ok(tip.x + tip.width <= spark.x + spark.width + 1, 'the tooltip does not leave through the end')
	await tab.mouse.move(spark.x + 1, spark.y + spark.height / 2)
	await tab.waitForFunction(() => globalThis.document.querySelector('#spark span.absolute:last-of-type')?.textContent?.includes('lun'))
	const first = await tab.locator('#spark span.absolute').last().boundingBox()
	assert.ok(first.x >= spark.x - 1, 'nor through the start')
	await tab.mouse.move(0, 0)
	assert.equal(await tab.locator('#spark span.absolute').count(), 0, 'the pointer leaves, the point goes')

	// The keyboard does the same with the arrows, Home and End, a live region says it, and Escape clears it.
	await tab.locator('#s-none').focus()
	await tab.keyboard.press('Tab')
	assert.equal(await frame.evaluate((element) => element === globalThis.document.activeElement), true, 'the next stop of Tab after the last slider')
	const live = tab.locator('#spark [aria-live]')
	assert.equal(await live.textContent(), 'lun: 3')
	await tab.keyboard.press('ArrowRight')
	await tab.keyboard.press('ArrowRight')
	assert.equal(await live.textContent(), 'jue: 8', 'the value left out has no stop')
	await tab.keyboard.press('End')
	assert.equal(await live.textContent(), 'vie: 4')
	await tab.keyboard.press('Home')
	assert.equal(await live.textContent(), 'lun: 3')
	await tab.keyboard.press('Escape')
	assert.equal(await tab.locator('#spark span.absolute').count(), 0)

	// The tooltip of a narrow sparkline at the end of the row stays inside the page, and a series of one value or of none does not break.
	const edge = await tab.locator('#spark-edge [role="img"]').boundingBox()
	await tab.mouse.move(edge.x + edge.width - 1, edge.y + 5)
	await tab.locator('#spark-edge span.absolute').last().waitFor()
	assert.ok((await tab.locator('#spark-edge span.absolute').last().boundingBox()).x + (await tab.locator('#spark-edge span.absolute').last().boundingBox()).width <= 390, 'inside the viewport')
	const one = await tab.locator('#spark-one [role="img"]').boundingBox()
	await tab.mouse.move(one.x + 3, one.y + 5)
	await tab.waitForFunction(() => globalThis.document.querySelector('#spark-one span.absolute:last-of-type')?.textContent?.trim() === '7')
	assert.equal(await tab.locator('#spark-empty [role="img"]').getAttribute('tabindex'), null, 'no points, no stop of Tab')
	await tab.screenshot({ path: process.env.MEEKO_SHOT ? `${process.env.MEEKO_SHOT}-effects.png` : undefined })
	assert.deepEqual(errors, [])
})
