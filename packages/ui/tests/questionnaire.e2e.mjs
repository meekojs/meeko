// UIQuestionnaire in Chromium: without JavaScript it is a form with every question on the page that the browser validates and
// sends; with it, a wizard that shows one question at a time, validates the required ones before moving on, moves the focus
// to the heading of the new question, announces the progress, skips, goes back, and ends in an editable summary.
import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName, launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const page = (attributes) => `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const items = [
		{ name: 'role', title: '¿Cuál es tu rol?', description: 'Elige el que más se parezca.', type: 'single', options: ['Diseño', { value: 'dev', label: 'Ingeniería' }], required: true },
		{ name: 'tools', title: '¿Qué herramientas usas?', type: 'multiple', options: ['Figma', 'Git', { value: 'linear', label: 'Linear' }], skippable: true },
		{ name: 'notes', title: '¿Algo más?', type: 'text', multiline: true, skippable: true },
		{ name: 'mail', title: 'Correo', description: 'Para responderte.', type: 'text', inputType: 'email', required: true },
	]
	const answers = signal<Record<string, string | readonly string[]>>({})
	const step = signal(0)
	const sent = signal('')
	const submits = signal(0)
	function done(value: unknown) {
		submits.value += 1
		sent.value = JSON.stringify(value)
	}
</script>

<template>
	<main style="padding: 24px; display: grid; gap: 12px; max-width: 560px;">
		<UIQuestionnaire id="q" label="Alta" bind:items="items" model:answers="answers" model:step="step" ${attributes} on:submit="done" />
		<p id="answers">{JSON.stringify(answers.value)}</p>
		<p id="step">{step.value}</p>
		<p id="sent">{sent.value}|{submits.value}</p>
		<button id="fill" type="button" on:click="() => (answers.value = { role: 'Diseño', mail: 'x@y.zz' })">Rellenar</button>
		<button id="go" type="button" on:click="() => (step.value = 3)">Ir a la última</button>
	</main>
</template>
`

const launch = () => launchBrowser()

async function visit(browser, origin, path, options = {}) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options })
	const tab = await context.newPage()
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
	})
	await tab.goto(origin + path, { waitUntil: 'networkidle' })
	if (options.javaScriptEnabled !== false) await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	return { context, errors, tab }
}

/** Which questions are on screen, by position. */
const shown = (tab) => tab.evaluate(() => [...globalThis.document.querySelectorAll('#q [data-questionnaire-question]')].flatMap((section, index) => (globalThis.getComputedStyle(section).display === 'none' ? [] : [index])))
/** The text of the heading that has the focus, or `undefined` if the focus is somewhere else. */
const settled = (tab) => tab.evaluate(() => new Promise((resolve) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve))))
const focusedTitle = async (tab) => {
	await settled(tab)
	return tab.evaluate(() => (globalThis.document.activeElement?.hasAttribute('data-questionnaire-title') ? globalThis.document.activeElement.textContent.replace(/\s+/g, ' ').trim() : undefined))
}
/** The `name` of the control that has the focus. */
const focusedName = async (tab) => {
	await settled(tab)
	return tab.evaluate(() => globalThis.document.activeElement?.getAttribute('name'))
}
const status = (tab) =>
	tab
		.locator('#q [role="status"]')
		.textContent()
		.then((text) => text.trim())
const next = (tab) => tab.getByRole('button', { name: 'Siguiente' })
const answers = (tab) => tab.locator('#answers').textContent()

