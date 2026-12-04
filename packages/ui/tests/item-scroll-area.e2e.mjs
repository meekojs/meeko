import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName, launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const itemsPage = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const invited = signal(0)
	const lines = Array.from({ length: 60 }, (_, index) => 'Línea ' + (index + 1))
</script>

<template>
	<main style="padding: 16px;">
		<UIItemGroup layout="card" aria-label="Equipo">
			<UIItem as="li" id="ana" href="/other" title="Ana Pérez" description="Diseño">
				<snippet name="media"><UIAvatar name="Ana Pérez" /></snippet>
				<snippet name="actions"><UIButton id="invite" size="sm" variant="outline" on:click="() => (invited.value += 1)">Invitar</UIButton></snippet>
			</UIItem>
			<UIItem as="li" id="luis" title="Luis Gómez" description="Ingeniería" />
		</UIItemGroup>
		<p id="invited">{invited.value}</p>
		<UIScrollArea id="log" label="Registro" maxHeight="sm" class="rounded-md border">
			<p each:of="lines" each:as="line" each:key="line">{line}</p>
		</UIScrollArea>
		<button id="after" type="button">Después</button>
	</main>
</template>
`

const launch = () => launchBrowser()

async function visit(browser, origin, path) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
	const tab = await context.newPage()
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
	})
	await tab.goto(origin + path, { waitUntil: 'networkidle' })
	await tab
		.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0, undefined, { timeout: 10_000 })
		.catch((error) => {
			throw new Error(`${error.message}\n${errors.join('\n')}`)
		})
	return { context, errors, tab }
}

test(`UIItem and UIScrollArea in ${browserName}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/items.meeko': itemsPage, 'app/pages/items.route.ts': route })
	const browser = await launch()
	t.after(() => browser.close())

	await t.test('the whole row is the link, and the action inside it is still its own button', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/items')
		assert.equal(await tab.locator('#ana a').count(), 1, 'one link in the row')
		assert.equal(await tab.locator('#ana a button, #ana button a').count(), 0, 'nothing interactive inside the link')
		await tab.locator('#invite').click()
		assert.equal(await tab.locator('#invited').textContent(), '1')
		assert.equal(new URL(tab.url()).pathname, '/items', 'the action does not follow the link')
		// A point of the row that is not the title: the padding on the right of the description.
		const row = await tab.locator('#ana').boundingBox()
		await tab.mouse.click(row.x + row.width / 2, row.y + row.height - 6)
		await tab.waitForURL('**/other')
		await context.close()
		assert.deepEqual(errors, [])
	})

	await t.test('the row of a link takes the focus ring on the whole row, and the rows of a card have no corners', async () => {
		const { context, tab } = await visit(browser, origin, '/items')
		await tab.keyboard.press('Tab')
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.textContent?.trim()), 'Ana Pérez')
		const outline = await tab.evaluate(() => {
			const style = globalThis.getComputedStyle(globalThis.document.activeElement, '::after')
			return { style: style.outlineStyle, width: style.outlineWidth, box: [style.width, style.height] }
		})
		assert.equal(outline.style, 'solid')
		const row = await tab.locator('#ana').boundingBox()
		assert.ok(Math.abs(parseFloat(outline.box[0]) - (row.width - 2)) < 2, `the ring covers the row: ${outline.box[0]} of ${row.width}`)
		assert.equal(await tab.locator('#luis').evaluate((element) => globalThis.getComputedStyle(element).borderTopLeftRadius), '0px')
		await context.close()
	})

	await t.test('the scroll area is a region that the keyboard scrolls, with a thin bar and without chaining to the page', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/items')
		const region = tab.getByRole('region', { name: 'Registro' })
		assert.equal(await region.getAttribute('tabindex'), '0')
		const style = await region.evaluate((element) => {
			const computed = globalThis.getComputedStyle(element)
			return { thin: computed.scrollbarWidth, color: computed.scrollbarColor, contain: computed.overscrollBehaviorY, overflowY: computed.overflowY, max: computed.maxHeight, scrollable: element.scrollHeight > element.clientHeight }
		})
		// The headless Firefox of Playwright draws no classic bar and computes every `scrollbar-width` as `none`, thin or not:
		// there the colors of the bar, which the same class sets, say that the theme reached the box.
		if (browserName === 'firefox') assert.notEqual(style.color, 'auto')
		else assert.equal(style.thin, 'thin')
		assert.equal(style.contain, 'contain')
		assert.equal(style.overflowY, 'auto')
		assert.equal(style.scrollable, true)
		assert.notEqual(style.max, 'none')
		await region.focus()
		await tab.keyboard.press('PageDown')
		await tab.waitForFunction(() => globalThis.document.querySelector('#log').scrollTop > 0)
		assert.equal(await tab.evaluate(() => globalThis.scrollY), 0, 'the page did not move')
		assert.deepEqual(errors, [])
		await context.close()
	})
})
