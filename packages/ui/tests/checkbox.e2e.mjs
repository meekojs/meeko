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
		<div id="choices" style="width: 260px">
			<UICheckbox label="Corta" />
			<UISwitch label="Corto" />
			<UICheckbox label="Una etiqueta que ocupa varias líneas en este ancho" description="Con una descripción debajo que también ocupa varias." />
			<UISwitch label="Un interruptor que ocupa varias líneas en este ancho" description="Con una descripción debajo que también ocupa varias." />
			<UIRadioGroup legend="Plan" bind:options="[{ value: 'a', label: 'Una opción que ocupa varias líneas en un ancho tan pequeño' }]" />
		</div>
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

	await t.test('a hidden label is the aria-label of the control and is not in the DOM as text', async () => {
		const row = tab.getByRole('checkbox', { name: 'Fila' })
		assert.equal(await row.count(), 1)
		const look = await row.evaluate((input) => ({ ariaLabel: input.getAttribute('aria-label'), text: input.closest('label').textContent.trim(), wrapper: globalThis.getComputedStyle(input.nextElementSibling).display }))
		assert.deepEqual(look, { ariaLabel: 'Fila', text: '', wrapper: 'contents' })
	})

	await t.test('a checkbox, a switch and a radio sit next to the first line of their text, short or long', async () => {
		const rows = await tab.locator('#choices label').evaluateAll((labels) =>
			labels.map((label) => {
				const middle = ({ top, height }) => top + height / 2
				const input = label.querySelector('input')
				const range = globalThis.document.createRange()
				range.selectNodeContents(input.nextElementSibling)
				const lines = range.getClientRects()
				return { text: label.textContent.trim().slice(0, 20), offset: middle(input.getBoundingClientRect()) - middle([...lines].find((line) => line.height < 30)), row: label.getBoundingClientRect().height, beside: input.getBoundingClientRect().right <= lines[0].left }
			}),
		)
		assert.equal(rows.length, 5)
		for (const { text, offset, beside } of rows) {
			assert.ok(Math.abs(offset) <= 1.5, `${text}: ${offset}`)
			assert.ok(beside, `${text}: the text does not wrap under its input`)
		}
		assert.ok(rows[2].row > rows[0].row * 1.5, 'the long text takes several lines')
	})
})
