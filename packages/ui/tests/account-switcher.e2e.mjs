import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import test from 'node:test'

import { browserName as engine, launchBrowser as launch } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const switcherPage = `<script lang="ts">
	const all = ['Acme', 'Globex', 'Initech', 'Umbrella', 'Hooli', 'Stark', 'Wayne', 'Wonka', 'Soylent', 'Cyberdyne'].map((label, index) => ({ value: label.toLowerCase(), label, description: index === 0 ? 'Plan Pro' : 'Plan Free', disabled: label === 'Wonka' }))
	const workspace = signal(all[0])
	const items = signal([])
	const loading = signal(false)
	const failed = signal(false)
	const attempts = signal(0)
	const events = signal([])
	function load() {
		events.value = [...events.value, 'load']
		attempts.value += 1
		failed.value = false
		loading.value = true
		setTimeout(() => {
			// The first attempt fails, the second one brings the accounts.
			if (attempts.value === 1) failed.value = true
			else items.value = all
			loading.value = false
		}, 80)
	}
	const few = [all[0], all[1], all[2]]
	const own = signal(all[0])
</script>

<template>
	<main style="padding: 24px; display: grid; gap: 24px; max-width: 18rem;">
		<button id="before" type="button">Antes</button>
		<UIAccountSwitcher
			id="lazy"
			loadOnOpen
			createLabel="Crear espacio"
			bind:current="workspace.value"
			bind:items="items.value"
			bind:loading="loading.value"
			bind:error="failed.value"
			on:load="load"
			on:choose="(account) => { events.value = [...events.value, 'choose:' + account.value]; workspace.value = account }"
			on:create="() => (events.value = [...events.value, 'create'])"
		/>
		<UIAccountSwitcher id="few" bind:current="own.value" bind:items="few" on:choose="(account) => (own.value = account)" />
		<p id="events">{events.value.join()}</p>
	</main>
</template>
`

