import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName, launchBrowser, skipUnlessChromium } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

// The page reads the cookie of `persist` in the request, as the guide of the sidebar says, so that its HTML has the state right.
const sidebarPage = `<script server lang="ts">
	import { definePage } from '@meekojs/meeko/framework'

	export const route = definePage({ render: 'ssr' })
	const { request } = usePage()
	const stored = /(?:^|; )ui-sidebar=([^;]*)/.exec(request.headers.get('cookie') ?? '')?.[1]
	export const saved = { collapsed: stored === 'collapsed' }
</script>

<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const collapsed = signal(saved.collapsed)
	const hidden = signal(false)
	const clicks = signal('')
	const groups = [
		{ title: 'Trabajo', items: [
			{ label: 'Inicio', href: '#inicio', icon: 'M2.5 7.5 8 2.5l5.5 5M4 6.5v7h3v-4h2v4h3v-7', current: true },
			{ label: 'Proyectos', href: '#proyectos', icon: 'M2 4.5h12v8H2z', badge: 12, action: { label: 'Nuevo proyecto', icon: 'M8 3v10M3 8h10', onSelect: () => (clicks.value = 'nuevo') } },
			{ label: 'Salir', onSelect: () => (clicks.value = 'salir') },
		] },
	]
</script>

<template>
	<div style="display: flex; min-height: 100dvh; flex-wrap: wrap;">
		<UISidebar id="side" persist shortcut label="Principal" model:collapsed="collapsed" bind:groups="groups">
			<snippet name="header" params="folded"><strong id="brand">{folded ? 'M' : 'Meeko'}</strong></snippet>
			<snippet name="footer" params="folded"><span id="user">{folded ? 'A' : 'Ana Pérez'}</span></snippet>
		</UISidebar>
		<main style="padding: 16px; flex: 1;">
			<p id="state">{collapsed.value}|{clicks.value}</p>
			<button id="external" type="button" on:click="() => (collapsed.value = !collapsed.value)">Plegar desde fuera</button>
			<div id="editor" contenteditable="true">texto</div>
			<input id="field" type="text" aria-label="Campo" />
		</main>
	</div>
	<div style="display: flex; min-height: 200px;">
		<UISidebar id="drawerless" collapsible="offcanvas" side="end" label="Secundaria" model:collapsed="hidden" bind:groups="groups" />
		<main style="padding: 16px; flex: 1;">
			<p id="hidden">{hidden.value}</p>
			<button id="hidden-toggle" type="button" on:click="() => (hidden.value = !hidden.value)">Mostrar u ocultar</button>
		</main>
	</div>
</template>
`

const submenuPages = [58, 59]

// A shell whose sidebar stays mounted between pages, with more links than fit: the router marks the current one.
const longLayout = `<script lang="ts">
	import type { Component } from '@meekojs/meeko'
	import { computed, signal } from '@meekojs/meeko'

	const props = defineProps<{ outlet: Component<Record<string, unknown>> }>()

	const badge = signal(0)
	const link = (id: number) => ({ label: 'Página ' + id, to: '/long/[id]', params: { id: String(id) } }) as const
	const groups = computed(() => [
		{ items: [
			...Array.from({ length: ${submenuPages[0]} }, (_, id) => ({ ...link(id), badge: badge.value })),
			{ label: 'Submenú', children: [${submenuPages.map((id) => `link(${id})`).join(', ')}] },
		] },
	])
</script>

<template>
	<div style="display: flex; flex-wrap: wrap;">
		<UISidebar id="long" label="Principal" bind:groups="groups.value" />
		<main style="flex: 1; min-height: 3000px;">
			<MeekoLink id="far" to="/long/[id]" bind:params="{ id: '50' }">Ir a la 50</MeekoLink>
			<button id="native" type="button" command="show-modal" commandfor="long-drawer">Abrir sin modelo</button>
			<button id="badge" type="button" on:click="() => badge.value++">Cambiar los avisos</button>
			<component is="props.outlet" />
		</main>
	</div>
</template>
`
const longPage = `<script server lang="ts">
	import { definePage } from '@meekojs/meeko/framework'

	export const route = definePage({ render: 'ssr', layout: 'long' })
</script>

<template><p>Contenido</p></template>
`

