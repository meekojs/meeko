import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { startDevServer } from '../../../scripts/test-support/dev-server.ts'
import { launchBrowser, skipUnlessChromium } from './helpers/browser.mjs'
import { prepareDemo } from './helpers/demo.mjs'
import { finger } from './helpers/finger.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const demo = fileURLToPath(new URL('../../../apps/ui/', import.meta.url))
const output = fileURLToPath(new URL('../.meeko/', import.meta.url))

async function until(check, message) {
	const start = Date.now()
	while (!(await check())) {
		if (Date.now() - start > 30_000) throw new Error(message())
		await new Promise((done) => setTimeout(done, 50))
	}
}

test('modals hydrate, stack, settle, restore focus and work on mobile', { timeout: 120_000 }, async (context) => {
	const cli = fileURLToPath(new URL('../../meeko/dist/cli.js', import.meta.url))
	await prepareDemo()
	const { origin, stop } = await startDevServer({ root: demo, cli, path: '/components/modal', startupTimeout: 75_000 })
	context.after(stop)
	const browser = await launchBrowser()
	context.after(() => browser.close())
	const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
	const failures = []
	page.on('pageerror', (error) => failures.push(error.message))
	page.on('console', (message) => {
		if (message.type() === 'error') failures.push(message.text())
	})
	await page.goto(`${origin}/components/modal`, { waitUntil: 'networkidle' })
	const settleMotion = () => page.locator('dialog[open]').evaluateAll((elements) => Promise.all(elements.flatMap((element) => element.getAnimations().map((animation) => animation.finished.catch(() => {})))))
	const assertBackdrop = async (count) => {
		const dialogs = page.locator('dialog[open]')
		assert.equal(await dialogs.count(), count)
		const colors = await dialogs.evaluateAll((elements) => elements.map((element) => globalThis.getComputedStyle(element, '::backdrop').backgroundColor))
		assert.equal(colors.filter((color) => color === 'rgba(0, 0, 0, 0.5)').length, 1, 'only the top modal dims the background')
		assert.equal(colors.filter((color) => color === 'rgba(0, 0, 0, 0)').length, count - 1, 'lower backdrops stay transparent')
		assert.equal(await page.locator('dialog[open][data-meeko-ui-modal-top]').count(), 1)
	}
	assert.equal(await page.locator('dialog[open]').count(), 0, 'SSR starts with closed dialogs')
	const trigger = page.getByRole('button', { name: 'Abrir confirmación', exact: true })
	await trigger.click()
	await page.locator('dialog[open]').waitFor()
	assert.equal(await page.getByRole('dialog', { name: 'Confirmar acción', exact: true }).count(), 1)
	await assertBackdrop(1)
	// Declarative dialogs occur earlier in the DOM but can be opened last.
	await page.getByRole('button', { name: 'Modal declarativo', exact: true }).evaluate((element) => element.click())
	await until(
		async () => (await page.locator('dialog[open]').count()) === 2,
		() => 'Declarative modal did not stack',
	)
	await assertBackdrop(2)
	const declarative = page.getByRole('dialog', { name: 'Un modal declarativo', exact: true })
	assert.equal(await declarative.evaluate((element) => element.hasAttribute('data-meeko-ui-modal-top')), true, 'opening order wins over DOM order')
	await declarative.evaluate((element) => element.close())
	await until(
		async () => (await page.locator('dialog[open][data-meeko-ui-modal-top]').count()) === 1,
		() => 'Native close did not restore backdrop ownership',
	)
	await assertBackdrop(1)
	await page.locator('dialog[open][data-meeko-ui-modal-top]').getByRole('button', { name: 'Abrir otro modal', exact: true }).click()
	await until(
		async () => (await page.locator('dialog[open]').count()) === 2,
		() => 'Nested modal did not open',
	)
	await assertBackdrop(2)
	await page.locator('dialog[open][data-meeko-ui-modal-top]').getByRole('button', { name: 'Abrir otro modal', exact: true }).click()
	await until(
		async () => (await page.locator('dialog[open]').count()) === 3,
		() => 'Third modal did not open',
	)
	await assertBackdrop(3)
	await settleMotion()
	// Sizes lg, md and sm: each dialog is as wide as its token, within the screen.
	const sized = await page.locator('dialog[open]').evaluateAll((elements) =>
		elements.map((element, index) => {
			const probe = globalThis.document.createElement('div')
			probe.style.width = `min(var(--ui-modal-width-${['lg', 'md', 'sm'][index]}), calc(100vw - var(--ui-space-8)))`
			globalThis.document.body.append(probe)
			const expected = probe.getBoundingClientRect().width
			probe.remove()
			// offsetWidth: a dialog behind is scaled down, which its layout width ignores.
			return Math.abs(element.offsetWidth - expected) < 1
		}),
	)
	assert.deepEqual(sized, [true, true, true])
	const widths = await page.locator('dialog[open]').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().width))
	assert.ok(widths[0] > widths[1] && widths[1] > widths[2], 'nested demo dialogs have distinct sizes')
	assert.equal(await page.locator('dialog[open][data-meeko-ui-modal-behind]').count(), 2)
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.closest('dialog')?.hasAttribute('data-meeko-ui-modal-top')), true, 'focus stays in the top modal')
	await mkdir(output, { recursive: true })
	await page.screenshot({ path: `${output}/modal-stack-desktop.png` })
	await page.setViewportSize({ width: 390, height: 844 })
	await assertBackdrop(3)
	await page.screenshot({ path: `${output}/modal-stack-mobile.png` })
	await page.setViewportSize({ width: 1280, height: 800 })
	await page.mouse.click(8, 8)
	await until(
		async () => (await page.locator('dialog[open]').count()) === 2,
		() => 'Backdrop closed the wrong modal',
	)
	await assertBackdrop(2)
	await page.keyboard.press('Escape')
	await until(
		async () => (await page.locator('dialog[open]').count()) === 1,
		() => 'Escape closed the wrong stack',
	)
	await assertBackdrop(1)
	// The promise of open() settles when the exit ends, a moment after the dialog stops being [open].
	await page.locator('dialog[open]', { hasText: 'adicional cancelada' }).waitFor()
	await settleMotion()
	assert.equal(await page.locator('dialog[open]').evaluate((element) => globalThis.getComputedStyle(element).scale), '1', 'previous modal returns to full size')
	await page.getByRole('button', { name: 'Confirmar', exact: true }).click()
	assert.equal(await page.locator('dialog[data-meeko-ui-modal-state="closing"]').count(), 1, 'programmatic confirmation keeps the modal mounted during its exit')
	await until(
		async () => (await page.locator('dialog[open]').count()) === 0,
		() => 'Modal did not close',
	)
	await page.getByRole('status').first().filter({ hasText: 'Acción confirmada' }).waitFor()
	assert.equal(await page.locator('[data-meeko-ui-modal-order], [data-meeko-ui-modal-top]').count(), 0, 'closed dialogs release backdrop ownership')
	assert.equal(await trigger.evaluate((element) => element === element.ownerDocument.activeElement), true, 'focus returns to the opener')
	await trigger.click()
	await page.locator('dialog[open]').waitFor()
	await mkdir(output, { recursive: true })
	await page.screenshot({ path: `${output}/modal-desktop.png` })
	await page.mouse.click(8, 8)
	await until(
		async () => (await page.locator('dialog[open]').count()) === 0,
		() => 'Backdrop did not dismiss',
	)
	await page.getByRole('status').first().filter({ hasText: 'Acción cancelada' }).waitFor()
	await page.getByRole('button', { name: 'Modal declarativo', exact: true }).click()
	await page.locator('dialog[open]').waitFor()
	await page.getByLabel('Nombre', { exact: true }).fill('Diego')
	await page.getByRole('button', { name: 'Listo', exact: true }).click()
	await page.getByRole('button', { name: 'Modal declarativo', exact: true }).evaluate((element) => element.click())
	await settleMotion()
	assert.equal(await page.locator('dialog[open]').count(), 1, 'reopening cancels a declarative exit')
	assert.equal(await page.getByLabel('Nombre', { exact: true }).inputValue(), 'Diego', 'reopening preserves the mounted content')
	await page.getByRole('button', { name: 'Listo', exact: true }).click()
	await until(
		async () => (await page.locator('dialog[open]').count()) === 0,
		() => 'Declarative close animation did not finish',
	)
	await page.getByRole('button', { name: 'Cierre protegido', exact: true }).click()
	await page.locator('dialog[open]').waitFor()
	await page.keyboard.press('Escape')
	await page.mouse.click(8, 8)
	assert.equal(await page.locator('dialog[open]').count(), 1)
	assert.equal(await page.getByRole('button', { name: 'Cerrar modal' }).count(), 0)
	await page.getByRole('button', { name: 'Terminar', exact: true }).click()
	await until(
		async () => (await page.locator('dialog[open]').count()) === 0,
		() => 'Protected modal exit did not finish',
	)
	await page.setViewportSize({ width: 390, height: 844 })
	await trigger.click()
	await page.locator('dialog[open]').waitFor()
	const bounds = await page.locator('dialog[open]').boundingBox()
	assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390)
	assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 844)
	await page.screenshot({ path: `${output}/modal-mobile.png` })
	await page.getByRole('button', { name: 'Cerrar modal', exact: true }).click()
	await until(
		async () => (await page.locator('dialog[open]').count()) === 0,
		() => 'Close button did not dismiss',
	)
	await page.getByRole('link', { name: 'Meeko UI, inicio', exact: true }).click()
	await page.getByRole('heading', { name: 'Tu interfaz. Con el lenguaje de Meeko.' }).waitFor()
	await page.getByRole('link', { name: /Interacciones completas/ }).click()
	await page.emulateMedia({ reducedMotion: 'reduce' })
	await trigger.click()
	await page.locator('dialog[open]').waitFor()
	assert.equal(await page.locator('dialog[open]').count(), 1, 'host survives client navigation')
	assert.equal(await page.locator('dialog[open]').evaluate((element) => element.getAnimations().length), 0, 'reduced motion skips entrance animations')
	await page.keyboard.press('Escape')
	await until(
		async () => (await page.locator('dialog[open]').count()) === 0,
		() => 'Reduced-motion close did not finish',
	)
	// The rebuild of the linked package is covered in the core (framework-context-identity); this test never writes to the shared dist.
	await page.goto(`${origin}/components/modal`, { waitUntil: 'networkidle' })
	await trigger.click()
	await page.locator('dialog[open]').waitFor()
	assert.deepEqual(failures, [], 'no hydration or browser errors')
})

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

