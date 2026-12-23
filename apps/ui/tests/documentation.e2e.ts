import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { isChromium } from './helpers/browser.ts'
import { startDemo } from './helpers/demo.ts'

declare global {
	/** What the copy buttons write, in the engines without clipboard permissions. */
	var copiedTexts: string[] | undefined
	var uiDocsNavigationMarker: string | undefined
}

/**
 * Every page of the navigation (guides and one page per component), read from the same literal that builds the sidebar:
 * a component added there is visited here without touching the test.
 */
const navigationSource = readFileSync(new URL('../app/utils/navigation.ts', import.meta.url), 'utf8')
const routes = [...navigationSource.matchAll(/href: '([^']+)'/g)].flatMap((match) => match[1] ?? [])

/** Single source of the components: `ui-catalog.json` lists every `UI*` piece; a new one there must also get its page. */
const catalog = JSON.parse(readFileSync(new URL('../../../packages/docs-content/src/content/ui-catalog.json', import.meta.url), 'utf8'))
/** Pieces documented inside their parent's page, and the page that documents a component of another package. */
const pieceWithoutPage = new Set(['UIAttachmentGroup', 'UIBubbleGroup', 'UIItemGroup'])
const pageWithoutPiece = new Set(['/components/icon'])
const pageOf = (name: string) =>
	'/components/' +
	name
		.replace(/^UI/, '')
		.replace(/([a-z0-9])([A-Z])/g, '$1-$2')
		.toLowerCase()

test('the navigation lists the guides and one page per component', () => {
	assert.equal(new Set(routes).size, routes.length, 'no page is listed twice')
	for (const route of ['/', '/installation', '/theming', '/colors', '/native-elements', '/transitions', '/components']) assert.ok(routes.includes(route), route)
	const componentRoutes = routes.filter((route) => route.startsWith('/components/') && !pageWithoutPiece.has(route))
	const expected = Object.keys(catalog)
		.filter((name) => !pieceWithoutPage.has(name))
		.map(pageOf)
	assert.deepEqual([...componentRoutes].sort(), [...expected].sort(), 'the navigation has one page per component of ui-catalog.json')
})

