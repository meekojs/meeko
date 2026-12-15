// The browser half of two behaviours: the index of UICarousel follows the scroll and moves it, and a pressable row of UITable
// has one button that the whole row presses, under the controls of its other cells.
import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName, launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const page = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const slides = Array.from({ length: 5 }, (_, index) => 'Diapositiva ' + (index + 1))
	const current = signal(2)
	const initial = signal(3)
	const opened = signal<string[]>([])
	const rows = [{ id: 1, name: 'Ana' }, { id: 2, name: 'Beto' }]
	const columns = [{ key: 'id' as const, label: 'Id' }, { key: 'name' as const, label: 'Nombre', rowHeader: true }]
	const open = (row: { id: number }) => (opened.value = [...opened.value, 'row' + row.id])
</script>

<template>
	<main style="padding: 24px; display: grid; gap: 32px; max-width: 700px;">
		<UICarousel id="gallery" label="Fotos" indicators model:index="current" bind:items="slides">
			<snippet name="item" params="item"><div style="height: 80px; display: grid; place-items: center; border: 1px solid gray;">{item}</div></snippet>
			<snippet name="indicator" params="item, index, active"><span style="display: block; padding: 2px 6px;">{index + 1}</span></snippet>
		</UICarousel>
		<p id="current">{current.value}</p>
		<button id="set" type="button" on:click="() => (current.value = 4)">Ir a la última</button>
		<UICarousel id="start" label="Inicial" model:index="initial" bind:items="slides">
			<snippet name="item" params="item"><div style="height: 80px; display: grid; place-items: center; border: 1px solid gray;">{item}</div></snippet>
		</UICarousel>
		<UITable caption="Pedidos" bind:rows="rows" bind:columns="columns" rowKey="id" bind:rowLabel="(row) => 'Ver ' + row.id" on:rowClick="open">
			<snippet name="rowEnd" params="row"><button type="button" bind:data-menu="row.id" on:click="() => (opened.value = [...opened.value, 'menu' + row.id])">Menú</button></snippet>
		</UITable>
		<p id="opened">{opened.value.join(',')}</p>
	</main>
</template>
`

test(`the carousel index follows the scroll and moves it, and a pressable row has one control, in ${browserName}`, { timeout: 300_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/index.meeko': page, 'app/pages/index.route.ts': route })
	const browser = await launchBrowser()
	t.after(() => browser.close())
	const tab = await browser.newPage({ viewport: { width: 1000, height: 900 } })
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	await tab.goto(origin + '/', { waitUntil: 'networkidle' })
	await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	const text = (selector) => tab.locator(selector).textContent()
	const left = (id) => tab.evaluate((selector) => globalThis.document.querySelector(selector).scrollLeft, `#${id} [data-carousel-viewport]`)

	await t.test('the initial index is in view after hydrating, and the model of the others is not touched', async () => {
		await tab.waitForFunction(() => globalThis.document.querySelector('#start [data-carousel-viewport]').scrollLeft > 0)
		const width = await tab.evaluate(() => globalThis.document.querySelector('#start [data-carousel-viewport]').clientWidth)
		assert.ok(Math.abs((await left('start')) - 3 * (width + 16)) < 40, 'the fourth slide starts at the edge')
		await tab.waitForFunction(() => globalThis.document.querySelector('#gallery [data-carousel-viewport]').scrollLeft > 0)
		assert.equal(await text('#current'), '2', 'following the scroll did not overwrite the model with 0')
	})

	await t.test('scrolling by the indicators and the buttons updates the model, and assigning it scrolls, without loops', async () => {
		await tab.locator('#gallery [aria-label="Ir a la diapositiva 4"]').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#current').textContent === '3')
		await tab.locator('#gallery [data-carousel-button="next"]').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#current').textContent === '4')
		await tab.locator('#gallery [data-carousel-button="previous"]').click()
		await tab.locator('#gallery [data-carousel-button="previous"]').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#current').textContent === '2')
		await tab.locator('#set').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#current').textContent === '4')
		await tab.waitForFunction(() => globalThis.document.querySelector('#gallery [aria-label="Ir a la diapositiva 5"]').getAttribute('aria-current') === 'true')
		await tab.waitForTimeout(600)
		assert.equal(await text('#current'), '4', 'it stays where it was sent')
		assert.equal(await tab.locator('#gallery [aria-label="Ir a la diapositiva 5"]').textContent(), '5', 'the indicator is the snippet')
	})

	await t.test('a pressable row opens with a click anywhere on it and with the keyboard, and its other controls do not open it', async () => {
		const row = tab.locator('table tbody tr').first()
		assert.equal(await row.locator('button[data-row-button]').count(), 1)
		assert.equal(await row.locator('button[data-row-button]').getAttribute('aria-label'), 'Ver 1')
		// The first column, outside the cell that holds the button.
		const box = await row.locator('td').first().boundingBox()
		await tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
		await tab.waitForFunction(() => globalThis.document.querySelector('#opened').textContent === 'row1')
		await row.locator('[data-menu]').click()
		await tab.waitForTimeout(100)
		assert.equal(await text('#opened'), 'row1,menu1', 'the button of another cell is above the row')
		await tab.locator('table tbody tr').nth(1).locator('button[data-row-button]').focus()
		await tab.keyboard.press('Enter')
		await tab.waitForFunction(() => globalThis.document.querySelector('#opened').textContent === 'row1,menu1,row2')
		await tab.keyboard.press('Space')
		await tab.waitForFunction(() => globalThis.document.querySelector('#opened').textContent === 'row1,menu1,row2,row2')
	})

	assert.deepEqual(errors, [])
})
