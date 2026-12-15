// In the browser: a control inside a UIField is described by it also after hydration, the arrow of a searchable combobox
// opens and closes its list with the pointer only, a select without options says so, and a file input takes what is chosen or
// dropped through `accept` and `max`.
import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser } from './helpers/browser.mjs'
import { startForms } from './helpers/forms-app.mjs'

const page = `<script lang="ts">
import { signal } from '@meekojs/meeko'
const city = signal<string | null>('Lima')
const taken = signal('')
const rejected = signal('')
</script>
<template>
<main id="contenido">
<UIField id="currency" label="Moneda" hint="Tres letras"><UIInput id="currency" /></UIField>
<UICombobox id="city" label="Ciudad" searchable clearable model="city" bind:options="['Lima', 'Quito', 'Bogotá']" />
<UISelect id="empty" label="Número" placeholder="Elige" bind:options="[]" emptyText="Elige primero una oferta" />
<UIFileInput id="photos" label="Subir fotos" accept="image/*" multiple bind:max="2" on:select="(files) => (taken.value = files.map((file) => file.name).join())" on:reject="(files) => (rejected.value = files.map((item) => item.reason).join())" />
<output id="taken">{taken.value}</output>
<output id="rejected">{rejected.value}</output>
</main>
</template>`

test('after hydration a field describes its control, the combobox arrow toggles by pointer, and a file input filters what it gets', { timeout: 180_000 }, async (context) => {
	const { origin } = await startForms(context, { port: 4738, page })
	const browser = await launchBrowser()
	context.after(() => browser.close())
	const tab = await browser.newPage()
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text())
	})
	await tab.goto(origin, { waitUntil: 'networkidle' })
	await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)

	// The hint reaches the control without it asking for `describedBy`.
	assert.equal(await tab.locator('#currency').getAttribute('aria-describedby'), 'currency-hint')

	// The arrow: hidden from readers and from Tab, it opens and closes the list with the pointer.
	const city = tab.locator('#city')
	const arrow = tab.locator('[data-meeko-select-arrow]')
	assert.equal(await arrow.getAttribute('aria-hidden'), 'true')
	await arrow.click()
	assert.equal(await city.getAttribute('aria-expanded'), 'true')
	await arrow.click()
	assert.equal(await city.getAttribute('aria-expanded'), 'false')
	const clear = tab.locator('[data-meeko-select-clear]')
	const [clearBox, arrowBox] = await Promise.all([clear.boundingBox(), arrow.boundingBox()])
	assert.ok(clearBox && arrowBox && clearBox.x + clearBox.width <= arrowBox.x + 1, 'the clear button sits before the arrow, not over it')
	await city.focus()
	await tab.keyboard.press('Tab')
	assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.hasAttribute('data-meeko-select-arrow')), false, 'Tab skips the arrow')

	// A select without options says so instead of opening an empty box.
	await tab.locator('#empty').click()
	assert.equal(await tab.locator('[data-meeko-select-empty]').textContent(), 'Elige primero una oferta')
	await tab.keyboard.press('Escape')

	// What is chosen is filtered by `accept` and `max`, and so is what is dropped.
	const photos = tab.locator('#photos')
	const png = (name) => ({ name, mimeType: 'image/png', buffer: Buffer.from('x') })
	await photos.setInputFiles([png('a.png'), { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }])
	assert.equal(await tab.locator('#taken').textContent(), 'a.png')
	assert.equal(await tab.locator('#rejected').textContent(), 'type')
	await tab.evaluate(() => {
		const transfer = new globalThis.DataTransfer()
		for (const name of ['b.png', 'c.png', 'd.png']) transfer.items.add(new File(['x'], name, { type: 'image/png' }))
		globalThis.document.querySelector('#photos')?.dispatchEvent(new globalThis.DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
	})
	assert.equal(await tab.locator('#taken').textContent(), 'b.png,c.png')
	assert.equal(await tab.locator('#rejected').textContent(), 'max')
	assert.deepEqual(errors, [])
})
