import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName as engine, launchBrowser as launch } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const groups = `[
	{ title: 'Tu cuenta', sections: [{ value: 'account', label: 'Cuenta' }, { value: 'security', label: 'Seguridad' }, { value: 'appearance', label: 'Apariencia' }] },
	{ title: 'Empresa', sections: [{ value: 'company', label: 'Datos de la empresa' }, { value: 'team', label: 'Equipo y permisos' }, { value: 'billing', label: 'Facturación' }] },
]`

/** The same settings, declared in the page and opened by `useModal()` from a parameter of the URL. */
const files = {
	'app/pages/settings.route.ts': route,
	'app/pages/settings.meeko': `<script lang="ts">
	const open = signal(false)
	const section = signal(undefined)
	const closed = signal('')
	const groups = ${groups}
	const modal = useModal()
	modal.openFromUrl('settings', (value) => ['ModalSettings', { section: value }])
</script>

<template>
	<main>
		<button id="open" type="button" on:click="() => (open.value = true)">Abrir</button>
		<button id="open-billing" type="button" on:click="() => { section.value = 'billing'; open.value = true }">Facturación</button>
		<p id="state">{section.value ?? 'none'}|{closed.value}</p>
		<UISettingsModal title="Configuración" model="open" model:section="section" bind:groups="groups" on:close="(reason) => (closed.value = reason)">
			<snippet name="section" params="item"><div style="height: 2000px">Contenido de {item.label}</div></snippet>
		</UISettingsModal>
	</main>
</template>
`,
	'app/pages/guarded.route.ts': route,
	'app/pages/guarded.meeko': `<script lang="ts">
	const open = signal(true)
	const section = signal('account')
	const asked = signal('')
	const groups = ${groups}
	// From "account" only "team" is allowed, after a while.
	const guard = (next: string, current: string) => {
		asked.value += current + '>' + next + ' '
		return current !== 'account' || (next === 'team' ? new Promise<boolean>((resolve) => setTimeout(resolve, 50, true)) : Promise.resolve(false))
	}
</script>

<template>
	<main>
		<UISettingsModal title="Configuración" model="open" model:section="section" bind:groups="groups" bind:beforeSectionChange="guard">
			<snippet name="section" params="item"><p id="asked">{asked.value}</p></snippet>
		</UISettingsModal>
	</main>
</template>
`,
	'app/pages/kept.route.ts': route,
	'app/pages/kept.meeko': `<script lang="ts">
	const open = signal(true)
	const groups = ${groups}
</script>

<template>
	<main>
		<button id="open" type="button" on:click="() => (open.value = true)">Abrir</button>
		<UISettingsModal title="Configuración" model="open" keepMounted bind:groups="groups">
			<snippet name="section" params="item"><input bind:aria-label="'Nota de ' + item.label" /></snippet>
		</UISettingsModal>
	</main>
</template>
`,
	'app/components/Modal/Settings.meeko': `<script lang="ts">
	const props = defineProps<{ section?: string }>()
	const section = signal(props.section)
	const groups = ${groups}
</script>

<template>
	<UISettingsModal title="Desde la URL" model:section="section" bind:groups="groups">
		<snippet name="section" params="item">Contenido de {item.label}</snippet>
	</UISettingsModal>
</template>
`,
}

