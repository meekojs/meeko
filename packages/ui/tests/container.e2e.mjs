import assert from 'node:assert/strict'
import test from 'node:test'

import { containerTheme as container } from '../dist/app/components/Container/theme.js'
import { chooseOption, startDemo } from './helpers/demo.mjs'

test('Container preserves semantics and fits mobile, 4K, wider and nested layouts with logical gutters', { timeout: 150_000 }, async (context) => {
	const { browser, origin, output } = await startDemo(context)
	const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
	const errors = []
	page.on('pageerror', (error) => errors.push(error.message))
	await page.goto(origin + '/components/container', { waitUntil: 'networkidle' })
	const preview = page.getByRole('region', { name: 'Vista previa del contenedor', exact: true })
	assert.equal(await preview.evaluate((element) => element.tagName), 'SECTION')
	await chooseOption(page, page.getByLabel('Ancho máximo', { exact: true }), '4k')
	await page.waitForFunction(() => globalThis.document.querySelector('.container-example')?.className.includes('--ui-container-4k'))
	assert.match(await preview.innerText(), /width=4k/)
	const ssr = await browser.newPage({ javaScriptEnabled: false })
	await ssr.goto(origin + '/components/container')
	const html = await ssr.locator('.container-example').evaluate((element) => element.outerHTML)
	assert.match(html, /--ui-container-xl\)/)
	// The sheet of the demo, which compiles the entry of UI with Tailwind: its tokens and the * classes of the variants.
	const stylesheet = await page.evaluate(() =>
		[...globalThis.document.styleSheets]
			.filter((sheet) => sheet.href && new URL(sheet.href).pathname.endsWith('/apps/ui/app/styles/main.css'))
			.flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))
			.join('\n'),
	)
	assert.match(stylesheet, /--ui-container-4k:/)
	// Exercise the shipped SSR markup and stylesheet outside the documentation's constrained column.
	const isolated = await browser.newPage()
	await isolated.setContent('<!doctype html><html><head><style>html{font-size:16px}body{margin:0}' + stylesheet + '</style></head><body>' + html + '</body></html>')
	const element = isolated.locator('.container-example')
	/** Gives the container the classes of a size and a gutter, as the component does. */
	const variant = (size, gutter = 'md') => element.evaluate((node, value) => (node.className = value), container({ size, gutter, class: 'container-example' }))
	const measure = () =>
		element.evaluate((node) => {
			const bounds = node.getBoundingClientRect()
			const css = globalThis.getComputedStyle(node)
			return { x: bounds.x, width: bounds.width, start: parseFloat(css.paddingInlineStart), end: parseFloat(css.paddingInlineEnd), viewport: globalThis.innerWidth, scroll: globalThis.document.documentElement.scrollWidth }
		})
	for (const width of [320, 390, 768, 1280, 1920, 2560, 3840, 5120]) {
		await isolated.setViewportSize({ width, height: 900 })
		await variant('4k')
		const actual = await measure()
		assert.equal(actual.width, Math.min(width, 3840), `4k width at ${width}`)
		assert.equal(actual.x, Math.max(0, (width - 3840) / 2), `centering at ${width}`)
		assert.ok(Math.abs(actual.start - Math.min(64, Math.max(16, width * 0.02))) < 0.1)
		assert.equal(actual.start, actual.end)
		assert.ok(actual.scroll <= actual.viewport, `no overflow at ${width}`)
	}
	await isolated.setViewportSize({ width: 3840, height: 2160 })
	for (const [size, expected] of Object.entries({ sm: 640, md: 768, lg: 1024, xl: 1280, '2xl': 1536, '3xl': 1920, '4k': 3840, full: 3840 })) {
		await variant(size)
		assert.equal((await measure()).width, expected, size)
	}
	for (const [gutter, expected] of Object.entries({ none: 0, sm: 24, md: 64, lg: 96 })) {
		await variant('full', gutter)
		assert.equal((await measure()).start, expected, gutter)
	}
	await isolated.setViewportSize({ width: 5120, height: 2160 })
	assert.equal((await measure()).width, 5120, 'full does not inherit the 4k cap')
	await variant('4k')
	await isolated.evaluate(() => {
		globalThis.document.documentElement.dir = 'rtl'
		const parent = globalThis.document.createElement('div')
		parent.style.width = '900px'
		globalThis.document.body.append(parent)
		parent.append(globalThis.document.querySelector('.container-example'))
	})
	assert.equal((await measure()).width, 900, 'the parent constrains even a 4k container')
	assert.equal((await measure()).start, (await measure()).end, 'RTL uses logical symmetric padding')
	await element.evaluate((node) => {
		node.style.setProperty('--ui-container-max-width', '600px')
		node.style.setProperty('--ui-container-gutter', '24px')
	})
	assert.equal((await measure()).width, 600, 'custom maximum overrides the selected preset')
	assert.equal((await measure()).start, 24, 'custom gutters override the selected preset')
	await element.evaluate((node) => {
		node.style.removeProperty('--ui-container-max-width')
		node.style.removeProperty('--ui-container-gutter')
	})
	await page.setViewportSize({ width: 3840, height: 2160 })
	// 96rem, the width of UILayoutDocs, on the fluid root of 20.8px at this size: its body holds the column of <main>.
	assert.ok(
		Math.abs(
			(await page
				.locator('main')
				.locator('xpath=../..')
				.evaluate((node) => node.getBoundingClientRect().width)) -
				96 * 20.8,
		) < 1,
		'the public site uses the width of UILayoutDocs, centered',
	)
	await page.screenshot({ path: output + '/container-4k.png' })
	await page.setViewportSize({ width: 390, height: 844 })
	assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true)
	await page.screenshot({ path: output + '/container-mobile.png', fullPage: true })
	assert.deepEqual(errors, [])
})
