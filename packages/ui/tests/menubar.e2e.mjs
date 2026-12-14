import assert from 'node:assert/strict'
import test from 'node:test'

import { evaluateEach } from './helpers/browser.mjs'
import { startDemo } from './helpers/demo.mjs'

/** The text of the element that holds the focus, once it starts with `text`. */
async function focusedOn(page, text) {
	await page
		.waitForFunction((wanted) => (globalThis.document.activeElement?.textContent ?? '').trim().startsWith(wanted), text, { timeout: 5000 })
		.catch(async () => {
			const actual = await page.evaluate(() => `${globalThis.document.activeElement?.tagName} ${globalThis.document.activeElement?.textContent?.trim().slice(0, 40)}`)
			assert.fail(`the focus should be on "${text}" but it is on ${actual}`)
		})
}

const triggerState = (bar) => bar.locator('[data-menubar-trigger]').evaluateAll((elements) => elements.map((element) => `${element.textContent.trim()}:${element.tabIndex}:${element.getAttribute('aria-expanded')}`))

/** The state of the triggers of the bar, once it is the wanted one: `aria-expanded` follows the `toggle` event, which comes after the focus. */
async function triggersAre(bar, expected) {
	let actual
	for (let attempt = 0; attempt < 50; attempt++) {
		actual = await triggerState(bar)
		if (JSON.stringify(actual) === JSON.stringify(expected)) return
		await new Promise((done) => setTimeout(done, 100))
	}
	assert.deepEqual(actual, expected)
}

/** The `aria-expanded` of the item or menu that starts with `text`, once it is `value`. */
async function expandedIs(page, text, value) {
	await page.waitForFunction(([label, wanted]) => [...globalThis.document.querySelectorAll('[aria-expanded]')].find((element) => element.textContent.trim().startsWith(label))?.getAttribute('aria-expanded') === wanted, [text, value], { timeout: 5000 }).catch(() => assert.fail(`${text} should have aria-expanded="${value}"`))
}