/** A long page with one dialog of each kind and a veto that the test controls through `globalThis.__dialogs`. */
const dialogsPage = `<script lang="ts">
	import { onMounted, signal } from '@meekojs/meeko'

	const modal = signal(false)
	const drawer = signal(false)
	const palette = signal(false)
	const notice = signal(false)
	const bare = signal(false)
	const preferred = signal(false)
	const asked = signal<string[]>([])
	const dismissed = signal<string[]>([])
	const control = { allow: false, delay: 0, closeModal: () => (modal.value = false) }
	const decide = (reason: string) => {
		asked.value = [...asked.value, reason]
		return control.delay ? new Promise<boolean>((done) => setTimeout(() => done(control.allow), control.delay)) : control.allow
	}
	onMounted(() => {
		;(globalThis as Record<string, unknown>).__dialogs = control
	})
</script>

<template>
	<main style="padding: 24px; height: 4000px;">
		<button id="open-modal" type="button" on:click="() => (modal.value = true)">Modal</button>
		<button id="open-drawer" type="button" on:click="() => (drawer.value = true)">Cajón</button>
		<button id="open-palette" type="button" on:click="() => (palette.value = true)">Paleta</button>
		<button id="open-notice" type="button" on:click="() => (notice.value = true)">Aviso</button>
		<button id="open-bare" type="button" on:click="() => (bare.value = true)">Texto</button>
		<button id="open-preferred" type="button" on:click="() => (preferred.value = true)">Preferido</button>
		<UIModal model="notice" title="Aviso"><p>Sólo texto y un botón.</p><snippet name="footer"><button id="notice-ok" type="button" on:click="() => (notice.value = false)">Entendido</button></snippet></UIModal>
		<UIModal model="bare" title="Sólo texto"><p>Nada que enfocar salvo el cierre.</p></UIModal>
		<UIModal model="preferred" title="Con preferido"><input id="first" aria-label="Primero" /><input id="second" aria-label="Segundo" autofocus /></UIModal>
		<UIModal model="modal" title="Formulario" bind:beforeDismiss="decide" on:close="(reason) => (dismissed.value = [...dismissed.value, reason])"><input id="field" aria-label="Campo" /></UIModal>
		<UIDrawer model="drawer" title="Panel" bind:beforeDismiss="decide"><p>Contenido</p><input id="drawer-field" aria-label="Campo del panel" /></UIDrawer>
		<UICommandPalette model="palette" bind:trigger="false" bind:shortcut="false" label="Acciones" bind:results="['Copiar']" status="ready" />
		<p id="out">{asked.value.join()}|{dismissed.value.join()}</p>
	</main>
</template>
`

