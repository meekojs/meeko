import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName, launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const page = `<script lang="ts">
	const plans = [{ value: 'free', label: 'Gratis' }, { value: 'team', label: 'Equipo' }]
	const form = useForm({ initial: { email: '', day: '', plan: '', terms: false, news: false, hidden: false }, submit: () => undefined })
	const messages = { email: 'Falta el correo.', day: 'Falta la fecha.', plan: 'Elige un plan.', terms: 'Acepta las condiciones.', news: 'Activa los avisos.', hidden: 'Marca la casilla.' }
	async function send(event: SubmitEvent) {
		await form.submit(event)
		form.setErrors(messages)
	}
</script>

<template>
	<main style="padding: 16px">
		<button id="early" type="button" on:click="() => form.setErrors(messages)">Antes</button>
		<form novalidate on:submit="send">
			<UIFormErrors id="summary" bind:form="form" bind:labels="{ email: 'Correo' }" />
			<UIFieldGroup id="horizontal" layout="horizontal">
				<UIAutoField label="Correo" bind:field="form.field('email')" />
				<UIAutoField label="Fecha" control="date" bind:field="form.field('day')" />
			</UIFieldGroup>
			<UIRadioGroup required legend="Plan" description="Puedes cambiarlo." bind:options="plans" bind:field="form.field('plan')" />
			<UICheckbox required label="Condiciones" description="Léelas antes." bind:field="form.field('terms')" />
			<UISwitch label="Avisos" bind:field="form.field('news')" />
			<UIAutoField label="Oculta" bind:field="form.field('hidden')" />
			<button>Enviar</button>
		</form>
		<UICheckbox label="Propio" error="Mensaje propio." />
		<UICheckbox label="Ajeno" describedBy="other" bind:field="form.field('terms')" id="outside" />
		<UISlider label="Volumen" bind:showValue="(value) => value + ' %'" />
		<div style="display: grid; grid-template-columns: repeat(2, 200px)">
			<UIInput id="lone" />
			<UIInputGroup id="grouped"><snippet name="start">€</snippet><UIInput /></UIInputGroup>
		</div>
	</main>
</template>
`

test(`the messages of a form in ${browserName}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/messages.meeko': page })
	const browser = await launchBrowser()
	t.after(() => browser.close())
	const tab = await browser.newPage({ viewport: { width: 1000, height: 500 } })
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	await tab.goto(origin + '/messages', { waitUntil: 'networkidle' })
	await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	const form = tab.locator('form')
	const summary = tab.locator('#summary')
	const alerts = (text) => form.locator('[role=alert]:not(#summary)').filter({ hasText: text })
	/** The texts that `aria-describedby` points to. */
	const described = (locator) => locator.evaluate((element) => (element.getAttribute('aria-describedby') ?? '').split(' ').map((id) => globalThis.document.getElementById(id)?.textContent.trim()))

	await t.test('the summary waits for a submission, and the fields do not', async () => {
		await tab.locator('#early').click()
		assert.equal(await alerts('Falta el correo.').count(), 1)
		assert.equal(await summary.count(), 0)
	})

	await t.test('each control shows its message once and is described by it', async () => {
		for (const [control, message, texts] of [
			[form.getByRole('group', { name: 'Plan' }), 'Elige un plan.', ['Elige un plan.', 'Puedes cambiarlo.']],
			[form.getByRole('checkbox', { name: 'Condiciones', exact: true }), 'Acepta las condiciones.', ['Acepta las condiciones.', 'Léelas antes.']],
			[form.getByRole('switch', { name: 'Avisos', exact: true }), 'Activa los avisos.', ['Activa los avisos.']],
			[form.getByRole('checkbox', { name: 'Oculta' }), 'Marca la casilla.', ['Marca la casilla.']],
		]) {
			assert.equal(await alerts(message).count(), 1, message)
			assert.deepEqual(await described(control), texts, message)
		}
	})

	await t.test('error is a message of its own and marks the control; describedBy leaves the message to someone else', async () => {
		const own = tab.getByRole('checkbox', { name: 'Propio', exact: true })
		assert.equal(await own.getAttribute('aria-invalid'), 'true')
		assert.deepEqual(await described(own), ['Mensaje propio.'])
		assert.equal(await tab.locator('label:has(#outside) [role=alert]').count(), 0)
	})

	await t.test('after a submission the summary links to every field and gives it the focus', async () => {
		await form.getByRole('button', { name: 'Enviar' }).click()
		const links = summary.getByRole('link')
		assert.deepEqual(await links.allInnerTexts(), ['Correo: Falta el correo.', 'Falta la fecha.', 'Elige un plan.', 'Acepta las condiciones.', 'Activa los avisos.', 'Marca la casilla.'])
		for (const [index, label] of ['email', 'day', 'plan', 'terms', 'news', 'hidden'].entries()) {
			await links.nth(index).click()
			assert.ok(await tab.evaluate((path) => Boolean(globalThis.document.activeElement.closest(`[name="${path}"], [id$="-${path}"], fieldset:has([name="${path}"])`)), label), label)
		}
	})

	await t.test('fixing a field takes its line away', async () => {
		await form.getByRole('checkbox', { name: 'Condiciones' }).check()
		assert.equal(await summary.getByRole('link', { name: 'Acepta las condiciones.' }).count(), 0)
		assert.equal(await alerts('Acepta las condiciones.').count(), 0)
	})

	await t.test('a horizontal group puts the label beside its control, and above it on a narrow screen', async () => {
		const side = async () => {
			const label = await form.locator('#horizontal label').first().boundingBox()
			const control = await form.locator('#horizontal input').first().boundingBox()
			return { beside: label.x + label.width <= control.x, above: label.y + label.height <= control.y }
		}
		assert.deepEqual(await side(), { beside: true, above: false })
		await tab.setViewportSize({ width: 400, height: 700 })
		assert.deepEqual(await side(), { beside: false, above: true })
	})

	await t.test('a slider shows and says its formatted value', async () => {
		const slider = tab.getByRole('slider', { name: 'Volumen', exact: true })
		assert.equal(await slider.getAttribute('aria-valuetext'), '50 %')
		await slider.press('ArrowRight')
		assert.equal(await slider.getAttribute('aria-valuetext'), '51 %')
		assert.equal(await tab.getByText('51 %', { exact: true }).count(), 1)
	})

	await t.test('an input group is as tall as an input', async () => {
		const height = async (selector) => (await tab.locator(selector).boundingBox()).height
		assert.equal(await height('#grouped'), await height('#lone'))
	})

	assert.deepEqual(errors, [])
})
