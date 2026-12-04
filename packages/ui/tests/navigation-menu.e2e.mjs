import assert from 'node:assert/strict'
import test from 'node:test'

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

/** The `aria-expanded` of the button of `nav` called `name`, once it is `value`: it follows the `toggle` event, which comes after the key. */
async function expandedIs(nav, name, value) {
	const button = nav.getByRole('button', { name, exact: true })
	for (let attempt = 0; attempt < 50; attempt++) {
		if ((await button.getAttribute('aria-expanded')) === value) return
		await new Promise((done) => setTimeout(done, 100))
	}
	assert.equal(await button.getAttribute('aria-expanded'), value, `${name} should have aria-expanded="${value}"`)
}

const openPanels = (nav) => nav.locator('[data-navigation-panel]:popover-open').count()

test('UINavigationMenu opens its panels without JavaScript, and hydrated it is the disclosure navigation of the APG', { timeout: 180_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)

	// Without JavaScript a click opens the panel natively and a link of the first level is a link.
	const ssr = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } })
	await ssr.goto(`${origin}/components/navigation-menu`)
	const plain = ssr.getByRole('navigation', { name: 'Navegación de demostración' })
	assert.equal(await plain.getByRole('link', { name: 'Inicio' }).getAttribute('href'), '/')
	const plainButton = plain.getByRole('button', { name: 'Componentes', exact: true })
	assert.equal(await plainButton.getAttribute('aria-expanded'), 'false')
	assert.equal(await plainButton.getAttribute('aria-haspopup'), null)
	await plainButton.click()
	assert.equal(await openPanels(plain), 1)
	await ssr.mouse.click(5, 5)
	assert.equal(await openPanels(plain), 0)
	await ssr.close()

	const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' })
	const errors = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text())
	})
	await page.goto(`${origin}/components/navigation-menu`, { waitUntil: 'networkidle' })
	const nav = page.getByRole('navigation', { name: 'Navegación de demostración' })
	const components = nav.getByRole('button', { name: 'Componentes', exact: true })

	// The markup of the pattern: a list, the current page marked in its panel, no role of menu.
	assert.equal(await nav.locator('[role="menu"], [role="menuitem"], [role="menubar"]').count(), 0)
	assert.equal(await components.getAttribute('aria-controls'), await components.evaluate((button) => button.getAttribute('popovertarget')))
	assert.equal(await nav.locator('[aria-current="page"]').count(), 1)
	assert.equal(await nav.locator('[aria-current="page"]').evaluate((link) => link.textContent.includes('NavigationMenu')), true)

	// The keyboard: Tab goes to the button, ArrowDown opens the panel with the focus on its first link, Escape gives it back.
	await nav.getByRole('link', { name: 'Inicio' }).focus()
	await page.keyboard.press('Tab')
	await focusedOn(page, 'Componentes')
	assert.equal(await openPanels(nav), 0)
	await page.keyboard.press('ArrowDown')
	await focusedOn(page, 'Button')
	await expandedIs(nav, 'Componentes', 'true')
	await page.keyboard.press('Tab')
	await focusedOn(page, 'Menu')
	await page.keyboard.press('Escape')
	await focusedOn(page, 'Componentes')
	await expandedIs(nav, 'Componentes', 'false')
	assert.equal(await openPanels(nav), 0)

	// Enter opens it too, and Escape on the button closes it without moving the focus.
	await page.keyboard.press('Enter')
	await expandedIs(nav, 'Componentes', 'true')
	assert.equal(await openPanels(nav), 1)
	await page.keyboard.press('Escape')
	await expandedIs(nav, 'Componentes', 'false')
	await focusedOn(page, 'Componentes')

	// The focus that leaves the entry closes its panel: through the panel with Tab, and on to the next entry.
	await page.keyboard.press('ArrowDown')
	await focusedOn(page, 'Button')
	for (const next of ['Menu', 'Menubar', 'NavigationMenu']) {
		await page.keyboard.press('Tab')
		await focusedOn(page, next)
	}
	await page.keyboard.press('Tab')
	await focusedOn(page, 'Guías')
	await expandedIs(nav, 'Componentes', 'false')
	assert.equal(await openPanels(nav), 0)

	// A click opens a panel, the one outside closes it, and opening another one leaves only that one open.
	await components.click()
	await expandedIs(nav, 'Componentes', 'true')
	await nav.getByRole('button', { name: 'Guías', exact: true }).click()
	await expandedIs(nav, 'Guías', 'true')
	await expandedIs(nav, 'Componentes', 'false')
	assert.equal(await openPanels(nav), 1)
	await page.mouse.click(5, 5)
	await expandedIs(nav, 'Guías', 'false')

	// Choosing a link navigates and the panel closes.
	await components.click()
	await nav.getByRole('link', { name: /^Button/ }).click()
	await page.waitForURL(/\/components\/button$/)
	assert.equal(await page.locator('[data-navigation-panel]:popover-open').count(), 0)
	await page.goBack()
	await page.waitForURL(/\/components\/navigation-menu$/)
	await page.waitForLoadState('networkidle')
	assert.equal(await page.locator('[data-navigation-panel]:popover-open').count(), 0)

	// With openOnHover the pointer opens the panel after the delay and closes it when it leaves; a click pins it.
	const hoverNav = page.getByRole('navigation', { name: 'Navegación que se abre al señalar' })
	await hoverNav.getByRole('button', { name: 'Guías', exact: true }).hover()
	await expandedIs(hoverNav, 'Guías', 'true')
	await page.mouse.move(640, 5)
	await expandedIs(hoverNav, 'Guías', 'false')
	await hoverNav.getByRole('button', { name: 'Guías', exact: true }).hover()
	await expandedIs(hoverNav, 'Guías', 'true')
	await hoverNav.getByRole('button', { name: 'Guías', exact: true }).click()
	assert.equal(await openPanels(hoverNav), 1)
	await page.mouse.move(640, 5)
	await new Promise((done) => setTimeout(done, 600))
	assert.equal(await openPanels(hoverNav), 1, 'a pinned panel stays open')
	await page.mouse.click(5, 5)
	await expandedIs(hoverNav, 'Guías', 'false')
	// Without openOnHover, the pointer alone does not open anything.
	await components.hover()
	await new Promise((done) => setTimeout(done, 500))
	assert.equal(await openPanels(nav), 0)

	assert.deepEqual(errors, [])

	// On a narrow screen the bar of the header is hidden and the menu of the header is there.
	await page.setViewportSize({ width: 480, height: 900 })
	const headerNav = page.getByRole('navigation', { name: 'Navegación del encabezado' })
	assert.equal(await headerNav.isVisible(), false)
	assert.equal(await page.getByRole('button', { name: 'Menú del encabezado' }).isVisible(), true)
	await page.setViewportSize({ width: 1280, height: 900 })
	assert.equal(await headerNav.isVisible(), true)

	// The English page has the same bar, with its own texts.
	const english = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' })
	await english.goto(`${origin}/en/components/navigation-menu`, { waitUntil: 'networkidle' })
	const englishNav = english.getByRole('navigation', { name: 'Demo navigation' })
	assert.equal(await englishNav.getByRole('link', { name: 'Home' }).count(), 1)
	await englishNav.getByRole('button', { name: 'Guides', exact: true }).click()
	assert.equal(await englishNav.locator('[data-navigation-panel]:popover-open').count(), 1)
	await english.close()
})
