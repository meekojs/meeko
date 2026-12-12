import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

// A dashboard that paints its sidebar from data. `finish` ends the change of account, which the application does in its time.
const page = `<script lang="ts">
	import { computed, signal } from '@meekojs/meeko'

	const current = signal('acme')
	const log = signal('')
	let resolve = () => {}
	const finish = () => resolve()
	const sidebar = computed(() => ({
		label: 'Principal',
		brand: { name: 'Meeko', href: '#' },
		groups: [{ items: [{ label: 'Inicio', href: '#inicio', current: true }] }],
		accounts: {
			current: current.value,
			items: [{ value: 'acme', label: 'Acme' }, { value: 'globex', label: 'Globex', description: 'Plan Pro' }],
			onSelect: (account) => {
				log.value += account.value + ';'
				return new Promise((done) => {
					resolve = () => {
						current.value = account.value
						done()
					}
				})
			},
		},
		user: { name: 'Ana Pérez', description: 'ana@example.com', menu: [{ label: 'Cerrar sesión', onSelect: () => (log.value += 'salir;') }] },
	}))
</script>

<template>
	<UILayoutDashboard bind:sidebar="sidebar.value">
		<snippet name="header"><strong>Panel</strong></snippet>
		<UIPage>
			<p id="log">{log.value}</p>
			<button id="finish" type="button" on:click="finish">Terminar</button>
		</UIPage>
	</UILayoutDashboard>
</template>`

test('the sidebar of a dashboard changes the account once, and opens the menu of the user, folded and on a phone', { timeout: 120_000 }, async (context) => {
	const { origin } = await createNativeApp(context, { 'app/pages/index.meeko': page })
	const browser = await launchBrowser()
	context.after(() => browser.close())
	const view = await browser.newPage({ viewport: { width: 1280, height: 800 } })
	view.setDefaultTimeout(10_000)
	const errors = []
	view.on('pageerror', (error) => errors.push(error.message))
	await view.goto(origin, { waitUntil: 'networkidle' })
	const log = () => view.locator('#log').textContent()
	const account = (name) => view.getByRole('button', { name: `${name}. Cambiar de cuenta` })

	// By keyboard: the choice closes the menu, gives the focus back and shows that the change is under way.
	await account('Acme').focus()
	await view.keyboard.press('Enter')
	// The focus enters the menu once it is open.
	await view.getByRole('menuitemradio', { name: 'Acme', checked: true }).and(view.locator(':focus')).waitFor()
	await view.keyboard.press('End')
	await view.keyboard.press('Enter')
	await view.getByRole('menuitemradio').first().waitFor({ state: 'hidden' })
	assert.equal(await log(), 'globex;')
	assert.equal(await account('Acme').getAttribute('aria-busy'), 'true')
	assert.equal(await account('Acme').evaluate((element) => element === globalThis.document.activeElement), true)

	// While it lasts, another choice does nothing; the account in use does not call the application either.
	await account('Acme').click()
	await view.getByRole('menuitemradio', { name: 'Globex' }).click()
	assert.equal(await log(), 'globex;')
	await view.locator('#finish').click()
	await account('Globex').waitFor()
	assert.equal(await account('Globex').getAttribute('aria-busy'), null)
	await account('Globex').click()
	await view.getByRole('menuitemradio', { name: 'Globex', checked: true }).click()
	assert.equal(await log(), 'globex;')

	// Folded, the header is as tall as the top bar and the menus open beside the rail, inside the window.
	await view.getByRole('button', { name: 'Plegar la barra lateral' }).click()
	await view.waitForFunction(() => globalThis.document.querySelector('[data-state=collapsed]').getBoundingClientRect().width < 60)
	await view.getByRole('button', { name: 'Ana Pérez. Tu cuenta' }).click()
	const item = view.getByRole('menuitem', { name: 'Cerrar sesión' })
	await item.waitFor()
	const box = await item.boundingBox()
	assert.ok(box.x > 50 && box.y > 0 && box.y + box.height <= 800, JSON.stringify(box))
	await item.click()
	assert.equal(await log(), 'globex;salir;')

	// On a phone both are in the drawer that the button of the top bar opens.
	await view.setViewportSize({ width: 390, height: 780 })
	await view.getByRole('button', { name: 'Abrir la barra lateral' }).click()
	const drawer = view.getByRole('dialog')
	await drawer.getByRole('button', { name: 'Globex. Cambiar de cuenta' }).waitFor()
	await drawer.getByRole('button', { name: 'Ana Pérez. Tu cuenta' }).click()
	await drawer.getByRole('menuitem', { name: 'Cerrar sesión' }).click()
	assert.equal(await log(), 'globex;salir;salir;')
	assert.deepEqual(errors, [])
})
