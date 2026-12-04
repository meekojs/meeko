import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium, firefox, webkit } from 'playwright-core'

import { createNativeApp } from './helpers/native-app.mjs'

/** Firefox and WebKit run only when their Playwright builds are installed; Chrome always runs. */
const engines = {
	chrome: () => chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true }),
	firefox: () => firefox.launch({ headless: true }),
	webkit: () => webkit.launch({ headless: true }),
}

const first = '#7c3aed'
const second = '#0e7490'

/** Every component that paints a surface over a script: a popover, two stacked modals, a drawer and a palette share one `surface`. */
const page = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const surface = signal('${first}')
	const popover = signal(false)
	const modalA = signal(false)
	const modalB = signal(false)
	const drawer = signal(false)
	const palette = signal(false)
</script>

<template>
	<main style="padding: 96px 48px;">
		<button id="recolor" type="button" on:click="() => (surface.value = '${second}')">Cambiar</button>
		<UIPopover mode="manual" model="popover" triggerId="trigger" class="popover" bind:surface="surface.value" bind:offset="14">
			<snippet name="trigger">Disparador</snippet>
			Contenido
		</UIPopover>
		<UIModal model="modalA" title="Uno" class="modal-a" bind:surface="surface.value"><p>Primero</p></UIModal>
		<UIModal model="modalB" title="Dos" class="modal-b" bind:surface="surface.value"><p>Segundo</p></UIModal>
		<UIDrawer model="drawer" title="Panel" class="drawer" bind:surface="surface.value"><p>Panel</p></UIDrawer>
		<UICommandPalette model="palette" label="Buscar" class="palette" bind:results="[]" status="idle" bind:surface="surface.value" />
		<button id="open-popover" type="button" on:click="() => (popover.value = true)">Popover</button>
		<button id="open-a" type="button" on:click="() => (modalA.value = true)">Uno</button>
		<button id="open-b" type="button" on:click="() => (modalB.value = true)">Dos</button>
		<button id="open-drawer" type="button" on:click="() => (drawer.value = true)">Panel</button>
		<button id="open-palette" type="button" on:click="() => (palette.value = true)">Paleta</button>
	</main>
</template>
`

/** The page, a theme inside it and a custom surface, each with a field, a keycap and a quote. */
const island = `<template>
	<main style="padding: 24px;">
		<div id="page"><input id="page-field" /><kbd>K</kbd><div class="meeko-ui-prose"><blockquote>Cita</blockquote></div></div>
		<div id="island" data-theme="dark"><input id="island-field" /><kbd>K</kbd><div class="meeko-ui-prose"><blockquote>Cita</blockquote></div></div>
		<div id="custom" class="ui-surface" style="--ui-surface-source: ${first}"><input id="custom-field" /><kbd>K</kbd><div class="meeko-ui-prose"><blockquote>Cita</blockquote></div></div>
	</main>
