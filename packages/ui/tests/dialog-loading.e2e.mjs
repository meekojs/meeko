import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName as engine, launchBrowser, skipUnlessChromium } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const files = {
	'shared/note.ts': `interface Note { text: string }
export const noteSchema = { '~standard': { version: 1 as const, vendor: 'test', validate: (value: unknown) => ({ value: value as Note }), types: undefined as unknown as { input: Note; output: Note } } }
`,
	'server/api/note.get.ts': `import { defineApiRoute } from '@meekojs/meeko/server'
import { noteSchema } from '../../shared/note'
export default defineApiRoute({ auth: 'public', response: noteSchema, handler: () => ({ text: 'Nota' }) })
`,
	'app/components/NoteForm.meeko': `<script lang="ts">
	const note = await useApi('/api/note')
</script>

<template><input id="note" aria-label="Nota" bind:value="note.data.value.text" /></template>
`,
	'app/pages/dialogs.meeko': `<script lang="ts">
	const modal = signal(false)
	const drawer = signal(false)
	const eager = signal(false)
	const log = signal<string[]>([])
</script>

<template>
	<main>
		<button id="open-modal" type="button" on:click="() => (modal.value = true)">Modal</button>
		<button id="open-drawer" type="button" on:click="() => (drawer.value = true)">Panel</button>
		<button id="open-eager" type="button" on:click="() => (eager.value = true)">Sin lazy</button>
		<p id="log">{log.value.join()}</p>
		<UIModal title="Editar" model="modal" lazy on:ready="() => (log.value = [...log.value, 'modal'])">
			<NoteForm />
			<snippet name="footer" params="ready"><button id="save" type="button" bind:disabled="!ready">Guardar</button></snippet>
		</UIModal>
		<UIDrawer title="Detalle" model="drawer" lazy on:ready="() => (log.value = [...log.value, 'drawer'])">
			<NoteForm />
			<snippet name="loading"><p id="custom-loading">Espera…</p></snippet>
			<snippet name="footer" params="ready"><button id="apply" type="button" bind:disabled="!ready">Aplicar</button></snippet>
		</UIDrawer>
		<UIDrawer title="Nativo" lazy>
			<snippet name="trigger" params="id"><button id="open-native" type="button" command="show-modal" bind:commandfor="id">Nativo</button></snippet>
			<input id="native-first" aria-label="Nativo" />
		</UIDrawer>
		<UIModal title="Directo" model="eager"><input id="first" aria-label="Nombre" /></UIModal>
	</main>
</template>
`,
	'app/pages/dialogs.route.ts': "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n",
}

test(`dialogs that wait for their content in ${engine}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	const browser = await launchBrowser()
	t.after(() => browser.close())

	/** A page whose requests to the API wait for `answer`, with the status that it receives. */
	async function visit(viewport = { width: 1000, height: 700 }) {
		const context = await browser.newContext({ viewport })
		const tab = await context.newPage()
		const failures = []
		tab.on('pageerror', (error) => failures.push(error.message))
		const held = []
		let requests = 0
		await tab.route('**/api/note', async (route) => {
			requests++
			const status = await new Promise((done) => held.push(done))
			await route.fulfill({ status, json: status === 200 ? { text: 'Nota' } : { code: 'INTERNAL_ERROR' } })
		})
		await tab.goto(`${origin}/dialogs`, { waitUntil: 'networkidle' })
		await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		const answer = async (status = 200) => {
			while (!held.length) await tab.waitForTimeout(20)
			held.shift()(status)
		}
		return { context, tab, failures, answer, requests: () => requests }
	}
	const log = (tab) => tab.locator('#log').textContent()

	await t.test('a lazy modal opens at once with its loading state, then its content, and keeps it when it opens again', async () => {
		const { context, tab, failures, answer, requests } = await visit()
		assert.equal(requests(), 0, 'the page does not load the content of a closed dialog')
		assert.equal(await tab.locator('#note').count(), 0)
		await tab.locator('#open-modal').click()
		const dialog = tab.getByRole('dialog', { name: 'Editar' })
		await dialog.waitFor()
		await dialog.getByRole('status', { name: 'Cargando' }).waitFor()
		assert.equal(await tab.locator('#save').isDisabled(), true)
		assert.equal(await log(tab), '')
		await answer()
		await tab.locator('#note').waitFor()
		assert.equal(await tab.locator('#note').inputValue(), 'Nota')
		assert.equal(await dialog.getByRole('status').count(), 0)
		assert.equal(await tab.locator('#save').isDisabled(), false)
		assert.equal(await log(tab), 'modal')

		await tab.locator('#note').fill('Borrador')
		await tab.keyboard.press('Escape')
		await dialog.waitFor({ state: 'hidden' })
		await tab.locator('#open-modal').click()
		await dialog.waitFor()
		assert.equal(await tab.locator('#note').inputValue(), 'Borrador')
		assert.equal(requests(), 1)
		assert.equal(await log(tab), 'modal,modal')
		assert.deepEqual(failures, [])
		await context.close()
	})

	await t.test('a failed load offers to try again without losing the focus', async () => {
		const { context, tab, answer } = await visit()
		await tab.locator('#open-modal').click()
		await answer(500)
		const dialog = tab.getByRole('dialog', { name: 'Editar' })
		await dialog.getByRole('alert').waitFor()
		assert.equal(await tab.locator('#save').isDisabled(), true)
		await dialog.getByRole('button', { name: 'Reintentar' }).click()
		await dialog.getByRole('status', { name: 'Cargando' }).waitFor()
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.closest('dialog') !== null), true)
		await answer()
		await tab.locator('#note').waitFor()
		assert.equal(await dialog.getByRole('alert').count(), 0)
		assert.equal(await log(tab), 'modal')
		await context.close()
	})

	await t.test('a lazy drawer shows its own loading snippet', async () => {
		const { context, tab, failures, answer } = await visit({ width: 390, height: 700 })
		await tab.locator('#open-drawer').click()
		await tab.locator('#custom-loading').waitFor()
		assert.equal(await tab.locator('#apply').isDisabled(), true)
		await answer()
		await tab.locator('#note').waitFor()
		assert.equal(await tab.locator('#custom-loading').count(), 0)
		assert.equal(await log(tab), 'drawer')
		assert.deepEqual(failures, [])
		await context.close()
	})

	await t.test('a lazy drawer opened by its own trigger, without the model, mounts its content', { skip: skipUnlessChromium('command') }, async () => {
		const { context, tab, failures } = await visit()
		await tab.locator('#open-native').click()
		await tab.getByRole('dialog', { name: 'Nativo' }).waitFor()
		await tab.waitForFunction(() => globalThis.document.activeElement?.id === 'native-first')
		assert.deepEqual(failures, [])
		await context.close()
	})

	await t.test('without lazy the content is in the HTML and takes the focus as it opens', async () => {
		const html = await (await fetch(`${origin}/dialogs`)).text()
		assert.match(html, /id="first"/)
		assert.doesNotMatch(html, /id="note"/)
		const { context, tab } = await visit()
		await tab.locator('#open-eager').click()
		await tab.waitForFunction(() => globalThis.document.activeElement?.id === 'first')
		await context.close()
	})
})
