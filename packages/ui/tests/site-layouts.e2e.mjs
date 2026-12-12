import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser } from './helpers/browser.mjs'
import { createNavigationApp, serveNavigationApp } from './helpers/navigation-app.mjs'

test('the layouts of a site: header over the hero, action of a sales page and entries of a blog', { timeout: 120_000 }, async (t) => {
	const { origin } = await serveNavigationApp(await createNavigationApp(t))
	const browser = await launchBrowser()
	t.after(() => browser.close())
	const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })

	await t.test('UILayoutDefault overlay: the header is transparent at the top and fills in on scroll, always at hand', async () => {
		await page.goto(origin + '/overlay', { waitUntil: 'networkidle' })
		const bar = page.getByRole('banner')
		const background = () => bar.evaluate((element) => globalThis.getComputedStyle(element).backgroundColor)
		assert.equal((await page.locator('#hero').boundingBox()).y, 0, 'the hero starts under the header')
		assert.equal(await background(), 'rgba(0, 0, 0, 0)')
		await page.evaluate(() => globalThis.scrollTo(0, 600))
		await page.locator('[data-scrolled]').waitFor()
		await page.waitForFunction(() => globalThis.getComputedStyle(globalThis.document.querySelector('header')).backgroundColor !== 'rgba(0, 0, 0, 0)')
		assert.equal((await bar.boundingBox()).y, 0)
	})

	await t.test('UILayoutLanding: the action stays at the bottom of the window, over nothing that takes the focus, and rests on the footer', async () => {
		await page.goto(origin + '/sales', { waitUntil: 'networkidle' })
		const bottom = async (locator) => {
			const box = await locator.boundingBox()
			return box.y + box.height
		}
		const bar = page.locator('#buy').locator('..')
		assert.equal(Math.round(await bottom(bar)), 800)
		await page.locator('#last').focus()
		assert.ok((await bottom(page.locator('#last'))) <= (await bar.boundingBox()).y, 'the focused link is clear of the bar')
		await page.evaluate(() => globalThis.scrollTo(0, globalThis.document.body.scrollHeight))
		const footer = await page.getByRole('contentinfo').boundingBox()
		assert.ok((await bottom(bar)) <= footer.y + 1, 'the bar does not cover the footer')
	})

	await t.test('UIBlogPosts: the image of a row goes beside its text, and above it in a narrow list', async () => {
		for (const [width, beside] of [
			[1280, true],
			[390, false],
		]) {
			await page.setViewportSize({ width, height: 800 })
			await page.goto(origin + '/blog', { waitUntil: 'networkidle' })
			const [image, title] = await Promise.all([page.locator('article img').boundingBox(), page.getByRole('heading', { name: 'Uno' }).boundingBox()])
			assert.equal(image.x >= title.x + title.width, beside, `${width}px`)
		}
		await page.setViewportSize({ width: 1280, height: 800 })
	})

	await t.test('UIBlogPosts: the whole entry leads to its page, and its tag and author to theirs', async () => {
		for (const [target, query] of [
			['article:first-of-type img', '?post=uno'],
			['text=Sin nada más.', '?post=dos'],
			['role=link[name="IA"]', '?tag=ia'],
			['role=link[name="Ana"]', '?author=ana'],
		]) {
			await page.goto(origin + '/blog', { waitUntil: 'networkidle' })
			const box = await page.locator(target).first().boundingBox()
			await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
			await page.waitForURL((url) => url.search !== '')
			assert.equal(new URL(page.url()).search, query, target)
		}
	})
})
