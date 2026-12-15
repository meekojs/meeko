import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'

import { isChromium, launchBrowser, skipUnlessChromium } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'
import { createNavigationApp, serveNavigationApp } from './helpers/navigation-app.mjs'

const launch = () => launchBrowser()

async function until(check, message) {
	const started = Date.now()
	while (!(await check())) {
		if (Date.now() - started > 10_000) throw new Error(message)
		await new Promise((done) => setTimeout(done, 25))
	}
}

test('the navigation components work in a browser, with and without JavaScript', { timeout: 240_000 }, async (t) => {
	const root = await createNavigationApp(t)
	const { origin } = await serveNavigationApp(root)
	const browser = await launch()
	t.after(() => browser.close())
	const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] })
	const open = async (viewport) => {
		const page = await context.newPage()
		if (viewport) await page.setViewportSize(viewport)
		const errors = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			// The browser reports the fixture's missing favicon; a hydration mismatch is an error or a warning.
			if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
		})
		await page.goto(origin, { waitUntil: 'networkidle' })
		// Hydrated: the copy button of a code block only shows then.
		await page.locator('figure > figcaption > button').first().waitFor()
		return { page, errors }
	}

	await t.test('without JavaScript: the drawer and the menu open, and nothing depends on a script', async () => {
		const noScript = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } })
		t.after(() => noScript.close())
		const page = await noScript.newPage()
		await page.goto(origin)
		assert.equal(await page.locator('main').count(), 1)
		// Invoker commands and popover are native: no hydration here.
		await page.locator('button[aria-haspopup="dialog"]').click()
		await page.locator('dialog#menu[open]').waitFor()
		await page.keyboard.press('Escape')
		await page.locator('dialog#menu:not([open])').waitFor({ state: 'attached' })
		await page.locator('header button[popovertarget]').click()
		await page.locator('header [popover] a', { hasText: 'Acerca de' }).waitFor()
		await page.keyboard.press('Escape')
		// The copy button needs the script, so it does not show.
		assert.equal(await page.locator('figure > figcaption > button').first().isVisible(), false)
		// The collapsible table of contents is a native details.
		await page.locator('summary', { hasText: 'En esta página' }).click()
		await page.locator('details:has(> summary) a', { hasText: 'Tercera sección' }).click()
		assert.match(page.url(), /#tres$/)
		await page.close()
	})

	await t.test('hydration keeps the layout: the header and the page height do not move', async () => {
		const noScript = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } })
		t.after(() => noScript.close())
		const ssr = await noScript.newPage()
		await ssr.goto(origin)
		const measure = (target) => target.getByRole('banner').boundingBox()
		const before = await measure(ssr)
		const beforeMain = await ssr.locator('main').boundingBox()
		const { page, errors } = await open()
		assert.deepEqual(await measure(page), before)
		const afterMain = await page.locator('main').boundingBox()
		assert.equal(afterMain.x, beforeMain.x)
		assert.equal(afterMain.width, beforeMain.width)
		assert.equal(before.height, 57, 'the bar and its border')
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('the skip link appears with the keyboard and moves the focus to main', async () => {
		const { page, errors } = await open()
		const link = page.getByRole('link', { name: 'Saltar al contenido', exact: true })
		assert.ok((await link.boundingBox()).y < 0, 'off the screen')
		await page.keyboard.press('Tab')
		assert.equal(await link.evaluate((element) => element === element.ownerDocument.activeElement), true)
		await until(async () => (await link.boundingBox()).y >= 0, 'the skip link did not appear')
		await page.keyboard.press('Enter')
		await until(() => page.evaluate(() => globalThis.document.activeElement?.id === 'contenido'), 'main did not take the focus')
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('UIDrawer: model, focus, Escape, backdrop, links and animation', async () => {
		const { page, errors } = await open({ width: 390, height: 844 })
		const dialog = page.locator('dialog#menu')
		const state = page.locator('#drawer-state')
		const trigger = page.locator('button[aria-haspopup="dialog"]')
		// The trigger: native command, and the model follows.
		await trigger.click()
		await dialog.and(page.locator('[open]')).waitFor()
		await until(async () => (await state.innerText()) === 'abierto:0', 'the model did not follow the command')
		assert.equal(await dialog.evaluate((element) => element.contains(element.ownerDocument.activeElement)), true, 'the focus goes inside')
		assert.equal(await page.evaluate(() => globalThis.getComputedStyle(globalThis.document.documentElement).overflowY), 'hidden', 'the page does not scroll behind it')
		await until(async () => (await dialog.boundingBox()).x === 0, 'the panel did not arrive')
		// Escape closes and gives the focus back.
		await page.keyboard.press('Escape')
		await until(async () => (await state.innerText()) === 'cerrado:1', 'Escape did not reach the model')
		assert.equal(await trigger.evaluate((element) => element === element.ownerDocument.activeElement), true, 'the focus comes back')
		// A click outside, with `closedby="any"`.
		await trigger.click()
		await until(async () => (await state.innerText()) === 'abierto:1', 'it did not open again')
		await until(async () => (await dialog.boundingBox()).x === 0, 'the panel did not arrive')
		await page.mouse.click(380, 400)
		await until(async () => (await state.innerText()) === 'cerrado:2', 'the backdrop did not close it')
		// The model opens it; the button of the panel closes it.
		await page.locator('#open-drawer').evaluate((element) => element.click())
		await dialog.and(page.locator('[open]')).waitFor()
		await dialog.getByRole('button', { name: 'Cerrar panel' }).click()
		await until(async () => (await state.innerText()) === 'cerrado:3', 'the close button did not close it')
		// A link closes it, without leaving the page if it goes to a fragment.
		await trigger.click()
		await dialog.and(page.locator('[open]')).waitFor()
		await dialog.locator('summary', { hasText: 'Referencia' }).click()
		await dialog.locator('a', { hasText: 'useSignal' }).evaluate((element) => element.addEventListener('click', (event) => event.preventDefault()))
		await dialog.locator('a', { hasText: 'useSignal' }).click()
		await until(async () => (await state.innerText()) === 'cerrado:4', 'the link did not close it')
		await until(async () => !(await dialog.isVisible()), 'the panel did not leave')
		// It enters with @starting-style: a transition of `translate` runs right after opening.
		const entering = await dialog.evaluate((element) => {
			element.showModal()
			return element.getAnimations().map((animation) => animation.transitionProperty)
		})
		assert.ok(entering.includes('translate'), JSON.stringify(entering))
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('UINavigationTabs: select can filter without navigating', async () => {
		const { page, errors } = await open()
		const nav = page.getByRole('navigation', { name: 'Filtro' })
		const url = page.url()
		await nav.getByRole('link', { name: /^Activas/ }).click()
		assert.equal(await nav.getByRole('link', { name: /^Activas/ }).getAttribute('aria-current'), 'page')
		assert.equal(await nav.getByRole('link', { name: /^Todas/ }).getAttribute('aria-current'), null)
		assert.equal(page.url(), url, 'event.preventDefault() cancels the link')
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('UINavigationTabs: the indicator follows the current link, and a narrow row scrolls to it', async () => {
		const { page, errors } = await open()
		const nav = page.getByRole('navigation', { name: 'Vistas', exact: true })
		assert.equal(await nav.getByRole('tab').count(), 0)
		const indicator = nav.locator(':scope > span[aria-hidden="true"]')
		const aligned = async (name) => {
			const [bar, link] = await Promise.all([indicator.boundingBox(), nav.getByRole('link', { name, exact: true }).boundingBox()])
			return Math.abs(bar.x - link.x) < 1 && Math.abs(bar.width - link.width) < 1 && Math.abs(bar.y + bar.height - (link.y + link.height)) < 1
		}
		await until(() => aligned('Uno'), 'the indicator is not under the current link')
		await page.locator('#tab-two').click()
		assert.equal(await nav.getByRole('link', { name: 'Dos más largo' }).getAttribute('aria-current'), 'page')
		await until(() => aligned('Dos más largo'), 'the indicator did not follow')
		// In a row too narrow for its links, the current one is brought into view, and the page stays put.
		// 15px of this width are the gutter that the base keeps for the scrollbar.
		await page.setViewportSize({ width: 215, height: 900 })
		await nav.evaluate((element) => (element.scrollLeft = 0))
		await page.evaluate(() => globalThis.scrollTo(0, 0))
		await page.locator('#tab-four').evaluate((element) => element.click())
		await until(async () => (await nav.evaluate((element) => element.scrollLeft)) > 0, 'the row did not scroll to the current link')
		const box = await nav.boundingBox()
		const shown = await nav.locator('a[aria-current]').first().boundingBox()
		assert.ok(shown.x >= box.x - 1 && shown.x + shown.width <= box.x + box.width + 1, 'the current link is inside the row')
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('a row that scrolls sideways fades only the edge where content is hidden, and keeps the focus ring inside', { skip: skipUnlessChromium('scroll-driven animations') }, async () => {
		const { page, errors } = await open()
		const nav = page.getByRole('navigation', { name: 'Vistas', exact: true })
		// The two sizes of the fade of the mask, as the scroll-driven animation leaves them (1.5rem when fully on).
		const fade = () => nav.evaluate((element) => [globalThis.getComputedStyle(element).getPropertyValue('--ui-scroll-fade-start'), globalThis.getComputedStyle(element).getPropertyValue('--ui-scroll-fade-end')])
		const reach = (position) => nav.evaluate((element, at) => (element.scrollLeft = at === 'end' ? element.scrollWidth : at === 'middle' ? (element.scrollWidth - element.clientWidth) / 2 : 0), position)
		assert.deepEqual(await fade(), ['0px', '0px'], 'everything fits: no fade')
		// 15px of this width are the gutter that the base keeps for the scrollbar.
		await page.setViewportSize({ width: 215, height: 900 })
		await reach('start')
		await until(async () => (await fade())[1] === '24px', 'the end edge does not fade')
		assert.deepEqual(await fade(), ['0px', '24px'], 'at the start only the end fades')
		await reach('middle')
		await until(async () => (await fade()).join() === '24px,24px', 'both edges fade in the middle')
		await reach('end')
		await until(async () => (await fade())[1] === '0px', 'the end edge keeps fading at the end')
		assert.deepEqual(await fade(), ['24px', '0px'], 'at the end only the start fades')
		assert.match(await nav.evaluate((element) => globalThis.getComputedStyle(element).maskImage), /^linear-gradient\(to right,/)
		// The focused first tab draws its ring inside the row, where the scroll box does not clip it.
		await reach('start')
		await page.keyboard.press('Tab')
		await nav.getByRole('link').first().focus()
		assert.equal(
			await nav
				.getByRole('link')
				.first()
				.evaluate((element) => globalThis.getComputedStyle(element).outlineOffset),
			'-2px',
		)
		// In a right-to-left page the gradient turns, and the start edge is the one at the right.
		await page.evaluate(() => (globalThis.document.documentElement.dir = 'rtl'))
		await reach('start')
		await until(async () => (await fade()).join() === '0px,24px', 'the fade does not follow the direction')
		assert.match(await nav.evaluate((element) => globalThis.getComputedStyle(element).maskImage), /^linear-gradient\(to left,/)
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('a link with to: its own current hydrates and updates over the route, without a mismatch', async () => {
		const { page, errors } = await open()
		const nav = page.getByRole('navigation', { name: 'Estados', exact: true })
		const states = () => nav.getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('aria-current')))
		// Forced on a route that is not the active one, removed on the active one, and the route for the others.
		assert.deepEqual(await states(), ['page', null, 'page', null])
		await page.locator('#toggle-forced').click()
		assert.deepEqual(await states(), [null, null, 'page', null])
		await page.locator('#toggle-forced').click()
		assert.deepEqual(await states(), ['page', null, 'page', null])
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('UINavigationTree: details fold with the keyboard, and a long list shows its current link', async () => {
		const { page, errors } = await open()
		const tree = page.getByRole('navigation', { name: 'Documentación', exact: true })
		const group = tree.locator('details', { hasText: 'Referencia' })
		assert.equal(await group.evaluate((element) => element.open), false)
		await group.locator('summary').focus()
		await page.keyboard.press('Enter')
		assert.equal(await group.evaluate((element) => element.open), true)
		await until(async () => await tree.getByRole('link', { name: 'useSignal' }).isVisible(), 'the group did not open')
		assert.equal(await tree.getByRole('link', { name: 'Actual' }).getAttribute('aria-current'), 'page')
		assert.equal(await tree.locator('details', { hasText: 'Sólo aquí' }).evaluate((element) => element.open), true, 'the group of the current link starts open')
		// A code label does not break the column.
		const long = await tree.getByRole('link', { name: /useMuyLargo/ }).evaluate((element) => [element.scrollWidth <= element.clientWidth, element.getBoundingClientRect().width])
		assert.equal(long[0], true)
		assert.ok(long[1] <= 240)
		assert.deepEqual(errors, [])
		await page.close()
		// In a sidebar too short for the list, the current link is brought into view on load; in Chromium, without a script.
		const shortContext = isChromium ? await browser.newContext({ javaScriptEnabled: false }) : context
		const short = await shortContext.newPage()
		await short.setViewportSize({ width: 1440, height: 260 })
		await short.goto(origin, { waitUntil: 'networkidle' })
		// The sidebar is the column before the one of <main>.
		const sidebar = short.locator('main').locator('xpath=../preceding-sibling::div[1]')
		await until(async () => (await sidebar.evaluate((element) => element.scrollTop)) > 0, 'the sidebar did not scroll to the current link')
		const [panel, link] = await Promise.all([sidebar.boundingBox(), short.getByRole('navigation', { name: 'Documentación', exact: true }).getByRole('link', { name: 'Actual' }).boundingBox()])
		assert.ok(link.y >= panel.y && link.y + link.height <= panel.y + panel.height, 'the current link is inside the panel')
		assert.equal(await short.evaluate(() => globalThis.scrollY), 0, 'the document stays put')
		await short.close()
	})

	await t.test('UILayoutDocs: the column of the aside is there before the aside, so the text does not move when it arrives', async () => {
		const html = await (await globalThis.fetch(origin + '/aside')).text()
		// The column of the aside is a class of the body, in its opening tag.
		const mark = html.search(/<div[^>]*class="[^"]*--ui-page-aside-width/)
		assert.ok(mark >= 0, 'the opening tag carries the column')
		assert.ok(mark < html.indexOf('<main'), 'before the text')
		const dashboard = await (await globalThis.fetch(origin + '/dashboard')).text()
		assert.equal(dashboard.includes('--ui-page-aside-width'), false, 'a page without an aside has no column for it')

		// The document stops right before <aside>, as a long guide does on a slow network.
		const split = html.indexOf('<aside')
		assert.ok(split > mark)
		let release
		const held = new Promise((done) => (release = done))
		const slow = createServer(async (request, response) => {
			if (request.url === '/aside') {
				response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
				response.write(html.slice(0, split))
				await held
				response.end(html.slice(split))
				return
			}
			const answer = await globalThis.fetch(origin + request.url)
			response.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? 'application/octet-stream' })
			response.end(Buffer.from(await answer.arrayBuffer()))
		})
		await new Promise((done) => slow.listen(0, '127.0.0.1', done))
		t.after(() => slow.close())
		const page = await context.newPage()
		await page.addInitScript(() => {
			globalThis.shifted = 0
			new globalThis.PerformanceObserver((list) => {
				for (const entry of list.getEntries()) globalThis.shifted += entry.value
			}).observe({ type: 'layout-shift', buffered: true })
		})
		const navigation = page.goto(`http://127.0.0.1:${slow.address().port}/aside`, { waitUntil: 'load' })
		await page.waitForFunction(() => globalThis.document.getElementById('long-text')?.getBoundingClientRect().width > 0 && !globalThis.document.querySelector('div:has(> main) ~ aside'))
		await page.evaluate(() => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))))
		const box = () => page.locator('#long-text').evaluate((element) => [element.getBoundingClientRect().width, element.getBoundingClientRect().height])
		const before = await box()
		release()
		await navigation
		await page.locator('div:has(> main) ~ aside').waitFor()
		await page.evaluate(() => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))))
		assert.deepEqual(await box(), before, 'the text keeps its width and its lines')
		assert.equal(await page.evaluate(() => globalThis.shifted), 0, 'and nothing moves')
		await page.close()
	})

	await t.test('UILayoutDocs: the mark follows an aside that appears and disappears, without a hydration mismatch', async () => {
		const page = await context.newPage()
		const errors = []
		page.on('pageerror', (error) => errors.push(error.message))
		page.on('console', (message) => {
			if ((message.type() === 'error' && !message.text().includes('404')) || /hydrat/i.test(message.text())) errors.push(message.text())
		})
		await page.goto(origin + '/aside', { waitUntil: 'networkidle' })
		await page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
		const state = () =>
			page.evaluate(() => {
				const body = globalThis.document.querySelector('main').parentElement.parentElement
				return { mark: body.className.includes('--ui-page-aside-width'), aside: Boolean(body.querySelector(':scope > aside')), columns: globalThis.getComputedStyle(body).gridTemplateColumns.split(' ').length, main: Math.round(body.querySelector('main').getBoundingClientRect().width) }
			})
		const shown = await state()
		assert.deepEqual([shown.mark, shown.aside, shown.columns], [true, true, 2])
		await page.locator('#toggle-aside').click()
		await page.waitForFunction(() => !globalThis.document.querySelector('div:has(> main) ~ aside'))
		const hidden = await state()
		assert.deepEqual([hidden.mark, hidden.aside, hidden.columns], [false, false, 1], 'the column goes with the aside')
		assert.ok(hidden.main > shown.main, 'and the text takes its place')
		await page.locator('#toggle-aside').click()
		await page.locator('div:has(> main) ~ aside').waitFor()
		assert.deepEqual(await state(), shown, 'and comes back')
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('UITableOfContents: follows the scroll with aria-current and, where it exists, scroll-target-group', async () => {
		const { page, errors } = await open()
		const toc = page.locator('div:has(> main) ~ aside').getByRole('navigation', { name: 'En esta página' })
		const current = () => toc.locator('a[aria-current="location"]').innerText()
		await until(async () => (await toc.locator('a[aria-current="location"]').count()) === 1, 'no active entry')
		await page.evaluate(() => globalThis.document.getElementById('tres').scrollIntoView())
		await until(async () => (await current()) === 'Tercera sección', 'it did not follow the scroll')
		// A jump: the entries it skipped are still "passed".
		await page.evaluate(() => globalThis.document.getElementById('dos').scrollIntoView())
		await until(async () => (await current()) === 'Segunda sección', 'it did not mark the heading the anchor reached')
		const painted = await page.evaluate(() => globalThis.CSS.supports('scroll-target-group: auto'))
		if (painted) {
			const count = await toc.evaluate((element) => [...element.querySelectorAll('a')].filter((link) => link.matches(':target-current')).length)
			assert.equal(count, 1, 'the platform paints one entry')
			assert.equal(await toc.locator('a[aria-current="location"]').evaluate((link) => link.matches(':target-current')), true, 'the script and the platform agree')
		}
		// Clicking the link is a native anchor.
		await toc.locator('a', { hasText: 'Primera sección' }).click()
		assert.match(page.url(), /#uno$/)
		assert.deepEqual(errors, [])
		await page.close()
		// The narrow view folds once a heading is chosen.
		const narrow = await open({ width: 390, height: 844 })
		const details = narrow.page.locator('details', { has: narrow.page.locator('summary', { hasText: 'En esta página' }) })
		assert.equal(await narrow.page.locator('div:has(> main) ~ aside').isVisible(), false)
		await details.locator('summary').click()
		await details.locator('a', { hasText: 'Segunda sección' }).click()
		assert.equal(await details.evaluate((element) => element.open), false)
		assert.deepEqual(narrow.errors, [])
		await narrow.page.close()
	})

	await t.test('UITableOfContents: the last section is active at the end of the page, and a resize does not rebuild the observer each time', async () => {
		const page = await context.newPage()
		await page.addInitScript(() => {
			const Original = globalThis.IntersectionObserver
			globalThis.__observers = 0
			globalThis.IntersectionObserver = class extends Original {
				constructor(...args) {
					super(...args)
					globalThis.__observers++
				}
			}
		})
		await page.goto(origin + '/short-last', { waitUntil: 'networkidle' })
		const toc = page.getByRole('navigation', { name: 'En esta página' })
		const current = () => toc.locator('a[aria-current="location"]').innerText()
		const observers = () => page.evaluate(() => globalThis.__observers)
		await until(async () => (await toc.locator('a[aria-current="location"]').count()) === 1, 'no active entry')
		assert.equal(await current(), 'Alfa')
		// The last heading is short: it never crosses the line, but the page ends.
		await page.evaluate(() => globalThis.scrollTo(0, globalThis.document.documentElement.scrollHeight))
		await until(async () => (await current()) === 'Gamma', 'the last section did not become active at the end')
		await page.evaluate(() => globalThis.document.getElementById('beta').scrollIntoView())
		await until(async () => (await current()) === 'Beta', 'it did not leave the last section')
		// A click on the entry of the last section.
		await toc.locator('a', { hasText: 'Gamma' }).click()
		await until(async () => (await current()) === 'Gamma', 'a click on the last section did not mark it')
		// Resizes that keep the height do not rebuild it; one that changes it does, once.
		const before = await observers()
		for (const width of [1200, 1100, 1000]) await page.setViewportSize({ width, height: 900 })
		await page.setViewportSize({ width: 1000, height: 700 })
		await until(async () => (await observers()) > before, 'a new height did not rebuild the observer')
		assert.equal(await observers(), before + 1)
		await page.close()
	})

	await t.test('UIPagination: loads more, announces busy, keeps the focus and ignores clicks', async () => {
		const { page, errors } = await open()
		const pagination = page.getByRole('navigation', { name: 'Paginación' }).first()
		const button = pagination.getByRole('button')
		assert.match(await pagination.locator('p').innerText(), /2 de 5/)
		await button.focus()
		await button.click()
		assert.equal(await pagination.getAttribute('aria-busy'), 'true')
		assert.equal(await button.getAttribute('aria-disabled'), 'true')
		assert.equal((await button.innerText()).trim(), 'Cargando…')
		await button.evaluate((element) => element.click())
		await until(async () => (await pagination.getAttribute('aria-busy')) === null, 'it stayed busy')
		assert.match(await pagination.locator('p').innerText(), /3 de 5/, 'a click while busy does not load twice')
		assert.equal(await button.evaluate((element) => element === element.ownerDocument.activeElement), true, 'the focus stays')
		// Two more rounds reach the end, and the button goes.
		await button.click()
		await until(async () => (await pagination.locator('p').innerText()).includes('4 de 5'), 'it did not load again')
		await until(async () => (await pagination.getAttribute('aria-busy')) === null, 'it stayed busy')
		await button.click()
		await until(async () => (await pagination.getByRole('button').count()) === 0, 'the button stays with nothing left')
		assert.match(await pagination.locator('p').innerText(), /5 de 5/)
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('UIPagination numbered: buttons change the model after hydrating, by pointer and keyboard; links navigate', async () => {
		const { page, errors } = await open()
		const pager = page.getByRole('navigation', { name: 'Páginas', exact: true })
		const status = pager.getByRole('status')
		const current = () => pager.locator('[aria-current="page"]').getAttribute('aria-label')
		const focused = () => page.evaluate(() => globalThis.document.activeElement?.getAttribute('aria-label'))
		assert.equal(await status.innerText(), '11–15 de 57')
		assert.equal(await current(), 'Página 3')
		await pager.getByRole('button', { name: 'Página siguiente' }).click()
		assert.equal(await page.locator('#page-state').innerText(), '4:1')
		assert.equal(await current(), 'Página 4')
		assert.equal(await status.innerText(), '16–20 de 57')
		// The list keeps its length: the gap moves, the buttons do not.
		assert.equal(await pager.getByRole('listitem').count(), 11)
		// The keyboard: the pages are buttons that Tab goes through, and Enter and Space choose.
		await pager.getByRole('button', { name: 'Página siguiente' }).focus()
		await page.keyboard.press('Enter')
		assert.equal(await page.locator('#page-state').innerText(), '5:2')
		await page.keyboard.press('Tab')
		assert.equal(await page.evaluate(() => globalThis.document.activeElement?.getAttribute('aria-label')), 'Última página')
		await page.keyboard.press('Space')
		assert.equal(await page.locator('#page-state').innerText(), '12:3')
		assert.equal(await pager.getByRole('button', { name: 'Página siguiente' }).isDisabled(), true)
		assert.equal(await pager.getByRole('button', { name: 'Última página' }).isDisabled(), true)
		// «Last» disabled itself under the keyboard: the focus went to the page it reached, not to the body.
		assert.equal(await focused(), 'Página 12')
		await pager.getByRole('button', { name: 'Página 11' }).click()
		assert.equal(await page.locator('#page-state').innerText(), '11:4')
		// The current page does not emit again.
		await pager.getByRole('button', { name: 'Página 11' }).click()
		assert.equal(await page.locator('#page-state').innerText(), '11:4')
		// «Next» disables at the end: the focus goes to «previous».
		await pager.getByRole('button', { name: 'Página siguiente' }).focus()
		await page.keyboard.press('Enter')
		assert.equal(await page.locator('#page-state').innerText(), '12:5')
		assert.equal(await focused(), 'Página anterior')
		await pager.getByRole('button', { name: 'Primera página' }).click()
		assert.equal(await page.locator('#page-state').innerText(), '1:6')
		assert.equal(await pager.getByRole('button', { name: 'Página anterior' }).isDisabled(), true)
		// «Previous» disables at the start: the focus goes to «next».
		await pager.getByRole('button', { name: 'Página 2' }).click()
		await pager.getByRole('button', { name: 'Página anterior' }).focus()
		await page.keyboard.press('Enter')
		assert.equal(await page.locator('#page-state').innerText(), '1:8')
		assert.equal(await focused(), 'Página siguiente')
		assert.equal(await status.innerText(), '1–5 de 57')
		// A total that shrinks takes the model with it: the consumer never queries a page that does not exist.
		const shrinking = page.getByRole('navigation', { name: 'Páginas que se encogen' })
		assert.equal(await page.locator('#shrink-state').innerText(), '7')
		await page.locator('#shrink').click()
		await until(async () => (await page.locator('#shrink-state').innerText()) === '2', 'the model stayed past the last page')
		assert.equal(await shrinking.locator('[aria-current="page"]').getAttribute('aria-label'), 'Página 2')
		// Links: a real navigation with the page in the search.
		const links = page.getByRole('navigation', { name: 'Páginas con enlaces' })
		await links.getByRole('link', { name: 'Página siguiente' }).click()
		await page.locator('#about').waitFor()
		assert.match(page.url(), /\/about\?page=3$/)
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('UIProse dresses its own text and stops at a component inside it', async () => {
		const { page, errors } = await open()
		const read = (selector, property) =>
			page
				.locator(selector)
				.first()
				.evaluate((element, name) => globalThis.getComputedStyle(element)[name], property)
		const token = (name) =>
			page.evaluate((property) => {
				const probe = globalThis.document.createElement('div')
				probe.style.fontSize = `var(${property})`
				globalThis.document.body.append(probe)
				const size = globalThis.getComputedStyle(probe).fontSize
				probe.remove()
				return size
			}, name)
		// Its reading styles reach the text: a selector in @scope without :scope would match nothing here.
		assert.equal(await read('#handwritten > h2', 'fontSize'), await token('--ui-font-size-2xl'))
		assert.equal(await read('#snapshot code', 'fontFamily'), await read('#snapshot pre code', 'fontFamily'))
		assert.notEqual(await read('#snapshot p code', 'backgroundColor'), 'rgba(0, 0, 0, 0)')
		// A card keeps its own text, on a solid too: the color and margin of the prose end at it.
		const card = page.locator('#handwritten section')
		assert.equal(await card.locator(':scope > div p').evaluate((element) => globalThis.getComputedStyle(element).color), await card.evaluate((element) => globalThis.getComputedStyle(element).color))
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('UICodeBlock and UIProse copy, say so, and come back', async () => {
		const { page, errors } = await open()
		const block = page.locator('figure:has(> figcaption)').first()
		const copy = block.locator('figcaption > button')
		await copy.click()
		await until(async () => (await copy.innerText()).trim() === 'Copiado', 'the button did not confirm')
		assert.match(await copy.getAttribute('class'), /(^| )tone-success( |$)/, 'the color of done')
		assert.equal(await block.locator('[role="status"]').innerText(), 'Copiado')
		assert.equal(await page.evaluate(() => globalThis.navigator.clipboard.readText()), 'pnpm add @meekojs/ui')
		await until(async () => (await copy.innerText()).trim() === 'Copiar', 'the button did not come back')
		// The highlighted block copies its `code`, not the markup.
		await page.locator('figure:has(> figcaption)').nth(1).locator('figcaption > button').click()
		await until(async () => (await page.evaluate(() => globalThis.navigator.clipboard.readText())) === 'const a = 1', 'the highlighted code')
		// A snapshot's button: the delegated listener of UIProse.
		const snapshot = page.locator('#snapshot .code-copy')
		await snapshot.click()
		await until(async () => (await snapshot.innerText()).trim() === 'Copiado', 'the snapshot button did not confirm')
		assert.equal(await page.evaluate(() => globalThis.navigator.clipboard.readText()), 'const del = 2')
		await until(async () => (await snapshot.innerText()).trim() === 'Copiar', 'the snapshot button did not come back')
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('UILocaleSuggestion floats without moving the page, and speaks each language', async () => {
		const { page, errors } = await open()
		const height = () => page.evaluate(() => globalThis.document.documentElement.scrollHeight)
		const before = await height()
		await page.locator('#suggest').click()
		const aside = page.locator('aside[aria-label="Language suggestion"]')
		await aside.waitFor()
		assert.equal(await height(), before)
		assert.equal(await aside.getAttribute('lang'), 'en')
		assert.equal(await aside.getAttribute('aria-label'), 'Language suggestion')
		assert.equal((await aside.getByRole('status').innerText()).trim(), 'This page is also available in English.')
		assert.equal(await aside.getByRole('link', { name: 'Read in English' }).getAttribute('hreflang'), 'en')
		const stay = aside.getByRole('button', { name: 'Seguir en Español' })
		assert.equal(await stay.getAttribute('lang'), 'es')
		await stay.click()
		await aside.waitFor({ state: 'detached' })
		assert.equal(await page.locator('#stays').innerText(), '1')
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('UIHeader: the menu is a popover that closes with a link, without overflowing a phone', async () => {
		const { page, errors } = await open({ width: 390, height: 844 })
		assert.equal(await page.getByRole('navigation', { name: 'Navegación principal' }).isVisible(), false)
		assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), true, 'no horizontal scroll')
		const main = await page.locator('main').boundingBox()
		await page.locator('header button[popovertarget]').click()
		const menu = page.locator('header [popover]')
		await menu.locator('a', { hasText: 'Acerca de' }).waitFor()
		assert.deepEqual(await page.locator('main').boundingBox(), main, 'the menu floats')
		// A client navigation may keep the header mounted: a chosen link closes the menu by itself.
		const github = menu.locator('a', { hasText: 'GitHub' })
		await github.evaluate((element) => element.addEventListener('click', (event) => event.preventDefault()))
		await github.click()
		assert.equal(await menu.evaluate((element) => element.matches(':popover-open')), false)
		// The window grows past the breakpoint: the menu button is gone, so the menu does not stay open.
		await page.locator('header button[popovertarget]').click()
		await menu.locator('a', { hasText: 'Acerca de' }).waitFor()
		await page.setViewportSize({ width: 1440, height: 900 })
		await until(async () => !(await menu.evaluate((element) => element.matches(':popover-open'))), 'the menu stayed open on a wide window')
		await page.setViewportSize({ width: 390, height: 844 })
		await page.locator('header button[popovertarget]').click()
		await menu.locator('a', { hasText: 'Acerca de' }).click()
		await page.locator('#about').waitFor()
		assert.deepEqual(errors, [])
		await page.close()
	})

	await t.test('with prefers-reduced-motion nothing animates', async () => {
		const reduced = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } })
		t.after(() => reduced.close())
		const page = await reduced.newPage()
		await page.goto(origin, { waitUntil: 'networkidle' })
		const transition = (selector) =>
			page
				.locator(selector)
				.first()
				.evaluate((element) => globalThis.getComputedStyle(element).transitionProperty + '/' + globalThis.getComputedStyle(element).transitionDuration)
		// The drawer, the skip link, a link of the navigation tree and the chevron of its group.
		for (const selector of ['dialog#menu', 'a[href="#contenido"]', 'nav[aria-label="Documentación"] a', 'nav[aria-label="Documentación"] summary > svg']) assert.match(await transition(selector), /^(none|all)\/0s$/, selector)
		await page.close()
	})
})

// A shell that stays mounted between pages, with more links than fit in each box: the router marks the current one.
const followLayout = `<script lang="ts">
	import type { Component } from '@meekojs/meeko'

	const props = defineProps<{ outlet: Component<Record<string, unknown>> }>()

	const items = Array.from({ length: 60 }, (_, id) => ({ label: 'Página ' + id, to: '/follow/[id]', params: { id: String(id) } }) as const)
	const groups = [{ items }]
</script>

<template>
	<div>
		<UIHeader id="bar" bind:items="items" />
		<div id="tabs" style="width: 400px;"><UINavigationTabs bind:items="items" /></div>
		<div id="tree" style="height: 200px; overflow-y: auto;"><UINavigationTree bind:groups="groups" /></div>
		<MeekoLink id="far" to="/follow/[id]" bind:params="{ id: '50' }">Ir a la 50</MeekoLink>
		<component is="props.outlet" />
	</div>
</template>
`
const followPage = `<script server lang="ts">
	import { definePage } from '@meekojs/meeko/framework'

	export const route = definePage({ render: 'ssr', layout: 'follow' })
</script>

<template><p>Contenido</p></template>
`

test('the lists follow the current link of a route while the navigation keeps them mounted', { timeout: 240_000 }, async (t) => {
	const { origin } = await createNativeApp(t, { 'app/layouts/follow.meeko': followLayout, 'app/pages/follow/[id].meeko': followPage })
	const browser = await launch()
	t.after(() => browser.close())

	/** Waits until the current link of `box` is whole inside the box that scrolls it: the box itself or its closest ancestor that scrolls. */
	const assertRevealed = (page, box) =>
		page
			.locator(box)
			.first()
			.evaluate(async (root) => {
				const link = () => root.querySelector('a[aria-current]')
				const scroller = () => {
					for (let element = root; element; element = element.parentElement) {
						const style = globalThis.getComputedStyle(element)
						if (/auto|scroll/.test(style.overflowX + style.overflowY) && (element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight)) return element
					}
					return undefined
				}
				const shown = () => {
					const target = link()
					const outer = scroller()?.getBoundingClientRect()
					const rect = target?.getBoundingClientRect()
					return Boolean(rect && outer && rect.top >= outer.top && rect.bottom <= outer.bottom && rect.left >= outer.left && rect.right <= outer.right)
				}
				const deadline = globalThis.performance.now() + 3000
				while (!shown()) {
					if (globalThis.performance.now() > deadline) throw new Error('the current link is out of view')
					await new Promise((resolve) => globalThis.requestAnimationFrame(resolve))
				}
			})

	for (const [name, box] of [
		['UIHeader', '#bar nav'],
		['UINavigationTabs', '#tabs nav'],
		['UINavigationTree', '#tree nav'],
	]) {
		await t.test(`${name} brings the link of the new route into view after a client navigation`, async () => {
			const context = await browser.newContext({ viewport: { width: 1000, height: 700 } })
			const page = await context.newPage()
			const errors = []
			page.on('pageerror', (error) => errors.push(error.message))
			await page.goto(`${origin}/follow/0`, { waitUntil: 'networkidle' })
			await page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
			await assertRevealed(page, box)
			// Without the pointer: the click only has to start the navigation.
			await page.locator('#far').evaluate((link) => link.click())
			await page.waitForURL('**/follow/50')
			await assertRevealed(page, box)
			assert.deepEqual(errors, [])
			await context.close()
		})
	}
})
