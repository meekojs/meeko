// UIMessageScroller in Chromium: the box paints already at the last message without a script, follows what arrives and
// the replies that grow while the reader is at the end, does not move them when they scrolled up to read, offers the
// «go to the end» button with the count of what arrived, asks for older messages at the top without moving what is read,
// and jumps to a message.
import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium } from 'playwright-core'

import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

/** Two conversations: one that starts at the end (the default) and one that starts at the start, on separate pages. */
const page = (position) => `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	interface Message { id: string; text: string }
	const make = (from: number, to: number): Message[] => Array.from({ length: to - from + 1 }, (_, index) => ({ id: 'm' + (from + index), text: 'Mensaje ' + (from + index) }))
	const messages = signal<Message[]>(make(61, 90))
	const atEnd = signal(true)
	const loading = signal(false)
	const hasMore = signal(true)
	const loads = signal(0)
	const tops = signal(0)
	let first = 61
	let last = 90
	const scroller = useElementRef('scroller')

	function push() {
		last += 1
		messages.value = [...messages.value, { id: 'm' + last, text: 'Mensaje ' + last }]
	}
	function grow() {
		messages.value = messages.value.map((message, index, all) => (index === all.length - 1 ? { ...message, text: message.text + ' y sigue creciendo, y sigue creciendo, y sigue creciendo' } : message))
	}
	function loadOlder() {
		tops.value += 1
		loading.value = true
		setTimeout(() => {
			const from = Math.max(1, first - 20)
			messages.value = [...make(from, first - 1), ...messages.value]
			first = from
			loads.value += 1
			loading.value = false
			if (first === 1) hasMore.value = false
		}, 40)
	}
	function jump() {
		scroller.value?.scrollToMessage('m75')
	}
</script>

<template>
	<main style="padding: 24px; display: grid; gap: 12px; max-width: 520px;">
		<UIMessageScroller
			ref:scroller
			id="chat"
			style="height: 360px; border: 1px solid gray;"
			label="Chat de prueba"
			position="${position}"
			model:atEnd="atEnd"
			bind:items="messages.value"
			bind:loading="loading.value"
			bind:hasMore="hasMore.value"
			on:top="loadOlder"
		>
			<snippet name="item" params="message"><p style="margin: 0; padding: 0 12px; height: 60px; line-height: 60px; overflow: hidden; background: rgba(120,120,120,.12);">{message.text}</p></snippet>
		</UIMessageScroller>
		<p id="out">{String(atEnd.value)}|{loads.value}|{tops.value}|{messages.value.length}</p>
		<div style="display: flex; gap: 8px; flex-wrap: wrap;">
			<button id="push" type="button" on:click="push">Nuevo</button>
			<button id="grow" type="button" on:click="grow">Crecer</button>
			<button id="jump" type="button" on:click="jump">Saltar</button>
		</div>
	</main>
</template>
`

const launch = () => chromium.launch({ ...(process.env.MEEKO_CHROME_PATH ? { executablePath: process.env.MEEKO_CHROME_PATH } : { channel: 'chrome' }), headless: true })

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

/** Where the box is and what is in view: the distance to its end and the top of each message relative to the box. */
const read = (tab) =>
	tab.evaluate(() => {
		const box = globalThis.document.querySelector('#chat [role="log"]')
		const top = box.getBoundingClientRect().top
		const bottom = box.getBoundingClientRect().bottom
		const rects = Object.fromEntries([...box.querySelectorAll('[data-message-id]')].map((message) => [message.dataset.messageId, message.getBoundingClientRect()]))
		const visible = Object.entries(rects)
			.filter(([, rect]) => rect.bottom > top && rect.top < bottom)
			.map(([id]) => id)
		return { scrollTop: box.scrollTop, distance: Math.max(0, box.dataset.position === 'start' ? box.scrollHeight - box.clientHeight - box.scrollTop : -box.scrollTop), visible, offsets: Object.fromEntries(Object.entries(rects).map(([id, rect]) => [id, Math.round(rect.top - top)])) }
	})

const out = (tab) => tab.locator('#out').textContent()
const wait = (tab, expected) => tab.waitForFunction((text) => globalThis.document.querySelector('#out')?.textContent === text, expected)
const box = (tab) => tab.locator('#chat [role="log"]')
const button = (tab) => tab.locator('#chat [data-message-scroller-end]')