async function openDialogsPage(context, options, pageOptions = {}) {
	const { origin } = await createNativeApp(context, { 'app/pages/dialogs.meeko': dialogsPage, 'app/pages/dialogs.route.ts': route })
	const browser = await launchBrowser(options)
	context.after(() => browser.close())
	const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, ...pageOptions })
	await page.goto(`${origin}/dialogs`, { waitUntil: 'networkidle' })
	await page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0 && globalThis.__dialogs)
	return page
}

const noDialogs = (page) => page.waitForFunction(() => globalThis.document.querySelectorAll('dialog[open]').length === 0)

test('an open dialog keeps the page from scrolling, without moving it sideways', { timeout: 300_000 }, async (context) => {
	// Classic scrollbars: the headless default hides them, and then there is no gutter whose jump to measure.
	const page = await openDialogsPage(context, { ignoreDefaultArgs: ['--hide-scrollbars'] })
	const contentRight = () => page.locator('main').evaluate((element) => Math.round(element.getBoundingClientRect().right))
	const scrollY = () => page.evaluate(() => globalThis.scrollY)
	const before = await contentRight()
	for (const [name, opener] of [
		['modal', '#open-modal'],
		['drawer', '#open-drawer'],
		['palette', '#open-palette'],
	]) {
		await page.locator(opener).click()
		await page.locator('dialog[open]').waitFor()
		await page.waitForTimeout(400)
		await page.mouse.move(6, 400)
		await page.mouse.wheel(0, 600)
		await page.waitForTimeout(200)
		assert.equal(await scrollY(), 0, `the wheel does not scroll the page behind the ${name}`)
		assert.equal(await contentRight(), before, `the page does not move sideways while the ${name} is open`)
		await page.evaluate(() => (globalThis.__dialogs.allow = true))
		await page.keyboard.press('Escape')
		// The lock stays until the exit ends.
		await page.waitForFunction(() => globalThis.document.querySelectorAll('dialog[open], dialog[data-meeko-ui-modal-state]').length === 0)
		await page.mouse.wheel(0, 300)
		await page.waitForFunction(() => globalThis.scrollY > 0)
		assert.equal(await contentRight(), before, `the page is where it was after the ${name} closes`)
		await page.evaluate(() => globalThis.scrollTo(0, 0))
	}
})

