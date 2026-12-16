import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName as engine, launchBrowser, skipUnlessChromium } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'
import { noteFiles, visitNotePage } from './helpers/note-fixture.mjs'

const files = {
	...noteFiles,
	'app/pages/dialogs.meeko': `<script lang="ts">
	const modal = signal(false)
	const drawer = signal(false)
	const eager = signal(false)
	const form = signal(false)
	const draft = signal('')
	const custom = signal(false)
	const log = signal<string[]>([])
	const modals = useModal()
	function closeForm() {
		form.value = false
		draft.value = ''
	}
	async function openLate() {
		const result = await modals.open('ModalLate', {}).catch(() => 'failed')
		log.value = [...log.value, String(result)]
	}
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
		<button id="open-form" type="button" on:click="() => (form.value = true)">Formulario</button>
		<button id="open-custom" type="button" on:click="() => (custom.value = true)">Carga propia</button>
		<button id="open-late" type="button" on:click="openLate">Con useModal</button>
		<UIModal title="Nuevo" model="form" on:close="closeForm">
			<form if:when="form.value" id="draft-form">
				<input id="draft" aria-label="Borrador" model="draft" />
				<select id="kind" aria-label="Tipo"><option>Uno</option><option>Dos</option></select>
				<p id="echo">{draft.value || 'Vacío'}</p>
			</form>
			<snippet name="footer"><button id="cancel" type="button" on:click="closeForm">Cancelar</button></snippet>
		</UIModal>
		<UIModal title="Propia" model="custom" lazy>
			<NoteForm />
			<snippet name="loading"><p id="custom-modal-loading">Un momento…</p></snippet>
		</UIModal>
		<UIModal title="Directo" model="eager"><input id="first" aria-label="Nombre" /></UIModal>
	</main>
</template>
`,
	'app/components/ModalLate.meeko': `<script lang="ts">
	const modal = useModalInstance<string>()
	const note = await useApi('/api/note')
</script>

<template><UIModal title="Tardío"><input id="late" aria-label="Nota" bind:value="note.data.value.text" /><button id="late-save" type="button" on:click="() => modal.close('saved')">Guardar</button></UIModal></template>
`,
	'app/pages/dialogs.route.ts': "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n",
}

