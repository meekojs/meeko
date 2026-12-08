// UIInputOTP, UIResizable and UICarousel in Chromium: pasting a code, the keyboard and the pointer on a splitter, and the
// buttons of a carousel that scrolls with CSS scroll-snap. The same pages without JavaScript show what the platform alone does.
import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName, isChromium, launchBrowser } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

const route = "import { definePage } from '@meekojs/meeko/framework'\nexport const route = definePage({ render: 'prerender' })\n"

const otpPage = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const code = signal('')
	const done = signal<string[]>([])
	const second = signal('')
	const sent = signal('')
	function submit(event: SubmitEvent) {
		event.preventDefault()
		sent.value = String(new FormData(event.currentTarget as HTMLFormElement).get('code'))
	}
</script>

<template>
	<main style="padding: 24px; display: grid; gap: 16px; max-width: 480px;">
		<form id="form" on:submit="submit">
			<UIField id="otp" label="Código de verificación" hint="Seis cifras.">
				<snippet name="default" params="id, describedBy">
					<UIInputOTP id="otp" name="code" model:value="code" bind:groups="[3, 3]" bind:describedBy="describedBy" on:complete="(value) => (done.value = [...done.value, value])" />
				</snippet>
			</UIField>
			<button id="send" type="submit">Enviar</button>
		</form>
		<UIField id="pin" label="PIN">
			<snippet name="default" params="id, describedBy"><UIInputOTP id="pin" name="pin" type="alphanumeric" bind:length="4" model:value="second" /></snippet>
		</UIField>
		<p id="value">{code.value}</p>
		<p id="done">{done.value.join(',')}</p>
		<p id="second">{second.value}</p>
		<p id="sent">{sent.value}</p>
		<button id="clear" type="button" on:click="() => (code.value = '')">Vaciar</button>
		<button id="after" type="button">Después</button>
	</main>
</template>
`

const resizablePage = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const panels = [{ id: 'files', label: 'Archivos', defaultSize: 30, minSize: 15, maxSize: 50, collapsible: true }, { id: 'editor', defaultSize: 70, minSize: 20 }]
	const sizes = signal<readonly number[] | undefined>(undefined)
	const changes = signal(0)
	const stacked = [{ id: 'top', defaultSize: 40, minSize: 10 }, { id: 'bottom', defaultSize: 60, minSize: 10 }]
	const stackedSizes = signal<readonly number[] | undefined>(undefined)
</script>

<template>
	<main style="padding: 24px; display: grid; gap: 16px; max-width: 800px;">
		<UIResizable id="split" model:sizes="sizes" bind:panels="panels" bind:step="5" aria-label="Editor" class="h-40 rounded-md border" on:change="() => (changes.value += 1)">
			<snippet name="panel" params="panel, size"><p style="padding: 8px;" bind:data-body="panel.id">{panel.id} {Math.round(size)}</p></snippet>
		</UIResizable>
		<p id="sizes">{(sizes.value ?? []).join('|')}</p>
		<p id="changes">{changes.value}</p>
		<UIResizable id="saved" bind:panels="panels" storageKey="e2e-resizable" bind:grip="true" class="h-24 rounded-md border">
			<snippet name="panel" params="panel"><p style="padding: 8px;">{panel.id}</p></snippet>
		</UIResizable>
		<UIResizable id="stack" orientation="vertical" model:sizes="stackedSizes" bind:panels="stacked" class="h-64 rounded-md border">
			<snippet name="panel" params="panel"><p style="padding: 8px;">{panel.id}</p></snippet>
		</UIResizable>
		<p id="stacked">{(stackedSizes.value ?? []).join('|')}</p>
		<button id="after" type="button">Después</button>
	</main>
</template>
`

