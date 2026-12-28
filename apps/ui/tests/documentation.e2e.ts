import { launchBrowser, startApp, withPage } from '@meekojs/meeko/testing'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { routes, screens } from './helpers/routes.ts'

const root = fileURLToPath(new URL('../', import.meta.url))

declare global {
	var uiDocsMarker: string | undefined
}

test('every page renders its title and description, without errors and without a horizontal scroll on a phone', { timeout: 300_000 }, async () => {
	await using app = await startApp({ root })
	await using browser = await launchBrowser()
	await withPage(
		app,
		browser,
		async ({ goto, page }) => {
			const wide: string[] = []
			for (const route of routes) {
				assert.equal((await goto(route))?.status(), 200, route)
				// Without the one of the article that shows UIProse.
				assert.equal(await page.locator('main h1:not(article h1)').count(), 1, route)
				assert.match(await page.title(), / · Meeko UI$/, route)
				assert.ok(await page.locator('meta[name="description"]').getAttribute('content'), route)
				// Two with the same id, other than the shapes of an icon, and a button of an example opens nothing.
				const repeated = await page.evaluate(() => [...globalThis.document.querySelectorAll('[id]:not(svg *)')].map(({ id }) => id).filter((id, index, ids) => ids.indexOf(id) !== index))
				assert.deepEqual(repeated, [], route)
				if (await page.evaluate(() => globalThis.document.documentElement.scrollWidth > globalThis.innerWidth)) wide.push(route)
			}
			assert.deepEqual(wide, [])
		},
		{ label: 'ui-pages', timeout: 290_000, context: { viewport: { width: 375, height: 812 }, locale: 'es-ES' } },
	)
})

