import type { Page } from 'playwright-core'

import { launchBrowser, startApp, withPage } from '@meekojs/meeko/testing'
import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

/** What the browser paints for each icon of the page. */
function icons(page: Page) {
	return page.evaluate(() =>
		[...globalThis.document.querySelectorAll<SVGSVGElement>('main svg.meeko-icon')].map((svg) => {
			const box = svg.getBoundingClientRect()
			const shape = svg.querySelector('path, circle, ellipse, rect, line, polyline, polygon')
			const paint = shape ? globalThis.getComputedStyle(shape) : undefined
			return {
				name: svg.dataset.icon,
				isVisible: box.width > 0 && box.height > 0,
				color: globalThis.getComputedStyle(svg).color,
				paint: paint && (paint.stroke !== 'none' ? paint.stroke : paint.fill),
				hidden: svg.getAttribute('aria-hidden'),
				role: svg.getAttribute('role'),
				style: svg.hasAttribute('style'),
			}
		}),
	)
}

test('UIIcon on the UI site: in the HTML of the server, with the color of its text in both themes, named only with a label', { timeout: 90_000 }, async () => {
	await using app = await startApp({ root })
	await using browser = await launchBrowser()
	const main = /<main[\s\S]*<\/main>/.exec(await (await fetch(`${app.origin}/components/icon`)).text())?.[0]
	assert.ok(main, 'the page has a <main>')
	assert.match(main, /<svg[^>]*data-icon="lucide:search"[^>]*>/)
	await withPage(
		app,
		browser,
		async ({ goto, page }) => {
			await goto('/components/badge')
			await page.getByRole('navigation', { name: 'Meeko UI', exact: true }).getByRole('link', { name: 'Icon', exact: true }).click()
			await page.getByRole('heading', { name: 'Icon', exact: true, level: 1 }).waitFor()

			const colors: Record<string, string | undefined> = {}
			await page.emulateMedia({ reducedMotion: 'reduce' })
			for (const theme of ['dark', 'light'] as const) {
				if (theme === 'light') await page.getByRole('button', { name: 'Cambiar entre tema claro y oscuro', exact: true }).click()
				await page.locator(`html[data-theme="${theme}"]`).waitFor()
				const painted = await icons(page)
				assert.ok(painted.length >= 8, JSON.stringify(painted))
				for (const icon of painted) {
					assert.ok(icon.isVisible, `${icon.name} is visible in ${theme}`)
					assert.equal(icon.paint, icon.color, `${icon.name} paints with currentColor in ${theme}`)
					assert.equal(icon.style, false)
				}
				colors[theme] = painted.find((icon) => icon.name === 'lucide:search')?.color
			}
			assert.notEqual(colors.light, colors.dark, 'the icon follows the text color of each theme')

			const search = (await icons(page)).find((icon) => icon.name === 'lucide:search')
			assert.deepEqual([search?.hidden, search?.role], ['true', null], 'without a label it is decorative')
			assert.equal(await page.getByRole('img', { name: 'Meeko', exact: true }).count(), 1)

			// Dynamic names: the literals of an expression, and an icon of `icon.include`.
			for (const [before, after, icon] of [
				['Abrir menú', 'Cerrar menú', 'lucide:x'],
				['Modo claro', 'Modo oscuro', 'lucide:moon'],
			] as const) {
				await page.getByRole('button', { name: before, exact: true }).click()
				const svg = page.getByRole('button', { name: after, exact: true }).locator('svg')
				assert.equal(await svg.getAttribute('data-icon'), icon)
				assert.ok((await svg.locator('path').count()) > 0, `${icon} has its drawing`)
			}
		},
		{ label: 'ui-icon', timeout: 80_000, context: { viewport: { width: 1280, height: 900 }, locale: 'es-ES' } },
	)
})