</template>
`

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"
const pages = { 'app/pages/surface.meeko': page, 'app/pages/surface.route.ts': route, 'app/pages/island.meeko': island, 'app/pages/island.route.ts': route }

/** The custom properties that a script and the `style` binding write on an element, and the surface it paints. */
const read = (locator) =>
	locator.evaluate((element) => ({
		source: element.style.getPropertyValue('--ui-surface-source'),
		offset: element.style.getPropertyValue('--popover-offset'),
		depth: element.style.getPropertyValue('--ui-modal-depth'),
		background: globalThis.getComputedStyle(element).backgroundColor,
	}))

for (const [engine, launch] of Object.entries(engines)) {
	test(`surfaces in ${engine}: a change of surface keeps what the scripts write in an open popover, modal, drawer and palette, and a theme inside the page is painted`, { timeout: 180_000 }, async (t) => {
		let browser
		try {
			browser = await launch()
		} catch (error) {
			if (engine === 'chrome') throw error
			t.diagnostic(`${engine} is not installed: ${error.message.split('\n')[0]}`)
			return
		}
		t.after(() => browser.close())
		const { origin } = await createNativeApp(t, pages)
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
		t.after(() => context.close())
		const tab = await context.newPage()
		const errors = []
		tab.on('pageerror', (error) => errors.push(error.message))
		tab.on('console', (message) => {
			if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
		})
		/** A fresh page, hydrated: the first test leaves a popover open, and a modal must not start from its state. */
		const load = async () => {
			await tab.goto(`${origin}/surface`, { waitUntil: 'networkidle' })
			await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		}
		await load()
		const recolor = () => tab.locator('#recolor').evaluate((button) => button.click())
		const settle = () => tab.evaluate(() => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))))

		await t.test('popover: the offset survives', async () => {
			await tab.locator('#open-popover').click()
			const content = tab.locator('.popover')
			await content.waitFor({ state: 'visible' })
			const before = await read(content)
			assert.equal(before.source, first)
			assert.equal(before.offset, '14px')
			await recolor()
			await settle()
			const after = await read(content)
			assert.equal(after.source, second, 'the surface changed')
			assert.equal(after.offset, '14px', 'and the offset of the script is still there')
			assert.notEqual(after.background, before.background, 'it is painted with the new surface')
			await load()
		})

		await t.test('two stacked modals: the depth of each survives', async () => {
			await load()
			await tab.locator('#open-a').click()
			await tab.locator('dialog.modal-a[open]').waitFor()
			// The first one makes the page inert: the second one opens, as in a real stack, from a click that reaches it anyway.
			await tab.locator('#open-b').evaluate((button) => button.click())
			await tab.locator('dialog.modal-b[open]').waitFor()
			const [a, b] = [tab.locator('dialog.modal-a'), tab.locator('dialog.modal-b')]
			assert.deepEqual([(await read(a)).depth, (await read(b)).depth], ['1', '0'])
			await recolor()
			await settle()
			const [afterA, afterB] = [await read(a), await read(b)]
			assert.deepEqual([afterA.source, afterB.source], [second, second])
			assert.deepEqual([afterA.depth, afterB.depth], ['1', '0'], 'the stack is intact')
			await tab.keyboard.press('Escape')
			await tab.locator('dialog.modal-b[open]').waitFor({ state: 'detached' })
			await tab.keyboard.press('Escape')
			await tab.locator('dialog[open]').waitFor({ state: 'detached' })
		})

		await t.test('drawer and palette: the depth survives', async () => {
			for (const [button, selector] of [
				['#open-drawer', 'dialog.drawer'],
				['#open-palette', 'dialog.palette'],
			]) {
				await load()
				await tab.locator(button).click()
				const dialog = tab.locator(`${selector}[open]`)
				await dialog.waitFor()
				assert.equal((await read(dialog)).depth, '0', selector)
				await recolor()
				await settle()
				const after = await read(dialog)
				assert.equal(after.source, second, `${selector}: the surface changed`)
				assert.equal(after.depth, '0', `${selector}: the depth is still there`)
			}
		})

		await t.test('a theme inside the page is painted, and the native controls and the panels follow the surface they are on', async () => {
			await tab.goto(`${origin}/island`, { waitUntil: 'networkidle' })
			const colors = (selector) =>
				tab.locator(selector).evaluate((element) => {
					const own = globalThis.getComputedStyle(element)
					const field = globalThis.getComputedStyle(element.querySelector('input'))
					const keycap = globalThis.getComputedStyle(element.querySelector('kbd'))
					const quote = globalThis.getComputedStyle(element.querySelector('blockquote'))
					return { background: own.backgroundColor, accent: field.accentColor, caret: field.caretColor, keycap: keycap.backgroundColor, quote: quote.backgroundColor, surface: own.getPropertyValue('--ui-surface').trim() }
				})
			const [page, island, custom] = [await colors('#page'), await colors('#island'), await colors('#custom')]
			assert.notEqual(island.background, 'rgba(0, 0, 0, 0)', 'the island paints itself')
			assert.notEqual(island.background, page.background, 'with the colors of its own theme')
			assert.notEqual(island.accent, page.accent, 'the accent of its fields is the one of its theme')
			assert.notEqual(custom.accent, page.accent, 'and the one of a custom surface')
			assert.notEqual(custom.caret, page.caret, 'as the caret')
			for (const colors of [page, island, custom]) {
				assert.equal(colors.keycap, colors.quote, 'a keycap and a quote are the same panel')
				assert.notEqual(colors.quote, colors.background, 'which is not the surface itself')
			}
		})

		assert.deepEqual(errors, [])
	})
}
