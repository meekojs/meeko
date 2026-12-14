import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName as engine, launchBrowser as launch } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const files = {
	'app/pages/tour.route.ts': "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n",
	'app/pages/tour.meeko': `<script lang="ts">
	const open = signal(false)
	const closed = signal('')
	const items = [
		{ title: 'Bienvenida' },
		{ target: '#first', title: 'Primero', description: 'El primer botón.' },
		{ target: '#hidden', title: 'Oculto' },
		{ target: '#far', title: 'Lejos' },
	]
</script>

<template>
	<main>
		<button id="open" type="button" on:click="() => (open.value = true)">Abrir</button>
		<button id="first" type="button">Uno</button>
		<button id="hidden" type="button" style="display: none">Dos</button>
		<p id="state">{closed.value}</p>
		<div style="height: 3000px"></div>
		<button id="far" type="button">Tres</button>
		<UITour model="open" storageKey="tour-test" bind:items="items" on:close="(reason, step) => (closed.value = reason + '|' + step)" />
	</main>
</template>
`,
}

test(`UITour in ${engine}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	const browser = await launch()
	t.after(() => browser.close())

	/** A first visit, where the tour opens by itself, or a later one with `seen`. */
	async function visit(context, { seen = false, ...options } = {}) {
		const session = await browser.newContext({ viewport: { width: 1000, height: 700 }, ...options })
		context.after(() => session.close())
		if (seen) await session.addInitScript(() => globalThis.localStorage.setItem('tour-test', '1'))
		const tab = await session.newPage()
		await tab.goto(origin + '/tour', { waitUntil: 'networkidle' })
		await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		return tab
	}
	const next = (tab) => tab.getByRole('button', { name: 'Siguiente' }).click()
	/** Waits until the highlight surrounds the element and the panel is whole inside the window, without covering it. */
	const highlights = (tab, selector) =>
		tab.waitForFunction((target) => {
			const [highlight, panel] = [...globalThis.document.querySelectorAll('dialog[open] > div')].map((element) => element.getBoundingClientRect())
			const element = globalThis.document.querySelector(target).getBoundingClientRect()
			const around = Math.abs(highlight.left - element.left + 6) < 1 && Math.abs(highlight.bottom - element.bottom - 6) < 1
			const inside = panel.left >= 0 && panel.top >= 0 && panel.right <= globalThis.innerWidth && panel.bottom <= globalThis.innerHeight
			const apart = panel.top >= element.bottom || panel.bottom <= element.top
			return around && inside && apart && element.top >= 0 && element.bottom <= globalThis.innerHeight
		}, selector)

	for (const [device, options] of [
		['desktop', {}],
		['phone', { viewport: { width: 360, height: 640 } }],
	]) {
		await t.test(`on a ${device} it opens on the first visit and goes over the visible elements to the end`, async (context) => {
			const tab = await visit(context, options)
			await tab.getByRole('dialog', { name: 'Bienvenida' }).getByText('1 de 3').waitFor()
			await next(tab)
			await highlights(tab, '#first')
			await tab.waitForFunction(() => globalThis.document.activeElement?.textContent === 'Primero')
			await next(tab)
			await tab.getByRole('dialog', { name: 'Lejos' }).getByText('3 de 3').waitFor()
			await highlights(tab, '#far')
			await tab.getByRole('button', { name: 'Entendido' }).click()
			await tab.getByRole('dialog').waitFor({ state: 'hidden' })
			assert.equal(await tab.locator('#state').textContent(), 'finish|3')
			await tab.reload({ waitUntil: 'networkidle' })
			await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
			assert.equal(await tab.getByRole('dialog').count(), 0, 'it does not open again')
		})
	}

	await t.test('a click outside does not close it, Escape does, the focus goes back and it starts over', async (context) => {
		const tab = await visit(context, { seen: true })
		await tab.locator('#open').click()
		await next(tab)
		await highlights(tab, '#first')
		await tab.mouse.click(5, 690)
		assert.equal(await tab.getByRole('dialog').count(), 1)
		await tab.keyboard.press('Escape')
		await tab.getByRole('dialog').waitFor({ state: 'hidden' })
		assert.equal(await tab.locator('#state').textContent(), 'dismiss|1')
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.id), 'open')
		await tab.locator('#open').click()
		await tab.getByRole('dialog', { name: 'Bienvenida' }).waitFor()
	})
})
