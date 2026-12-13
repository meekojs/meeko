import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import test from 'node:test'

import { launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

// A creatable combobox that adds what is created to its options and chooses it, as an application would.
const creatablePage = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const people = signal(['Álvaro', 'Beatriz'])
	const person = signal<string | null>(null)
	const created = signal<string[]>([])
	function add(text: string) {
		created.value = [...created.value, text]
		people.value = [...people.value, text]
		person.value = text
	}
</script>

<template>
	<main style="padding: 24px; max-width: 420px;">
		<UICombobox searchable creatable label="Persona" placeholder="Busca o crea" model="person" bind:options="people.value" on:create="add" />
		<p id="person">{person.value ?? ''}</p>
		<p id="created">{created.value.join('|')}</p>
	</main>
</template>
`

// What the visual review looks at: a count in a toggle group, a text area that stops growing and a date picker in a field that a grid stretches.
const showcasePage = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const channel = signal<string | undefined>('web')
	const channels = [{ value: 'web', label: 'Tienda web', count: 4 }, { value: 'shop', label: 'Tienda física', count: 128 }, { value: 'phone', label: 'Teléfono' }]
	const notes = signal('uno\\ndos\\ntres\\ncuatro\\ncinco\\nseis\\nsiete\\nocho')
	const date = signal('')
	const person = signal<string | null>(null)
</script>

<template>
	<main style="padding: 24px; display: grid; gap: 24px; max-width: 640px;">
		<UIToggleGroup label="Canal" model:value="channel" bind:items="channels" />
		<UITextarea autoGrow bind:maxRows="3" aria-label="Notas" model="notes" />
		<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
			<div style="height: 128px; border: 1px dashed gray;">Columna más alta</div>
			<UIField label="Fecha" id="date-field"><snippet name="default" params="id"><UIDatePicker bind:id="id" model="date" /></snippet></UIField>
		</div>
		<UICombobox searchable creatable label="Persona" placeholder="Busca o crea" model="person" bind:options="['Álvaro', 'Beatriz']" />
	</main>
</template>
`

test('UICombobox creatable, UIToggleGroup count and UITextarea maxRows in Chromium', { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/creatable.meeko': creatablePage, 'app/pages/creatable.route.ts': route, 'app/pages/showcase.meeko': showcasePage, 'app/pages/showcase.route.ts': route })
	const browser = await launchBrowser()
	t.after(() => browser.close())

	const open = async (path, options = {}) => {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options })
		const tab = await context.newPage()
		const errors = []
		tab.on('pageerror', (error) => errors.push(error.message))
		await tab.goto(origin + path, { waitUntil: 'networkidle' })
		await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		return { context, errors, tab }
	}
	const options = (tab) => tab.getByRole('option').allTextContents()

	await t.test('creatable with the keyboard: the entry is last, Enter creates, and the application chooses it', async () => {
		const { context, errors, tab } = await open('/creatable')
		const box = tab.getByRole('combobox', { name: 'Persona' })
		await box.click()
		await box.pressSequentially('Car')
		assert.deepEqual(await options(tab), ['Crear «Car»'])
		await tab.keyboard.press('Enter')
		await tab.waitForFunction(() => globalThis.document.querySelector('#created')?.textContent === 'Car')
		assert.equal(await tab.locator('#person').textContent(), 'Car')
		assert.equal(await box.inputValue(), 'Car', 'the field shows what the application chose')
		await box.fill('')
		await box.pressSequentially('ál')
		assert.deepEqual(await options(tab), ['Álvaro', 'Crear «ál»'])
		await tab.keyboard.press('ArrowDown')
		await tab.keyboard.press('ArrowDown')
		await tab.keyboard.press('Enter')
		await tab.waitForFunction(() => globalThis.document.querySelector('#created')?.textContent === 'Car|ál')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('creatable with the pointer, and no entry for a label that exists', async () => {
		const { context, errors, tab } = await open('/creatable')
		const box = tab.getByRole('combobox', { name: 'Persona' })
		await box.click()
		await box.pressSequentially('beatriz')
		assert.deepEqual(await options(tab), ['Beatriz'], 'the very label, without case, is not created twice')
		await box.fill('')
		await box.pressSequentially('Zoe')
		await tab.getByRole('option', { name: 'Crear «Zoe»' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#person')?.textContent === 'Zoe')
		assert.equal(await tab.getByRole('combobox', { name: 'Persona' }).getAttribute('aria-expanded'), 'false', 'it closes')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('screenshots: count, maxRows, creatable and a date picker in a stretched field, light and dark, wide and narrow', async () => {
		await mkdir('/tmp/meeko-issues/shots', { recursive: true })
		for (const scheme of ['light', 'dark'])
			for (const width of [1280, 390]) {
				const { context, errors, tab } = await open('/showcase', { colorScheme: scheme, viewport: { width, height: 900 }, reducedMotion: 'reduce' })
				const area = tab.getByRole('textbox', { name: 'Notas' })
				const heights = await area.evaluate((element) => ({ box: element.getBoundingClientRect().height, scroll: element.scrollHeight, line: parseFloat(globalThis.getComputedStyle(element).lineHeight) }))
				assert.ok(heights.scroll > heights.box, `eight lines do not fit in three: it scrolls ${JSON.stringify(heights)}`)
				assert.ok(heights.box < heights.line * 4.5, JSON.stringify(heights))
				// The date picker keeps its box and its icon inside the field that the row stretches.
				const geometry = await tab.evaluate(() => {
					const picker = globalThis.document.querySelector('#date-field')
					const field = picker.closest('[class*=grid]')
					const trigger = field.querySelector('[data-date-picker-trigger], button')
					const box = picker.getBoundingClientRect()
					const icon = trigger.getBoundingClientRect()
					return { field: field.getBoundingClientRect().height, input: box.height, iconTop: icon.top - box.top, iconBottom: box.bottom - icon.bottom }
				})
				assert.ok(geometry.iconTop >= -1 && geometry.iconBottom >= -1, JSON.stringify(geometry))
				const combo = tab.getByRole('combobox', { name: 'Persona' })
				await combo.click()
				await combo.pressSequentially('Zoe')
				await tab.screenshot({ path: `/tmp/meeko-issues/shots/inputs-${scheme}-${width}.png` })
				assert.deepEqual(errors, [])
				await context.close()
			}
	})
})
