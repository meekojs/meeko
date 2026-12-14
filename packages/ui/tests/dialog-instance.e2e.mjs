import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName as engine, launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

/** A component opened by name whose root is `tag`, with a declarative dialog of the same kind in its content. */
const root = (tag) => `<script lang="ts">
	const props = defineProps<{ name: string }>()
	const modal = useModalInstance<string>()
	const nested = signal(false)
</script>

<template>
	<${tag} title="Panel">
		<input id="panel-name" aria-label="Nombre" bind:value="props.name" />
		<button id="open-nested" type="button" on:click="() => (nested.value = true)">Otro</button>
		<${tag} title="Interior" model="nested"><p>Dentro</p></${tag}>
		<snippet name="footer"><button id="save" type="button" on:click="() => modal.close(props.name)">Guardar</button></snippet>
	</${tag}>
</template>
`

const files = {
	'app/components/Modal/Panel.meeko': root('UIDrawer'),
	'app/components/Modal/Box.meeko': root('UIModal'),
	'app/pages/panel.meeko': `<script lang="ts">
	const modal = useModal()
	const log = signal<string[]>([])
	async function open(name: 'ModalBox' | 'ModalPanel'): Promise<void> {
		const result = await modal.open<string>(name, { name: 'Ana' })
		log.value = [...log.value, result ?? 'descartado']
	}
</script>

<template><main><button id="UIDrawer" type="button" on:click="() => open('ModalPanel')">Panel</button><button id="UIModal" type="button" on:click="() => open('ModalBox')">Modal</button><p id="log">{log.value.join()}</p></main></template>
`,
	'app/pages/panel.route.ts': "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n",
}

test(`dialogs opened with useModal() in ${engine}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	const browser = await launchBrowser()
	t.after(() => browser.close())

	for (const tag of ['UIDrawer', 'UIModal']) {
		await t.test(`${tag} returns the result or undefined, and a dialog of its content is its own`, async () => {
			const tab = await browser.newPage()
			const failures = []
			tab.on('pageerror', (error) => failures.push(error.message))
			await tab.goto(`${origin}/panel`, { waitUntil: 'networkidle' })
			await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
			const dialog = tab.getByRole('dialog', { name: 'Panel' })
			const nested = tab.getByRole('dialog', { name: 'Interior' })
			const logged = (expected) => tab.waitForFunction((text) => globalThis.document.querySelector('#log')?.textContent === text, expected)
			const open = async () => {
				await tab.locator(`#${tag}`).click()
				await dialog.waitFor()
			}

			await open()
			assert.equal(await nested.count(), 0, 'the dialog of the content stays closed')
			assert.equal(await tab.locator('#panel-name').inputValue(), 'Ana')
			await tab.locator('#save').click()
			await logged('Ana')
			assert.equal(await tab.locator('dialog').count(), 0)

			await open()
			await tab.locator('#open-nested').click()
			await nested.waitFor()
			await tab.keyboard.press('Escape')
			await nested.waitFor({ state: 'hidden' })
			assert.equal(await dialog.isVisible(), true)
			await tab.keyboard.press('Escape')
			await logged('Ana,descartado')

			await open()
			await dialog.getByRole('button', { name: 'Cerrar' }).first().click()
			await logged('Ana,descartado,descartado')
			assert.equal(await tab.locator('dialog').count(), 0)
			assert.deepEqual(failures, [])
			await tab.close()
		})
	}
})