test('public UI documentation renders every guide, navigates, copies code and validates forms on mobile', { timeout: isChromium ? 240_000 : 300_000 }, async (context) => {
	const { browser, origin, output } = await startDemo(context)
	const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
	const errors: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	for (const route of [...routes, '/transitions/project']) {
		const response = await page.goto(origin + route)
		assert.equal(response?.status(), 200, route)
		assert.equal(await page.locator('main h1').count(), 1, route)
		assert.match(await page.title(), / · Meeko UI$/, route)
		assert.ok(await page.locator('meta[name="description"]').getAttribute('content'), route)
		// WebKit reports a `pageerror` for each module that a navigation cancels while it loads: the next route waits for them.
		if (!isChromium) await page.waitForLoadState('networkidle')
	}
	await page.goto(origin + '/installation')
	// Only Chromium has the clipboard permissions in Playwright: Firefox and WebKit record what the button writes.
	if (isChromium) await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin })
	else
		await page.evaluate(() => {
			globalThis.copiedTexts = []
			const write = globalThis.navigator.clipboard.writeText.bind(globalThis.navigator.clipboard)
			globalThis.navigator.clipboard.writeText = (text) => {
				globalThis.copiedTexts?.push(text)
				return write(text)
			}
		})
	await page.getByRole('button', { name: 'Copiar código' }).first().click()
	await page.getByRole('status').filter({ hasText: 'Copiado' }).waitFor()
	assert.equal(await page.evaluate(() => (globalThis.copiedTexts ? globalThis.copiedTexts.at(-1) : navigator.clipboard.readText())), 'pnpm add @meekojs/ui tailwindcss')
	await page.getByRole('searchbox', { name: 'Buscar en la guía', exact: true }).fill('badge')
	const navigation = page.getByRole('navigation', { name: 'Documentación de UI', exact: true })
	assert.equal(await navigation.getByRole('link').count(), 1)
	await page.evaluate(() => {
		globalThis.uiDocsNavigationMarker = 'retained'
	})
	await navigation.getByRole('link', { name: 'Badge', exact: true }).click()
	await page.getByRole('heading', { name: 'Badge', exact: true, level: 1 }).waitFor()
	assert.equal(await page.evaluate(() => globalThis.uiDocsNavigationMarker), 'retained', 'internal links use client navigation')
	assert.equal(await navigation.getByRole('link', { name: 'Badge', exact: true }).getAttribute('aria-current'), 'page')
	await page.getByRole('searchbox', { name: 'Buscar en la guía', exact: true }).fill('')
	if (!isChromium) await page.waitForLoadState('networkidle')
	await page.goto(origin)
	// A click before hydration does nothing, and a cold Vite takes a while to get there.
	await page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	await page.getByRole('button', { name: 'Guardar proyecto', exact: true }).click()
	await page.getByRole('status').filter({ hasText: 'Cambios guardados' }).waitFor()
	await page.screenshot({ path: output + '/documentation-desktop.png', fullPage: true })
	for (const theme of ['light', 'dark']) {
		await page.evaluate((value) => {
			globalThis.document.documentElement.dataset.theme = value
		}, theme)
		// The guide paints with UI's tokens, pure white or pure black, with no palette of its own.
		const palette = await page.evaluate(() => {
			const root = globalThis.getComputedStyle(globalThis.document.documentElement)
			const body = globalThis.getComputedStyle(globalThis.document.body)
			const probe = globalThis.document.createElement('div')
			probe.style.color = 'var(--ui-color-text)'
			globalThis.document.body.append(probe)
			const text = globalThis.getComputedStyle(probe).color
			probe.remove()
			return { old: root.getPropertyValue('--ink'), background: body.backgroundColor, color: body.color, text }
		})
		assert.equal(palette.old, '')
		assert.equal(palette.background, theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)')
		assert.equal(palette.color, palette.text)
	}
	await page.setViewportSize({ width: 390, height: 844 })
	// The landing leaves the width to its sections: no sidebar, so no drawer either. A guide has both.
	assert.equal(await page.getByRole('button', { name: 'Contenidos', exact: true }).count(), 0)
	if (!isChromium) await page.waitForLoadState('networkidle')
	await page.goto(origin + '/installation')
	await page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	await page.getByRole('button', { name: 'Contenidos', exact: true }).click()
	await navigation.getByRole('link', { name: 'Field', exact: true }).click()
	await page.getByRole('heading', { name: 'Field', exact: true, level: 1 }).waitFor()
	assert.equal(await page.locator('dialog:modal').count(), 0)
	await page.getByRole('button', { name: 'Guardar nombre', exact: true }).click()
	await page.getByRole('alert').filter({ hasText: 'Escribe un nombre.' }).waitFor()
	assert.equal(await page.locator('#name').getAttribute('aria-invalid'), 'true')
	await page.getByRole('textbox', { name: /Nombre/ }).fill('Aurora')
	await page.getByRole('button', { name: 'Guardar nombre', exact: true }).click()
	await page.getByRole('status').filter({ hasText: 'Nombre validado' }).waitFor()
	assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
	await page.screenshot({ path: output + '/documentation-mobile.png', fullPage: true })
	await page.goto(origin + '/this-guide-does-not-exist')
	if (!isChromium) await page.waitForLoadState('networkidle')
	assert.equal(await page.getByRole('heading', { name: 'Esta página no existe', level: 1 }).count(), 1)
	await page.getByRole('link', { name: 'Ver componentes', exact: true }).click()
	await page.getByRole('heading', { name: 'Componentes', level: 1 }).waitFor()
	const ssr = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } })
	await ssr.goto(origin + '/installation')
	assert.equal(await ssr.getByRole('heading', { name: 'Instalación', level: 1 }).count(), 1)
	await ssr.getByRole('button', { name: 'Contenidos', exact: true }).click()
	await ssr.getByRole('navigation', { name: 'Documentación de UI', exact: true }).getByRole('link', { name: 'Todos los componentes', exact: true }).click()
	// Without JavaScript the click is a navigation, and Firefox returns from it before the page has changed.
	await ssr.waitForURL(/\/components$/)
	assert.equal(await ssr.getByRole('heading', { name: 'Componentes', level: 1 }).count(), 1)
	assert.deepEqual(errors, [])
})
