// `useModalParam` in a browser: the modal lives in the URL and its page is never mounted again, which would lose what is
// typed in it. The loader counts its runs: a shallow change of the URL asks the server for nothing.
import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName as engine, launchBrowser as launch } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const page = `<script server lang="ts">
	let runs = 0
	export const route = definePage({ render: 'ssr', load: () => ({ runs: ++runs }) })
</script>

<script lang="ts">
	const props = defineProps<{ data: { runs: number } }>()
	const modal = useModal()
	const note = signal('')
	const guard = () => note.value === '' || modal.confirm({ title: 'Descartar', confirmLabel: 'Sí, descartar', cancelLabel: 'Seguir' })
	const customer = useModalParam('cliente', { beforeDismiss: guard })
</script>

<template>
	<main style="padding: 16px;">
		<p id="runs">{props.data.runs}</p>
		<input id="filter" aria-label="Filtro" />
		<UIButton on:click="() => customer.show('42')">Abrir 42</UIButton>
		<div style="height: 3000px;" />
		<UIModal model="customer.open" title="Cliente" bind:beforeDismiss="guard">
			<p id="value">{customer.value.value}</p>
			<input aria-label="Nota" model="note" />
			<snippet name="footer">
				<UIButton on:click="() => customer.show('43')">Siguiente</UIButton>
				<UIButton on:click="() => customer.close()">Guardar</UIButton>
			</snippet>
		</UIModal>
	</main>
</template>
`

test(`useModalParam in ${engine}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/lista.meeko': page, 'app/pages/otra.meeko': '<template><main><h1>Otra</h1></main></template>' })
	const browser = await launch()
	t.after(() => browser.close())

	/** Runs `check` on a new tab at `path`, and then asserts that it logged no error. */
	const scenario = (name, path, check) =>
		t.test(name, async () => {
			const context = await browser.newContext({ viewport: { width: 1000, height: 700 } })
			const tab = await context.newPage()
			const errors = []
			tab.on('pageerror', (error) => errors.push(error.message))
			tab.on('console', (message) => message.type() === 'error' && !message.text().includes('404') && errors.push(message.text()))
			await tab.goto(origin + path, { waitUntil: 'networkidle' })
			await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
			const dialog = tab.getByRole('dialog', { name: 'Cliente' })
			await check(tab, {
				dialog,
				search: (expected) => tab.waitForFunction((value) => globalThis.location.search === value, expected, { timeout: 5_000 }),
				closed: () => dialog.waitFor({ state: 'hidden', timeout: 5_000 }),
			})
			assert.deepEqual(errors, [])
			await context.close()
		})

	await scenario('opening adds an entry that Back takes away, and the page keeps its state, its place and its data', '/lista', async (tab, { dialog, search, closed }) => {
		await tab.getByLabel('Filtro').fill('ana')
		const runs = await tab.locator('#runs').textContent()
		await tab.getByRole('button', { name: 'Abrir 42' }).click()
		await dialog.waitFor()
		await search('?cliente=42')
		await tab.evaluate(() => globalThis.scrollTo(0, 400))
		await tab.goBack()
		await closed()
		await search('')
		await tab.goForward()
		await dialog.waitFor()
		assert.equal(await tab.locator('#value').textContent(), '42')
		assert.deepEqual([await tab.getByLabel('Filtro').inputValue(), await tab.evaluate(() => globalThis.scrollY), await tab.locator('#runs').textContent()], ['ana', 400, runs])
	})

	await scenario('closing it from inside takes its entry away, also after changing the value', '/otra', async (tab, { dialog, search, closed }) => {
		await tab.goto(`${origin}/lista`, { waitUntil: 'networkidle' })
		await tab.getByRole('button', { name: 'Abrir 42' }).click()
		await tab.getByRole('button', { name: 'Siguiente' }).click()
		await search('?cliente=43')
		await dialog.getByRole('button', { name: 'Guardar' }).click()
		await closed()
		await search('')
		await tab.goBack()
		await tab.getByRole('heading', { name: 'Otra' }).waitFor()
	})

	await scenario('a link opens it, a reload keeps it and closing it stays on the page', '/lista?q=1&cliente=7', async (tab, { dialog, search, closed }) => {
		await dialog.waitFor()
		await tab.reload({ waitUntil: 'networkidle' })
		await dialog.waitFor()
		assert.equal(await tab.locator('#value').textContent(), '7')
		await tab.keyboard.press('Escape')
		await closed()
		await search('?q=1')
	})

	await scenario('Back asks beforeDismiss: no keeps the modal, its text and its URL; yes closes it', '/lista', async (tab, { dialog, search, closed }) => {
		await tab.getByRole('button', { name: 'Abrir 42' }).click()
		await dialog.getByLabel('Nota').fill('sin guardar')
		await tab.goBack()
		await tab.getByRole('button', { name: 'Seguir' }).click()
		await search('?cliente=42')
		assert.equal(await dialog.getByLabel('Nota').inputValue(), 'sin guardar')
		await tab.goBack()
		await tab.getByRole('button', { name: 'Sí, descartar' }).click()
		await closed()
		await search('')
	})

	await scenario('opened again right after closing it, it ends open with its URL', '/lista', async (tab, { dialog, search }) => {
		await tab.getByRole('button', { name: 'Abrir 42' }).click()
		await dialog.waitFor()
		await tab.evaluate(() => {
			const button = (text) => [...globalThis.document.querySelectorAll('button')].find((item) => item.textContent.trim() === text)
			button('Guardar').click()
			button('Siguiente').click()
		})
		await search('?cliente=43')
		assert.equal(await dialog.isVisible(), true)
	})
})
