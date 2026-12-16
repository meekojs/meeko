import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

/** A long form with a combobox below the visible part: its hidden `sr-only` status is positioned, unlike its field. */
const longForm = (component, attributes) => `<script lang="ts">
	import { signal } from '@meekojs/meeko'
	const open = signal(false)
</script>

<template>
	<button id="open" type="button" on:click="() => (open.value = true)">Abrir</button>
	<${component} model="open" title="Datos" ${attributes}>
		<div style="height: 120vh"></div>
		<UICombobox label="Proyectos" bind:options="['Uno', 'Dos']" />
	</${component}>
</template>
`

const files = {
	'app/pages/modal-scroll.route.ts': route,
	'app/pages/modal-scroll.meeko': longForm('UIModal', ''),
	'app/pages/drawer-scroll.route.ts': route,
	'app/pages/drawer-scroll.meeko': longForm('UIDrawer', ''),
}

test('only the body of a modal and of a drawer scrolls, also with hidden positioned content in it', { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	const browser = await launchBrowser()
	t.after(() => browser.close())

	for (const [component, path] of [
		['UIModal', 'modal-scroll'],
		['UIDrawer', 'drawer-scroll'],
	]) {
		await t.test(`<${component}> does not scroll as a whole`, async (context) => {
			const page = await browser.newPage({ viewport: { width: 1280, height: 600 } })
			context.after(() => page.close())
			await page.goto(`${origin}/${path}`, { waitUntil: 'networkidle' })
			await page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
			await page.locator('#open').click()
			const dialog = page.locator('dialog[open]')
			await dialog.waitFor()
			await dialog.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished.catch(() => {}))))
			const { clientHeight, scrollHeight } = await dialog.evaluate((element) => ({ clientHeight: element.clientHeight, scrollHeight: element.scrollHeight }))
			assert.equal(scrollHeight, clientHeight, 'the dialog has no scroll bar of its own')
		})
	}
})
