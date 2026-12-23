import type { Browser, Locator, Page } from 'playwright-core'

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { launchChromium } from './helpers/browser.ts'
import { startDemo } from './helpers/demo.ts'
import { baselineSkipReason } from './helpers/visual-environment.ts'

/*
 * The /colors guide of the site: that its samples hydrate and reach the contrast they show, and a visual regression of
 * its static sections, in light and dark, compared with the baselines of `__screenshots__/colors/`.
 *
 *   node --test apps/ui/tests/colors.e2e.ts                              compares (fails on a visible difference)
 *   MEEKO_UPDATE_SCREENSHOTS=1 node --test apps/ui/tests/colors.e2e.ts   rewrites the baselines
 *
 * A failure writes the received image and a diff (changed pixels in red) to `.meeko/colors/` and prints the paths. The
 * baselines are those of Linux Chromium on a CI host and are not compared elsewhere (helpers/visual-environment.ts):
 * the contrast numbers are the cross-platform guard, and the images catch what the numbers cannot (a changed hue, a
 * lost border, a shifted layout). The color system itself is tested in the repository of UI.
 */

const baselines = fileURLToPath(new URL('./__screenshots__/colors/', import.meta.url))
const received = fileURLToPath(new URL('../.meeko/colors/', import.meta.url))
const update = process.env.MEEKO_UPDATE_SCREENSHOTS === '1'
/** A pixel differs when any channel moves more than this; the test fails above `maxRatio` of differing pixels. */
const channelTolerance = 10
const maxRatio = 0.0005

/** Animations and carets off. */
const motionless = `*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; scroll-behavior: auto !important; }`
/** The live contrast numbers of the guide, swapped for a box that cannot move the layout. */
const still = `${motionless}
.colors-ratio { display: inline-block !important; width: 6ch; height: 1em; background: currentColor; opacity: .15; }
.colors-ratio > * { display: none !important; }`

const classMap = (page: Page, selector = 'main *') => page.evaluate((query) => [...globalThis.document.querySelectorAll(query)].map((element) => `${element.tagName}.${element.getAttribute('class') ?? ''}`), selector)

const settle = (page: Page) => page.evaluate(() => new Promise<number>((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))))

type Comparison = { size: string; diff?: undefined } | { size?: undefined; changed: number; total: number; diff: string }

/** Runs in a blank page: decodes both PNGs on a canvas and counts the pixels that differ, plus a red-on-faded diff image. */
async function compare(helper: Page, expected: Buffer, actual: Buffer): Promise<Comparison> {
	return helper.evaluate(
		async ({ expected, actual, tolerance }) => {
			const decode = async (base64: string) => {
				const bitmap = await globalThis.createImageBitmap(await (await globalThis.fetch(`data:image/png;base64,${base64}`)).blob())
				const canvas = new globalThis.OffscreenCanvas(bitmap.width, bitmap.height)
				const context = canvas.getContext('2d', { willReadFrequently: true })
				if (!context) throw new Error('no 2d context')
				context.drawImage(bitmap, 0, 0)
				return context.getImageData(0, 0, bitmap.width, bitmap.height)
			}
			const [a, b] = [await decode(expected), await decode(actual)]
			if (a.width !== b.width || a.height !== b.height) return { size: `${a.width}x${a.height} -> ${b.width}x${b.height}` }
			const diff = new globalThis.ImageData(a.width, a.height)
			let changed = 0
			for (let index = 0; index < a.data.length; index += 4) {
				const delta = Math.max(...[0, 1, 2, 3].map((channel) => Math.abs((a.data[index + channel] ?? 0) - (b.data[index + channel] ?? 0))))
				if (delta > tolerance) {
					changed++
					diff.data.set([255, 0, 0, 255], index)
				} else diff.data.set([...b.data.subarray(index, index + 3), 70], index)
			}
			const canvas = new globalThis.OffscreenCanvas(a.width, a.height)
			const context = canvas.getContext('2d')
			if (!context) throw new Error('no 2d context')
			context.putImageData(diff, 0, 0)
			const blob = await canvas.convertToBlob({ type: 'image/png' })
			const bytes = new Uint8Array(await blob.arrayBuffer())
			let binary = ''
			for (const byte of bytes) binary += String.fromCharCode(byte)
			return { changed, total: a.width * a.height, diff: globalThis.btoa(binary) }
		},
		{ expected: expected.toString('base64'), actual: actual.toString('base64'), tolerance: channelTolerance },
	)
}

/** Takes a screenshot of the locator and compares it with its baseline (or writes the baseline when updating). */
async function check(helper: Page, locator: Locator, name: string, problems: string[]) {
	await locator.scrollIntoViewIfNeeded()
	const actual = await locator.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' })
	const file = join(baselines, `${name}.png`)
	if (update || !existsSync(file)) {
		if (!update) problems.push(`${name}: no baseline (run with MEEKO_UPDATE_SCREENSHOTS=1)`)
		else {
			mkdirSync(baselines, { recursive: true })
			writeFileSync(file, actual)
		}
		return
	}
	const result = await compare(helper, readFileSync(file), actual)
	if (result.size !== undefined) problems.push(`${name}: size changed ${result.size}`)
	else if (result.changed / result.total > maxRatio) problems.push(`${name}: ${result.changed} of ${result.total} pixels differ (${((100 * result.changed) / result.total).toFixed(3)}%)`)
	else return
	mkdirSync(received, { recursive: true })
	writeFileSync(join(received, `${name}.actual.png`), actual)
	if (result.diff) writeFileSync(join(received, `${name}.diff.png`), Buffer.from(result.diff, 'base64'))
	problems.push(`  baseline ${file}\n  received ${join(received, `${name}.actual.png`)}\n  diff     ${join(received, `${name}.diff.png`)}`)
}

