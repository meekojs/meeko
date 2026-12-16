import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName as engine, launchBrowser as launch } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

/** Each button that opens a drawer natively, by `command`, and with its model once hydrated. */
const drawers = [
	{ component: 'UIHeader', path: 'menu', button: 'Menú', dialog: 'Menú' },
	{ component: 'UIDrawer', path: 'drawer', button: 'Abrir panel', dialog: 'Panel' },
	{ component: 'UISidebar', path: 'sidebar', button: 'Abrir navegación', dialog: 'Secciones' },
]

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const files = {
	'app/pages/drawer.route.ts': route,
	'app/pages/drawer.meeko': '<template><UIDrawer title="Panel" triggerLabel="Abrir panel"><p>Contenido</p></UIDrawer></template>\n',
	'app/pages/sidebar.route.ts': route,
	'app/pages/sidebar.meeko': `<template><UISidebar label="Secciones" openLabel="Abrir navegación" bind:items="[{ href: '/sidebar', label: 'Inicio' }]" /></template>\n`,
	'app/pages/menu.route.ts': route,
	'app/pages/menu.meeko': `<script lang="ts">
	const items = [{ href: '/menu', label: 'Inicio' }]
</script>

<template>
	<UIHeader menuMode="drawer" bind:items="items" />
</template>
`,
}

test(`the buttons that open a drawer in ${engine}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, files)
	const browser = await launch()
	t.after(() => browser.close())

	for (const { component, path, button, dialog } of drawers)
		for (const javaScriptEnabled of [true, false]) {
			await t.test(`<${component}> opens once, without warnings, ${javaScriptEnabled ? 'with' : 'without'} JavaScript`, async (context) => {
				const session = await browser.newContext({ viewport: { width: 390, height: 800 }, javaScriptEnabled })
				context.after(() => session.close())
				const tab = await session.newPage()
				const messages = []
				tab.on('console', (message) => ['warning', 'error'].includes(message.type()) && messages.push(message.text()))
				await tab.goto(`${origin}/${path}`, { waitUntil: 'networkidle' })
				if (javaScriptEnabled) await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)

				await tab.getByRole('button', { name: button }).click()

				await tab.getByRole('dialog', { name: dialog }).waitFor()
				assert.deepEqual(messages, [])
			})
		}
})