test('beforeDismiss keeps a modal or a drawer open for Escape, the backdrop and the close button, and only for them', { timeout: 300_000 }, async (context) => {
	const page = await openDialogsPage(context)
	const state = async () => {
		const [asked, dismissed] = (await page.locator('#out').textContent()).split('|')
		return { asked: asked ? asked.split(',') : [], dismissed: dismissed ? dismissed.split(',') : [] }
	}
	const allow = (allow, delay = 0) => page.evaluate((control) => Object.assign(globalThis.__dialogs, control), { allow, delay })
	const open = async (opener) => {
		await page.locator(opener).click()
		await page.locator('dialog[open]').waitFor()
		await page.waitForTimeout(400)
	}
	await open('#open-modal')
	await page.keyboard.press('Escape')
	await page.mouse.click(8, 8)
	await page.getByRole('button', { name: 'Cerrar modal', exact: true }).click()
	await page.waitForTimeout(150)
	assert.deepEqual(await state(), { asked: ['escape', 'backdrop', 'button'], dismissed: [] }, 'each way asks, and a vetoed close emits nothing')
	assert.equal(await page.locator('dialog[open]').count(), 1, 'the veto keeps it open')
	// Escape again with no click in between: the browser closes the dialog whatever the event says, and it opens again.
	await page.keyboard.press('Escape')
	await page.keyboard.press('Escape')
	await page.waitForTimeout(250)
	assert.equal(await page.locator('dialog[open]').count(), 1, 'a second Escape without a user activation does not skip the veto')
	assert.equal((await state()).dismissed.length, 0)
	// An asynchronous veto: the dialog waits for it, and a second request meanwhile does not ask again.
	await allow(true, 80)
	await page.keyboard.press('Escape')
	await page.keyboard.press('Escape')
	await page.waitForFunction(() => globalThis.document.querySelector('#out').textContent.endsWith('|escape'))
	await noDialogs(page)
	assert.deepEqual((await state()).dismissed, ['escape'])
	// A close by the consumer is not asked.
	await allow(false)
	await open('#open-modal')
	const before = (await state()).asked.length
	await page.evaluate(() => globalThis.__dialogs.closeModal())
	await noDialogs(page)
	assert.equal((await state()).asked.length, before, 'open = false is not vetoed')
	// The drawer asks too, with the same three ways.
	await open('#open-drawer')
	await page.keyboard.press('Escape')
	await page.getByRole('button', { name: 'Cerrar panel', exact: true }).click()
	await page.waitForTimeout(150)
	assert.deepEqual((await state()).asked.slice(before), ['escape', 'button'])
	assert.equal(await page.locator('dialog[open]').count(), 1)
	await allow(true)
	await page.keyboard.press('Escape')
	await noDialogs(page)
})