test(`UIQuestionnaire in ${browserName}`, { timeout: 420_000 }, async (t) => {
	const { origin } = await createNativeApp(t, {
		'app/pages/plain.meeko': page(''),
		'app/pages/plain.route.ts': route,
		'app/pages/summary.meeko': page('summary'),
		'app/pages/summary.route.ts': route,
		'app/pages/native.meeko': page('action="/received" method="get"'),
		'app/pages/native.route.ts': route,
		'app/pages/received.meeko': '<template><main><h1 id="received">Recibido</h1></main></template>\n',
		'app/pages/received.route.ts': route,
	})
	const browser = await launch()
	t.after(() => browser.close())

	await t.test('without JavaScript every question is on the page, the browser validates the required ones and sends the form', async () => {
		const { context, tab } = await visit(browser, origin, '/native', { javaScriptEnabled: false })
		assert.deepEqual(await shown(tab), [0, 1, 2, 3])
		assert.equal(await tab.locator('#q button').count(), 1, 'only the submit button')
		assert.equal(await tab.locator('#q progress').count(), 0)
		await tab.getByRole('button', { name: 'Enviar' }).click()
		assert.equal(new URL(tab.url()).pathname, '/native', 'the required radios stop the submit')
		assert.equal(await tab.evaluate(() => globalThis.document.querySelector('#q input[name="role"]').validity.valueMissing), true)
		await tab.getByLabel('Ingeniería').check()
		await tab.getByLabel('Git').check()
		await tab.getByLabel('Linear').check()
		await tab.getByLabel('¿Algo más?').fill('Sí: todo')
		await tab.getByLabel('Correo').fill('a@b.co')
		await tab.getByRole('button', { name: 'Enviar' }).click()
		await tab.waitForURL(/\/received\?/)
		const query = [...new URL(tab.url()).searchParams.entries()]
		assert.deepEqual(query, [
			['role', 'dev'],
			['tools', 'Git'],
			['tools', 'linear'],
			['notes', 'Sí: todo'],
			['mail', 'a@b.co'],
		])
		await context.close()
	})

	await t.test('with JavaScript it asks one question at a time, with the progress, and does not move on without a required answer', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/plain')
		assert.deepEqual(await shown(tab), [0])
		assert.equal(await status(tab), 'Pregunta 1 de 4')
		const bar = tab.locator('#q progress')
		assert.equal(await bar.getAttribute('value'), '1')
		assert.equal(await bar.getAttribute('max'), '4')
		assert.equal(await bar.getAttribute('aria-valuetext'), 'Pregunta 1 de 4')
		assert.equal(await tab.getByRole('button', { name: 'Anterior' }).count(), 0, 'nothing before the first')
		assert.equal(await tab.getByRole('button', { name: 'Saltar' }).count(), 0, 'a required question cannot be skipped')
		assert.equal(await tab.locator('#q').evaluate((form) => form.noValidate), true, 'the script validates, not the browser')
		await next(tab).click()
		const alert = tab.locator('#q [role="alert"]')
		assert.equal((await alert.textContent()).trim(), 'Esta pregunta es obligatoria.')
		assert.deepEqual(await shown(tab), [0], 'it stays on the question')
		assert.equal(await focusedName(tab), 'role', 'the focus goes to its first control')
		const group = tab.getByRole('group', { name: '¿Cuál es tu rol?' })
		assert.match((await group.getAttribute('aria-describedby')) ?? '', /\S+ \S+/, 'the help and the error are joined to the group')
		assert.deepEqual(await tab.locator('#q input[name="role"]').evaluateAll((radios) => radios.map((radio) => radio.getAttribute('aria-invalid'))), ['true', 'true'], 'the radios are invalid, as the checkboxes and the fields are')
		await tab.getByLabel('Ingeniería').check()
		assert.equal(await alert.count(), 0, 'answering clears the error')
		assert.equal(await tab.locator('#q input[name="role"][aria-invalid]').count(), 0, 'and so does the invalid state of the radios')
		assert.equal(await answers(tab), '{"role":"dev"}')
		await next(tab).click()
		assert.deepEqual(await shown(tab), [1])
		assert.equal(await focusedTitle(tab), '¿Qué herramientas usas? (Opcional)', 'the focus goes to the heading of the new question')
		assert.equal(await status(tab), 'Pregunta 2 de 4')
		assert.equal(await bar.getAttribute('value'), '2')
		assert.equal(await tab.getByRole('button', { name: 'Anterior' }).count(), 1)
		assert.equal(await tab.getByRole('button', { name: 'Saltar' }).count(), 1)
		await tab.getByLabel('Linear').check()
		await tab.getByLabel('Figma').check()
		assert.equal(await answers(tab), '{"role":"dev","tools":["Figma","linear"]}', 'the options in the order of the options')
		await tab.getByRole('button', { name: 'Anterior' }).click()
		assert.deepEqual(await shown(tab), [0])
		assert.equal(await focusedTitle(tab), '¿Cuál es tu rol?')
		assert.equal(await tab.getByLabel('Ingeniería').isChecked(), true, 'going back keeps the answer')
		await next(tab).click()
		await next(tab).click()
		assert.deepEqual(await shown(tab), [2])
		await tab.getByLabel('¿Algo más?').fill('Un texto')
		await tab.getByRole('button', { name: 'Saltar' }).click()
		assert.deepEqual(await shown(tab), [3])
		assert.equal(await answers(tab), '{"role":"dev","tools":["Figma","linear"]}', 'skipping drops what was written')
		assert.equal(await tab.getByRole('button', { name: 'Siguiente' }).count(), 0, 'on the last question the button sends')
		assert.equal(await tab.getByRole('button', { name: 'Enviar' }).count(), 1)
		assert.equal(await tab.getByRole('button', { name: 'Saltar' }).count(), 0)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('a text question shows its error as a field, Enter acts like the button, and the answers are sent without the skipped ones', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/plain')
		await tab.getByLabel('Diseño').check()
		await tab.locator('#go').click()
		assert.deepEqual(await shown(tab), [3])
		const mail = tab.getByLabel('Correo')
		await mail.press('Enter')
		const problem = tab.locator('#q [role="alert"]')
		assert.equal((await problem.textContent()).trim(), 'Esta pregunta es obligatoria.')
		assert.equal(await mail.getAttribute('aria-invalid'), 'true')
		assert.match((await mail.getAttribute('aria-describedby')) ?? '', /\S+ \S+/, 'the help and the error')
		assert.equal(await focusedName(tab), 'mail', 'the focus goes to the field')
		assert.equal(await tab.locator('#sent').textContent(), '|0', 'nothing was sent')
		assert.deepEqual(await shown(tab), [3])
		await mail.fill('a@b.co')
		assert.equal(await problem.count(), 0, 'typing clears the error')
		await mail.press('Enter')
		await tab.waitForFunction(() => globalThis.document.querySelector('#sent')?.textContent.endsWith('|1'))
		assert.equal(await tab.locator('#sent').textContent(), '{"role":"Diseño","mail":"a@b.co"}|1')
		assert.equal(new URL(tab.url()).pathname, '/plain', 'without an action the page is not left')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('submitting with an earlier required question unanswered goes back to it', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/plain')
		await tab.locator('#go').click()
		await tab.getByLabel('Correo').fill('a@b.co')
		await tab.getByRole('button', { name: 'Enviar' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#step')?.textContent === '0')
		assert.deepEqual(await shown(tab), [0])
		assert.equal((await tab.locator('#q [role="alert"]').textContent()).trim(), 'Esta pregunta es obligatoria.')
		assert.equal(await focusedName(tab), 'role')
		assert.equal(await tab.locator('#sent').textContent(), '|0')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the model can fill the answers and move the step from outside', async () => {
		const { context, tab } = await visit(browser, origin, '/plain')
		await tab.locator('#fill').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#q input[name="role"]').checked)
		assert.equal(await tab.getByLabel('Diseño').isChecked(), true)
		await tab.locator('#go').click()
		assert.deepEqual(await shown(tab), [3])
		assert.equal(await tab.getByLabel('Correo').inputValue(), 'x@y.zz')
		await tab.getByRole('button', { name: 'Enviar' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#sent')?.textContent.endsWith('|1'))
		assert.equal(await tab.locator('#sent').textContent(), '{"role":"Diseño","mail":"x@y.zz"}|1')
		await context.close()
	})

	await t.test('a summary lists the answers, lets the reader edit one and come straight back, and sends', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/summary')
		await tab.getByLabel('Diseño').check()
		await next(tab).click()
		await tab.getByRole('button', { name: 'Saltar' }).click()
		await tab.getByRole('button', { name: 'Saltar' }).click()
		await tab.getByLabel('Correo').fill('a@b.co')
		assert.equal(await tab.getByRole('button', { name: 'Siguiente' }).count(), 1, 'with a summary the last question is not the last step')
		await next(tab).click()
		assert.equal(await focusedTitle(tab), 'Revisa tus respuestas')
		assert.equal(await status(tab), 'Revisa tus respuestas')
		assert.equal(await tab.locator('#q progress').getAttribute('value'), '4')
		const rows = await tab.locator('#q dl > div').evaluateAll((list) => list.map((row) => [row.querySelector('dt').textContent.trim(), row.querySelector('dd').textContent.trim()]))
		assert.deepEqual(rows, [
			['¿Cuál es tu rol?', 'Diseño'],
			['¿Qué herramientas usas?', 'Sin responder'],
			['¿Algo más?', 'Sin responder'],
			['Correo', 'a@b.co'],
		])
		assert.equal(
			await tab
				.getByRole('button', { name: 'Editar: ¿Cuál es tu rol?' })
				.textContent()
				.then((text) => text.trim()),
			'Editar',
		)
		await tab.getByRole('button', { name: 'Editar: ¿Cuál es tu rol?' }).click()
		assert.deepEqual(await shown(tab), [0])
		assert.equal(await focusedTitle(tab), '¿Cuál es tu rol?')
		await tab.getByLabel('Ingeniería').check()
		await next(tab).click()
		assert.equal(await focusedTitle(tab), 'Revisa tus respuestas', 'editing goes back to the summary, not to the next question')
		assert.equal(
			await tab
				.locator('#q dl > div dd')
				.first()
				.textContent()
				.then((text) => text.trim()),
			'Ingeniería',
		)
		await tab.getByRole('button', { name: 'Enviar' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#sent')?.textContent.endsWith('|1'))
		assert.equal(await tab.locator('#sent').textContent(), '{"role":"dev","mail":"a@b.co"}|1')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('with an action the form is sent natively once it is valid, and the submit event is emitted', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/native')
		await tab.getByRole('button', { name: 'Siguiente' }).click()
		assert.equal(new URL(tab.url()).pathname, '/native')
		await tab.getByLabel('Diseño').check()
		await tab.getByRole('button', { name: 'Siguiente' }).click()
		await tab.getByLabel('Git').check()
		await tab.getByRole('button', { name: 'Siguiente' }).click()
		await tab.getByLabel('¿Algo más?').fill('hola')
		await tab.getByRole('button', { name: 'Siguiente' }).click()
		await tab.getByLabel('Correo').fill('a@b.co')
		await tab.getByRole('button', { name: 'Enviar' }).click()
		await tab.waitForURL(/\/received\?/)
		const query = [...new URL(tab.url()).searchParams.entries()]
		assert.deepEqual(
			query,
			[
				['role', 'Diseño'],
				['tools', 'Git'],
				['notes', 'hola'],
				['mail', 'a@b.co'],
			],
			'the fields of the questions that were hidden went too',
		)
		assert.deepEqual(errors, [])
		await context.close()
	})
})
