import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser, skipUnlessChromium } from './helpers/browser.mjs'
import { finger } from './helpers/finger.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

/** Toasts, two stacked modals and an alert, each with a button after it to take the focus. */
const page = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const toast = useToast()
	const first = signal(false)
	const second = signal(false)
	let count = 0
	const add = () => toast.add({ text: 'Aviso ' + ++count, duration: 0 })
	const addTimed = () => toast.add({ text: 'Temporal ' + ++count })
	const addDanger = () => toast.add({ text: 'Error ' + ++count, color: 'danger' })
	const addTitled = () => toast.add({ title: 'Plan activado', description: 'Ya puedes invitar a tu equipo', color: 'success', duration: 0 })
	const addShort = () => toast.add({ text: 'Breve ' + ++count, duration: 2500 })
</script>

<template>
	<main style="padding: 24px; height: 3000px;">
		<button id="before" type="button">Antes</button>
		<button id="add" type="button" on:click="add">Añadir</button>
		<button id="add-timed" type="button" on:click="addTimed">Temporal</button>
		<button id="add-danger" type="button" on:click="addDanger">Error</button>
		<button id="add-titled" type="button" on:click="addTitled">Con título</button>
		<button id="add-short" type="button" on:click="addShort">Breve</button>
		<button id="open" type="button" on:click="() => (first.value = true)">Abrir</button>
		<UIAlert dismiss title="Un aviso" description="Se puede cerrar" />
		<button id="after-alert" type="button">Tras el aviso</button>
		<UIModal model="first" title="Primero">
			<button id="add-in-modal" type="button" on:click="add">Añadir en el modal</button>
			<button id="open-second" type="button" on:click="() => (second.value = true)">Otro modal</button>
		</UIModal>
		<UIModal model="second" title="Segundo" size="sm">
			<button id="close-second" type="button" on:click="() => (second.value = false)">Cerrar el segundo</button>
		</UIModal>
	</main>