test('the rows of a command palette are not Tab stops: the focus stays in the field and goes on to the close button', { timeout: 300_000 }, async (context) => {
	const page = await openDialogsPage(context)
	await page.locator('#open-palette').click()
	await page.getByRole('option', { name: 'Copiar', exact: true }).waitFor()
	await page.waitForTimeout(400)
	assert.equal(await page.getByRole('option').evaluateAll((rows) => rows.every((row) => row.tabIndex === -1)), true)
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.getAttribute('role')), 'combobox')
	await page.keyboard.press('Tab')
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.getAttribute('aria-label')), 'Cerrar la búsqueda')
})

/** What has the focus, as a short name that the assertions read: the id, the label of a button or the dialog itself. */
const focused = (page) => page.evaluate(() => (globalThis.document.activeElement?.localName === 'dialog' ? 'dialog' : globalThis.document.activeElement?.id || globalThis.document.activeElement?.getAttribute('aria-label') || globalThis.document.activeElement?.localName))

const initialFocusCases = [
	['a modal with a form', '#open-modal', 'field'],
	['a modal with a footer button and no field', '#open-notice', 'notice-ok'],
	['a modal with only text', '#open-bare', 'Cerrar modal'],
	['a modal whose second field has autofocus', '#open-preferred', 'second'],
	['a drawer with a field', '#open-drawer', 'drawer-field'],
]

test('the focus starts on the first control of the content, and the close button comes last in the Tab order', { timeout: 300_000 }, async (context) => {
	const page = await openDialogsPage(context)
	await page.evaluate(() => (globalThis.__dialogs.allow = true))
	for (const [name, opener, expected] of initialFocusCases) {
		await page.locator(opener).click()
		await page.locator('dialog[open]').waitFor()
		assert.equal(await focused(page), expected, `${name}: the first control of its content has the focus`)
		await page.keyboard.press('Escape')
		await noDialogs(page)
		assert.equal(await page.locator(opener).evaluate((element) => element === element.ownerDocument.activeElement), true, `${name}: the focus returns to the opener`)
	}
	await page.locator('#open-modal').click()
	await page.locator('dialog[open]').waitFor()
	await page.keyboard.press('Tab')
	assert.equal(await focused(page), 'Cerrar modal', 'the close button is the last stop')
	await page.keyboard.press('Shift+Tab')
	assert.equal(await focused(page), 'field', 'and Shift+Tab goes back to the content')
})

