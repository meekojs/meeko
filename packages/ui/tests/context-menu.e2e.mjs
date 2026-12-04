import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName, launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const page = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const log = signal<string[]>([])
	const push = (entry: string) => (log.value = [...log.value, entry])
	const open = signal(false)
	const items = [
		{ label: 'Renombrar', value: 'rename', shortcut: 'F2', onSelect: () => push('onSelect:rename') },
		{ label: 'Copiar', value: 'copy', shortcut: 'Ctrl+C' },
		{ label: 'Archivar', value: 'archive', disabled: true },
		{ separator: true as const },
		{ label: 'Otra página', to: '/other' },
		{ label: 'Eliminar', value: 'delete', color: 'danger' as const },
	]
</script>

<template>
	<main style="padding: 48px; display: grid; gap: 32px; align-content: start; min-height: 1400px;">
		<button id="before" type="button">Antes</button>
		<UIContextMenu
			class="zone"
			focusable
			model="open"
			bind:items="items"
			on:select="(item) => push('select:' + item.label)"
		>
			<div id="area" style="height: 160px; border: 1px dashed gray; padding: 12px;">
				<p>Haz clic derecho aquí</p>
				<button id="inner" type="button">Dentro</button>
				<input id="field" type="text" aria-label="Campo" />
			</div>
		</UIContextMenu>
		<UIContextMenu class="zone-off" disabled bind:items="items">
			<div id="off" style="height: 60px;">Desactivado</div>
		</UIContextMenu>
		<UIContextMenu class="zone-custom" bind:items="[{ label: 'Uno' }]" label="Acciones de la fila">
			<div id="custom" tabindex="0" style="height: 60px;">Con su propio nombre</div>
			<snippet name="item" params="item"><b>{item.label}!</b></snippet>
		</UIContextMenu>
		<p id="log">{log.value.join('|')}</p>
		<p id="open">{String(open.value)}</p>
		<button id="after" type="button">Después</button>
	</main>