</template>
`

async function visit(context, size = { width: 1280, height: 800 }, files = {}, pageOptions = {}) {
	const { origin } = await createNativeApp(context, { 'app/pages/toasts.meeko': page, 'app/pages/toasts.route.ts': route, ...files })
	const browser = await launchBrowser()
	context.after(() => browser.close())
	const tab = await browser.newPage({ viewport: size, ...pageOptions })
	await tab.goto(`${origin}/toasts`, { waitUntil: 'networkidle' })
	await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	return tab
}

const host = (tab) => tab.locator('div[popover][aria-live]')
const toasts = (tab) => host(tab).locator(':scope > div')
const dismiss = (tab, index) => host(tab).locator('button').nth(index)
const dialogOpen = (tab, title) => tab.getByRole('dialog', { name: title, exact: true })
/** What the pointer reaches at the center of a toast: the toast itself when nothing, such as a backdrop, covers it. */
const reachable = (locator) =>
	locator.evaluate((element) => {
		const box = element.getBoundingClientRect()
		const hit = element.ownerDocument.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
		return hit !== null && element.contains(hit)
	})
const settle = (tab) => tab.waitForTimeout(450)

test('a toast over a modal answers to the pointer and the keyboard, above the backdrop, with stacked modals too', { timeout: 300_000 }, async (context) => {
	const tab = await visit(context)
	const original = await host(tab).evaluate((element) => element.parentElement?.localName)
	// Added after the modal opened.
	await tab.locator('#open').click()
	await dialogOpen(tab, 'Primero').waitFor()
	await settle(tab)
	await tab.locator('#add-in-modal').click()
	await toasts(tab).first().waitFor()
	await settle(tab)
	assert.equal(await reachable(toasts(tab).first()), true, 'the toast is above the backdrop')
	await dismiss(tab, 0).click({ timeout: 3000 })
	await toasts(tab).first().waitFor({ state: 'detached', timeout: 3000 })
	// Already in view when a second modal opens over the first, and when the modals are gone.
	await tab.locator('#add-in-modal').click()
	await tab.locator('#open-second').click()
	await dialogOpen(tab, 'Segundo').waitFor()
	await settle(tab)
	assert.equal(await dialogOpen(tab, 'Segundo').evaluate((dialog, popover) => dialog.contains(popover), await host(tab).elementHandle()), true, 'it lives in the topmost modal')
	assert.equal(await reachable(toasts(tab).first()), true, 'a toast that was already in view is not under the second backdrop')
	await tab.locator('#close-second').click()
	await tab.waitForFunction(() => globalThis.document.querySelectorAll('dialog[open]').length === 1)
	await settle(tab)
	assert.equal(await dialogOpen(tab, 'Primero').evaluate((dialog, popover) => dialog.contains(popover), await host(tab).elementHandle()), true, 'it goes back to the first one')
	assert.equal(await reachable(toasts(tab).first()), true)
	await tab.keyboard.press('Escape')
	await tab.waitForFunction(() => globalThis.document.querySelectorAll('dialog[open], dialog[data-meeko-ui-modal-state]').length === 0)
	await settle(tab)
	assert.equal(await host(tab).evaluate((element) => element.parentElement?.localName), original, 'it returns to its place')
	assert.equal(await host(tab).evaluate((element) => element.matches(':popover-open')), true, 'and is still shown')
	assert.equal(await toasts(tab).count(), 1, 'with the toast that was in it')
	await dismiss(tab, 0).click({ timeout: 3000 })
	await toasts(tab).first().waitFor({ state: 'detached', timeout: 3000 })
})

test('a toast with a title and a description shows both, in one announced message, and the title is bold only with it', { timeout: 300_000 }, async (context) => {
	const tab = await visit(context)
	await tab.locator('#add-titled').click()
	await tab.locator('#add').click()
	await toasts(tab).nth(1).waitFor()
	const [titled, plain] = await toasts(tab).evaluateAll((elements) =>
		elements.map((element) => {
			const message = element.querySelector('[class*="min-w-0"] > p')?.parentElement
			const [first] = message?.querySelectorAll('p') ?? []
			return { text: message?.innerText.replace(/\s+/g, ' ').trim(), paragraphs: message?.querySelectorAll('p').length, weight: first && globalThis.getComputedStyle(first).fontWeight, inLiveHost: element.parentElement?.getAttribute('aria-live') }
		}),
	)
	assert.equal(titled.text, 'Plan activado Ya puedes invitar a tu equipo')
	assert.equal(titled.paragraphs, 2)
	assert.ok(Number(titled.weight) >= 600, 'the title is bold with a description')
	assert.equal(titled.inLiveHost, 'polite', 'the live region of the host announces the whole toast')
	assert.equal(plain.paragraphs, 1)
	assert.ok(Number(plain.weight) < 600, 'a toast with only its message looks as it did')
})

test('closing a toast moves the focus to the next toast, or back to where it was', { timeout: 300_000 }, async (context) => {
	const tab = await visit(context)
	const active = () => tab.evaluate(() => globalThis.document.activeElement?.id)
	for (const _ of [1, 2]) await tab.locator('#add').click()
	await toasts(tab).nth(1).waitFor()
	await dismiss(tab, 0).focus()
	await tab.keyboard.press('Enter')
	await tab.waitForFunction(() => globalThis.document.querySelectorAll('div[popover][aria-live] > div').length === 1)
	assert.equal(await tab.evaluate(() => globalThis.document.activeElement === globalThis.document.querySelector('div[popover][aria-live] button')), true, 'the next toast has the focus')
	// The last one: the focus goes back to what had it before.
	await tab.locator('#before').focus()
	await dismiss(tab, 0).focus()
	await tab.keyboard.press('Enter')
	await toasts(tab).first().waitFor({ state: 'detached' })
	assert.equal(await active(), 'before')
})

test('the newest toast stays in view when there are more than the screen holds', { timeout: 300_000 }, async (context) => {
	const tab = await visit(context, { width: 800, height: 260 })
	for (const _ of [1, 2, 3, 4]) await tab.locator('#add').click()
	await toasts(tab).nth(3).waitFor()
	await settle(tab)
	const view = await host(tab).evaluate((element) => ({ overflows: element.scrollHeight > element.clientHeight, box: element.getBoundingClientRect().toJSON() }))
	assert.equal(view.overflows, true, 'four toasts do not fit in 260 px')
	const newest = await toasts(tab).nth(3).boundingBox()
	assert.ok(newest.y >= view.box.y - 1 && newest.y + newest.height <= view.box.y + view.box.height + 1, 'the newest toast is inside the visible part of the host')
})

test('a dismissed alert gives the focus to the next control of the page', { timeout: 300_000 }, async (context) => {
	const tab = await visit(context)
	await tab.getByRole('button', { name: 'Cerrar aviso', exact: true }).focus()
	await tab.keyboard.press('Enter')
	await tab.getByText('Un aviso', { exact: true }).waitFor({ state: 'detached' })
	assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.id), 'after-alert')
})

test('a toast without a duration lasts 5 s, and 10 s when it is a danger one', { timeout: 300_000 }, async (context) => {
	const tab = await visit(context)
	await tab.locator('#add-timed').click()
	await tab.locator('#add-danger').click()
	await toasts(tab).nth(1).waitFor()
	await tab.waitForFunction(() => globalThis.document.querySelectorAll('div[popover][aria-live] > div').length === 1, undefined, { timeout: 8000 })
	assert.match(await toasts(tab).first().innerText(), /Error/, 'the plain one went and the danger one stays')
	await tab.waitForTimeout(2500)
	assert.equal(await toasts(tab).count(), 1, 'the danger one is still there after 7.5 s')
	await toasts(tab).first().waitFor({ state: 'detached', timeout: 6000 })
})

/** An app whose host takes its limit from `toastMax`, which the test changes through `globalThis.__toastMax`. */
const limitedApp = {
	'app/app.meeko': `<script lang="ts">
	import { onMounted, signal } from '@meekojs/meeko'

	const max = signal<number | undefined>(2)
	onMounted(() => {
		;(globalThis as Record<string, unknown>).__toastMax = (value: number | undefined) => (max.value = value)
	})
