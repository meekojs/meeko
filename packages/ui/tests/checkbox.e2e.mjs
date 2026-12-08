import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName, launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const page = `<script lang="ts">
	import { signal } from '@meekojs/meeko'
	const mixed = signal(true)
	const all = signal(false)
</script>
<template>
	<main style="padding: 16px; display: grid; gap: 16px;">
		<UICheckbox label="Todo" model="all" bind:indeterminate="mixed.value" />
		<UICheckbox label="Fila" hideLabel />
		<button id="mix" type="button" on:click="() => (mixed.value = !mixed.value)">Alternar mixto</button>
	</main>
</template>
`

const state = (box) => box.evaluate((input) => ({ checked: input.checked, indeterminate: input.indeterminate, ariaChecked: input.getAttribute('aria-checked') }))

test(`UICheckbox indeterminate in ${browserName}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/checkbox.meeko': page, 'app/pages/checkbox.route.ts': route })
	const browser = await launchBrowser()
	t.after(() => browser.close())
	const tab = await browser.newPage()
	await tab.goto(origin + '/checkbox', { waitUntil: 'networkidle' })
	await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	const box = tab.getByRole('checkbox', { name: 'Todo' })

	await t.test('the prop sets the DOM property and aria-checked', async () => {
		assert.deepEqual(await state(box), { checked: false, indeterminate: true, ariaChecked: 'mixed' })
	})

	await t.test('a click resolves it as the native control does: checked, no longer mixed', async () => {
		await box.click()
		assert.deepEqual(await state(box), { checked: true, indeterminate: false, ariaChecked: null })
	})

	await t.test('the prop can put it back, and taking it away clears it', async () => {
		await tab.locator('#mix').click()
		assert.equal((await state(box)).indeterminate, false)
		await tab.locator('#mix').click()
		assert.deepEqual(await state(box), { checked: true, indeterminate: true, ariaChecked: 'mixed' })
		await tab.locator('#mix').click()
		assert.deepEqual(await state(box), { checked: true, indeterminate: false, ariaChecked: null })
	})

	await t.test('a hidden label is still the name of the control, takes no room, and the text is not painted', async () => {
		const row = tab.getByRole('checkbox', { name: 'Fila' })
		assert.equal(await row.count(), 1)
		const look = await row.evaluate((input) => {
			const text = [...input.closest('label').querySelectorAll('span')].find((span) => span.textContent === 'Fila')
			const box = text.getBoundingClientRect()
			return { wrapper: globalThis.getComputedStyle(text.parentElement).display, position: globalThis.getComputedStyle(text).position, width: box.width, height: box.height }
		})
		assert.deepEqual(look, { wrapper: 'contents', position: 'absolute', width: 1, height: 1 })
	})
})
