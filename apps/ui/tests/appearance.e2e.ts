import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { startDevServer } from '../../../scripts/test-support/dev-server.ts'
import { launchBrowser } from './helpers/browser.ts'
import { prepareDemo } from './helpers/demo.ts'

test('the appearance playground hydrates, copies its recipe and follows the theme', { timeout: 90_000 }, async (context) => {
	const root = fileURLToPath(new URL('../', import.meta.url))
	const cli = fileURLToPath(new URL('../../../packages/meeko/dist/cli.js', import.meta.url))
	await prepareDemo()
	const { origin, stop } = await startDevServer({ root, cli, path: '/theming', startupTimeout: 45_000 })
	context.after(stop)
	const browser = await launchBrowser()
	context.after(() => browser.close())

	const ssr = await browser.newPage({ javaScriptEnabled: false, colorScheme: 'light' })
	await ssr.goto(`${origin}/theming`)
	const ssrClass = await ssr.getByRole('button', { name: 'Botón de ejemplo' }).getAttribute('class')
	assert.match(ssrClass ?? '', /(?:^|\s)tone-neutral(?:\s|$)/)
	assert.match(ssrClass ?? '', /(?:^|\s)bg-tone-9(?:\s|$)/)
	await ssr.close()

	const page = await browser.newPage({ colorScheme: 'light', reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 390, height: 844 } })
	const errors: string[] = []
	page.on('pageerror', (error) => errors.push(error.message))
	const samples = [
		['components/button', '[class~="tone-primary"][class~="bg-tone-9"]'],
		['components/badge', '[class~="tone-info"][class~="bg-tone-9"]'],
		['components/input', '[class~="bg-tone-2"]'],
		['components/card', '[class~="tone-primary"][class~="bg-tone-2"]'],
	]
	for (const [route, selector] of samples) {
		await page.goto(`${origin}/${route}`)
		const sample = page.locator(`#appearance ~ * ${selector}`).first()
		const background = await sample.evaluate((element) => globalThis.getComputedStyle(element).backgroundColor)
		assert.notEqual(background, 'rgba(0, 0, 0, 0)', `${route} paints the preview`)
	}
	await page.goto(`${origin}/components/input`)
	const fields = page.locator('#appearance ~ * input[class~="tone-primary"][class~="text-tone-11"]')
	assert.equal(await fields.count(), 4)
	for (const field of await fields.all()) {
		const styles = await field.evaluate((element) => {
			const css = globalThis.getComputedStyle(element)
			const placeholder = globalThis.getComputedStyle(element, '::placeholder')
			return { id: element.id, width: css.borderBottomWidth, border: css.borderBottomColor, placeholder: placeholder.opacity }
		})
		assert.notEqual(styles.width, '0px', `${styles.id} keeps the width of its border`)
		// A ghost field has no box at rest: its border is there, but transparent until the focus or an invalid value.
		if (styles.id === 'appearance-input-ghost') assert.equal(styles.border, 'rgba(0, 0, 0, 0)', 'a ghost field shows no border at rest')
		else assert.notEqual(styles.border, 'rgba(0, 0, 0, 0)', `${styles.id} shows its border`)
		assert.equal(styles.placeholder, '1')
	}

	await page.goto(`${origin}/theming`, { waitUntil: 'networkidle' })

	assert.deepEqual(
		await page
			.locator('.appearance-variants li')
			.allTextContents()
			.then((items) => items.map((item) => item.trim())),
		[
			'solid',
			'soft',
			'outline',
			'ghost',
			'surface',
			'subtle',
			'link',
			'plain',
			'glass',
		],
	)
	const playground = page.locator('.appearance-playground')
	const preview = playground.getByRole('button', { name: 'Botón de ejemplo' })
	const background = () => preview.evaluate((element) => globalThis.getComputedStyle(element).backgroundColor)

	await playground.getByRole('radio', { name: 'Claro' }).click()
	await page.waitForFunction(() => globalThis.document.documentElement.dataset.theme === 'light')
	const neutral = await background()
	const color = playground.getByLabel('Color', { exact: true })
	assert.deepEqual(
		await color
			.locator('option')
			.allTextContents()
			.then((items) => items.map((item) => item.trim())),
		[
			'primary',
			'secondary',
			'neutral',
			'success',
			'info',
			'warning',
			'danger',
			'auto',
		],
	)
	await color.selectOption('danger')
	const danger = await background()
	assert.notEqual(danger, neutral)
	await playground.getByLabel('Variante').selectOption('soft')
	const soft = await background()
	assert.notEqual(soft, danger)
	await playground.getByLabel('Radio').selectOption('full')
	assert.match((await preview.getAttribute('class')) ?? '', /rounded-full/)
	await playground.getByRole('radio', { name: 'Oscuro' }).click()
	await page.waitForFunction(() => globalThis.document.documentElement.dataset.theme === 'dark')
	assert.notEqual(await background(), soft)

	const code = await playground.locator('pre code').textContent()
	assert.match(code ?? '', /"color": "danger"/)
	assert.match(code ?? '', /"variant": "soft"/)
	await playground.getByRole('button', { name: 'Copiar', exact: true }).click()
	await page.waitForFunction(async (expected) => (await globalThis.navigator.clipboard.readText()) === expected, code)

	// glass paints with the alpha gray of the main entry, which the site has without @meekojs/ui/hues.
	const glass = page.locator('.appearance-variants .appearance-sample', { hasText: 'glass' })
	assert.match(await glass.evaluate((element) => globalThis.getComputedStyle(element).backgroundColor), /^rgba\(255, 255, 255, 0\.0\d+\)$/, 'the dark alpha gray')
	assert.deepEqual(errors, [])
})
