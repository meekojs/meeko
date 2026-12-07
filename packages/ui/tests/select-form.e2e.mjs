// In the browser: a required <UISelect> or <UICombobox> that the form finds empty says why, a select commits its active
// option with Tab as a native one does, and a combobox goes back to its value when the form is reset.
import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser } from './helpers/browser.mjs'
import { startForms } from './helpers/forms-app.mjs'

const page = `<script lang="ts">
import { signal } from '@meekojs/meeko'
const plan = signal<string | null>(null)
const city = signal<string | null>(null)
const topics = signal<string[]>(['Diseño'])
const sent = signal(0)
</script>
<template>
<main id="contenido">
<form id="form" on:submit="(event) => { event.preventDefault(); sent.value++ }">
<UISelect id="plan" label="Plan" name="plan" required clearable placeholder="Elige" model="plan" bind:options="['Personal', 'Equipo', 'Empresa']" />
<UICombobox id="city" label="Ciudad" name="city" required searchable placeholder="Busca" model="city" bind:options="['Lima', 'Quito', 'Bogotá']" />
<UICombobox id="topics" label="Temas" name="topics" multiple model="topics" bind:options="['Diseño', 'Pruebas', 'Accesibilidad']" />
<button id="after" type="button">Después</button>
<button id="send" type="submit">Enviar</button>
<button id="reset" type="reset">Reiniciar</button>
<output id="values">{plan.value}|{city.value}|{topics.value.join()}</output>
<output id="sent">{sent.value}</output>
</form>
</main>
</template>`

test('a required select says why, Tab chooses its option, and a reset restores the combobox', { timeout: 180_000 }, async (context) => {
	const { origin } = await startForms(context, { port: 4736, page })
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
	const plan = tab.locator('#plan')
	const city = tab.locator('#city')
	const alerts = tab.getByRole('alert')
	const values = () => tab.locator('#values').textContent()

	// The form does not submit; each empty control says why, and says it to its trigger.
	await plan.focus()
	await tab.locator('#send').click()
	assert.equal(await tab.locator('#sent').textContent(), '0')
	assert.deepEqual(await alerts.allTextContents(), ['Elige una opción', 'Elige una opción'])
	for (const trigger of [plan, city]) {
		assert.equal(await trigger.getAttribute('aria-invalid'), 'true')
		const message = await alerts.nth((await trigger.getAttribute('id')) === 'plan' ? 0 : 1).getAttribute('id')
		assert.equal(await trigger.getAttribute('aria-describedby'), message)
	}
	// A value takes its message away.
	await plan.click()
	await tab.getByRole('option', { name: 'Equipo', exact: true }).click()
	assert.equal(await alerts.count(), 1)
	assert.equal(await plan.getAttribute('aria-invalid'), null)
	assert.equal(await plan.getAttribute('aria-describedby'), null)
	await tab.locator('[data-meeko-select-clear]').click()
	await tab.locator('#send').click()
	assert.equal(await alerts.count(), 2, 'the form asks again')
	await tab.locator('#reset').click()
	assert.equal(await alerts.count(), 0, 'a reset takes the errors away')

	// Tab commits the active option, as a native select does, and the focus moves on.
	await plan.focus()
	await tab.keyboard.press('Enter')
	await tab.keyboard.press('ArrowDown')
	await tab.keyboard.press('ArrowDown')
	await tab.keyboard.press('Tab')
	assert.equal(await values(), 'Empresa|null|Diseño')
	assert.equal(await plan.getAttribute('aria-expanded'), 'false')
	assert.notEqual(await tab.evaluate(() => globalThis.document.activeElement?.id), 'plan', 'Tab was not swallowed')

	// A reset sends every combobox back to its value, the search and the several values included.
	await city.fill('qui')
	await tab.getByRole('option', { name: 'Quito', exact: true }).click()
	const topics = tab.locator('#topics')
	await topics.click()
	await tab.getByRole('option', { name: 'Pruebas', exact: true }).click()
	assert.equal(await values(), 'Empresa|Quito|Diseño,Pruebas')
	await tab.keyboard.press('Escape')
	await tab.locator('#reset').click()
	assert.equal(await values(), 'null|null|Diseño')
	assert.equal(await city.inputValue(), '')
	assert.deepEqual(errors, [])
})