test(`UISettingsModal in ${engine}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	const browser = await launch()
	t.after(() => browser.close())

	async function visit(context, { path = '/settings', ...options } = {}) {
		const session = await browser.newContext({ viewport: { width: 1200, height: 800 }, ...options })
		context.after(() => session.close())
		const tab = await session.newPage()
		await tab.goto(origin + path, { waitUntil: 'networkidle' })
		await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		return tab
	}
	const focusedText = (tab) => tab.evaluate(() => globalThis.document.activeElement?.textContent?.trim())

	await t.test('keepMounted keeps what was written in a visited section, hidden, also after closing the modal', async (context) => {
		const tab = await visit(context, { path: '/kept' })
		const note = tab.getByRole('textbox')
		const choose = (label) => tab.getByRole('button', { name: label, exact: true }).click()
		await note.fill('sin guardar')

		await choose('Seguridad')

		assert.equal(await note.getAttribute('aria-label'), 'Nota de Seguridad', 'only the chosen section is in the accessibility tree')
		assert.equal(await tab.locator('input').count(), 2, 'a section that was never visited is not mounted')
		await tab.keyboard.press('Escape')
		await tab.getByRole('dialog').waitFor({ state: 'hidden' })
		await tab.locator('#open').click()
		await choose('Cuenta')
		assert.equal(await note.inputValue(), 'sin guardar')
	})

	await t.test('it opens at the section of the model, with the focus on it, and Escape closes it', async (context) => {
		const tab = await visit(context)
		await tab.locator('#open-billing').click()
		await tab.getByRole('heading', { name: 'Facturación' }).waitFor()
		assert.equal(await focusedText(tab), 'Facturación')
		await tab.keyboard.press('Escape')
		await tab.getByRole('dialog').waitFor({ state: 'hidden' })
		assert.equal(await tab.locator('#state').textContent(), 'billing|escape')
	})

	await t.test('the keyboard changes the section, which starts at its top, without resizing the dialog', async (context) => {
		const tab = await visit(context)
		await tab.locator('#open').click()
		const dialog = tab.getByRole('dialog', { name: 'Configuración' })
		const panel = dialog.locator('section')
		await panel.waitFor()
		const size = async () => dialog.evaluate((element) => [element.offsetWidth, element.offsetHeight])
		const before = await size()
		await panel.evaluate((element) => (element.scrollTop = 400))
		await tab.keyboard.press('Tab')
		await tab.keyboard.press('Enter')
		await dialog.getByRole('heading', { name: 'Seguridad' }).waitFor()
		assert.equal(await focusedText(tab), 'Seguridad', 'the focus stays in the navigation')
		assert.equal(await panel.evaluate((element) => element.scrollTop), 0)
		assert.deepEqual(await size(), before)
		assert.match(await tab.locator('#state').textContent(), /^security/)
	})

	await t.test('on a phone the sections are a row over the content, with the chosen one in view', async (context) => {
		const tab = await visit(context, { viewport: { width: 390, height: 800 } })
		await tab.locator('#open-billing').click()
		const nav = tab.getByRole('navigation', { name: 'Secciones de la configuración' })
		await nav.waitFor()
		await tab.waitForFunction(() => {
			const row = globalThis.document.querySelector('dialog[open] nav')
			const button = row.querySelector('button[aria-current]').getBoundingClientRect()
			const box = row.getBoundingClientRect()
			return row.scrollLeft > 0 && button.left >= box.left && button.right <= box.right
		})
		// The dialog slides in: both boxes are read at once, when it no longer moves.
		const { rowBottom, panelTop } = await tab.evaluate(async () => {
			const dialog = globalThis.document.querySelector('dialog[open]')
			await Promise.all(dialog.getAnimations().map((animation) => animation.finished))
			return { rowBottom: dialog.querySelector('nav').getBoundingClientRect().bottom, panelTop: dialog.querySelector('section').getBoundingClientRect().top }
		})
		assert.ok(panelTop >= rowBottom, 'the section is under the row')
		assert.equal(await tab.evaluate(() => globalThis.document.querySelector('dialog[open]').scrollWidth <= globalThis.innerWidth), true)
	})

	await t.test('beforeSectionChange keeps the section when it answers false, and changes it when its promise says so', async (context) => {
		const tab = await visit(context, { path: '/guarded' })
		const dialog = tab.getByRole('dialog', { name: 'Configuración' })
		await dialog.getByRole('button', { name: 'Seguridad' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#asked').textContent.trim() === 'account>security')
		assert.equal(await dialog.getByRole('heading', { name: 'Cuenta' }).count(), 1)
		await dialog.getByRole('button', { name: 'Equipo y permisos' }).click()
		await dialog.getByRole('heading', { name: 'Equipo y permisos' }).waitFor()
	})

	await t.test('inside a modal of useModal(), a parameter of the URL opens it at a section', async (context) => {
		const tab = await visit(context, { path: '/settings?settings=team' })
		const dialog = tab.getByRole('dialog', { name: 'Desde la URL' })
		await dialog.getByRole('heading', { name: 'Equipo y permisos' }).waitFor()
		await dialog.getByRole('button', { name: 'Cerrar' }).click()
		await dialog.waitFor({ state: 'detached' })
		assert.equal(new URL(tab.url()).search, '')
	})
})
