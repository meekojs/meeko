import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName as engine, launchBrowser as launch } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const billing = `<script lang="ts">
	const modal = useModalInstance<boolean>()
</script>

<template>
	<UIModal title="Facturación">
		<p>Datos de facturación</p>
		<snippet name="footer"><UIButton on:click="() => modal.close(true)">Aceptar</UIButton></snippet>
	</UIModal>
</template>
`

/** A tall page, so that closing the modal can be checked not to move it, that opens the modal of \`ajustes\` with the given options. */
const page = (options) => `<script lang="ts">
	useModal().openFromUrl('ajustes', (value) => (value === 'facturacion' ? ['ModalBilling', {}] : undefined), ${options})
</script>

<template>
	<main style="padding: 16px;">
		<h1>Ajustes</h1>
		<div style="height: 3000px;" />
		<p id="end">Final</p>
	</main>
</template>
`

const files = {
	'app/components/Modal/Billing.meeko': billing,
	'app/pages/plain.meeko': page('{}'),
	'app/pages/plain.route.ts': route,
	'app/pages/back.meeko': page('{ history: true }'),
	'app/pages/back.route.ts': route,
}

test(`useModal().openFromUrl in ${engine}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	const browser = await launch()
	t.after(() => browser.close())

	async function visit(path) {
		const context = await browser.newContext({ viewport: { width: 1000, height: 700 } })
		const tab = await context.newPage()
		const errors = []
		tab.on('pageerror', (error) => errors.push(error.message))
		tab.on('console', (message) => {
			if (message.type() === 'error' && !message.text().includes('404')) errors.push(message.text())
		})
		await tab.goto(origin + path, { waitUntil: 'networkidle' })
		await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		return { context, errors, tab }
	}
	const location = (tab) => tab.evaluate(() => globalThis.location.pathname + globalThis.location.search + globalThis.location.hash)
	const open = (tab) => tab.locator('dialog[open]').count()
	/** The page is put back in the frame after Back, before it is painted: with reduced motion the dialog is gone earlier. */
	const settlesAt = (tab, top) => tab.waitForFunction((expected) => globalThis.scrollY === expected, top, { timeout: 5_000 })

	/** Scrolls and waits for the `scroll` event, which the browser sends in the next frame and is how the modal learns the position. */
	const scrollTo = (tab, top) =>
		tab.evaluate(
			(target) =>
				new Promise((done) => {
					globalThis.addEventListener('scroll', () => done(), { once: true })
					globalThis.scrollTo(0, target)
				}),
			top,
		)

	await t.test('the parameter opens its modal once loaded and leaves the URL, with the rest of it, so that a reload does not open it again', async () => {
		const { context, errors, tab } = await visit('/plain?ajustes=facturacion&otro=1#final')
		await tab.getByRole('dialog', { name: 'Facturación' }).waitFor()
		await tab.waitForFunction(() => !globalThis.location.search.includes('ajustes'))
		assert.equal(await location(tab), '/plain?otro=1#final')
		await tab.reload({ waitUntil: 'networkidle' })
		assert.equal(await open(tab), 0)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('a value that resolves to nothing, or no parameter, opens nothing and leaves the URL alone', async () => {
		for (const path of ['/plain?ajustes=otra', '/plain']) {
			const { context, errors, tab } = await visit(path)
			await tab.waitForTimeout(300)
			assert.equal(await open(tab), 0, path)
			assert.equal(await location(tab), path)
			assert.deepEqual(errors, [])
			await context.close()
		}
	})

	await t.test('with history, Back closes the modal and stays on the page, and closing it otherwise takes its entry away', async () => {
		const { context, errors, tab } = await visit('/back?ajustes=facturacion')
		await tab.getByRole('dialog', { name: 'Facturación' }).waitFor()
		await tab.waitForFunction(() => globalThis.history.state?.meekoModal !== undefined)
		await tab.evaluate(() => {
			globalThis.document.documentElement.dataset.same = 'yes'
		})
		assert.equal(await tab.evaluate(() => globalThis.history.state?.meekoModal), 1, 'the open modal has its own entry')
		await scrollTo(tab, 500)
		assert.equal(await tab.evaluate(() => globalThis.scrollY), 500, 'the page scrolls behind the modal')
		await tab.goBack()
		await tab.locator('dialog[open]').waitFor({ state: 'detached' })
		assert.equal(await location(tab), '/back')
		assert.equal(await tab.evaluate(() => globalThis.document.documentElement.dataset.same), 'yes', 'Back did not reload the document')
		await settlesAt(tab, 500)

		// Closing the modal with its own button takes its entry away: the page is back on its own.
		const second = await visit('/back?ajustes=facturacion')
		await second.tab.getByRole('dialog', { name: 'Facturación' }).waitFor()
		await second.tab.waitForFunction(() => globalThis.history.state?.meekoModal !== undefined)
		await scrollTo(second.tab, 300)
		await second.tab.getByRole('button', { name: 'Aceptar' }).click()
		await second.tab.locator('dialog[open]').waitFor({ state: 'detached' })
		await second.tab.waitForFunction(() => globalThis.history.state?.meekoModal === undefined)
		assert.equal(await location(second.tab), '/back')
		await settlesAt(second.tab, 300)
		assert.deepEqual([...errors, ...second.errors], [])
		await context.close()
		await second.context.close()
	})
})