</script>

<template><UIApp bind:toastMax="max.value"><MeekoOutlet /></UIApp></template>
`,
}

test('toastMax of UIApp limits the toasts in view, and a lower value trims them at once', { timeout: 300_000 }, async (context) => {
	const tab = await visit(context, { width: 1280, height: 800 }, limitedApp)
	await tab.waitForFunction(() => typeof globalThis.__toastMax === 'function')
	const shown = () => toasts(tab).count()
	for (const _ of [1, 2, 3]) await tab.locator('#add-timed').click()
	await tab.waitForFunction(() => globalThis.document.querySelectorAll('div[popover][aria-live] > div').length === 2)
	assert.deepEqual(await toasts(tab).allTextContents(), ['Temporal 2', 'Temporal 3'], 'the oldest goes, the newest stays')
	await tab.evaluate(() => globalThis.__toastMax(1))
	await tab.waitForFunction(() => globalThis.document.querySelectorAll('div[popover][aria-live] > div').length === 1)
	assert.deepEqual(await toasts(tab).allTextContents(), ['Temporal 3'])
	await tab.evaluate(() => globalThis.__toastMax(0))
	for (const _ of [1, 2, 3, 4, 5, 6]) await tab.locator('#add-timed').click()
	await tab.waitForFunction(() => globalThis.document.querySelectorAll('div[popover][aria-live] > div').length === 7)
	assert.equal(await shown(), 7, '0 is no limit')
	await tab.evaluate(() => globalThis.__toastMax(undefined))
	await tab.waitForFunction(() => globalThis.document.querySelectorAll('div[popover][aria-live] > div').length === 5)
	assert.equal(await shown(), 5, 'without a value it is back to the default')
})

test('the host of the toasts keeps clear of the safe area of the device, and sits where it did where there is none', { timeout: 300_000, skip: skipUnlessChromium('the safe area is emulated through the protocol of Chromium') }, async (context) => {
	const tab = await visit(context)
	const session = await tab.context().newCDPSession(tab)
	await tab.locator('#add').click()
	await toasts(tab).first().waitFor()
	const corner = () => host(tab).evaluate((element) => ({ bottom: globalThis.getComputedStyle(element).bottom, right: globalThis.getComputedStyle(element).right }))
	assert.deepEqual(await corner(), { bottom: '16px', right: '16px' })
	await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 44 } })
	assert.deepEqual(await corner(), { bottom: '34px', right: '44px' })
	await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 4, left: 0, right: 0 } })
	assert.deepEqual(await corner(), { bottom: '16px', right: '16px' }, 'a small inset does not take the 1rem away')
})

const phone = { width: 390, height: 844 }
const onlyChromium = skipUnlessChromium('the finger is a touch event of the protocol of Chromium')

/** A phone with a toast in view: the finger, where the toast is, and what the page needs to be left clean. */
async function withToast(context, button = '#add') {
	const tab = await visit(context, phone, {}, { hasTouch: true })
	const touch = await finger(tab)
	await tab.locator(button).click()
	await toasts(tab).first().waitFor()
	const toast = toasts(tab).first()
	const box = await toast.boundingBox()
	return { tab, touch, toast, box, y: box.y + box.height / 2 }
}
/** How far the toast is from where it was, along the line, and what it shows of itself. */
const moved = (toast, box) => toast.evaluate((element, x) => ({ dx: Math.round(element.getBoundingClientRect().x - x), opacity: Number(globalThis.getComputedStyle(element).opacity), style: element.getAttribute('style') }), box.x)
const settled = (toast) => toast.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)))

test('a toast dragged toward the end of the line follows the finger, fades, and leaves by the path of its button', { timeout: 300_000, skip: onlyChromium }, async (context) => {
	const { tab, touch, toast, box, y } = await withToast(context)
	await tab.locator('#before').focus()
	await dismiss(tab, 0).focus()
	const x = box.x + 40
	await touch.down(x, y)
	await touch.slide({ x, y }, { x: x + 120, y })
	const during = await moved(toast, box)
	assert.ok(during.dx > 90 && during.dx <= 120, `it follows the finger: ${during.dx}px`)
	assert.ok(during.opacity < 0.9, `it fades as it goes: ${during.opacity}`)
	assert.equal(await host(tab).evaluate((element) => globalThis.getComputedStyle(element).overflowX), 'visible', 'its host does not cut it off at its edge')
	// Past 40% of its width: it goes on from where the finger is, not from its place.
	await touch.slide({ x: x + 120, y }, { x: x + 200, y })
	await tab.evaluate(() => {
		const start = globalThis.document.startViewTransition.bind(globalThis.document)
		globalThis.document.startViewTransition = (options) => {
			const transition = start(options)
			globalThis.__swipeExit = { types: [...transition.types] }
			void transition.ready.then(() => {
				const group = globalThis.getComputedStyle(globalThis.document.documentElement, '::view-transition-group(ui-toast-right)')
				globalThis.__swipeExit.from = new globalThis.DOMMatrix(group.transform).e
				globalThis.__swipeExit.animations = globalThis.document.getAnimations().map((animation) => animation.effect?.pseudoElement)
			})
			return transition
		}
	})
	// The browser delivers the moves of the finger a frame at a time.
	await touch.rest(100)
	const letGo = (await moved(toast, box)).dx + box.x
	await touch.hold(300)
	await touch.up()
	await toast.waitFor({ state: 'detached', timeout: 3000 })
	const exit = await tab.evaluate(() => globalThis.__swipeExit)
	assert.deepEqual(exit.types, ['ui-toast-swipe'])
	assert.ok(Math.abs(exit.from - letGo) < 2, `the exit starts where it was let go (${exit.from} against ${letGo})`)
	assert.ok(exit.animations.includes('::view-transition-old(ui-toast-right)'), JSON.stringify(exit.animations))
	assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.id), 'before', 'the focus goes where it was, as with the button')
	assert.equal(await host(tab).getAttribute('style'), null, 'nothing is left in line')
})

test('a toast let go short of the threshold goes back, nothing is clicked, and its timer waits meanwhile', { timeout: 300_000, skip: onlyChromium }, async (context) => {
	const { tab, touch, toast, box, y } = await withToast(context, '#add-short')
	// From its close button: the drag is not a press on it.
	const button = await dismiss(tab, 0).boundingBox()
	const x = button.x + button.width / 2
	await touch.down(x, y)
	await touch.slide({ x, y }, { x: x + 50, y })
	assert.ok((await moved(toast, box)).dx > 30, 'it is being dragged')
	// Longer than the 2.5 s it has.
	await touch.rest(3000)
	assert.equal(await toasts(tab).count(), 1, 'it waits while it is held')
	await touch.up()
	await settled(toast)
	const after = await moved(toast, box)
	assert.deepEqual({ dx: after.dx, opacity: after.opacity, style: after.style }, { dx: 0, opacity: 1, style: null }, 'it is back, with nothing in line')
	assert.equal(await toasts(tab).count(), 1, 'its close button was not pressed')
	await toast.waitFor({ state: 'detached', timeout: 5000 })
})

test('a toast dragged the other way does not move, and in RTL the end of the line is the left, where a flick is enough', { timeout: 300_000, skip: onlyChromium }, async (context) => {
	const tab = await visit(context, phone, {}, { hasTouch: true })
	await tab.evaluate(() => (globalThis.document.documentElement.dir = 'rtl'))
	const touch = await finger(tab)
	await tab.locator('#add').click()
	const toast = toasts(tab).first()
	await toast.waitFor()
	const box = await toast.boundingBox()
	const y = box.y + box.height / 2
	const x = box.x + box.width - 40
	assert.ok(box.x < 100, 'in RTL it is in the left corner')
	await touch.down(x, y)
	await touch.slide({ x, y }, { x: x + 40, y })
	assert.equal((await moved(toast, box)).dx, 0, 'toward the start of the line it stays')
	await touch.slide({ x: x + 40, y }, { x: x - 60, y }, 5)
	assert.ok((await moved(toast, box)).dx < -20, 'toward the end it goes')
	// A short drag, but fast: well under 40% of its width.
	await touch.up()
	await toast.waitFor({ state: 'detached', timeout: 3000 })
})

test('a vertical drag on a toast scrolls the page and does not drag it, and a second finger abandons the drag', { timeout: 300_000, skip: onlyChromium }, async (context) => {
	const { tab, touch, toast, box, y } = await withToast(context)
	const x = box.x + 60
	await touch.down(x, y)
	await touch.scroll({ x, y }, -20, () => globalThis.scrollY > 20)
	await touch.up()
	assert.ok((await tab.evaluate(() => globalThis.scrollY)) > 20, 'the page scrolls')
	const still = await moved(toast, box)
	assert.deepEqual({ dx: still.dx, style: still.style }, { dx: 0, style: null }, 'the toast stays')
	await touch.down(x, y)
	await touch.slide({ x, y }, { x: x + 60, y })
	assert.ok((await moved(toast, box)).dx > 30, 'it is being dragged')
	await touch.another({ x: x + 60, y }, 20, 400)
	await settled(toast)
	const back = await moved(toast, box)
	assert.deepEqual({ dx: back.dx, style: back.style }, { dx: 0, style: null }, 'a second finger puts it back')
	await touch.up()
	assert.equal(await toasts(tab).count(), 1)
})
