import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser, skipUnlessChromium } from './helpers/browser.mjs'
import { createNavigationApp, serveNavigationApp } from './helpers/navigation-app.mjs'

/** What scrolls in the page, and how much of the window the document leaves free for a scrollbar of its own. */
const scrollState = () => {
	const root = globalThis.document.documentElement
	const vertical = [...globalThis.document.querySelectorAll('body *')].filter((element) => {
		const { overflowY } = globalThis.getComputedStyle(element)
		return (overflowY === 'auto' || overflowY === 'scroll') && element.scrollHeight > element.clientHeight + 1
	})
	return {
		documentScrolls: root.scrollHeight > root.clientHeight,
		inner: vertical.length,
		innerEnd: vertical[0]?.getBoundingClientRect().right,
		width: globalThis.document.body.getBoundingClientRect().width,
		window: globalThis.innerWidth,
	}
}

// The headless default hides the classic scrollbars, and without them there is no gutter to see.
test('each layout has a single scrollbar, and the strip of the other one is not kept', { timeout: 120_000, skip: skipUnlessChromium('classic scrollbars') }, async (t) => {
	const { origin } = await serveNavigationApp(await createNavigationApp(t))
	const browser = await launchBrowser({ ignoreDefaultArgs: ['--hide-scrollbars'] })
	t.after(() => browser.close())
	const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })

	await t.test('UILayoutDashboard: the document scrolls, and an anchor stops below the bar', async () => {
		await page.goto(origin + '/scroll-page', { waitUntil: 'networkidle' })
		const state = await page.evaluate(scrollState)
		assert.deepEqual([state.documentScrolls, state.inner], [true, 0])
		assert.ok(state.width < state.window, 'the document keeps the strip of its scrollbar')
		await page.locator('#to-target').click()
		await page.waitForFunction(() => globalThis.scrollY > 0)
		const [target, bar] = await Promise.all([page.locator('#destino').boundingBox(), page.getByRole('banner').boundingBox()])
		assert.ok(target.y >= bar.y + bar.height, `the target (${target.y}) is under the bar (${bar.y + bar.height})`)
	})

	for (const [route, name] of [
		['/scroll-main', 'UILayoutDashboard scroll="main"'],
		['/scroll-chat', 'UILayoutChat'],
	]) {
		await t.test(`${name}: only its zone scrolls, with the scrollbar at the edge of the window`, async () => {
			await page.goto(origin + route, { waitUntil: 'networkidle' })
			const state = await page.evaluate(scrollState)
			assert.deepEqual([state.documentScrolls, state.inner], [false, 1])
			assert.equal(state.width, state.window, 'no empty strip beside the scrollbar')
			assert.equal(state.innerEnd, state.window)
		})
	}

	await t.test('UILayoutDashboard scroll="main" flush: a screen that fills the height does not outgrow the zone of the page', async () => {
		await page.goto(origin + '/scroll-flush', { waitUntil: 'networkidle' })
		const heights = await page.evaluate(() => {
			const zone = globalThis.document.querySelector('[data-meeko-scroll]')
			return { zone: zone.clientHeight, content: zone.firstElementChild.getBoundingClientRect().height }
		})
		assert.equal(heights.content, heights.zone, 'the content fits the zone, and the panels scroll inside')
		assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollHeight <= globalThis.innerHeight), true)
	})

	await t.test('UILayoutDefault overlay: only the band that opens the page makes room for the header', async () => {
		const top = async (route) => {
			await page.goto(origin + route, { waitUntil: 'networkidle' })
			const padding = await page.locator('#band').evaluate((band) => Number.parseFloat(globalThis.getComputedStyle(band).paddingTop))
			const header = await page
				.locator('header')
				.first()
				.evaluate((bar) => bar.getBoundingClientRect().height)
			return { padding, header }
		}
		const direct = await top('/overlay-direct')
		const nested = await top('/overlay-nested')
		assert.ok(direct.padding >= nested.padding + direct.header - 1, `direct ${direct.padding}, nested ${nested.padding}, header ${direct.header}`)
	})

	await t.test('UILayoutBlog asideLabel: at 390 px the aside is a fold the keyboard opens, and on desktop only the column shows', async () => {
		await page.setViewportSize({ width: 390, height: 800 })
		await page.goto(origin + '/blog-fold', { waitUntil: 'networkidle' })
		const summary = page.locator('details > summary')
		const links = page.locator('details nav a').first()
		assert.equal(await summary.isVisible(), true)
		assert.equal(await links.isVisible(), false, 'folded')
		assert.equal(await page.locator('aside').isVisible(), false, 'the column is gone')
		await summary.focus()
		await page.keyboard.press('Enter')
		assert.equal(await links.isVisible(), true, 'Enter opens it')
		await page.keyboard.press('Tab')
		assert.equal(await links.evaluate((link) => link === globalThis.document.activeElement), true, 'Tab goes into the opened fold')
		await summary.focus()
		await page.keyboard.press('Space')
		// The fold closes with a transition: its content is there until it ends.
		await links.waitFor({ state: 'hidden', timeout: 3000 })
		assert.equal(
			await page
				.locator('details')
				.first()
				.evaluate((details) => details.open),
			false,
			'Space closes it',
		)
		assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, 'no sideways scroll')
		await page.setViewportSize({ width: 1440, height: 900 })
		assert.equal(await summary.isVisible(), false)
		assert.equal(await page.locator('aside').isVisible(), true)
	})

	await t.test('UISidebar: the footer draws the line over it and the first thing in it does not add another', async () => {
		await page.goto(origin + '/sidebar-footer', { waitUntil: 'networkidle' })
		const widths = await page
			.locator('#own')
			.first()
			.evaluate((own) => [globalThis.getComputedStyle(own).borderTopWidth, globalThis.getComputedStyle(own.parentElement).borderTopWidth])
		assert.deepEqual(widths, ['0px', '1px'])
	})

	await t.test('UILayoutDashboard scroll="main": an anchor moves the zone and not the document', async () => {
		await page.goto(origin + '/scroll-main', { waitUntil: 'networkidle' })
		await page.locator('#to-target').click()
		await page.waitForFunction(() => globalThis.document.querySelector('#destino').getBoundingClientRect().top < globalThis.innerHeight)
		assert.equal(await page.evaluate(() => globalThis.scrollY), 0)
	})
})