test('each screen to copy opens on its own, without errors, out of search engines and without a horizontal scroll on a phone', { timeout: 120_000 }, async () => {
	await using app = await startApp({ root })
	await using browser = await launchBrowser()
	await withPage(
		app,
		browser,
		async ({ goto, page }) => {
			const wide: string[] = []
			assert.ok(screens.length >= 9, 'the screens are found')
			for (const route of screens) {
				const response = await goto(route)
				assert.equal(response?.status(), 200, route)
				assert.equal(response?.headers()['content-security-policy'], "frame-ancestors 'self'", route)
				assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex', route)
				// Without the shell of the documentation: neither its menu nor its search.
				assert.equal(await page.getByRole('navigation', { name: 'Meeko UI', exact: true }).count(), 0, route)
				assert.equal(await page.getByRole('button', { name: /^Buscar en la documentación/ }).count(), 0, route)
				if (await page.evaluate(() => globalThis.document.documentElement.scrollWidth > globalThis.innerWidth)) wide.push(route)
			}
			assert.deepEqual(wide, [])
		},
		{ label: 'ui-screens', timeout: 110_000, context: { viewport: { width: 375, height: 812 }, locale: 'es-ES' } },
	)
	assert.doesNotMatch(await (await fetch(`${app.origin}/sitemap.xml`)).text(), /\/demo\//)
})

test('a product of the point of sale is added by tapping it, also with others sold out', { timeout: 120_000 }, async () => {
	await using app = await startApp({ root })
	await using browser = await launchBrowser()
	await withPage(
		app,
		browser,
		async ({ goto, page }) => {
			await goto('/demo/dashboard/pos')
			await page.getByRole('button', { name: 'Silla de roble', exact: true }).click({ timeout: 10_000 })
			await page.getByRole('button', { name: 'Quitar Silla de roble' }).waitFor()
		},
		{ label: 'ui-screens-pos', timeout: 110_000, context: { viewport: { width: 1440, height: 900 }, locale: 'es-ES' } },
	)
})

test('the documentation is searched, navigated and copied, and a form of its examples is validated', { timeout: 120_000 }, async () => {
	const output = fileURLToPath(new URL('../.meeko/screenshots/', import.meta.url))
	await mkdir(output, { recursive: true })
	await using app = await startApp({ root })
	await using browser = await launchBrowser()
	await withPage(
		app,
		browser,
		async ({ context, goto, page }) => {
			await goto('/installation')
			await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: app.origin })
			await page
				.getByRole('button', { name: /^Copiar (?!el enlace)/ })
				.first()
				.click()
			await page.getByRole('status').filter({ hasText: 'Copiado' }).waitFor()
			assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'bun add @meekojs/ui')

			// The search and the menu navigate in the client.
			await page.evaluate(() => {
				globalThis.uiDocsMarker = 'kept'
			})
			await page.getByRole('button', { name: /^Buscar en la documentación/ }).click()
			await page.getByRole('combobox', { name: 'Buscar en la documentación', exact: true }).fill('badge')
			await page.getByRole('option', { name: /^Badge/ }).click()
			await page.getByRole('heading', { name: 'Badge', exact: true, level: 1 }).waitFor()
			const menu = page.getByRole('navigation', { name: 'Meeko UI', exact: true })
			assert.equal(await menu.getByRole('link', { name: 'Badge', exact: true }).getAttribute('aria-current'), 'page')
			await menu.getByRole('link', { name: 'Accordion', exact: true }).click()
			await page.getByRole('heading', { name: 'Accordion', exact: true, level: 1 }).waitFor()
			assert.equal(await page.evaluate(() => globalThis.uiDocsMarker), 'kept', 'the document stays')

			// The code of an example arrives when it is asked for, and is what the page has.
			const example = page.locator('main section', { has: page.getByRole('button', { name: 'Código', exact: true }) }).nth(1)
			assert.equal(await example.locator('pre').count(), 0)
			await example.getByRole('button', { name: 'Código', exact: true }).click()
			await example.locator('pre').waitFor()
			assert.match(await example.locator('pre').innerText(), /<UIAccordion/)

			await goto('/')
			await page.getByRole('button', { name: 'Reservar', exact: true }).click()
			await page.getByRole('log').filter({ hasText: 'Reserva guardada' }).waitFor()
			await page.screenshot({ path: output + '/documentation-desktop.png', fullPage: true })

			await page.setViewportSize({ width: 390, height: 844 })
			await goto('/installation')
			await page.getByRole('button', { name: 'Abrir el menú', exact: true }).click()
			await page.getByRole('dialog').getByRole('link', { name: 'Form', exact: true }).click()
			await page.getByRole('heading', { name: 'Form', exact: true, level: 1 }).waitFor()
			// Choosing a page closes the menu, with its animation.
			await page.waitForFunction(() => !globalThis.document.querySelector('dialog:modal'))
			await page.locator('main form').first().locator('button[type="submit"]').click()
			await page.locator('main form [aria-invalid="true"]').first().waitFor()
			await page.screenshot({ path: output + '/documentation-mobile.png', fullPage: true })

			assert.equal((await goto('/this-guide-does-not-exist'))?.status(), 404)
			assert.equal(await page.getByRole('heading', { name: 'Esta página no existe', level: 1 }).count(), 1)
			await page.getByRole('main').getByRole('link', { name: 'Ver componentes', exact: true }).click()
			await page.getByRole('heading', { name: 'Componentes', level: 1 }).waitFor()

			// The address of a piece that UI 5 no longer has.
			await goto('/en/components/switch')
			assert.equal(new URL(page.url()).pathname, '/en/components/checkbox')
		},
		{ label: 'ui-documentation', timeout: 110_000, allowErrors: [/status of 404 .*this-guide-does-not-exist\)$/], context: { viewport: { width: 1440, height: 1000 }, locale: 'es-ES' } },
	)
	await withPage(
		app,
		browser,
		async ({ goto, page }) => {
			await goto('/installation')
			await page.getByRole('button', { name: 'Abrir el menú', exact: true }).click()
			await page.getByRole('dialog').getByRole('link', { name: 'Todos los componentes', exact: true }).click()
			await page.waitForURL(/\/components$/)
			assert.equal(await page.getByRole('heading', { name: 'Componentes', level: 1 }).count(), 1)
		},
		{ label: 'ui-documentation-no-js', context: { javaScriptEnabled: false, viewport: { width: 390, height: 844 }, locale: 'es-ES' } },
	)
})
