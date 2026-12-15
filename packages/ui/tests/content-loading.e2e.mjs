import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName as engine, launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'
import { noteFiles, visitNotePage } from './helpers/note-fixture.mjs'

// The five components whose content mounts late wait for it as the dialogs do: a loading state, a failure with a retry,
// and the content kept once it is there. Each one sits in a section of its own.
const files = {
	...noteFiles,
	'app/pages/content.meeko': `<script lang="ts">
	const tab = signal('first')
</script>

<template>
	<main>
		<section data-case="tabs">
			<UITabs model="tab" lazy label="Pasos" bind:items="[{ value: 'first', label: 'Primero' }, { value: 'second', label: 'Segundo' }]">
				<snippet name="panel-first"><p>Uno</p></snippet>
				<snippet name="panel-second"><NoteForm /></snippet>
			</UITabs>
		</section>
		<section data-case="popover">
			<UIPopover lazy role="dialog" label="Nota">
				<snippet name="trigger">Abrir popover</snippet>
				<NoteForm />
			</UIPopover>
		</section>
		<section data-case="hover-card">
			<UIHoverCard lazy label="Nota" bind:openDelay="0">
				<snippet name="trigger">Abrir tarjeta</snippet>
				<NoteForm />
			</UIHoverCard>
		</section>
		<section data-case="disclosure">
			<UIDisclosure summary="Abrir disclosure" lazy><NoteForm /></UIDisclosure>
		</section>
		<section data-case="accordion">
			<UIAccordion lazy bind:items="[{ value: 'one', title: 'Abrir acordeón' }, { value: 'two', title: 'Otra sección' }]">
				<snippet name="item" params="item"><NoteForm if:when="item.value === 'one'" /><p if:when="item.value !== 'one'">Plano</p></snippet>
			</UIAccordion>
		</section>
		<section data-case="custom">
			<UIAccordion lazy bind:items="[{ value: 'one', title: 'Abrir propio' }]">
				<snippet name="item" params="item"><NoteForm /></snippet>
				<snippet name="loading"><p id="custom-loading">Espera…</p></snippet>
				<snippet name="error" params="error, retry"><p id="custom-error">Falló <button id="custom-retry" type="button" on:click="retry">De nuevo</button></p></snippet>
			</UIAccordion>
		</section>
	</main>
</template>
`,
	'app/pages/content.route.ts': "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n",
}

/** `open` and `close` act on the trigger of each component. */
const cases = [
	{ name: 'UITabs', section: 'tabs', open: (tab) => tab.getByRole('tab', { name: 'Segundo' }).click(), close: (tab) => tab.getByRole('tab', { name: 'Primero' }).click() },
	{ name: 'UIPopover', section: 'popover', open: (tab) => tab.getByRole('button', { name: 'Abrir popover' }).click(), close: (tab) => tab.keyboard.press('Escape') },
	{
		name: 'UIHoverCard',
		section: 'hover-card',
		open: async (tab) => {
			const trigger = tab.getByRole('button', { name: 'Abrir tarjeta' })
			// Escape gives the focus back to the trigger: the card opens again with a new focus.
			await trigger.blur()
			await trigger.focus()
		},
		close: (tab) => tab.keyboard.press('Escape'),
	},
	{ name: 'UIDisclosure', section: 'disclosure', open: (tab) => tab.getByText('Abrir disclosure').click(), close: (tab) => tab.getByText('Abrir disclosure').click() },
	{ name: 'UIAccordion', section: 'accordion', open: (tab) => tab.getByText('Abrir acordeón').click(), close: (tab) => tab.getByText('Abrir acordeón').click() },
]

test(`content that waits for its data in ${engine}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	const browser = await launchBrowser()
	t.after(() => browser.close())
	const visit = () => visitNotePage(browser, origin, '/content')

	for (const { name, section, open, close } of cases) {
		await t.test(`${name} loads its content when it is first shown, and keeps it afterwards`, async () => {
			const { context, tab, failures, answer, requests } = await visit()
			const scope = tab.locator(`[data-case="${section}"]`)
			assert.equal(requests(), 0, 'a page does not load the content that nobody has looked at')
			assert.equal(await tab.locator('#note').count(), 0)
			await open(tab)
			await scope.getByRole('status', { name: 'Cargando' }).waitFor()
			assert.equal(await tab.locator('#note').isVisible(), false, 'the content is hidden while the loading state takes its place')
			await answer()
			await tab.locator('#note').waitFor({ state: 'visible' })
			assert.equal(await tab.locator('#note').inputValue(), 'Nota')
			assert.equal(await scope.getByRole('status').count(), 0)

			await tab.locator('#note').fill('Borrador')
			await close(tab)
			await tab.locator('#note').waitFor({ state: 'hidden' })
			await open(tab)
			await tab.locator('#note').waitFor({ state: 'visible' })
			assert.equal(await tab.locator('#note').inputValue(), 'Borrador')
			assert.equal(requests(), 1)
			assert.deepEqual(failures, [])
			await context.close()
		})

		await t.test(`${name} says that its content failed and loads it again on request`, async () => {
			const { context, tab, answer, requests } = await visit()
			const scope = tab.locator(`[data-case="${section}"]`)
			await open(tab)
			await answer(500)
			await scope.getByRole('alert').waitFor()
			assert.equal(await tab.locator('#note').isVisible(), false)
			await scope.getByRole('button', { name: 'Reintentar' }).click()
			await scope.getByRole('status', { name: 'Cargando' }).waitFor()
			await answer()
			await tab.locator('#note').waitFor({ state: 'visible' })
			assert.equal(await scope.getByRole('alert').count(), 0)
			assert.equal(requests(), 2)
			await context.close()
		})
	}

	await t.test('the snippets loading and error replace the defaults, and a section that is closed waits for nothing', async () => {
		const { context, tab, answer, requests } = await visit()
		const scope = tab.locator('[data-case="custom"]')
		await tab.getByText('Abrir propio').click()
		await tab.locator('#custom-loading').waitFor()
		await answer(500)
		await tab.locator('#custom-error').waitFor()
		assert.equal(await tab.locator('#custom-loading').count(), 0)
		await tab.locator('#custom-retry').click()
		await tab.locator('#custom-loading').waitFor()
		await answer()
		await tab.locator('#note').waitFor({ state: 'visible' })
		assert.equal(await scope.locator('#custom-loading, #custom-error').count(), 0)
		assert.equal(requests(), 2)
		await context.close()
	})

	await t.test('without lazy the content is in the HTML of the server, and nothing is waited for', async () => {
		const html = await (await fetch(`${origin}/content`)).text()
		assert.match(html, /Uno/, 'the visible panel of a lazy UITabs is rendered')
		assert.doesNotMatch(html, /id="note"/)
	})
})