test('on a touch screen the focus does not open the keyboard, unless the dialog asks for a field with autofocus', { timeout: 300_000 }, async (context) => {
	const page = await openDialogsPage(context, undefined, { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
	assert.equal(await page.evaluate(() => globalThis.matchMedia('(pointer: coarse)').matches), true, 'the context is coarse')
	await page.evaluate(() => (globalThis.__dialogs.allow = true))
	for (const [opener, expected] of [
		['#open-modal', 'dialog'],
		['#open-notice', 'notice-ok'],
		['#open-preferred', 'second'],
		['#open-drawer', 'dialog'],
	]) {
		await page.locator(opener).tap()
		await page.locator('dialog[open]').waitFor()
		assert.equal(await focused(page), expected, `${opener}: the focus on a touch screen`)
		await page.keyboard.press('Escape')
		await noDialogs(page)
	}
})

test('a modal and a drawer keep clear of the safe area of the device, and are as before where there is none', { timeout: 300_000, skip: skipUnlessChromium('the safe area is emulated through the protocol of Chromium') }, async (context) => {
	const page = await openDialogsPage(context)
	await page.setViewportSize({ width: 390, height: 300 })
	await page.evaluate(() => (globalThis.__dialogs.allow = true))
	const session = await page.context().newCDPSession(page)
	const style = (selector, ...names) => page.locator(selector).evaluate((element, list) => Object.fromEntries(list.map((name) => [name, globalThis.getComputedStyle(element)[name]])), names)
	const check = async (insets, modal, drawer) => {
		await session.send('Emulation.setSafeAreaInsetsOverride', { insets })
		for (const [opener, selector, expected] of [
			['#open-modal', 'dialog[open]', modal],
			['#open-drawer', 'dialog[open] > div:not([popover])', drawer],
		]) {
			await page.locator(opener).click()
			await page.locator('dialog[open]').waitFor()
			assert.deepEqual(await style(selector, ...Object.keys(expected)), expected, `${opener} with ${JSON.stringify(insets)}`)
			await page.keyboard.press('Escape')
			await noDialogs(page)
		}
	}
	// A phone in landscape with a notch: the dialog is as tall as the screen minus its margin and the larger inset, twice.
	await check({ top: 47, bottom: 34, left: 44, right: 44 }, { maxHeight: '174px' }, { paddingTop: '47px', paddingBottom: '34px', paddingLeft: '44px', paddingRight: '0px' })
	await check({ top: 0, bottom: 0, left: 0, right: 0 }, { maxHeight: '268px' }, { paddingTop: '0px', paddingBottom: '0px', paddingLeft: '0px', paddingRight: '0px' })
})

/** Three drawers for a finger: one that vetoes, one from the end, one that is not dismissed by the user. */
const swipePage = `<script lang="ts">
	import { onMounted, signal } from '@meekojs/meeko'

	const start = signal(false)
	const end = signal(false)
	const fixed = signal(false)
	const toast = useToast()
	const notify = () => toast.add({ text: 'Aviso', duration: 0 })
	const asked = signal<string[]>([])
	const control = { allow: false }
	const decide = (reason: string) => {
		asked.value = [...asked.value, reason]
		return control.allow
	}
	onMounted(() => {
		;(globalThis as Record<string, unknown>).__swipe = control
	})
</script>

<template>
	<main style="padding: 24px; height: 2000px;">
		<button id="open-start" type="button" on:click="() => (start.value = true)">Inicio</button>
		<button id="open-end" type="button" on:click="() => (end.value = true)">Fin</button>
		<button id="open-fixed" type="button" on:click="() => (fixed.value = true)">Fijo</button>
		<UIDrawer model="start" title="Inicio" bind:beforeDismiss="decide">
			<div id="tall" style="height: 1600px;">Largo</div>
			<div id="wide" style="width: 200px; overflow-x: auto;"><div style="width: 800px;">Ancho</div></div>
			<input id="field" aria-label="Campo" />
		</UIDrawer>
		<UIDrawer model="end" side="end" title="Fin"><button id="notify" type="button" on:click="notify">Avisar</button></UIDrawer>
		<UIDrawer model="fixed" closedBy="none" title="Fijo"><p>Contenido</p></UIDrawer>
		<p id="asked">{asked.value.join()}</p>
	</main>
</template>
`

/** A phone with the page of `swipePage`, a finger, and what opens and measures a drawer. */
async function openSwipePage(context) {
	const { origin } = await createNativeApp(context, { 'app/pages/swipe.meeko': swipePage, 'app/pages/swipe.route.ts': route })
	const browser = await launchBrowser()
	context.after(() => browser.close())
	const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
	await page.goto(`${origin}/swipe`, { waitUntil: 'networkidle' })
	await page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0 && globalThis.__swipe)
	const touch = await finger(page)
	const dialog = (title) => page.locator('dialog', { has: page.locator('h2', { hasText: new RegExp(`^${title}$`) }) })
	return {
		page,
		touch,
		dialog,
		/** Opens the drawer and waits for its entrance to end. */
		async open(opener, title) {
			await page.locator(opener).click()
			await dialog(title).and(page.locator('[open]')).waitFor()
			await dialog(title).evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)))
		},
		/** Where the panel is, in px from its place, and what it leaves in line. */
		async where(title) {
			return dialog(title).evaluate((element) => ({ x: Math.round(element.getBoundingClientRect().x), left: element.offsetLeft, dragged: /translate|--ui-swipe|transition/.test(element.getAttribute('style') ?? ''), open: element.open }))
		},
		asked: () => page.locator('#asked').textContent(),
		/** Waits for the panel to be back in its place. */
		async back(title) {
			await dialog(title).evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)))
		},
	}
}