const launch = () => launchBrowser()

async function visit(browser, origin, path, options = {}) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options })
	const tab = await context.newPage()
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
	})
	await tab.goto(origin + path, { waitUntil: 'networkidle' })
	if (options.javaScriptEnabled !== false) await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	return { context, errors, tab }
}

// The root of a bar is the element with its state; its `id` is the one of the panel inside.
const side = (tab, index = 0) => tab.locator('[data-side]').nth(index)
const width = (tab, index = 0) => side(tab, index).evaluate((element) => Math.round(element.getBoundingClientRect().width))
const folded = (tab) => side(tab).getAttribute('data-state')

/** Waits until `locator` is whole inside the box that scrolls it, and checks that the document did not move. */
async function assertRevealed(tab, locator) {
	await locator.evaluate(async (element) => {
		let scroller = element.parentElement
		while (scroller && globalThis.getComputedStyle(scroller).overflowY !== 'auto') scroller = scroller.parentElement
		const shown = () => {
			const box = scroller.getBoundingClientRect()
			const rect = element.getBoundingClientRect()
			return rect.height > 0 && rect.top >= box.top && rect.bottom <= box.bottom
		}
		const deadline = globalThis.performance.now() + 3000
		while (!shown()) {
			if (globalThis.performance.now() > deadline) throw new Error('the current link is out of view')
			await new Promise((resolve) => globalThis.requestAnimationFrame(resolve))
		}
	})
	assert.equal(await tab.evaluate(() => globalThis.scrollY), 0, 'the document does not move')
}
/** Without the pointer: Playwright scrolls the document to retry a click that a transition covers. */
const activate = (locator) => locator.evaluate((element) => element.click())
/** Two frames: what a change scrolls is scrolled by then. */
const nextFrames = (tab) => tab.evaluate(() => new Promise((resolve) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(resolve))))
const currentLink = (root) => root.locator('a[aria-current]')
const bodyScroll = (tab, value) =>
	tab.locator('#long nav').evaluate((nav, top) => {
		if (top !== undefined) nav.parentElement.scrollTop = top
		return nav.parentElement.scrollTop
	}, value)