test(`dialogs that wait for their content in ${engine}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	const browser = await launchBrowser()
	t.after(() => browser.close())

	const visit = (viewport) => visitNotePage(browser, origin, '/dialogs', viewport)
	const log = (tab) => tab.locator('#log').textContent()
	const logged = (tab, text) => tab.waitForFunction((expected) => globalThis.document.querySelector('#log').textContent === expected, text)

	/** What the person sees of the dialog: whether its surface, its title and its spinner are painted. */
	const look = (dialog) =>
		dialog.evaluate((element) => {
			const visible = (target) => target !== null && target.checkVisibility()
			return {
				surface: globalThis.getComputedStyle(element).backgroundColor !== 'rgba(0, 0, 0, 0)',
				title: visible(element.querySelector('h2')),
				spinner: visible(element.querySelector(':scope > [role=status]')),
				backdrop: globalThis.getComputedStyle(element, '::backdrop').backgroundColor !== 'rgba(0, 0, 0, 0)',
			}
		})
	const loadingLook = { surface: false, title: false, spinner: true, backdrop: true }
	const shownLook = { surface: true, title: true, spinner: false, backdrop: true }

	await t.test('a modal whose content waits shows the backdrop with a spinner, then enters animated, and keeps its content when it opens again', async () => {
		const { context, tab, failures, answer, requests } = await visit()
		assert.equal(requests(), 0, 'the page does not load the content of a closed dialog')
		assert.equal(await tab.locator('#note').count(), 0)
		await tab.locator('#open-modal').click()
		const dialog = tab.getByRole('dialog', { name: 'Editar' })
		await dialog.getByRole('status', { name: 'Cargando' }).waitFor()
		assert.deepEqual(await look(dialog), loadingLook)
		const centre = await dialog.getByRole('status').evaluate((element) => {
			const box = element.getBoundingClientRect()
			return [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)]
		})
		// The dialog may still be arriving at its place: its entrance moves it less than 20 px.
		assert.ok(Math.abs(centre[0] - 500) <= 1 && Math.abs(centre[1] - 350) < 20, `centred: ${centre}`)
		assert.equal(await log(tab), '')
		await tab.evaluate(() => {
			globalThis.entrances = []
			globalThis.document.addEventListener('animationstart', (event) => globalThis.entrances.push(event.animationName))
		})
		await answer()
		await tab.locator('#note').waitFor()
		assert.equal(await tab.locator('#note').inputValue(), 'Nota')
		assert.deepEqual(await look(dialog), shownLook)
		await tab.waitForFunction(() => globalThis.entrances.includes('ui-modal-in'))
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.id), 'note', 'the focus starts on the content')
		assert.equal(await tab.locator('#save').isDisabled(), false)
		assert.equal(await log(tab), 'modal')

		await tab.locator('#note').fill('Borrador')
		await tab.keyboard.press('Escape')
		await dialog.waitFor({ state: 'hidden' })
		await tab.locator('#open-modal').click()
		await dialog.waitFor()
		assert.deepEqual(await look(dialog), shownLook)
		assert.equal(await tab.locator('#note').inputValue(), 'Borrador')
		assert.equal(requests(), 1)
		assert.equal(await log(tab), 'modal,modal')
		assert.deepEqual(failures, [])
		await context.close()
	})

	for (const [name, cancel] of [
		['Escape', (tab) => tab.keyboard.press('Escape')],
		['a click on the backdrop', (tab) => tab.mouse.click(400, 300)],
	])
		await t.test(`${name} cancels a modal that is still loading`, async () => {
			const { context, tab, failures } = await visit()
			await tab.locator('#open-modal').click()
			await tab.getByRole('status', { name: 'Cargando' }).waitFor()
			await cancel(tab)
			await tab.waitForFunction(() => !globalThis.document.querySelector('dialog[open]'))
			assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.id), 'open-modal')
			assert.deepEqual(failures, [])
			await context.close()
		})

	await t.test('with its own loading snippet the modal opens at once with it', async () => {
		const { context, tab, answer } = await visit()
		await tab.locator('#open-custom').click()
		await tab.locator('#custom-modal-loading').waitFor()
		assert.deepEqual(await look(tab.getByRole('dialog', { name: 'Propia' })), shownLook)
		await answer()
		await tab.locator('#note').waitFor()
		await context.close()
	})

	await t.test('a failed load enters with the alert, and trying again keeps the modal and the focus', async () => {
		const { context, tab, answer } = await visit()
		await tab.locator('#open-modal').click()
		await answer(500)
		const dialog = tab.getByRole('dialog', { name: 'Editar' })
		await dialog.getByRole('alert').waitFor()
		assert.deepEqual(await look(dialog), shownLook)
		assert.equal(await tab.locator('#save').isDisabled(), true)
		await dialog.getByRole('button', { name: 'Reintentar' }).click()
		await dialog.getByRole('status', { name: 'Cargando' }).waitFor()
		assert.deepEqual(await look(dialog), shownLook)
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.closest('dialog') !== null), true)
		await answer()
		await tab.locator('#note').waitFor()
		assert.equal(await dialog.getByRole('alert').count(), 0)
		assert.equal(await log(tab), 'modal')
		await context.close()
	})

	await t.test('useModal() shows the same backdrop while the modal component itself waits, and hands it over', async () => {
		const { context, tab, failures, answer } = await visit()
		await tab.locator('#open-late').click()
		const loader = tab.getByRole('dialog', { name: 'Cargando' })
		await loader.waitFor()
		assert.equal((await look(loader)).backdrop, true)
		await answer()
		await tab.locator('#late').waitFor()
		assert.equal(await tab.locator('dialog[open]').count(), 1, 'the loader left')
		await tab.waitForFunction(() => globalThis.document.activeElement?.id === 'late')
		await tab.locator('#late-save').click()
		await logged(tab, 'saved')
		assert.equal(await tab.locator('dialog[open]').count(), 0)
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.id), 'open-late')
		assert.deepEqual(failures, [])
		await context.close()
	})

	await t.test('Escape cancels an opening of useModal() that is still loading', async () => {
		const { context, tab, failures } = await visit()
		await tab.locator('#open-late').click()
		const loader = tab.getByRole('dialog', { name: 'Cargando' })
		await loader.waitFor()
		await tab.keyboard.press('Escape')
		await loader.waitFor({ state: 'hidden' })
		await logged(tab, 'undefined')
		assert.deepEqual(failures, [])
		await context.close()
	})

	await t.test('useModal() rejects when the data of the modal component fails, and leaves nothing open', async () => {
		const { context, tab, answer } = await visit()
		await tab.locator('#open-late').click()
		await answer(500)
		await logged(tab, 'failed')
		await tab.waitForFunction(() => !globalThis.document.querySelector('dialog[open]'))
		await context.close()
	})

	for (const [name, close] of [
		['the button of the application', (tab) => tab.locator('#cancel').click({ noWaitAfter: true })],
		['Escape', (tab) => tab.keyboard.press('Escape')],
	])
		await t.test(`a form that resets as ${name} closes it looks the same until it has left`, { skip: skipUnlessChromium('types of a View Transition') }, async () => {
			const { context, tab, failures } = await visit()
			await tab.locator('#open-form').click()
			await tab.locator('#draft').fill('Texto')
			await tab.locator('#kind').selectOption('Dos')
			const dialog = tab.getByRole('dialog', { name: 'Nuevo' })
			await dialog.evaluate((element) => {
				const height = element.offsetHeight
				const start = globalThis.document.startViewTransition.bind(globalThis.document)
				// What is on top of the dialog when the browser is about to capture it for its exit.
				globalThis.document.startViewTransition = (options) => {
					globalThis.queueMicrotask(() => {
						const shown = [...element.children].at(-1)
						globalThis.leaving = { height: element.offsetHeight === height, draft: shown.querySelector('#draft')?.value, kind: shown.querySelector('#kind')?.value, echo: shown.querySelector('#echo')?.textContent }
					})
					return start(options)
				}
			})
			await close(tab)
			await dialog.waitFor({ state: 'hidden' })
			assert.deepEqual(await tab.evaluate(() => globalThis.leaving), { height: true, draft: 'Texto', kind: 'Dos', echo: 'Texto' })
			await tab.locator('#open-form').click()
			await tab.locator('#draft').waitFor()
			assert.equal(await tab.locator('#draft').inputValue(), '', 'it opens again clean, without the copy')
			assert.deepEqual(failures, [])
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