test(`UIAccountSwitcher in ${engine}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/switcher.meeko': switcherPage, 'app/pages/switcher.route.ts': route })
	const browser = await launch()
	t.after(() => browser.close())

	async function visit(options = {}) {
		const context = await browser.newContext({ viewport: { width: 1000, height: 800 }, ...options })
		const tab = await context.newPage()
		const errors = []
		tab.on('pageerror', (error) => errors.push(error.message))
		tab.on('console', (message) => {
			if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
		})
		await tab.goto(origin + '/switcher', { waitUntil: 'networkidle' })
		await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		return { context, errors, tab }
	}
	const events = (tab) => tab.locator('#events').textContent()
	const focusedName = (tab) => tab.evaluate(() => globalThis.document.activeElement?.getAttribute('aria-label') ?? globalThis.document.activeElement?.textContent?.replace(/\s+/g, ' ').trim())

	await t.test('the list loads when the panel opens, fails once and loads on retry; the search field takes the focus', async () => {
		const { context, errors, tab } = await visit()
		const trigger = tab.locator('#lazy').getByRole('button', { name: 'Acme. Cambiar de cuenta' })
		await trigger.click()
		const panel = tab.locator('#lazy').getByRole('dialog', { name: 'Cambiar de cuenta' })
		await panel.waitFor()
		await panel.getByRole('alert').waitFor()
		assert.equal(await events(tab), 'load', 'opening asked for the list')
		await panel.getByRole('button', { name: 'Reintentar' }).click()
		await panel.getByRole('button', { name: /^Globex/ }).waitFor()
		assert.equal(await events(tab), 'load,load')
		assert.equal(await panel.getByRole('button', { name: /^Acme/ }).getAttribute('aria-current'), 'true')
		assert.equal(await panel.getByRole('searchbox', { name: 'Buscar una cuenta' }).count(), 1, 'ten accounts have a search field')
		assert.equal(await focusedName(tab), 'Buscar una cuenta')
		await tab.keyboard.type('glob')
		assert.deepEqual(
			await panel
				.locator('[data-account-option]')
				.allInnerTexts()
				.then((texts) => texts.map((text) => text.replace(/\s+/g, ' ').trim())),
			['G Globex Plan Free'],
		)
		await tab.keyboard.press('Control+A')
		await tab.keyboard.type('zzz')
		await panel.getByText('Ninguna cuenta coincide.').waitFor()
		// Closed and opened again, the search starts empty and the list is not asked for again.
		await tab.keyboard.press('Escape')
		await panel.waitFor({ state: 'hidden' })
		assert.equal(await focusedName(tab), 'Acme. Cambiar de cuenta', 'Escape gives the focus back to the row')
		await trigger.click()
		await panel
			.getByRole('button', { name: /^Cuenta actual|^Acme/ })
			.first()
			.waitFor()
		assert.equal(await panel.locator('[data-account-option]').count(), 10)
		assert.equal(await events(tab), 'load,load')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the arrows move through the accounts, a disabled one is skipped, and choosing closes the panel and tells the application', async () => {
		const { context, errors, tab } = await visit()
		await tab.locator('#lazy').getByRole('button', { name: 'Acme. Cambiar de cuenta' }).click()
		const panel = tab.locator('#lazy').getByRole('dialog', { name: 'Cambiar de cuenta' })
		await panel.getByRole('button', { name: 'Reintentar' }).click()
		await panel.getByRole('button', { name: /^Globex/ }).waitFor()
		await tab.keyboard.press('ArrowDown')
		assert.match(await focusedName(tab), /^A Acme/)
		await tab.keyboard.press('ArrowDown')
		assert.match(await focusedName(tab), /^G Globex/)
		await tab.keyboard.press('End')
		assert.match(await focusedName(tab), /^C Cyberdyne/)
		await tab.keyboard.press('ArrowUp')
		assert.match(await focusedName(tab), /^S Soylent/, 'Wonka is disabled and the focus never lands on it')
		await tab.keyboard.press('Home')
		await tab.keyboard.press('ArrowUp')
		assert.equal(await focusedName(tab), 'Buscar una cuenta', 'the first one goes back to the field')
		await panel.getByRole('button', { name: /^Globex/ }).click()
		await panel.waitFor({ state: 'hidden' })
		assert.equal(await events(tab), 'load,load,choose:globex')
		await tab.locator('#lazy').getByRole('button', { name: 'Globex. Cambiar de cuenta' }).waitFor()
		assert.equal(await focusedName(tab), 'Globex. Cambiar de cuenta', 'the focus is back on the row')
		// Choosing the account in use only closes the panel.
		await tab.locator('#lazy').getByRole('button', { name: 'Globex. Cambiar de cuenta' }).click()
		await panel.getByRole('button', { name: /^Globex/ }).click()
		await panel.waitFor({ state: 'hidden' })
		assert.equal(await events(tab), 'load,load,choose:globex')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the last action emits create and closes the panel; a short list has no search field', async () => {
		const { context, errors, tab } = await visit()
		const trigger = tab.locator('#lazy').getByRole('button', { name: 'Acme. Cambiar de cuenta' })
		await trigger.click()
		await tab.locator('#lazy').getByRole('button', { name: 'Crear espacio' }).click()
		await tab.locator('#lazy').getByRole('dialog', { name: 'Cambiar de cuenta' }).waitFor({ state: 'hidden' })
		assert.match(await events(tab), /create$/)
		await tab.locator('#few [data-account-switcher-trigger]').click()
		assert.equal(await tab.locator('#few input').count(), 0)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('it reads well in light and dark, and on a phone', async () => {
		const shots = '/tmp/meeko-issues/shots/'
		await mkdir(shots, { recursive: true })
		for (const [name, options] of [
			['light', { colorScheme: 'light' }],
			['dark', { colorScheme: 'dark' }],
			['phone', { colorScheme: 'light', viewport: { width: 390, height: 780 } }],
		]) {
			const { context, errors, tab } = await visit(options)
			await tab.locator('#lazy').getByRole('button', { name: 'Acme. Cambiar de cuenta' }).click()
			const panel = tab.locator('#lazy').getByRole('dialog', { name: 'Cambiar de cuenta' })
			await panel.getByRole('button', { name: 'Reintentar' }).click()
			await panel.getByRole('button', { name: /^Globex/ }).waitFor()
			await tab.waitForTimeout(400)
			await tab.screenshot({ path: `${shots}account-switcher-${name}.png` })
			assert.deepEqual(errors, [])
			await context.close()
		}
	})
})
