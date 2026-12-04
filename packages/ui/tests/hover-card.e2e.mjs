import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright-core'

import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

/** Delays that nothing else on the page uses. */
const openDelay = 230
const closeDelay = 170

const page = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const open = signal(false)
	const toggles = signal<boolean[]>([])
	const hash = signal('')
</script>

<template>
	<main style="padding: 140px 48px; display: flex; flex-wrap: wrap; gap: 64px; align-items: start;">
		<button id="before" type="button">Antes</button>
		<UIHoverCard class="card-link" model="open" bind:openDelay="${openDelay}" bind:closeDelay="${closeDelay}" on:toggle="(event) => (toggles.value = [...toggles.value, event.open])">
			<snippet name="anchor" params="trigger"><a href="#ana" bind="trigger">@ana</a></snippet>
			<p id="bio">Ana Pérez, diseñadora.</p>
			<a id="profile" href="#perfil">Ver perfil</a>
			<button id="follow" type="button">Seguir</button>
		</UIHoverCard>
		<button id="after" type="button">Después</button>
		<UIHoverCard class="card-button" label="Vista previa" bind:openDelay="${openDelay}" bind:closeDelay="${closeDelay}" placement="right">
			<snippet name="trigger">Botón</snippet>
			<a id="inside" href="#dentro">Dentro</a>
		</UIHoverCard>
		<UIHoverCard class="card-default" bind:offset="10">
			<snippet name="trigger">Por defecto</snippet>
			<span>Con los retrasos de los tokens</span>
		</UIHoverCard>
		<UIHoverCard class="card-zero" bind:openDelay="0" bind:closeDelay="0">
			<snippet name="trigger">Cero</snippet>
			<span>Sin retraso</span>
		</UIHoverCard>
		<p id="state">{String(open.value)}|{toggles.value.join()}</p>
		<p id="hash">{hash.value}</p>
	</main>