test('UIMessageScroller in Chromium', { timeout: 420_000 }, async (t) => {
	const { origin } = await createNativeApp(t, {
		'app/pages/end.meeko': page('end'),
		'app/pages/end.route.ts': route,
		'app/pages/start.meeko': page('start'),
		'app/pages/start.route.ts': route,
	})
	const browser = await launch()
	t.after(() => browser.close())

	await t.test('without JavaScript the page is already at the last message, in the order of the conversation', async () => {
		const { context, tab } = await visit(browser, origin, '/end', { javaScriptEnabled: false })
		const state = await read(tab)
		assert.equal(state.distance, 0, 'the box starts at its end: column-reverse')
		assert.ok(state.visible.includes('m90'), 'the last message is in view')
		assert.ok(!state.visible.includes('m61'), 'the first is not')
		assert.equal(await tab.locator('#chat [role="log"]').getAttribute('aria-label'), 'Chat de prueba')
		assert.equal(await tab.locator('#chat [data-message-id]').first().getAttribute('data-message-id'), 'm61', 'the document order is the oldest first')
		assert.equal(await button(tab).count(), 0)
		await context.close()
	})

	await t.test('it follows what arrives and the reply that grows while the reader is at the end', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/end')
		assert.equal(await out(tab), 'true|0|0|30')
		assert.equal((await read(tab)).distance, 0)
		await tab.locator('#push').click()
		await wait(tab, 'true|0|0|31')
		let state = await read(tab)
		assert.ok(state.visible.includes('m91'), 'the new message is in view')
		assert.ok(state.distance <= 1, 'still at the end')
		await tab.locator('#grow').click()
		await tab.locator('#grow').click()
		await tab.waitForTimeout(150)
		state = await read(tab)
		assert.ok(state.distance <= 1, 'a reply that grows is followed')
		assert.equal(await button(tab).count(), 0, 'no button while at the end')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('a reader who scrolled up is not moved by what arrives; the button counts it and takes them back', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/end')
		await box(tab).evaluate((element) => {
			element.scrollTop = -500
		})
		await wait(tab, 'false|0|0|30')
		assert.equal(await button(tab).count(), 1, 'the button appears')
		assert.equal(await button(tab).getAttribute('aria-label'), 'Ir al final')
		const before = await read(tab)
		const reading = before.visible[1]
		await tab.locator('#push').click()
		await wait(tab, 'false|0|0|31')
		await tab.waitForTimeout(150)
		let after = await read(tab)
		assert.ok(Math.abs(after.offsets[reading] - before.offsets[reading]) <= 1, `the message being read did not move (${before.offsets[reading]} to ${after.offsets[reading]})`)
		assert.equal(await button(tab).getAttribute('aria-label'), 'Ir al final (1 nuevos)')
		await tab.locator('#push').click()
		await tab.locator('#push').click()
		await wait(tab, 'false|0|0|33')
		await tab.waitForTimeout(150)
		assert.equal(await button(tab).getAttribute('aria-label'), 'Ir al final (3 nuevos)')
		assert.equal((await tab.locator('#chat [data-message-scroller-end]').locator('xpath=..').locator('span[aria-hidden="true"]').textContent()).trim(), '3')
		// A reply that grows below the reader does not move them either.
		await tab.locator('#grow').click()
		await tab.waitForTimeout(150)
		after = await read(tab)
		assert.ok(Math.abs(after.offsets[reading] - before.offsets[reading]) <= 1, 'nor does a reply that grows below')
		await button(tab).click()
		await wait(tab, 'true|0|0|33')
		await tab.waitForFunction(() => globalThis.document.querySelector('#chat [role="log"]').scrollTop === 0)
		assert.ok((await read(tab)).visible.includes('m93'))
		assert.equal(await button(tab).count(), 0, 'the button goes away at the end')
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.getAttribute('role')), 'log', 'the focus stays in the log')
		// Back at the end the count starts again.
		await box(tab).evaluate((element) => {
			element.scrollTop = -500
		})
		await wait(tab, 'false|0|0|33')
		await tab.locator('#push').click()
		await wait(tab, 'false|0|0|34')
		await tab.waitForTimeout(100)
		assert.equal(await button(tab).getAttribute('aria-label'), 'Ir al final (1 nuevos)')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('without the anchoring of the browser, the message being read is put back where it was by the script', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/end')
		await box(tab).evaluate((element) => {
			element.style.overflowAnchor = 'none'
			element.scrollTop = -500
		})
		await wait(tab, 'false|0|0|30')
		const before = await read(tab)
		const reading = before.visible[1]
		await tab.locator('#push').click()
		await wait(tab, 'false|0|0|31')
		await tab.waitForTimeout(200)
		let after = await read(tab)
		assert.ok(Math.abs(after.offsets[reading] - before.offsets[reading]) <= 1, `the manual correction kept the message (${before.offsets[reading]} to ${after.offsets[reading]})`)
		await tab.locator('#grow').click()
		await tab.waitForTimeout(200)
		after = await read(tab)
		assert.ok(Math.abs(after.offsets[reading] - before.offsets[reading]) <= 1, 'also when the last message grows')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('reaching the top asks for the history once, shows the loading, and does not move what is read', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/end')
		const live = await tab.locator('#chat [role="log"]').getAttribute('aria-live')
		assert.equal(live, 'polite')
		await box(tab).evaluate((element) => {
			element.scrollTop = element.clientHeight - element.scrollHeight
		})
		const before = await read(tab)
		const reading = before.visible[0]
		assert.equal(reading, 'm61', 'the oldest message loaded is at the top')
		await wait(tab, 'false|1|1|50')
		const after = await read(tab)
		assert.ok(Math.abs(after.offsets[reading] - before.offsets[reading]) <= 1, `the message at the top stayed where it was (${before.offsets[reading]} to ${after.offsets[reading]})`)
		assert.ok(after.visible.includes('m61'))
		assert.ok(!after.visible.includes('m41'), 'the new ones are above, out of view')
		await tab.waitForTimeout(200)
		assert.equal(await out(tab), 'false|1|1|50', 'one request, not a loop')
		assert.equal(await tab.locator('#chat [role="status"]').count(), 0, 'the loading is gone')
		assert.equal(await tab.locator('#chat [role="log"]').getAttribute('aria-live'), 'polite', 'the live region listens again')
		// Reading up to the new top asks again, and hasMore=false stops it.
		await box(tab).evaluate((element) => {
			element.scrollTop = element.clientHeight - element.scrollHeight
		})
		await wait(tab, 'false|2|2|70')
		await box(tab).evaluate((element) => {
			element.scrollTop = element.clientHeight - element.scrollHeight
		})
		await wait(tab, 'false|3|3|90')
		await box(tab).evaluate((element) => {
			element.scrollTop = element.clientHeight - element.scrollHeight
		})
		await tab.waitForTimeout(300)
		assert.equal(await out(tab), 'false|3|3|90', 'with no more history it stops asking')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the loading is announced while the history is fetched, and the live region is silent while it is inserted', async () => {
		const { context, tab } = await visit(browser, origin, '/end')
		await tab.evaluate(() => {
			globalThis.__live = []
			const log = globalThis.document.querySelector('#chat [role="log"]')
			new globalThis.MutationObserver(() => globalThis.__live.push(log.getAttribute('aria-live'))).observe(log, { attributes: true, attributeFilter: ['aria-live'] })
		})
		await box(tab).evaluate((element) => {
			element.scrollTop = element.clientHeight - element.scrollHeight
		})
		await wait(tab, 'false|1|1|50')
		await tab.waitForFunction(() => globalThis.__live.at(-1) === 'polite')
		const live = await tab.evaluate(() => globalThis.__live)
		assert.deepEqual(live.slice(0, 2), ['off', 'polite'], 'off while loading and inserting, polite again after')
		await context.close()
	})

	await t.test('scrollToMessage centers a message, highlights it and focuses it', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/end')
		await tab.locator('#jump').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('[data-message-id="m75"]')?.hasAttribute('data-highlighted'))
		await tab.waitForTimeout(700)
		const state = await read(tab)
		assert.ok(state.visible.includes('m75'))
		const centre = await tab.evaluate(() => {
			const log = globalThis.document.querySelector('#chat [role="log"]').getBoundingClientRect()
			const message = globalThis.document.querySelector('[data-message-id="m75"]').getBoundingClientRect()
			return Math.abs(message.top + message.height / 2 - (log.top + log.height / 2))
		})
		assert.ok(centre <= 2, `centered, ${centre}px off`)
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.getAttribute('data-message-id')), 'm75')
		const wasHighlighted = await tab.evaluate(() => globalThis.getComputedStyle(globalThis.document.querySelector('[data-message-id="m75"]')).backgroundColor)
		assert.notEqual(wasHighlighted, 'rgba(0, 0, 0, 0)', 'painted with the selected color while highlighted')
		await tab.waitForFunction(() => !globalThis.document.querySelector('[data-message-id="m75"]')?.hasAttribute('data-highlighted'), undefined, { timeout: 5000 })
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('a box that starts at the start begins at the top, and keeps the reader in place when history is added above it', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/start')
		assert.equal(await tab.locator('#chat [role="log"]').getAttribute('data-position'), 'start')
		// Its sentinel is at the top, in view when it hydrates: older messages are asked for at once, and are put above
		// without moving the reader, who has no scroll anchoring at the very top of the box.
		await wait(tab, 'false|1|1|50')
		await tab.waitForTimeout(200)
		const state = await read(tab)
		assert.ok(state.scrollTop > 0, 'the box scrolled to make room for what came above')
		assert.ok(state.visible.includes('m61'), 'the message that was at the top is still in view')
		assert.ok(Math.abs(state.offsets.m61 - 16) <= 2, `and where it was, under the padding of the list (${state.offsets.m61})`)
		assert.equal(await button(tab).count(), 1, 'the end is far: the button is offered')
		// Reading in the middle and at the end.
		await button(tab).click()
		await tab.waitForFunction(() => {
			const log = globalThis.document.querySelector('#chat [role="log"]')
			return log.scrollHeight - log.clientHeight - log.scrollTop <= 1
		})
		await tab.locator('#push').click()
		await tab.waitForTimeout(150)
		assert.ok((await read(tab)).visible.includes('m91'), 'at the end it follows what arrives, with the script alone')
		assert.deepEqual(errors, [])
		await context.close()
	})
})
