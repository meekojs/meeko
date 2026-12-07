import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName, launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const disclosurePage = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const open = signal(true)
	const loose = signal(false)
</script>

<template>
	<main style="padding: 16px;">
		<div id="bound"><UIDisclosure summary="Enlazado" model:open="open"><p>Contenido enlazado</p></UIDisclosure></div>
		<p id="state">{open.value}</p>
		<button id="external" type="button" on:click="() => (open.value = !open.value)">Alternar</button>
		<div id="free"><UIDisclosure summary="Libre"><p>Contenido libre</p></UIDisclosure></div>
		<div id="initial"><UIDisclosure summary="Inicial" open><p>Contenido inicial</p></UIDisclosure></div>
		<div id="one"><UIDisclosure summary="Uno" name="group" model:open="loose"><p>Uno</p></UIDisclosure></div>
		<div id="two"><UIDisclosure summary="Dos" name="group" open><p>Dos</p></UIDisclosure></div>
		<p id="loose">{loose.value}</p>
	</main>
</template>
`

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

const isOpen = (tab, id) => tab.evaluate((root) => globalThis.document.querySelector(`#${root} details`).open, id)

test(`UIDisclosure in ${browserName}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/disclosure.meeko': disclosurePage, 'app/pages/disclosure.route.ts': route })
	const browser = await launchBrowser()
	t.after(() => browser.close())

	await t.test('the reader toggling the <details> updates the model, and the model opens and closes it', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/disclosure')
		assert.equal(await isOpen(tab, 'bound'), true)
		await tab.locator('#bound summary').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === 'false')
		assert.equal(await isOpen(tab, 'bound'), false)
		await tab.locator('#external').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#bound details')?.open === true)
		assert.equal(await tab.locator('#state').textContent(), 'true')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('without a model it still opens and closes, and starts open with the plain prop', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/disclosure')
		assert.equal(await isOpen(tab, 'initial'), true)
		assert.equal(await isOpen(tab, 'free'), false)
		await tab.locator('#free summary').click()
		assert.equal(await isOpen(tab, 'free'), true)
		await tab.locator('#initial summary').click()
		assert.equal(await isOpen(tab, 'initial'), false)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('a group by name: opening one closes the other, and the model of the closed one follows', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/disclosure')
		await tab.locator('#one summary').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#loose')?.textContent === 'true')
		assert.equal(await isOpen(tab, 'two'), false)
		await tab.locator('#two summary').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#loose')?.textContent === 'false')
		assert.equal(await isOpen(tab, 'one'), false)
		assert.deepEqual(errors, [])
		await context.close()
	})
})