test(`UISidebar in ${browserName}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/pages/sidebar.meeko': sidebarPage, 'app/layouts/long.meeko': longLayout, 'app/pages/long/[id].meeko': longPage })
	const browser = await launch()
	t.after(() => browser.close())

	await t.test('a drawer opened by a native command closes on a click outside in a browser without `closedby`', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/long/1', { viewport: { width: 390, height: 800 } })
		const drawer = tab.locator('#long-drawer')
		await drawer.evaluate((dialog) => dialog.removeAttribute('closedby'))
		await activate(tab.locator('#native'))
		await drawer.waitFor()

		await tab.mouse.click(380, 400)

		await drawer.waitFor({ state: 'hidden' })
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the button folds the bar into a rail of icons and unfolds it, and the model follows', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/sidebar')
		assert.equal(await folded(tab), 'expanded')
		assert.equal(await width(tab), 256, '--ui-sidebar-width is 16rem')
		const toggle = side(tab).getByRole('button', { name: 'Plegar la barra lateral' })
		assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
		await toggle.click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === 'true|')
		assert.equal(await folded(tab), 'collapsed')
		await tab.waitForFunction(() => Math.round(globalThis.document.querySelector('[data-side]')?.getBoundingClientRect().width ?? 0) === 56)
		assert.equal(await tab.locator('#side #brand').textContent(), 'M', 'the header snippet knows it is folded')
		const unfold = side(tab).getByRole('button', { name: 'Desplegar la barra lateral' })
		assert.equal(await unfold.getAttribute('aria-expanded'), 'false')
		// The text of the items is for the readers: it takes no room, but the link still has its name.
		assert.equal(await side(tab).getByRole('link', { name: 'Proyectos' }).count(), 1)
		const label = await side(tab).getByRole('link', { name: 'Proyectos' }).locator('span', { hasText: 'Proyectos' }).boundingBox()
		assert.ok(label === null || label.width <= 1, 'the label of a link of the rail is visually hidden')
		await unfold.click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === 'false|')
		await tab.waitForFunction(() => Math.round(globalThis.document.querySelector('[data-side]')?.getBoundingClientRect().width ?? 0) === 256)
		assert.equal(await tab.locator('#side #brand').textContent(), 'Meeko')
		// From the code, with the same effect.
		await tab.locator('#external').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('[data-side]')?.getAttribute('data-state') === 'collapsed')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('on the rail each item has a tooltip with its text, with the mouse and with the keyboard', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/sidebar')
		await side(tab).getByRole('button', { name: 'Plegar la barra lateral' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('[data-side]')?.getAttribute('data-state') === 'collapsed')
		await side(tab).getByRole('link', { name: 'Proyectos' }).hover()
		const tip = tab.getByRole('tooltip').filter({ hasText: 'Proyectos' })
		await tip.waitFor({ state: 'visible' })
		assert.equal(await tip.isVisible(), true)
		await tab.mouse.move(700, 600)
		await tip.waitFor({ state: 'hidden' })
		await side(tab).getByRole('link', { name: 'Inicio' }).focus()
		await tab.getByRole('tooltip').filter({ hasText: 'Inicio' }).waitFor({ state: 'visible' })
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('persist writes the cookie, the server paints the state from it, and the shortcut folds the bar', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/sidebar')
		assert.equal(await tab.evaluate(() => globalThis.document.cookie.includes('ui-sidebar=')), false)
		await tab.keyboard.press('Control+b')
		await tab.waitForFunction(() => globalThis.document.querySelector('[data-side]')?.getAttribute('data-state') === 'collapsed')
		assert.equal(await tab.evaluate(() => globalThis.document.cookie.includes('ui-sidebar=collapsed')), true)
		// The next request carries the cookie: without JavaScript the HTML is already folded.
		const reloaded = await context.newPage()
		await reloaded.goto(origin + '/sidebar')
		assert.equal(await reloaded.locator('[data-side]').first().getAttribute('data-state'), 'collapsed')
		await reloaded.close()
		await tab.reload({ waitUntil: 'networkidle' })
		await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		assert.equal(await folded(tab), 'collapsed', 'it stays folded after reloading, with no change to expanded in between')
		await tab.keyboard.press('Control+b')
		await tab.waitForFunction(() => globalThis.document.querySelector('[data-side]')?.getAttribute('data-state') === 'expanded')
		assert.equal(await tab.evaluate(() => globalThis.document.cookie.includes('ui-sidebar=expanded')), true)
		// Inside a contenteditable the keys belong to the editor, and in an input they still fold the bar.
		await tab.locator('#editor').focus()
		await tab.keyboard.press('Control+b')
		assert.equal(await folded(tab), 'expanded')
		await tab.locator('#field').focus()
		await tab.keyboard.press('Control+b')
		await tab.waitForFunction(() => globalThis.document.querySelector('[data-side]')?.getAttribute('data-state') === 'collapsed')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the server paints a folded bar from the cookie, with no JavaScript', async () => {
		const context = await browser.newContext({ javaScriptEnabled: false })
		await context.addCookies([{ name: 'ui-sidebar', value: 'collapsed', url: origin }])
		const tab = await context.newPage()
		await tab.goto(origin + '/sidebar')
		assert.equal(await folded(tab), 'collapsed')
		assert.equal(await width(tab), 56)
		assert.equal(await tab.locator('#state').textContent(), 'true|')
		await context.close()
	})

	await t.test('an item is a link with aria-current or a button, and its action is a button apart', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/sidebar')
		const nav = side(tab).getByRole('navigation', { name: 'Principal' })
		assert.equal(await nav.getByRole('link', { name: 'Inicio' }).getAttribute('aria-current'), 'page')
		assert.equal(await nav.getByRole('link', { name: 'Proyectos' }).getAttribute('aria-current'), null)
		assert.equal(await nav.getByRole('list', { name: 'Trabajo' }).count(), 1)
		await nav.getByRole('button', { name: 'Salir' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === 'false|salir')
		await nav.getByRole('button', { name: 'Nuevo proyecto' }).click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#state')?.textContent === 'false|nuevo')
		// The link has the badge in it; the action is not inside the link.
		assert.equal(await nav.getByRole('link', { name: 'Proyectos' }).locator('button').count(), 0)
		assert.match(await nav.getByRole('link', { name: 'Proyectos' }).textContent(), /12/)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('offcanvas hides the panel and takes it out of the tab order', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/sidebar')
		assert.equal(await side(tab, 1).getAttribute('data-state'), 'expanded')
		assert.equal(await width(tab, 1), 256)
		await tab.locator('#hidden-toggle').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#hidden')?.textContent === 'true')
		await tab.waitForFunction(() => Math.round(globalThis.document.querySelectorAll('[data-side]')[1]?.getBoundingClientRect().width ?? 1) === 0)
		await tab.waitForFunction(() => globalThis.getComputedStyle(globalThis.document.querySelectorAll('[data-side]')[1]).visibility === 'hidden')
		await tab.locator('#hidden-toggle').focus()
		await tab.keyboard.press('Shift+Tab')
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.closest('#drawerless') === null), true, 'the focus does not go into the hidden panel')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('on a narrow screen the panel is a drawer: a button opens it, the focus is trapped and Escape closes it', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/sidebar', { viewport: { width: 390, height: 800 } })
		assert.equal(await tab.locator('#side').isVisible(), false, 'the panel of the wide screens is gone')
		const open = side(tab).getByRole('button', { name: 'Abrir la barra lateral' })
		assert.equal(await open.isVisible(), true)
		await open.click()
		const dialog = side(tab).locator('dialog')
		await dialog.waitFor({ state: 'visible' })
		assert.equal(await dialog.evaluate((element) => element.open), true)
		assert.equal(await dialog.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Proyectos' }).isVisible(), true)
		assert.equal(await dialog.locator('#brand').count(), 1, 'the header and the footer go into the drawer too')
		await tab.keyboard.press('Escape')
		await dialog.waitFor({ state: 'hidden' })
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.getAttribute('aria-label')), 'Abrir la barra lateral', 'the focus goes back to the button')
		// The shortcut opens the drawer instead of folding the bar.
		await tab.keyboard.press('Control+b')
		await dialog.waitFor({ state: 'visible' })
		assert.equal(await folded(tab), 'expanded')
		// The `close` of the closing before arrives in a task of its own, maybe after the new opening: it must not close it again.
		await dialog.evaluate((element) => element.dispatchEvent(new globalThis.Event('close')))
		await tab.waitForTimeout(400)
		assert.equal(await dialog.evaluate((element) => element.open), true, 'a late close event does not close the drawer that opened again')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('an open drawer closes by itself when the window grows past the breakpoint', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/sidebar', { viewport: { width: 390, height: 800 } })
		await side(tab).getByRole('button', { name: 'Abrir la barra lateral' }).click()
		const dialog = side(tab).locator('dialog')
		await dialog.waitFor({ state: 'visible' })
		await tab.setViewportSize({ width: 1280, height: 900 })
		await tab.waitForFunction(() => globalThis.document.querySelector('[data-side] dialog')?.open === false)
		assert.equal(await tab.locator('#side').isVisible(), true, 'the panel is back')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the current link is in view on load, after a navigation and on the rail', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/long/40')
		await assertRevealed(tab, currentLink(tab.locator('#long')))
		await bodyScroll(tab, 0)
		await activate(tab.locator('#far'))
		await tab.waitForURL('**/long/50')
		await assertRevealed(tab, currentLink(tab.locator('#long')))
		await activate(side(tab).getByRole('button', { name: 'Plegar la barra lateral' }))
		await tab.waitForFunction(() => globalThis.document.querySelector('[data-side]')?.getAttribute('data-state') === 'collapsed')
		await assertRevealed(tab, currentLink(tab.locator('#long')))
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the first paint already has the current link in view, with no script', { skip: skipUnlessChromium('scroll-initial-target') }, async () => {
		const { context, tab } = await visit(browser, origin, '/long/40', { javaScriptEnabled: false })
		// First without waiting: with no script there are no frames, and `assertRevealed` would wait for ever.
		assert.ok((await bodyScroll(tab)) > 0, 'the list is painted at its start')
		await assertRevealed(tab, currentLink(tab.locator('#long')))
		// A link that the list had to scroll to is not left against the edge of its box.
		const gap = await currentLink(tab.locator('#long')).evaluate((link) => link.parentElement.parentElement.getBoundingClientRect().bottom - link.getBoundingClientRect().bottom)
		assert.ok(gap >= 48, `the link keeps room below it: ${gap}px`)
		await context.close()
	})

	// The browser aligns the target of the first scroll whether it is in view or not: only the edge it aligns to, and the padding of the box, leave a visible link where it is.
	await t.test('the first paint leaves the list where it is when the current link is already in view', { skip: skipUnlessChromium('scroll-initial-target') }, async () => {
		for (const javaScriptEnabled of [false, true]) {
			const { context, errors, tab } = await visit(browser, origin, '/long/16', { javaScriptEnabled })
			if (javaScriptEnabled) await nextFrames(tab)
			assert.equal(await bodyScroll(tab), 0, `the list stays at its start ${javaScriptEnabled ? 'with' : 'without'} script`)
			assert.equal(await currentLink(tab.locator('#long')).count(), 1)
			assert.deepEqual(errors, [])
			await context.close()
		}
	})

	await t.test('going to a page whose link is already in view does not move the list', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/long/40')
		await assertRevealed(tab, currentLink(tab.locator('#long')))
		const before = await bodyScroll(tab)
		await activate(tab.locator('#long').getByRole('link', { name: 'Página 38' }))
		await tab.locator('#long a[aria-current][href$="/38"]').waitFor()
		await nextFrames(tab)
		assert.equal(await bodyScroll(tab), before)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('on the rail, the button of the submenu that holds the current page is in view', async () => {
		const { context, errors, tab } = await visit(browser, origin, `/long/${submenuPages[1]}`)
		await assertRevealed(tab, currentLink(tab.locator('#long')))
		await activate(side(tab).getByRole('button', { name: 'Plegar la barra lateral' }))
		await assertRevealed(tab, tab.locator('#long button[data-current]'))
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('a change of the items that keeps the current page does not undo the scroll of the reader', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/long/40')
		await assertRevealed(tab, currentLink(tab.locator('#long')))
		await bodyScroll(tab, 0)
		await activate(tab.locator('#badge'))
		await tab.locator('#long a').first().getByText('1', { exact: true }).waitFor()
		await nextFrames(tab)
		assert.equal(await bodyScroll(tab), 0)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the drawer opens with the current link in view, also with a native command', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/long/40', { viewport: { width: 390, height: 800 } })
		const dialog = side(tab).locator('dialog')
		await activate(side(tab).getByRole('button', { name: 'Abrir la barra lateral' }))
		await assertRevealed(tab, currentLink(dialog))
		await tab.keyboard.press('Escape')
		await dialog.waitFor({ state: 'hidden' })
		await activate(tab.locator('#native'))
		await assertRevealed(tab, currentLink(dialog))
		assert.deepEqual(errors, [])
		await context.close()
	})
})