/** The drawers are gone, their exit included. */
const gone = (page) => page.waitForFunction(() => globalThis.document.querySelectorAll('dialog[open], dialog[data-meeko-ui-modal-state]').length === 0)

const onlyChromium = skipUnlessChromium('the finger is a touch event of the protocol of Chromium')

test('a drawer follows a finger toward its edge, clears its backdrop, comes back if let go short and asks beforeDismiss when let go past 40%', { timeout: 300_000, skip: onlyChromium }, async (context) => {
	const { page, touch, dialog, open, where, asked, back } = await openSwipePage(context)
	await open('#open-start', 'Inicio')
	const place = (await where('Inicio')).x
	const from = { x: 300, y: 600 }
	const to = (dx) => ({ x: from.x + dx, y: from.y })
	// Short of the threshold: it follows, the backdrop clears, and it comes back.
	await touch.down(from.x, from.y)
	await touch.slide(from, to(-70))
	const dragged = await where('Inicio')
	assert.ok(dragged.x < place - 30 && dragged.x >= place - 70, `it follows the finger: ${dragged.x}`)
	await page.waitForFunction(() => globalThis.getComputedStyle(globalThis.document.querySelector('dialog[open]'), '::backdrop').opacity < 0.9)
	await touch.hold(300)
	await touch.up()
	await back('Inicio')
	assert.deepEqual(await where('Inicio'), { x: place, left: dragged.left, dragged: false, open: true }, 'back in place, nothing in line')
	assert.equal(await asked(), '', 'it was not asked: it was not dismissed')
	await page.waitForFunction(() => globalThis.getComputedStyle(globalThis.document.querySelector('dialog[open]'), '::backdrop').opacity === '1')
	// Past the threshold: it asks as the button does, and the veto puts it back.
	await touch.down(from.x, from.y)
	await touch.slide(from, to(-200))
	await touch.hold(300)
	await touch.up()
	await page.locator('#asked', { hasText: 'button' }).waitFor()
	await back('Inicio')
	assert.deepEqual(await where('Inicio'), { x: place, left: dragged.left, dragged: false, open: true }, 'a denied dismissal puts it back')
	// Allowed: it goes on from where the finger let go.
	await page.evaluate(() => (globalThis.__swipe.allow = true))
	await page.evaluate(() => {
		const start = globalThis.document.startViewTransition.bind(globalThis.document)
		globalThis.document.startViewTransition = (options) => {
			const transition = start(options)
			globalThis.__swipeExit = { types: [...transition.types] }
			void transition.ready.then(() => {
				const group = globalThis.getComputedStyle(globalThis.document.documentElement, '::view-transition-group(ui-drawer-left)')
				globalThis.__swipeExit.from = new globalThis.DOMMatrix(group.transform).e
				globalThis.__swipeExit.animations = globalThis.document.getAnimations().map((animation) => animation.effect?.pseudoElement)
			})
			return transition
		}
	})
	await touch.down(from.x, from.y)
	await touch.slide(from, to(-200))
	// The browser delivers the moves of the finger a frame at a time.
	await touch.rest(100)
	const letGo = (await where('Inicio')).x
	await touch.hold(300)
	await touch.up()
	await gone(page)
	const exit = await page.evaluate(() => globalThis.__swipeExit)
	assert.deepEqual(exit.types, ['ui-modal-close'])
	assert.ok(Math.abs(exit.from - letGo) < 2, `the exit starts where it was let go (${exit.from} against ${letGo})`)
	assert.ok(exit.animations.includes('::view-transition-old(ui-drawer-left)'), JSON.stringify(exit.animations))
	assert.equal(await asked(), 'button,button')
	// Opened again, it enters from its edge as ever and nothing is left in line.
	await open('#open-start', 'Inicio')
	assert.deepEqual(await where('Inicio'), { x: place, left: dragged.left, dragged: false, open: true })
	await dialog('Inicio').locator('button[command="close"]').click()
	await gone(page)
})

