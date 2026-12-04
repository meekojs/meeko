import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright-core'

import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const page = `<script lang="ts">
	const long = Array.from({ length: 30 }, (_, index) => 'Frase número ' + (index + 1) + ' de un mensaje largo.').join(' ')
</script>

<template>
	<main style="padding: 16px; width: 480px;">
		<UIBubble id="long" collapsible bind:maxLines="3">{long}</UIBubble>
		<UIBubble id="short" collapsible bind:maxLines="3">Corto</UIBubble>
		<UIMessage id="msg" author="Ana" time="2026-12-04T14:03:00Z" timeFormat="datetime" timeZone="UTC">
			<UIBubble>Hola</UIBubble>
			<snippet name="actions"><button id="act" type="button">Copiar</button></snippet>
		</UIMessage>
		<UIMessage id="own" align="end" author="Yo" time="2026-12-04T14:04:00Z" timeFormat="time">
			<UIBubble variant="primary" align="end">Respuesta <a id="link" href="/x">con enlace</a></UIBubble>
		</UIMessage>
	</main>
</template>
`

const launch = () => chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true })

test('UIBubble and UIMessage in Chromium', { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/chat.meeko': page, 'app/pages/chat.route.ts': route })
	const browser = await launch()
	t.after(() => browser.close())
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
	const tab = await context.newPage()
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	await tab.goto(origin + '/chat', { waitUntil: 'networkidle' })
	await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0, undefined, { timeout: 10_000 })

	await t.test('a long bubble folds to its lines and the button unfolds it', async () => {
		const toggle = tab.locator('#long button')
		await toggle.waitFor()
		assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
		const folded = await tab
			.locator('#long > div')
			.first()
			.evaluate((element) => element.getBoundingClientRect().height)
		const line = await tab
			.locator('#long > div')
			.first()
			.evaluate((element) => Number.parseFloat(globalThis.getComputedStyle(element).lineHeight))
		assert.ok(folded <= line * 3 + 1, `three lines at most: ${folded} against ${line}`)
		await toggle.click()
		assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
		const open = await tab
			.locator('#long > div')
			.first()
			.evaluate((element) => element.getBoundingClientRect().height)
		assert.ok(open > folded * 2, 'unfolded')
		assert.equal(await tab.locator('#short button').count(), 0, 'a short one has no button')
	})

	await t.test('the actions of a message wait invisible and appear with the pointer and with the focus', async () => {
		const opacity = () => tab.locator('#act').evaluate((element) => globalThis.getComputedStyle(element.parentElement).opacity)
		await tab.mouse.move(1000, 800)
		assert.equal(await opacity(), '0')
		await tab.locator('#msg').hover()
		await tab.waitForFunction(() => globalThis.getComputedStyle(globalThis.document.querySelector('#act').parentElement).opacity === '1')
		await tab.mouse.move(1000, 800)
		await tab.locator('#act').focus()
		await tab.waitForFunction(() => globalThis.getComputedStyle(globalThis.document.querySelector('#act').parentElement).opacity === '1')
	})

	await t.test('the time keeps the zone it was given and the own message goes to the end', async () => {
		assert.match(await tab.locator('#msg time').innerText(), /14:03/)
		const own = await tab.locator('#own').boundingBox()
		const other = await tab.locator('#msg').boundingBox()
		assert.ok(own.width > 0 && other.width > 0)
		const bubble = await tab.locator('#own .ui-paint-solid').boundingBox()
		assert.ok(bubble.x + bubble.width > own.x + own.width - 60, 'the primary bubble sits at the end')
	})

	assert.deepEqual(errors, [])
	await context.close()
})