test('UIMenubar opens without JavaScript, and hydrated it has the keyboard, the submenus and the models of the Menubar pattern', { timeout: 180_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)

	// Without JavaScript the menus open natively with a click, every menu is in the Tab order, and a link works.
	const ssr = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } })
	await ssr.goto(`${origin}/components/menubar`)
	const plain = ssr.locator('[role="menubar"][aria-label="Menú del editor"]')
	assert.deepEqual(await triggerState(plain), ['Archivo:0:false', 'Editar:0:false', 'Ayuda:0:false'])
	await plain.getByRole('menuitem', { name: 'Archivo' }).click()
	assert.equal(
		await plain
			.locator('[role="menu"]')
			.first()
			.evaluate((menu) => menu.matches(':popover-open')),
		true,
	)
	await ssr.close()

	const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' })
	const errors = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text())
	})
	await page.goto(`${origin}/components/menubar`, { waitUntil: 'networkidle' })
	const bar = page.locator('[role="menubar"][aria-label="Menú del editor"]')
	const trigger = (name) => bar.getByRole('menuitem', { name, exact: true }).first()
	const status = page.locator('#menubar-status')

	// Hydrated: one stop of Tab, and the side arrows, Home and End move the focus along the bar without opening.
	await triggersAre(bar, ['Archivo:0:false', 'Editar:-1:false', 'Ayuda:-1:false'])
	await trigger('Archivo').focus()
	await page.keyboard.press('ArrowRight')
	await focusedOn(page, 'Editar')
	await triggersAre(bar, ['Archivo:-1:false', 'Editar:0:false', 'Ayuda:-1:false'])
	await page.keyboard.press('End')
	await focusedOn(page, 'Ayuda')
	await page.keyboard.press('ArrowRight')
	await focusedOn(page, 'Archivo')
	await page.keyboard.press('ArrowLeft')
	await focusedOn(page, 'Ayuda')
	await page.keyboard.press('Home')
	await focusedOn(page, 'Archivo')
	assert.equal(await bar.locator('[role="menu"]:popover-open').count(), 0)

	// ArrowDown opens the menu with the focus on its first item; ArrowUp wraps to the last; typeahead jumps by letter.
	await page.keyboard.press('ArrowDown')
	await focusedOn(page, 'Nuevo')
	await expandedIs(page, 'Archivo', 'true')
	await page.keyboard.press('ArrowUp')
	await focusedOn(page, 'Salir sin guardar')
	await page.keyboard.press('Home')
	await focusedOn(page, 'Nuevo')
	await page.keyboard.press('g')
	await focusedOn(page, 'Guardar')
	await page.keyboard.press('End')
	await focusedOn(page, 'Salir sin guardar')

	// A submenu: ArrowRight opens it, ArrowLeft closes it and the focus returns to its item, Escape closes only the submenu.
	await page.keyboard.press('ArrowUp')
	await focusedOn(page, 'Exportar')
	assert.equal(await page.getByRole('menuitem', { name: 'Exportar' }).getAttribute('aria-haspopup'), 'menu')
	await expandedIs(page, 'Exportar', 'false')
	await page.keyboard.press('ArrowRight')
	await focusedOn(page, 'Como PDF')
	await expandedIs(page, 'Exportar', 'true')
	await page.keyboard.press('ArrowDown')
	await focusedOn(page, 'Como imagen PNG')
	await page.keyboard.press('ArrowLeft')
	await focusedOn(page, 'Exportar')
	await expandedIs(page, 'Exportar', 'false')
	await page.keyboard.press('ArrowRight')
	await focusedOn(page, 'Como PDF')
	await page.keyboard.press('Escape')
	await focusedOn(page, 'Exportar')
	await expandedIs(page, 'Archivo', 'true')

	// The side arrows of an item without submenu carry the open menu to its neighbor, with its first item focused.
	await page.keyboard.press('ArrowUp')
	await focusedOn(page, 'Guardar')
	await page.keyboard.press('ArrowRight')
	await focusedOn(page, 'Deshacer')
	await triggersAre(bar, ['Archivo:-1:false', 'Editar:0:true', 'Ayuda:-1:false'])
	// A disabled item is skipped by the arrows.
	await page.keyboard.press('ArrowDown')
	await focusedOn(page, 'Rehacer')
	await page.keyboard.press('ArrowDown')
	await focusedOn(page, 'Copiar')
	assert.equal(await page.getByRole('menuitem', { name: /^Cortar/ }).getAttribute('aria-disabled'), 'true')
	await page.keyboard.press('ArrowLeft')
	await focusedOn(page, 'Nuevo')
	await expandedIs(page, 'Archivo', 'true')
	await expandedIs(page, 'Editar', 'false')

	// Escape closes and gives the focus back to the menu of the bar.
	await page.keyboard.press('Escape')
	await focusedOn(page, 'Archivo')
	assert.equal(await bar.locator('[role="menu"]:popover-open').count(), 0)
	await expandedIs(page, 'Archivo', 'false')

	// Enter opens the menu and takes the focus in; Enter on an item chooses it, closes everything and focuses the bar.
	await page.keyboard.press('Enter')
	await focusedOn(page, 'Nuevo')
	await page.keyboard.press('ArrowDown')
	await page.keyboard.press('ArrowDown')
	await focusedOn(page, 'Guardar')
	await page.keyboard.press('Enter')
	await focusedOn(page, 'Archivo')
	assert.equal(await status.textContent(), 'Elegido: Guardar.')
	assert.equal(await bar.locator('[role="menu"]:popover-open').count(), 0)

	// Tab leaves the bar and closes the menu.
	await page.keyboard.press('ArrowDown')
	await focusedOn(page, 'Nuevo')
	await page.keyboard.press('Tab')
	assert.equal(await bar.locator('[role="menu"]:popover-open').count(), 0)
	assert.equal(await bar.evaluate((element) => element.contains(globalThis.document.activeElement)), false)

	// The pointer: a click opens a menu, and with one open the neighbor opens as it is reached.
	await trigger('Archivo').click()
	await expandedIs(page, 'Archivo', 'true')
	await trigger('Editar').hover()
	await page.waitForFunction(() => [...globalThis.document.querySelectorAll('[data-menubar-trigger]')].some((element) => element.textContent.trim() === 'Editar' && element.getAttribute('aria-expanded') === 'true'))
	await expandedIs(page, 'Archivo', 'false')
	await page.keyboard.press('Escape')
	await page.mouse.click(5, 5)

	// A link works as a link: it navigates and the menu closes.
	await trigger('Ayuda').click()
	await page.getByRole('menuitem', { name: 'Documentación de Menu' }).click()
	await page.waitForURL(/\/components\/menu$/)
	await page.goto(`${origin}/components/menubar`, { waitUntil: 'networkidle' })

	// The models: a checkbox and the radios of a labelled group, with the status of the page showing them.
	const view = page.locator('[role="menubar"][aria-label="Menú de vista"]')
	const modelStatus = page.locator('#menubar-models-status')
	assert.equal(await modelStatus.textContent(), 'Cuadrícula: sí. Reglas: no. Zoom: 100 %.')
	await view.getByRole('menuitem', { name: 'Ver', exact: true }).click()
	const grid = page.getByRole('menuitemcheckbox', { name: /^Cuadrícula/ })
	assert.equal(await grid.getAttribute('aria-checked'), 'true')
	assert.equal(await page.getByRole('group', { name: 'Zoom' }).getByRole('menuitemradio').count(), 3)
	const box = await grid.boundingBox()
	const still = { clientX: Math.round(box.x + box.width / 2), clientY: Math.round(box.y + box.height / 2) }
	await page.mouse.click(still.clientX, still.clientY)
	assert.equal(await modelStatus.textContent(), 'Cuadrícula: no. Reglas: no. Zoom: 100 %.')
	assert.equal(await view.locator('[role="menu"]:popover-open').count(), 0)
	await view.getByRole('menuitem', { name: 'Ver', exact: true }).focus()
	await page.keyboard.press('ArrowDown')
	await focusedOn(page, 'Cuadrícula')
	assert.equal(await grid.getAttribute('aria-checked'), 'false')
	await page.keyboard.press('End')
	await focusedOn(page, '200 %')
	// The pointer has not moved since the click: the browser still reports what the list put under it.
	await grid.evaluate((element, position) => element.dispatchEvent(new globalThis.PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse', ...position })), still)
	await focusedOn(page, '200 %')
	await page.keyboard.press('Space')
	await focusedOn(page, 'Ver')
	assert.equal(await modelStatus.textContent(), 'Cuadrícula: no. Reglas: no. Zoom: 200 %.')
	await page.keyboard.press('ArrowDown')
	await focusedOn(page, 'Cuadrícula')
	assert.deepEqual(await evaluateEach(page.getByRole('group', { name: 'Zoom' }).getByRole('menuitemradio'), (element) => `${element.textContent.trim()}:${element.getAttribute('aria-checked')}`), ['100 %:false', '150 %:false', '200 %:true'])

	assert.deepEqual(errors, [])

	// The English page has the same bar, with its own texts.
	const english = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' })
	await english.goto(`${origin}/en/components/menubar`, { waitUntil: 'networkidle' })
	assert.equal(await english.locator('[role="menubar"][aria-label="Editor menu"] [data-menubar-trigger]').count(), 3)
	await english.close()
})
