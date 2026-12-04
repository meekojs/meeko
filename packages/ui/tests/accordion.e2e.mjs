import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright-core'

import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const accordionPage = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const open = signal<string | null>('shipping')
	const several = signal<string[]>(['shipping'])
	const items = [{ value: 'shipping', title: 'Envíos' }, { value: 'returns', title: 'Devoluciones' }, { value: 'gifts', title: 'Regalos', disabled: true }]
</script>

<template>
	<main style="padding: 16px;">
		<UIAccordion id="exclusive" model:open="open" bind:items="items" bind:headingLevel="2">
			<snippet name="item" params="item"><p>Contenido de {item.title}</p></snippet>
		</UIAccordion>
		<p id="open">{open.value ?? 'ninguna'}</p>
		<button id="external" type="button" on:click="() => (open.value = 'returns')">Abrir devoluciones</button>
		<UIAccordion id="multiple" multiple layout="card" model:open="several" bind:items="items">
			<snippet name="item" params="item"><p>Contenido de {item.title}</p></snippet>
		</UIAccordion>
		<p id="several">{several.value.join('|')}</p>
	</main>
</template>
`

const launch = () => chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true })

async function visit(browser, origin, path, options = {}) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options })
	const tab = await context.newPage()
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
	})
	await tab.goto(origin + path, { waitUntil: 'networkidle' })
	if (options.javaScriptEnabled !== false) await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	return { context, errors, tab }
}

/** The `open` state of each section of an accordion, by the text of its summary. */
const states = (tab, id) => tab.evaluate((root) => [...globalThis.document.querySelectorAll(`#${root} > details`)].map((section) => `${section.querySelector('summary').textContent.trim()}:${section.open}`), id)

test('UIAccordion in Chromium', { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/accordion.meeko': accordionPage, 'app/pages/accordion.route.ts': route })
	const browser = await launch()
	t.after(() => browser.close())

	await t.test('an exclusive accordion follows the native group: opening one closes the other and the model follows', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/accordion')
		assert.deepEqual(await states(tab, 'exclusive'), ['Envíos:true', 'Devoluciones:false', 'Regalos:false'], 'the model opens the first section from the server')
		await tab.getByRole('heading', { name: 'Devoluciones' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#open')?.textContent === 'returns')
		assert.deepEqual(await states(tab, 'exclusive'), ['Envíos:false', 'Devoluciones:true', 'Regalos:false'])
		// The same one again: it closes and the model has none.
		await tab.getByRole('heading', { name: 'Devoluciones' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#open')?.textContent === 'ninguna')
		assert.deepEqual(await states(tab, 'exclusive'), ['Envíos:false', 'Devoluciones:false', 'Regalos:false'])
		// From the code: the signal opens the section.
		await tab.locator('#external').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#exclusive > details:nth-child(2)')?.open === true)
		assert.deepEqual(await states(tab, 'exclusive'), ['Envíos:false', 'Devoluciones:true', 'Regalos:false'])
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the keyboard opens a section, and a disabled one is skipped and does not open', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/accordion')
		await tab.locator('#exclusive > details:nth-child(1) > summary').focus()
		await tab.keyboard.press('Tab')
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.textContent?.trim()), 'Devoluciones')
		await tab.keyboard.press('Space')
		await tab.waitForFunction(() => globalThis.document.querySelector('#open')?.textContent === 'returns')
		await tab.keyboard.press('Tab')
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.id), 'external', 'the disabled summary is out of the tab order')
		const gifts = await tab.locator('#exclusive > details:nth-child(3) > summary').boundingBox()
		await tab.mouse.click(gifts.x + gifts.width / 2, gifts.y + gifts.height / 2)
		assert.deepEqual(await states(tab, 'exclusive'), ['Envíos:false', 'Devoluciones:true', 'Regalos:false'])
		assert.equal(await tab.locator('#open').textContent(), 'returns')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('a multiple accordion opens sections independently and lists them in the model', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/accordion')
		await tab.locator('#multiple > details:nth-child(2) > summary').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#several')?.textContent === 'shipping|returns')
		assert.deepEqual(await states(tab, 'multiple'), ['Envíos:true', 'Devoluciones:true', 'Regalos:false'])
		await tab.locator('#multiple > details:nth-child(1) > summary').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#several')?.textContent === 'returns')
		assert.deepEqual(await states(tab, 'multiple'), ['Envíos:false', 'Devoluciones:true', 'Regalos:false'])
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('without JavaScript the browser still opens one section and closes the other', async () => {
		const { context, tab } = await visit(browser, origin, '/accordion', { javaScriptEnabled: false })
		assert.deepEqual(await states(tab, 'exclusive'), ['Envíos:true', 'Devoluciones:false', 'Regalos:false'])
		await tab.locator('#exclusive > details:nth-child(2) > summary').click()
		assert.deepEqual(await states(tab, 'exclusive'), ['Envíos:false', 'Devoluciones:true', 'Regalos:false'])
		await context.close()
	})
})