async function open(browser: Browser, url: string, theme: 'light' | 'dark') {
	const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, colorScheme: theme, reducedMotion: 'reduce', locale: 'es-ES', timezoneId: 'UTC' })
	await page.goto(url, { waitUntil: 'networkidle' })
	await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
	await page.addStyleTag({ content: still })
	await page.evaluate((value) => (globalThis.document.documentElement.dataset.theme = value), theme)
	await page.evaluate(() => globalThis.document.fonts.ready)
	await settle(page)
	return page
}

test('the /colors guide renders the same classes on the server and after hydrating, and its samples reach their contrast', { timeout: 240_000 }, async (t) => {
	const { browser, origin } = await startDemo(t, { launch: launchChromium })
	const server = await browser.newPage({ javaScriptEnabled: false })
	await server.goto(`${origin}/colors`)
	// The surfaces and the samples: the rest of the guide enhances itself after hydrating (the ratios, measured in the
	// browser, and the copy buttons of the code are hidden without JavaScript).
	const samples = 'section[class~="group/card"], .colors-island, [data-contrast]'
	const before = await classMap(server, samples)
	await server.close()
	for (const theme of ['light', 'dark'] as const) {
		const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: theme })
		const errors: string[] = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
		})
		await page.goto(`${origin}/colors`, { waitUntil: 'networkidle' })
		await page.waitForFunction(() => performance.getEntriesByName('meeko-hydration').length > 0)
		if (theme === 'light') assert.deepEqual(await classMap(page, samples), before, 'no mismatch after hydrating')
		await page.addStyleTag({ content: motionless })
		await page.evaluate((value) => (globalThis.document.documentElement.dataset.theme = value), theme)
		await settle(page)
		const ratios = await page.evaluate(() =>
			[...globalThis.document.querySelectorAll<HTMLElement>('[data-contrast]')].map((element) => {
				const canvas = globalThis.document.createElement('canvas')
				canvas.width = 1
				canvas.height = 1
				const context = canvas.getContext('2d', { willReadFrequently: true })
				if (!context) throw new Error('no 2d context')
				type Rgb = [red: number, green: number, blue: number]
				const resolve = (color: string, backdrop: Rgb): Rgb => {
					context.fillStyle = `rgb(${backdrop.join(' ')})`
					context.fillRect(0, 0, 1, 1)
					context.fillStyle = color
					context.fillRect(0, 0, 1, 1)
					const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data
					return [red, green, blue]
				}
				const linear = (channel: number) => {
					const value = channel / 255
					return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
				}
				const luminance = ([red, green, blue]: Rgb) => 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
				const chain: Element[] = []
				for (let node: Element | null = element; node; node = node.parentElement) chain.unshift(node)
				let backdrop: Rgb = [255, 255, 255]
				for (const node of chain) backdrop = resolve(globalThis.getComputedStyle(node).backgroundColor, backdrop)
				const [text, behind] = [luminance(resolve(globalThis.getComputedStyle(element).color, backdrop)), luminance(backdrop)]
				return { id: element.dataset.contrast, disabled: element.matches(':disabled'), ratio: (Math.max(text, behind) + 0.05) / (Math.min(text, behind) + 0.05) }
			}),
		)
		assert.ok(ratios.length > 100, 'the guide measures its samples')
		if (theme === 'light') assert.equal(before.length, ratios.length + (await page.locator('section[class~="group/card"], .colors-island').count()))
		const min = (id: string) => (id.endsWith('-subtle') ? 3 : 4.5)
		// The text, `auto`, the row with an explicit color (the context of the surface inside a colored one) and the states.
		assert.deepEqual(
			ratios.filter((entry) => !entry.disabled && entry.ratio < min(entry.id ?? '')).map((entry) => `${entry.id}: ${entry.ratio.toFixed(2)}`),
			[],
			theme,
		)
		assert.deepEqual(errors, [])
		await page.close()
	}
})

test('the static sections of /colors look as their baselines, in light and dark', { skip: baselineSkipReason(), timeout: 300_000 }, async (t) => {
	const { browser, origin } = await startDemo(t)
	const helper = await browser.newPage()
	const problems: string[] = []
	const sections = {
		'solid-matrix': '.colors-matrix >> nth=0',
		'soft-matrix': '.colors-matrix >> nth=1',
		nested: 'h2#nested ~ section >> nth=0',
		islands: '.colors-islands',
		states: 'h2#states ~ section >> nth=0',
		custom: '.colors-matrix >> nth=2',
	}
	for (const theme of ['light', 'dark'] as const) {
		const page = await open(browser, `${origin}/colors`, theme)
		for (const [name, selector] of Object.entries(sections)) await check(helper, page.locator(selector), `colors-${name}-${theme}`, problems)
		await page.close()
	}
	assert.deepEqual(problems, [])
})
