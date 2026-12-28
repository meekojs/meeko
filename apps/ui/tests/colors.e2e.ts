import { launchBrowser, startApp, withPage } from '@meekojs/meeko/testing'
import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

test('what wears each brand of /colors is read, in light and in dark, and a brand stays while the site is visited', { timeout: 90_000 }, async () => {
	await using app = await startApp({ root })
	await using browser = await launchBrowser()
	await withPage(
		app,
		browser,
		async ({ goto, page }) => {
			await goto('/colors')
			// The text of what is painted with the brand, and its links, on what is behind them.
			const ratios = await page.evaluate(() => {
				const canvas = globalThis.document.createElement('canvas')
				canvas.width = 1
				canvas.height = 1
				const context = canvas.getContext('2d', { willReadFrequently: true })
				if (!context) throw new Error('no 2d context')
				const luminance = (colors: readonly string[]) => {
					context.clearRect(0, 0, 1, 1)
					for (const color of colors) {
						context.fillStyle = color
						context.fillRect(0, 0, 1, 1)
					}
					const [red = 0, green = 0, blue = 0] = [...context.getImageData(0, 0, 1, 1).data].map((channel) => {
						const value = channel / 255
						return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
					})
					return 0.2126 * red + 0.7152 * green + 0.0722 * blue
				}
				return [...globalThis.document.querySelectorAll('[data-brand] :is(.ui-button, .ui-badge, a)')].map((element) => {
					const behind: string[] = []
					for (let node: Element | null = element; node; node = node.parentElement) behind.unshift(globalThis.getComputedStyle(node).backgroundColor)
					const [text, backdrop] = [luminance([...behind, globalThis.getComputedStyle(element).color]), luminance(behind)]
					return { name: `${element.closest('[data-brand]')?.querySelector('h4')?.textContent}: ${element.textContent?.trim()}`, ratio: (Math.max(text, backdrop) + 0.05) / (Math.min(text, backdrop) + 0.05) }
				})
			})
			assert.ok(ratios.length >= 64, `${ratios.length} samples`)
			assert.deepEqual(
				ratios.filter(({ ratio }) => ratio < 4.5).map(({ name, ratio }) => `${name} ${ratio.toFixed(2)}`),
				[],
			)

			const primary = () => page.evaluate(() => globalThis.document.documentElement.style.getPropertyValue('--color-primary'))
			const indigo = page.getByRole('button', { name: 'Índigo', exact: true })
			await indigo.click()
			assert.equal(await indigo.getAttribute('aria-pressed'), 'true')
			await page.getByRole('navigation', { name: 'Meeko UI', exact: true }).getByRole('link', { name: 'Button', exact: true }).click()
			await page.getByRole('heading', { name: 'Button', exact: true, level: 1 }).waitFor()
			assert.equal(await primary(), '#4f46e5')
			await page.goBack()
			await page.getByRole('button', { name: 'Sin marca', exact: true }).click()
			assert.equal(await primary(), '')
		},
		{ label: 'ui-colors', timeout: 80_000, context: { viewport: { width: 1440, height: 900 }, locale: 'es-ES' } },
	)
})