</template>
`

const pages = { 'app/pages/context.meeko': page, 'app/pages/context.route.ts': route }

const launch = () => launchBrowser()

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

async function visit(browser, origin) {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
	const tab = await context.newPage()
	const errors = []
	tab.on('pageerror', (error) => errors.push(error.message))
	tab.on('console', (message) => {
		if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
	})
	await tab.goto(origin + '/context', { waitUntil: 'networkidle' })
	await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	return { context, errors, tab }
}

/** Presses an item of the first menu with the pointer. Not `locator.click()`: it scrolls the document to reach an item of the top layer. */
const pressItem = async (tab, name) => {
	const box = await tab.getByRole('menuitem', { name }).first().boundingBox()
	await tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

/** The menus of the page, in order: the first is the one of `.zone`. */
const menuOpen = (tab, index = 0) => tab.evaluate((at) => globalThis.document.querySelectorAll('[role=menu]')[at].matches(':popover-open'), index)
const menuBox = (tab, index = 0) =>
	tab.evaluate((at) => {
		const { left, top, right, bottom, width, height } = globalThis.document.querySelectorAll('[role=menu]')[at].getBoundingClientRect()
		return { left, top, right, bottom, width, height }
	}, index)
/** The `value` of the focused item: its text also has the shortcut. */
const focusedText = (tab) => tab.evaluate(() => globalThis.document.activeElement?.getAttribute('data-value') ?? globalThis.document.activeElement?.textContent?.trim() ?? '')
const focusedId = (tab) => tab.evaluate(() => globalThis.document.activeElement?.id ?? '')
/** A right click at a point of the zone, measured now: the page may have scrolled since the last one. */
const rightClickArea = async (tab, x, y) => {
	const area = await tab.locator('#area').boundingBox()
	await tab.mouse.click(area.x + x, area.y + y, { button: 'right' })
	return { x: area.x + x, y: area.y + y }
}
/** Resolves once the menu has stopped sliding in, so that its box is where it stays. */
const settled = (tab, index = 0) =>
	tab.evaluate(async (at) => {
		const element = globalThis.document.querySelectorAll('[role=menu]')[at]
		const frame = () => new Promise((done) => globalThis.requestAnimationFrame(done))
		let still = 0
		let last
		while (still < 6) {
			await frame()
			const top = element.getBoundingClientRect().top
			still = top === last && element.getAnimations().every((animation) => animation.playState !== 'running') ? still + 1 : 0
			last = top
		}
	}, index)

test(`UIContextMenu in ${browserName}`, { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, pages)
	const browser = await launch()
	t.after(() => browser.close())

	await t.test('what the server renders: a list that names itself, closed, and a point that nothing reads', async () => {
		const { context, errors, tab } = await visit(browser, origin)
		try {
			const menu = tab.locator('[role=menu]').first()
			assert.equal(await menu.getAttribute('aria-label'), 'Menú contextual')
			assert.equal(await menu.getAttribute('popover'), 'auto')
			assert.equal(await menu.getAttribute('aria-labelledby'), null)
			assert.equal(await tab.locator('[role=menu]').nth(2).getAttribute('aria-label'), 'Acciones de la fila')
			const point = tab.locator('[data-menu]').first()
			assert.equal(await point.getAttribute('aria-hidden'), 'true')
			assert.equal(await point.getAttribute('data-menu'), await menu.getAttribute('id'))
			assert.equal(await tab.locator('.zone').getAttribute('tabindex'), '0')
			assert.equal(await tab.locator('.zone-off').getAttribute('tabindex'), null)
			// The shortcuts are keycaps of <UIKbd>, one per key.
			assert.deepEqual(await menu.locator('[role=menuitem]', { hasText: 'Renombrar' }).locator('kbd kbd').allTextContents(), ['F2'])
			assert.deepEqual(await menu.locator('[role=menuitem]', { hasText: 'Copiar' }).locator('kbd kbd').allTextContents(), ['Ctrl', 'C'])
			assert.equal(await tab.locator('[role=menu]').nth(2).locator('[role=menuitem] b').textContent(), 'Uno!', 'the item snippet replaces the inside of an item')
			assert.equal(await menuOpen(tab), false)
			assert.deepEqual(errors, [])
		} finally {
			await context.close()
		}
	})

	await t.test('the right click opens it on the pointer, and Escape closes it and gives the focus back to the zone', async () => {
		const { context, errors, tab } = await visit(browser, origin)
		try {
			const { x, y } = await rightClickArea(tab, 40, 100)
			await tab.locator('[role=menu]:popover-open').first().waitFor()
			await settled(tab)
			const box = await menuBox(tab)
			assert.ok(Math.abs(box.left - x) <= 2 && Math.abs(box.top - y) <= 2, `the corner of the list is on the pointer: ${box.left},${box.top} for ${x},${y}`)
			assert.equal(await focusedText(tab), 'rename', 'the focus goes to the first item')
			assert.equal(await tab.locator('.zone').getAttribute('data-open'), 'true')
			await tab.locator('#open', { hasText: 'true' }).waitFor()
			// The keys of a menu, the ones of <UIMenu>: the arrows skip what is disabled, a letter jumps, Home and End.
			await tab.keyboard.press('ArrowDown')
			assert.equal(await focusedText(tab), 'copy')
			await tab.keyboard.press('ArrowDown')
			assert.equal(await focusedText(tab), 'Otra página', 'the disabled item is skipped')
			await tab.keyboard.press('End')
			assert.equal(await focusedText(tab), 'delete')
			await tab.keyboard.press('r')
			assert.equal(await focusedText(tab), 'rename')
			await tab.keyboard.press('Escape')
			await tab.locator('#open', { hasText: 'false' }).waitFor()
			assert.equal(await menuOpen(tab), false)
			assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.classList.contains('zone')), true, 'the focus is on the zone again')
			assert.deepEqual(errors, [])
		} finally {
			await context.close()
		}
	})

	await t.test('choosing an item closes it, runs it and gives the focus back', async () => {
		const { context, errors, tab } = await visit(browser, origin)
		try {
			await rightClickArea(tab, 400, 130)
			await tab.locator('[role=menu]:popover-open').first().waitFor()
			await tab.keyboard.press('Enter')
			await tab.locator('#log', { hasText: 'onSelect:rename|select:Renombrar' }).waitFor()
			assert.equal(await menuOpen(tab), false)
			assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.classList.contains('zone')), true)
			await rightClickArea(tab, 400, 130)
			await tab.locator('[role=menu]:popover-open').first().waitFor()
			await pressItem(tab, 'Eliminar')
			await tab.locator('#log', { hasText: 'select:Eliminar' }).waitFor()
			assert.equal(await menuOpen(tab), false)
			// A disabled item is chosen by nobody.
			await rightClickArea(tab, 400, 130)
			await tab.locator('[role=menu]:popover-open').first().waitFor()
			await pressItem(tab, 'Archivar')
			await sleep(150)
			assert.equal(await menuOpen(tab), true, 'a disabled item does not close it')
			assert.equal((await tab.locator('#log').textContent()).includes('Archivar'), false)
			await tab.keyboard.press('Escape')
			assert.deepEqual(errors, [])
		} finally {
			await context.close()
		}
	})

	await t.test('a right click right after choosing an item opens it again, before the browser reports the closing', async () => {
		const { context, errors, tab } = await visit(browser, origin)
		try {
			await rightClickArea(tab, 400, 130)
			await tab.locator('[role=menu]:popover-open').first().waitFor()
			// The choice hides the list in a microtask, and the `toggle` event that tells the model comes a task later:
			// the right click lands in between, once the list is hidden.
			const hidden = await tab.evaluate(async () => {
				const document = globalThis.document
				const area = document.getElementById('area')
				const menu = document.querySelector('[role=menu]')
				const box = area.getBoundingClientRect()
				menu.querySelector('[role=menuitem][data-value="copy"]').click()
				await Promise.resolve()
				const closed = !menu.matches(':popover-open')
				area.dispatchEvent(new globalThis.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 200, clientY: box.top + 60, button: 2 }))
				return closed
			})
			assert.equal(hidden, true, 'the right click came after the list was hidden')
			await tab.locator('#log', { hasText: 'select:Copiar' }).waitFor()
			await sleep(150)
			assert.equal(await menuOpen(tab), true, 'the second right click opened it')
			assert.equal(await tab.locator('#open').textContent(), 'true', 'and the model knows')
			await tab.keyboard.press('Escape')
			await tab.locator('#open', { hasText: 'false' }).waitFor()
			assert.equal(await menuOpen(tab), false)
			assert.deepEqual(errors, [])
		} finally {
			await context.close()
		}
	})

	await t.test('it is moved where it fits: at the edge of the window it opens to the other side', async () => {
		const { context, errors, tab } = await visit(browser, origin)
		try {
			await tab.evaluate(() => globalThis.scrollTo(0, 0))
			await tab.locator('#area').click({ button: 'right', position: { x: 30, y: 30 } })
			await tab.locator('[role=menu]:popover-open').first().waitFor()
			await tab.keyboard.press('Escape')
			// The bottom right corner of the window: it does not fit to the right nor below.
			await tab.locator('#after').scrollIntoViewIfNeeded()
			await tab.evaluate(() => globalThis.document.querySelector('.zone').scrollIntoView())
			const [x, y] = [1270, 890]
			await tab.evaluate(
				([left, top]) => {
					globalThis.document.querySelector('#area').dispatchEvent(new globalThis.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: left, clientY: top, button: 2 }))
				},
				[x, y],
			)
			await tab.locator('[role=menu]:popover-open').first().waitFor()
			await settled(tab)
			const box = await menuBox(tab)
			assert.ok(box.right <= 1280 + 0.5 && box.bottom <= 900 + 0.5 && box.left >= 0 && box.top >= 0, `it is inside the window: ${JSON.stringify(box)}`)
			assert.ok(box.right <= x + 2 && box.bottom <= y + 2, 'it opened to the left and above of the pointer')
			await tab.keyboard.press('Escape')
			assert.deepEqual(errors, [])
		} finally {
			await context.close()
		}
	})

	await t.test('the Menu key and Shift+F10 open it on the focused element, and Escape gives the focus back to it', async () => {
		const { context, errors, tab } = await visit(browser, origin)
		try {
			for (const key of ['Shift+F10', 'ContextMenu']) {
				await tab.locator('#inner').focus()
				await tab.keyboard.press(key)
				await tab.locator('[role=menu]:popover-open').first().waitFor()
				await settled(tab)
				const button = await tab.locator('#inner').boundingBox()
				const box = await menuBox(tab)
				assert.ok(Math.abs(box.left - button.x) <= 2 && Math.abs(box.top - (button.y + button.height)) <= 2, `${key}: under the button, ${JSON.stringify(box)} for ${JSON.stringify(button)}`)
				assert.equal(await focusedText(tab), 'rename')
				await tab.keyboard.press('Escape')
				await tab
					.locator('[role=menu]:popover-open')
					.first()
					.waitFor({ state: 'detached' })
					.catch(() => {})
				await sleep(100)
				assert.equal(await menuOpen(tab), false)
				assert.equal(await focusedId(tab), 'inner', `${key}: the focus is on the button again`)
			}
			// The focused zone itself: near its corner.
			await tab.locator('#before').focus()
			await tab.keyboard.press('Tab')
			assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.classList.contains('zone')), true)
			await tab.keyboard.press('Shift+F10')
			await tab.locator('[role=menu]:popover-open').first().waitFor()
			await settled(tab)
			const zone = await tab.locator('.zone').boundingBox()
			const box = await menuBox(tab)
			assert.ok(box.left >= zone.x && box.left <= zone.x + 40 && box.top >= zone.y && box.top <= zone.y + 40, `near the corner of the zone: ${JSON.stringify(box)}`)
			await tab.keyboard.press('Escape')
			await sleep(100)
			assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.classList.contains('zone')), true)
			// Tab leaves the menu and closes it.
			await tab.keyboard.press('Shift+F10')
			await tab.locator('[role=menu]:popover-open').first().waitFor()
			await tab.keyboard.press('Tab')
			await sleep(100)
			assert.equal(await menuOpen(tab), false)
			assert.deepEqual(errors, [])
		} finally {
			await context.close()
		}
	})

	await t.test('the zone stays usable: a text field and a disabled menu keep the one of the browser', async () => {
		const { context, errors, tab } = await visit(browser, origin)
		try {
			const prevented = (selector) =>
				tab.evaluate((query) => {
					const event = new globalThis.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
					globalThis.document.querySelector(query).dispatchEvent(event)
					return event.defaultPrevented
				}, selector)
			assert.equal(await prevented('#field'), false, 'the field keeps its menu: it has paste and spelling')
			assert.equal(await prevented('#off'), false, 'a disabled menu does not take the click')
			assert.equal(await prevented('#area'), true)
			assert.equal(await menuOpen(tab, 1), false)
			await tab.keyboard.press('Escape')
			// The field and its keys: typing and Shift+F10 in it do nothing to the menu.
			await tab.locator('#field').focus()
			await tab.keyboard.type('texto')
			await tab.keyboard.press('Shift+F10')
			await sleep(100)
			assert.equal(await menuOpen(tab), false)
			assert.equal(await tab.locator('#field').inputValue(), 'texto')
			// A click that is not the right one is only a click.
			await tab.locator('#inner').click()
			assert.equal(await menuOpen(tab), false)
			assert.deepEqual(errors, [])
		} finally {
			await context.close()
		}
	})

	await t.test('a second right click moves it, and one on the list itself does not open the browser menu', async () => {
		const { context, errors, tab } = await visit(browser, origin)
		try {
			await rightClickArea(tab, 40, 40)
			await tab.locator('[role=menu]:popover-open').first().waitFor()
			await settled(tab)
			const second = await rightClickArea(tab, 600, 120)
			await sleep(200)
			await settled(tab)
			const box = await menuBox(tab)
			assert.ok(Math.abs(box.left - second.x) <= 2 && Math.abs(box.top - second.y) <= 2, `it moved to the second click: ${JSON.stringify(box)}`)
			const onList = await tab.evaluate(() => {
				const event = new globalThis.MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
				globalThis.document.querySelector('[role=menu]').dispatchEvent(event)
				return event.defaultPrevented
			})
			assert.equal(onList, true)
			await tab.keyboard.press('Escape')
			// Another menu of the page opens on its own, and the first one is not the one that answers.
			await tab.locator('#custom').click({ button: 'right' })
			await tab.locator('[role=menu]:popover-open').first().waitFor()
			assert.equal(await menuOpen(tab, 2), true)
			assert.equal(await menuOpen(tab, 0), false)
			await tab.keyboard.press('Escape')
			// The model learns of the closing in a task of its own, and the focus goes back after it.
			await tab.waitForFunction(() => globalThis.document.activeElement?.id === 'custom', null, { timeout: 5000 }).catch(() => {})
			assert.equal(await focusedId(tab), 'custom')
			assert.deepEqual(errors, [])
		} finally {
			await context.close()
		}
	})
})