const carouselPage = `<script lang="ts">
	import { signal } from '@meekojs/meeko'

	const slides = Array.from({ length: 8 }, (_, index) => 'Diapositiva ' + (index + 1))
	const people = signal([{ id: 'a' }, { id: 'b' }, { id: 'c' }])
</script>

<template>
	<main style="padding: 24px; display: grid; gap: 32px; max-width: 800px;">
		<UICarousel id="one" label="Fotos" indicators bind:items="slides">
			<snippet name="item" params="item"><div style="height: 120px; display: grid; place-items: center; border: 1px solid gray;">{item}</div></snippet>
		</UICarousel>
		<UICarousel id="three" label="Productos" bind:perView="3" indicators bind:items="slides">
			<snippet name="item" params="item"><div style="height: 80px; display: grid; place-items: center; border: 1px solid gray;">{item}</div></snippet>
		</UICarousel>
		<UICarousel id="loop" label="En bucle" loop bind:items="slides">
			<snippet name="item" params="item"><div style="height: 60px; display: grid; place-items: center; border: 1px solid gray;">{item}</div></snippet>
		</UICarousel>
		<UICarousel id="hand" label="A mano">
			<snippet name="default"><div style="height: 60px; border: 1px solid gray;">A</div><div style="height: 60px; border: 1px solid gray;">B</div><div style="height: 60px; border: 1px solid gray;">C</div></snippet>
		</UICarousel>
		<UICarousel id="vertical" orientation="vertical" label="Vertical" bind:items="slides">
			<snippet name="item" params="item"><div style="height: 100%; display: grid; place-items: center; border: 1px solid gray;">{item}</div></snippet>
		</UICarousel>
		<UICarousel id="keyed" label="Con clave" by="id" bind:items="people.value">
			<snippet name="item" params="item"><input bind:data-for="item.id" aria-label="Nota" /></snippet>
		</UICarousel>
		<UICarousel id="positional" label="Por posición" bind:items="people.value">
			<snippet name="item" params="item"><input bind:data-for="item.id" aria-label="Nota" /></snippet>
		</UICarousel>
		<button id="reverse" type="button" on:click="() => (people.value = [...people.value].reverse())">Invertir</button>
		<button id="after" type="button">Después</button>
	</main>
</template>
`

const launch = () => launchBrowser()

/**
 * Pastes a text into the focused input. Chromium has the clipboard permissions and gets the real paste; Firefox and WebKit
 * refuse them in Playwright, so they get the `paste` event with the text in its `clipboardData`, which is what the handler reads.
 */
async function paste(tab, text) {
	if (isChromium) {
		await tab.evaluate((value) => globalThis.navigator.clipboard.writeText(value), text)
		await tab.keyboard.press('Control+V')
		return
	}
	await tab.evaluate((value) => {
		// Firefox ignores the `clipboardData` of the constructor and gives the event its own: the text goes into that one.
		const event = new globalThis.ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: new globalThis.DataTransfer() })
		event.clipboardData.setData('text/plain', value)
		globalThis.document.activeElement.dispatchEvent(event)
	}, text)
}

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