test('a drawer from the end, and one in RTL, leave through their own edge; one that is not dismissed does not move', { timeout: 300_000, skip: onlyChromium }, async (context) => {
	const { page, touch, open, where } = await openSwipePage(context)
	const from = { x: 200, y: 600 }
	await open('#open-end', 'Fin')
	const place = (await where('Fin')).x
	await touch.down(from.x, from.y)
	await touch.slide(from, { x: from.x - 60, y: from.y })
	assert.equal((await where('Fin')).x, place, 'toward the middle of the screen it stays')
	await touch.slide({ x: from.x - 60, y: from.y }, { x: from.x + 160, y: from.y })
	await touch.hold(300)
	await touch.up()
	await gone(page)
	// RTL: the panel that starts the line is on the right, and leaves through it.
	await page.evaluate(() => (globalThis.document.documentElement.dir = 'rtl'))
	await open('#open-start', 'Inicio')
	await page.evaluate(() => (globalThis.__swipe.allow = true))
	assert.ok((await where('Inicio')).x > 0, 'in RTL it is on the right')
	await touch.down(from.x, from.y)
	await touch.slide(from, { x: from.x + 200, y: from.y })
	await touch.hold(300)
	await touch.up()
	await gone(page)
	// `closedBy="none"`: no drag, and the browser keeps the whole touch.
	await open('#open-fixed', 'Fijo')
	assert.equal(await page.locator('dialog[open]').evaluate((element) => globalThis.getComputedStyle(element).touchAction), 'auto')
	await touch.down(from.x, from.y)
	await touch.slide(from, { x: from.x - 150, y: from.y })
	const fixed = await where('Fijo')
	await touch.up()
	assert.deepEqual({ dragged: fixed.dragged, open: fixed.open }, { dragged: false, open: true })
})

test('what scrolls or drags by itself in a drawer is not a drawer drag: the body, a box that scrolls sideways and a field', { timeout: 300_000, skip: onlyChromium }, async (context) => {
	const { page, touch, open, where } = await openSwipePage(context)
	await open('#open-start', 'Inicio')
	const centre = (selector) => page.locator(selector).evaluate((element) => ({ x: element.getBoundingClientRect().x + 40, y: element.getBoundingClientRect().y + 10 }))
	const body = await centre('dialog[open] #tall')
	await touch.down(body.x, body.y)
	const scrolled = () => globalThis.document.querySelector('dialog[open] #tall').parentElement.scrollTop > 20
	await touch.scroll(body, -20, scrolled)
	await touch.up()
	assert.equal(await page.evaluate(scrolled), true, 'the body scrolls')
	assert.equal((await where('Inicio')).dragged, false, 'a vertical drag scrolls the body and moves nothing')
	for (const selector of ['dialog[open] #wide', 'dialog[open] #field']) {
		const point = await centre(selector)
		await touch.down(point.x, point.y)
		await touch.slide(point, { x: point.x - 120, y: point.y })
		assert.equal((await where('Inicio')).dragged, false, `${selector} keeps its own horizontal drag`)
		await touch.up()
	}
	assert.equal(await page.locator('#asked').textContent(), '')
})

test('a toast over a drawer is dismissed by its own drag, and the drawer stays', { timeout: 300_000, skip: onlyChromium }, async (context) => {
	const { page, touch, open, where } = await openSwipePage(context)
	await open('#open-end', 'Fin')
	const place = await where('Fin')
	await page.locator('#notify').click()
	// The host of the toasts is inside of the open dialog: the drag of one reaches the drawer too.
	const toast = page.locator('dialog[open] div[popover][aria-live] > div')
	await toast.waitFor()
	await toast.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)))
	const box = await toast.boundingBox()
	const from = { x: box.x + 20, y: box.y + box.height / 2 }
	await touch.down(from.x, from.y)
	await touch.slide(from, { x: from.x + box.width * 0.6, y: from.y })
	assert.deepEqual(await where('Fin'), place, 'the drawer does not follow the toast')
	await touch.hold(300)
	await touch.up()
	await toast.waitFor({ state: 'detached' })
	assert.deepEqual(await where('Fin'), place)
})