</template>
`

const pages = { 'app/pages/cards.meeko': page, 'app/pages/cards.route.ts': route }

const launch = () => chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true })

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

async function visit(browser, origin, { contextOptions = {} } = {}) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...contextOptions })
	const tab = await context.newPage()
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
	})
	await tab.goto(origin + '/cards', { waitUntil: 'networkidle' })
	await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	return { context, errors, tab }
}

const isOpen = (card) => card.evaluate((element) => element.matches(':popover-open'))
const center = async (locator) => {
	const box = await locator.boundingBox()
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
const hover = async (tab, locator) => {
	const point = await center(locator)
	await tab.mouse.move(point.x, point.y)
}
const away = (tab) => tab.mouse.move(2, 2)
const activeId = (tab) => tab.evaluate(() => globalThis.document.activeElement?.id || globalThis.document.activeElement?.textContent?.trim())
/** Milliseconds until the card reaches a state. */
const until = async (card, wanted, act, limit = 3000) => {
	const started = performance.now()
	await act()
	while (performance.now() - started < limit) {
		if ((await isOpen(card)) === wanted) return Math.round(performance.now() - started)
		await sleep(4)
	}
	throw new Error(`the card did not become ${wanted ? 'open' : 'closed'} in ${limit} ms`)
}

async function behavior(tab, errors) {
	const trigger = tab.getByRole('link', { name: '@ana' })
	const card = tab.locator('.card-link')

	// SSR and hydration: a supplementary card. The trigger is a link that nothing describes; the card has no role.
	assert.equal(await trigger.getAttribute('aria-describedby'), null)
	assert.equal(await trigger.getAttribute('aria-expanded'), null)
	assert.equal(await trigger.getAttribute('aria-haspopup'), null)
	assert.equal(await card.getAttribute('role'), null)
	assert.equal(await card.getAttribute('popover'), 'hint')
	assert.equal(await trigger.getAttribute('interestfor'), null, 'the script opens it, not the browser')
	assert.equal(await tab.locator('.card-button').getAttribute('role'), 'group')
	assert.equal(await tab.locator('.card-button').getAttribute('aria-label'), 'Vista previa')

	// The pointer: after `openDelay`, without taking the focus; it stays while it is on the card; it closes after `closeDelay`.
	await tab.locator('#before').focus()
	const opened = await until(card, true, () => hover(tab, trigger))
	assert.ok(opened >= openDelay - 30, `opens after its delay, not in ${opened} ms`)
	assert.equal(await activeId(tab), 'before')
	await tab.locator('#state', { hasText: 'true|true' }).waitFor()
	const box = await card.boundingBox()
	await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 })
	await sleep(closeDelay * 3)
	assert.equal(await isOpen(card), true, 'it stays open while the pointer is on the card')
	// What is inside is interactive: a link that can be pressed.
	await tab.locator('#profile').click()
	assert.match(tab.url(), /#perfil$/)
	await sleep(closeDelay * 2)
	assert.equal(await isOpen(card), true, 'pressing a link of the card does not close it')
	const closed = await until(card, false, () => away(tab))
	assert.ok(closed >= closeDelay - 30, `closes after its delay, not in ${closed} ms`)
	await tab.locator('#state', { hasText: 'false|true,false' }).waitFor()

	// The keyboard: the focus opens it at once; Tab goes into it, and it stays; Shift+Tab comes back.
	await tab.locator('#before').focus()
	await tab.keyboard.press('Tab')
	assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.getAttribute('href')), '#ana')
	await tab.locator('.card-link:popover-open').waitFor()
	await tab.keyboard.press('Tab')
	assert.equal(await activeId(tab), 'profile')
	await sleep(closeDelay * 2)
	assert.equal(await isOpen(card), true, 'the focus can move into the card, and it stays open')
	await tab.keyboard.press('Tab')
	assert.equal(await activeId(tab), 'follow')
	await tab.keyboard.press('Shift+Tab')
	await tab.keyboard.press('Shift+Tab')
	assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.getAttribute('href')), '#ana')
	await sleep(closeDelay * 2)
	assert.equal(await isOpen(card), true, 'back on the trigger it stays')

	// Escape closes it and the focus is on the trigger, from the trigger and from inside the card.
	await tab.keyboard.press('Escape')
	await until(card, false, async () => {})
	assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.getAttribute('href')), '#ana')
	await tab.keyboard.press('Shift+Tab')
	await tab.keyboard.press('Tab')
	await tab.locator('.card-link:popover-open').waitFor()
	await tab.keyboard.press('Tab')
	assert.equal(await activeId(tab), 'profile')
	await tab.keyboard.press('Escape')
	await until(card, false, async () => {})
	assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.getAttribute('href')), '#ana', 'Escape inside the card gives the focus back to the trigger')

	// Tab out of the last control closes it.
	await tab.keyboard.press('Shift+Tab')
	await tab.keyboard.press('Tab')
	await tab.locator('.card-link:popover-open').waitFor()
	await tab.keyboard.press('Tab')
	await tab.keyboard.press('Tab')
	assert.equal(await activeId(tab), 'follow')
	await tab.keyboard.press('Tab')
	assert.equal(await activeId(tab), 'after')
	await until(card, false, async () => {})

	// The pointer over the card does not close what the keyboard opened, and a pointer that comes and goes does not either.
	await tab.locator('#before').focus()
	await tab.keyboard.press('Tab')
	await tab.locator('.card-link:popover-open').waitFor()
	await hover(tab, tab.locator('#bio'))
	await away(tab)
	await sleep(closeDelay * 3)
	assert.equal(await isOpen(card), true, 'the focus of the keyboard keeps it open')
	await tab.keyboard.press('Escape')
	await until(card, false, async () => {})

	// A button that the pointer pressed has the focus, but that does not keep the card: the pointer leaving closes it.
	const button = tab.getByRole('button', { name: 'Botón', exact: true })
	const other = tab.locator('.card-button')
	await until(other, true, () => hover(tab, button))
	await button.click()
	await away(tab)
	await until(other, false, async () => {})
	assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.textContent), 'Botón')

	// Without `openDelay` the card takes the delays of the tokens: 700 ms to open and 300 to close.
	const byDefault = tab.locator('.card-default')
	const slow = await until(byDefault, true, () => hover(tab, tab.getByRole('button', { name: 'Por defecto' })))
	assert.ok(slow >= 650 && slow < 1500, `the default is the token --ui-hover-card-open-delay, not ${slow} ms`)
	const late = await until(byDefault, false, () => away(tab))
	assert.ok(late >= 250 && late < 900, `the default is the token --ui-hover-card-close-delay, not ${late} ms`)
	// A token written on the page changes it, and the prop does not need to say anything.
	await tab.evaluate(() => globalThis.document.documentElement.style.setProperty('--ui-hover-card-open-delay', '60ms'))
	const quick = await until(byDefault, true, () => hover(tab, tab.getByRole('button', { name: 'Por defecto' })))
	assert.ok(quick < 400, `the token of the page opens it in ${quick} ms`)
	await tab.evaluate(() => globalThis.document.documentElement.style.removeProperty('--ui-hover-card-open-delay'))
	await away(tab)
	await until(byDefault, false, async () => {})
	// A delay of 0 does not wait.
	const zero = await until(tab.locator('.card-zero'), true, () => hover(tab, tab.getByRole('button', { name: 'Cero' })))
	assert.ok(zero < 250, `no delay: ${zero} ms`)
	await away(tab)
	await until(tab.locator('.card-zero'), false, async () => {})

	assert.deepEqual(errors, [])
}

/** A touch is not a hover: it follows the link, and the card does not open. */
async function touching(tab, errors) {
	const card = tab.locator('.card-link')
	await tab.getByRole('link', { name: '@ana' }).tap()
	await tab.waitForFunction(() => globalThis.location.hash === '#ana')
	await sleep(openDelay * 3)
	assert.equal(await isOpen(card), false, 'a tap does not open it')
	await tab.getByRole('button', { name: 'Botón', exact: true }).tap()
	await sleep(openDelay * 3)
	assert.equal(await isOpen(tab.locator('.card-button')), false, 'neither does the tap on a button')
	assert.deepEqual(errors, [])
}

test('UIHoverCard in Chromium', { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, pages)
	const browser = await launch()
	t.after(() => browser.close())

	await t.test('the pointer, the keyboard, Escape and the delays', async () => {
		const { context, errors, tab } = await visit(browser, origin)
		try {
			await behavior(tab, errors)
		} finally {
			await context.close()
		}
	})

	await t.test('a touch is not a hover', async () => {
		const { context, errors, tab } = await visit(browser, origin, { contextOptions: { hasTouch: true, isMobile: true } })
		try {
			await touching(tab, errors)
		} finally {
			await context.close()
		}
	})
})