test(`UIInputOTP, UIResizable and UICarousel in ${browserName}`, { timeout: 420_000 }, async (t) => {
	const { origin } = await createNativeApp(t, {
		'app/pages/otp.meeko': otpPage,
		'app/pages/otp.route.ts': route,
		'app/pages/resizable.meeko': resizablePage,
		'app/pages/resizable.route.ts': route,
		'app/pages/carousel.meeko': carouselPage,
		'app/pages/carousel.route.ts': route,
	})
	const browser = await launch()
	t.after(() => browser.close())

	/** The text of each box of a code, and the index of the box that is active, from the DOM that the user sees. */
	const boxes = (tab, id) =>
		tab.evaluate((selector) => {
			const root = globalThis.document.querySelector(selector).closest('div.relative')
			const slots = [...root.querySelectorAll('[data-otp-slot]')]
			return { text: slots.map((slot) => slot.textContent.trim()).join(''), active: slots.findIndex((slot) => slot.dataset.active === 'true'), selected: slots.filter((slot) => slot.dataset.selected === 'true').length, caret: slots.some((slot) => slot.querySelector('span')) }
		}, `#${id}`)

	await t.test('a pasted code, with a dash and spaces, fills the boxes of the single real input and says when it is complete', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/otp', isChromium ? { permissions: ['clipboard-read', 'clipboard-write'] } : {})
		assert.equal(await tab.locator('input').count(), 2 + 0, 'one input per code, never one per box')
		const input = tab.locator('#otp')
		assert.equal(await input.getAttribute('autocomplete'), 'one-time-code')
		assert.equal(await input.getAttribute('inputmode'), 'numeric')
		assert.equal(await tab.evaluate(() => globalThis.document.querySelector('label[for="otp"]')?.textContent?.trim()), 'Código de verificación', 'the label of UIField names the real input')
		assert.equal(await tab.evaluate(() => globalThis.getComputedStyle(globalThis.document.querySelector('#otp')).opacity), '0', 'hydrated: the input is transparent over the boxes')
		await input.focus()
		await paste(tab, ' 123-456 ')
		await tab.waitForFunction(() => globalThis.document.querySelector('#value')?.textContent === '123456')
		assert.equal(await input.inputValue(), '123456', 'the dash did not eat a digit')
		assert.deepEqual(await boxes(tab, 'otp'), { text: '123456', active: 5, selected: 0, caret: false }, 'a full code keeps the ring on its last box')
		assert.equal(await tab.locator('#done').textContent(), '123456', 'complete was emitted once')
		// Pasting something else over a full code replaces it.
		await paste(tab, '987654')
		await tab.waitForFunction(() => globalThis.document.querySelector('#value')?.textContent === '987654')
		assert.equal(await tab.locator('#done').textContent(), '123456,987654')
		// What does not belong in a numeric code is dropped.
		await tab.locator('#clear').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#otp').value === '')
		await input.focus()
		await paste(tab, 'ab12')
		await tab.waitForFunction(() => globalThis.document.querySelector('#value')?.textContent === '12')
		assert.equal(await input.inputValue(), '12')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('typing shows the caret in the next box, drops what the code does not accept and backspace deletes', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/otp')
		const input = tab.locator('#otp')
		await input.focus()
		assert.deepEqual(await boxes(tab, 'otp'), { text: '', active: 0, selected: 0, caret: true }, 'the first box has the ring and the caret')
		await tab.keyboard.type('12x4')
		await tab.waitForFunction(() => globalThis.document.querySelector('#value')?.textContent === '124')
		assert.deepEqual(await boxes(tab, 'otp'), { text: '124', active: 3, selected: 0, caret: true })
		await tab.keyboard.press('Backspace')
		await tab.waitForFunction(() => globalThis.document.querySelector('#value')?.textContent === '12')
		assert.equal((await boxes(tab, 'otp')).active, 2)
		// Arrows move the caret and the active box follows.
		await tab.keyboard.press('ArrowLeft')
		assert.equal((await boxes(tab, 'otp')).active, 1)
		// Without focus there is no ring.
		await tab.locator('#after').focus()
		assert.deepEqual(await boxes(tab, 'otp'), { text: '12', active: -1, selected: 0, caret: false })
		assert.equal(await tab.locator('#done').textContent(), '', 'not complete')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('clicking a filled box selects it so typing replaces it, and the model can empty the code from outside', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/otp')
		await tab.locator('#otp').focus()
		await tab.keyboard.type('123456')
		await tab.waitForFunction(() => globalThis.document.querySelector('#value')?.textContent === '123456')
		const second = await tab.locator('#otp').evaluate((input) => [...input.closest('div.relative').querySelectorAll('[data-otp-slot]')][1].getBoundingClientRect().toJSON())
		await tab.mouse.click(second.x + second.width / 2, second.y + second.height / 2)
		assert.deepEqual(await boxes(tab, 'otp'), { text: '123456', active: -1, selected: 1, caret: false }, 'the box under the pointer is selected')
		await tab.keyboard.type('9')
		await tab.waitForFunction(() => globalThis.document.querySelector('#value')?.textContent === '193456')
		await tab.locator('#clear').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#otp').value === '')
		assert.equal((await boxes(tab, 'otp')).text, '')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('an alphanumeric code accepts letters, the form submits the real input natively, and Enter sends it', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/otp')
		await tab.locator('#pin').focus()
		await tab.keyboard.type('a-9Z!b')
		await tab.waitForFunction(() => globalThis.document.querySelector('#second')?.textContent === 'a9Zb')
		assert.equal(await tab.locator('#pin').getAttribute('inputmode'), 'text')
		await tab.locator('#otp').focus()
		await tab.keyboard.type('246810')
		await tab.keyboard.press('Enter')
		await tab.waitForFunction(() => globalThis.document.querySelector('#sent')?.textContent === '246810')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('without JavaScript the input is a plain field as wide as the boxes, and the form submits it', async () => {
		const { context, tab } = await visit(browser, origin, '/otp', { javaScriptEnabled: false })
		const input = tab.locator('#otp')
		assert.equal(await tab.evaluate(() => globalThis.getComputedStyle(globalThis.document.querySelector('#otp')).opacity), '1', 'visible')
		const [field, row] = await Promise.all([input.boundingBox(), input.evaluate((element) => element.previousElementSibling.getBoundingClientRect().toJSON())])
		assert.ok(Math.abs(field.width - row.width) < 2, 'as wide as the boxes it replaces')
		assert.equal(await tab.evaluate(() => globalThis.getComputedStyle(globalThis.document.querySelector('[data-otp-slot]').parentElement.parentElement).visibility), 'hidden', 'the boxes wait invisible')
		await input.fill('123456')
		await tab.locator('#send').click()
		await tab.waitForURL('**/otp?code=123456')
		await context.close()
	})

	await t.test('a splitter moves with the arrows, Home and End, and Enter folds and unfolds a collapsible panel', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/resizable')
		const handle = tab.locator('#split [role="separator"]')
		assert.equal(await handle.getAttribute('aria-orientation'), 'vertical', 'panels side by side: a vertical line')
		assert.equal(await handle.getAttribute('aria-label'), 'Redimensionar Archivos')
		assert.deepEqual(await Promise.all(['aria-valuenow', 'aria-valuemin', 'aria-valuemax'].map((name) => handle.getAttribute(name))), ['30', '0', '50'])
		const controls = (await handle.getAttribute('aria-controls')).split(' ')
		assert.equal(controls.length, 2)
		for (const id of controls) assert.equal(await tab.locator(`[id="${id}"]`).count(), 1, 'it controls the two panels')
		await handle.focus()
		const values = () => handle.getAttribute('aria-valuenow')
		await tab.keyboard.press('ArrowRight')
		assert.equal(await values(), '35')
		assert.equal(await tab.locator('#sizes').textContent(), '35|65', 'the model follows')
		const measured = await tab.evaluate(() => {
			const split = globalThis.document.querySelector('#split')
			return [globalThis.document.querySelector('#split [data-panel="files"]').getBoundingClientRect().width, (split.getBoundingClientRect().width - 1) * 0.35]
		})
		assert.ok(Math.abs(measured[0] - measured[1]) < 2, `the track is 35 % of what is left after the line (${measured.join(' vs ')})`)
		await tab.keyboard.press('ArrowLeft')
		await tab.keyboard.press('ArrowLeft')
		assert.equal(await values(), '25')
		await tab.keyboard.press('ArrowDown')
		assert.equal(await values(), '25', 'the other axis does nothing')
		await tab.keyboard.press('End')
		assert.equal(await values(), '50', 'its maxSize')
		await tab.keyboard.press('Home')
		assert.equal(await values(), '15', 'its minSize: Home does not collapse')
		await tab.keyboard.press('Enter')
		assert.equal(await values(), '0')
		assert.equal(await tab.locator('#split [data-panel="files"]').getAttribute('data-collapsed'), 'true')
		assert.equal(await tab.locator('#split [data-panel="files"]').getAttribute('inert'), '', 'a collapsed panel is inert')
		assert.equal(await tab.locator('#sizes').textContent(), '0|100')
		await tab.keyboard.press('Enter')
		assert.equal(await values(), '15', 'it opens back to the size it had')
		assert.equal(await tab.locator('#split [data-panel="files"]').getAttribute('inert'), null)
		assert.equal(await tab.locator('#changes').textContent(), '7', 'change is emitted for each key that moved it')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the pointer drags a splitter with the pointer captured, within its limits, and a vertical group uses the other axis', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/resizable')
		const handle = tab.locator('#split [role="separator"]')
		const line = await handle.boundingBox()
		const group = await tab.locator('#split').boundingBox()
		const [x, y] = [line.x + line.width / 2, line.y + line.height / 2]
		await tab.mouse.move(x, y)
		await tab.mouse.down()
		assert.equal(await handle.getAttribute('data-dragging'), 'true')
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.getAttribute('role')), 'separator', 'the handle takes the focus')
		// 100 px of a group of about 800: 30 % plus a bit over 12 %.
		await tab.mouse.move(x + 100, y, { steps: 5 })
		const moved = Number(await handle.getAttribute('aria-valuenow'))
		const expected = 30 + (100 / (group.width - 1)) * 100
		assert.ok(Math.abs(moved - expected) <= 1, `${moved} is not close to ${expected}`)
		// The pointer leaves the handle and the group, and the drag goes on to the limit.
		await tab.mouse.move(x + 600, y + 300, { steps: 5 })
		assert.equal(await handle.getAttribute('aria-valuenow'), '50', 'stopped by maxSize')
		await tab.mouse.up()
		assert.equal(await handle.getAttribute('data-dragging'), null)
		assert.equal(await tab.locator('#changes').textContent(), '1', 'change is emitted when the drag ends')
		// Dragging far to the start collapses a collapsible panel.
		const again = await handle.boundingBox()
		await tab.mouse.move(again.x + again.width / 2, again.y + again.height / 2)
		await tab.mouse.down()
		await tab.mouse.move(group.x - 50, again.y + 10, { steps: 8 })
		assert.equal(await handle.getAttribute('aria-valuenow'), '0', 'it collapses under half of its minimum')
		await tab.mouse.up()
		assert.equal(await tab.locator('#sizes').textContent(), '0|100')
		// The vertical group moves on y.
		const stack = tab.locator('#stack [role="separator"]')
		assert.equal(await stack.getAttribute('aria-orientation'), 'horizontal')
		const bar = await stack.boundingBox()
		await tab.mouse.move(bar.x + 40, bar.y + bar.height / 2)
		await tab.mouse.down()
		await tab.mouse.move(bar.x + 40, bar.y + 60, { steps: 5 })
		await tab.mouse.up()
		const heights = (await tab.locator('#stacked').textContent()).split('|').map(Number)
		assert.ok(heights[0] > 55 && heights[0] < 75, `top is about 64 %: ${heights}`)
		assert.equal(heights[0] + heights[1], 100)
		await stack.focus()
		await tab.keyboard.press('ArrowUp')
		assert.equal(Number((await tab.locator('#stacked').textContent()).split('|')[0]), heights[0] - 5, 'ArrowUp moves a horizontal handle up')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('with storageKey the sizes are kept in localStorage and restored when the page loads', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/resizable')
		const handle = tab.locator('#saved [role="separator"]')
		await handle.focus()
		await tab.keyboard.press('ArrowRight')
		await tab.keyboard.press('ArrowRight')
		assert.equal(await handle.getAttribute('aria-valuenow'), '40')
		assert.equal(await tab.evaluate(() => globalThis.localStorage.getItem('e2e-resizable')), '[40,60]')
		await tab.reload({ waitUntil: 'networkidle' })
		await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		await tab.waitForFunction(() => globalThis.document.querySelector('#saved [role="separator"]')?.getAttribute('aria-valuenow') === '40')
		// A stored value that does not fit the panels is ignored.
		await tab.evaluate(() => globalThis.localStorage.setItem('e2e-resizable', '[99,1]'))
		await tab.reload({ waitUntil: 'networkidle' })
		await tab.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		assert.equal(await tab.locator('#saved [role="separator"]').getAttribute('aria-valuenow'), '30')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('without JavaScript the panels keep their default sizes, and the handle is not a stop of Tab', async () => {
		const { context, tab } = await visit(browser, origin, '/resizable', { javaScriptEnabled: false })
		const files = await tab.locator('#split [data-panel="files"]').boundingBox()
		const group = await tab.locator('#split').boundingBox()
		assert.ok(Math.abs(files.width / (group.width - 1) - 0.3) < 0.01)
		assert.equal(await tab.locator('#split [role="separator"]').getAttribute('tabindex'), null)
		await context.close()
	})

	/** The position of the scroll of a carousel along its axis, and the slide whose start is the closest to the viewport's. */
	const scrolled = (tab, id) =>
		tab.evaluate((selector) => {
			const view = globalThis.document.querySelector(`${selector} [data-carousel-viewport]`)
			return { left: Math.round(view.scrollLeft), top: Math.round(view.scrollTop) }
		}, `#${id}`)
	const buttonsOf = (tab, id) => ({ previous: tab.locator(`#${id} [data-carousel-button="previous"]`), next: tab.locator(`#${id} [data-carousel-button="next"]`) })
	const slideStart = (tab, id, index, axis = 'left') =>
		tab.evaluate(
			([selector, position, edge]) => {
				const view = globalThis.document.querySelector(`${selector} [data-carousel-viewport]`)
				return Math.round(view.children[position].getBoundingClientRect()[edge] - view.getBoundingClientRect()[edge] + (edge === 'left' ? view.scrollLeft : view.scrollTop))
			},
			[`#${id}`, index, axis],
		)
	const current = (tab, id) => tab.evaluate((selector) => [...globalThis.document.querySelectorAll(`${selector} [aria-current="true"]`)].map((dot) => dot.getAttribute('aria-label')), `#${id}`)
	// The dots follow the scroll when it settles, a task after the viewport reaches its place: a slow machine sees the gap.
	const settledOn = (tab, id, label) => tab.waitForFunction(([selector, name]) => globalThis.document.querySelector(`${selector} [aria-current="true"]`)?.getAttribute('aria-label') === name, [`#${id}`, label], { timeout: 5000 }).catch(() => {})

	await t.test('the buttons scroll one slide, are disabled at the ends and the focus never gets lost', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/carousel')
		const { previous, next } = buttonsOf(tab, 'one')
		const region = tab.locator('#one')
		assert.equal(await region.getAttribute('role'), 'region')
		assert.equal(await region.getAttribute('aria-roledescription'), 'carrusel')
		assert.equal(await tab.locator('#one [role="group"]').nth(2).getAttribute('aria-label'), '3 de 8')
		assert.equal(await tab.locator('#one [role="group"]').nth(2).getAttribute('aria-roledescription'), 'diapositiva')
		assert.equal(await previous.isDisabled(), true, 'at the start there is nothing before')
		assert.equal(await next.isDisabled(), false)
		assert.deepEqual(await current(tab, 'one'), ['Ir a la diapositiva 1'])
		await next.click()
		const second = await slideStart(tab, 'one', 1)
		await tab.waitForFunction(([selector, left]) => Math.abs(globalThis.document.querySelector(`${selector} [data-carousel-viewport]`).scrollLeft - left) <= 1, ['#one', second])
		await settledOn(tab, 'one', 'Ir a la diapositiva 2')
		assert.deepEqual(await current(tab, 'one'), ['Ir a la diapositiva 2'])
		assert.equal(await previous.isDisabled(), false)
		await previous.click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#one [data-carousel-viewport]').scrollLeft <= 1)
		// Click through the end: the focus on `next` moves to `previous` instead of being lost when `next` is disabled.
		await next.focus()
		for (let index = 0; index < 7; index += 1) await next.click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#one [data-carousel-button="next"]').disabled)
		await settledOn(tab, 'one', 'Ir a la diapositiva 8')
		assert.deepEqual(await current(tab, 'one'), ['Ir a la diapositiva 8'])
		assert.equal(await tab.evaluate(() => globalThis.document.activeElement?.getAttribute('data-carousel-button')), 'previous', 'the focus went to the other button')
		// A dot goes straight to its slide.
		await tab.locator('#one').getByRole('button', { name: 'Ir a la diapositiva 4' }).click()
		const fourth = await slideStart(tab, 'one', 3)
		await tab.waitForFunction(([selector, left]) => Math.abs(globalThis.document.querySelector(`${selector} [data-carousel-viewport]`).scrollLeft - left) <= 1, ['#one', fourth])
		await settledOn(tab, 'one', 'Ir a la diapositiva 4')
		assert.deepEqual(await current(tab, 'one'), ['Ir a la diapositiva 4'])
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('the viewport answers the arrows, Home and End, and a carousel that shows three has six stops', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/carousel')
		const view = tab.locator('#one [data-carousel-viewport]')
		await view.focus()
		await tab.keyboard.press('ArrowRight')
		const second = await slideStart(tab, 'one', 1)
		await tab.waitForFunction(([selector, left]) => Math.abs(globalThis.document.querySelector(`${selector} [data-carousel-viewport]`).scrollLeft - left) <= 1, ['#one', second])
		await tab.keyboard.press('End')
		await tab.waitForFunction(() => globalThis.document.querySelector('#one [data-carousel-button="next"]').disabled)
		await tab.keyboard.press('Home')
		await tab.waitForFunction(() => globalThis.document.querySelector('#one [data-carousel-viewport]').scrollLeft <= 1)
		// Three slides in view: the last two cannot start at the edge, so the indicators are six.
		const widths = await tab.evaluate(() => {
			const slide = globalThis.document.querySelector('#three [role="group"]')
			return { slide: Math.round(slide.getBoundingClientRect().width), view: Math.round(slide.parentElement.getBoundingClientRect().width) }
		})
		assert.ok(widths.slide < widths.view / 2.5, `three in view: ${JSON.stringify(widths)}`)
		assert.equal(await tab.locator('#three button[aria-label^="Ir a la diapositiva"]').count(), 6)
		const { next } = buttonsOf(tab, 'three')
		for (let index = 0; index < 5; index += 1) await next.click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#three [data-carousel-button="next"]').disabled)
		assert.deepEqual(await current(tab, 'three'), ['Ir a la diapositiva 6'])
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('loop goes from the last slide back to the first without copies of the slides, and the buttons are never disabled', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/carousel')
		const { previous, next } = buttonsOf(tab, 'loop')
		assert.equal(await tab.locator('#loop [role="group"]').count(), 8, 'no duplicated nodes')
		assert.equal(await previous.isDisabled(), false, 'with loop there is a way back from the first slide')
		await previous.click()
		await tab.waitForFunction(() => {
			const view = globalThis.document.querySelector('#loop [data-carousel-viewport]')
			return view.scrollLeft >= view.scrollWidth - view.clientWidth - 1
		})
		assert.equal(await next.isDisabled(), false)
		await next.click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#loop [data-carousel-viewport]').scrollLeft <= 1)
		assert.equal(await tab.locator('#loop [role="group"]').count(), 8)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('by keys the slides, so a reordered list keeps what is inside each one; without it they are recycled by position', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/carousel')
		const notes = (id) => tab.evaluate((selector) => [...globalThis.document.querySelectorAll(`${selector} input`)].map((input) => `${input.dataset.for}:${input.value}`), `#${id}`)
		for (const id of ['keyed', 'positional']) await tab.locator(`#${id} input[data-for="a"]`).fill('nota')
		await tab.locator('#reverse').click()
		await tab.waitForFunction(() => globalThis.document.querySelector('#keyed input')?.dataset.for === 'c')
		assert.deepEqual(await notes('keyed'), ['c:', 'b:', 'a:nota'], 'the note travels with its slide')
		assert.deepEqual(await notes('positional'), ['c:nota', 'b:', 'a:'], 'by position, the note stays in place and now belongs to another item')
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('slides written by hand get their role and name when the script runs, and a vertical carousel scrolls on y', async () => {
		const { context, errors, tab } = await visit(browser, origin, '/carousel')
		await tab.waitForFunction(() => globalThis.document.querySelector('#hand [data-carousel-viewport] > div')?.getAttribute('role') === 'group')
		assert.deepEqual(await tab.evaluate(() => [...globalThis.document.querySelectorAll('#hand [data-carousel-viewport] > div')].map((slide) => [slide.getAttribute('aria-label'), slide.getAttribute('aria-roledescription')])), [
			['1 de 3', 'diapositiva'],
			['2 de 3', 'diapositiva'],
			['3 de 3', 'diapositiva'],
		])
		const { next } = buttonsOf(tab, 'vertical')
		assert.equal(await tab.locator('#vertical').getAttribute('data-orientation'), 'vertical')
		await next.click()
		const second = await slideStart(tab, 'vertical', 1, 'top')
		assert.ok(second > 0)
		await tab.waitForFunction(([selector, top]) => Math.abs(globalThis.document.querySelector(`${selector} [data-carousel-viewport]`).scrollTop - top) <= 1, ['#vertical', second])
		assert.equal((await scrolled(tab, 'vertical')).left, 0)
		assert.deepEqual(errors, [])
		await context.close()
	})

	await t.test('with reduced motion the carousel jumps instead of gliding, and without JavaScript the platform still scrolls and snaps', async () => {
		const reduced = await visit(browser, origin, '/carousel', { reducedMotion: 'reduce' })
		await reduced.tab.locator('#one [data-carousel-button="next"]').click()
		const second = await slideStart(reduced.tab, 'one', 1)
		await reduced.tab.waitForFunction(([selector, left]) => Math.abs(globalThis.document.querySelector(`${selector} [data-carousel-viewport]`).scrollLeft - left) <= 1, ['#one', second])
		assert.deepEqual(reduced.errors, [])
		await reduced.context.close()

		const { context, tab } = await visit(browser, origin, '/carousel', { javaScriptEnabled: false })
		const style = await tab.evaluate(() => {
			const view = globalThis.document.querySelector('#one [data-carousel-viewport]')
			const computed = globalThis.getComputedStyle(view)
			return { snap: computed.scrollSnapType, overflow: computed.overflowX, slide: globalThis.getComputedStyle(view.firstElementChild).scrollSnapAlign }
		})
		assert.deepEqual(style, { snap: 'x mandatory', overflow: 'auto', slide: 'start' })
		assert.equal(await tab.locator('#one [data-carousel-button="next"]').evaluate((button) => globalThis.getComputedStyle(button).visibility), 'hidden', 'the buttons wait: without the script they could do nothing')
		await tab.locator('#one [data-carousel-viewport]').evaluate((view) => view.scrollBy({ left: view.clientWidth * 0.6, behavior: 'instant' }))
		await tab.waitForTimeout(300)
		const left = (await scrolled(tab, 'one')).left
		assert.equal(left, await slideStart(tab, 'one', 1), 'the browser snapped to the next slide')
		await context.close()
	})
})
