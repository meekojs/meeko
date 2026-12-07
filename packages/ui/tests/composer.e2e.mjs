import assert from 'node:assert/strict'
import test from 'node:test'

import { browserName, skipUnlessChromium } from './helpers/browser.mjs'
import { startDemo } from './helpers/demo.mjs'

/** A composer of the demo page by the `id` of its form: its text area, its send (or stop) button and its status line. */
function composer(page, id, statusId = `${id}-status`) {
	const form = page.locator(`#${id}`)
	const area = form.locator('textarea')
	return {
		form,
		area,
		// The button that sends is the last one of the form: the actions of the app come before it.
		button: form.locator('button').last(),
		status: () => page.locator(`#${statusId}`).innerText(),
		height: () => area.evaluate((element) => Math.round(element.getBoundingClientRect().height)),
		focused: () => area.evaluate((element) => globalThis.document.activeElement === element),
	}
}

/** Opens the composer page, hydrated, and collects what the page logs as an error. */
async function openComposers(browser, origin, options = {}) {
	const page = await browser.newPage({ viewport: { width: 1100, height: 1400 }, reducedMotion: 'reduce', ...options })
	const errors = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text())
	})
	return { page, errors, load: () => page.goto(`${origin}/components/composer`, { waitUntil: 'networkidle' }) }
}

/** Types `lines` in a text area, one line break (`Shift`+`Enter`) between each. */
async function typeLines(area, lines) {
	for (const [index, line] of lines.entries()) {
		if (index > 0) await area.press('Shift+Enter')
		await area.pressSequentially(line)
	}
}

/** The heights of the box of `#composer-rows` (2 to 4 rows) with one to six lines of text, and whether it scrolls at the end. */
async function growth(page) {
	const { area, height } = composer(page, 'composer-rows')
	await area.click()
	const heights = [await height()]
	for (let line = 2; line <= 6; line += 1) {
		await area.press('Shift+Enter')
		await area.pressSequentially('x')
		heights.push(await height())
	}
	const scrolls = await area.evaluate((element) => element.scrollHeight > element.clientHeight)
	await area.fill('')
	// The fallback fits the height after the model changes.
	await page.waitForFunction((start) => Math.round(globalThis.document.querySelector('#composer-rows textarea').getBoundingClientRect().height) === start, heights[0])
	return { heights, scrolls }
}

/** Two rows hold the first two lines, the box grows up to four and then scrolls. */
function assertGrowth({ heights, scrolls }) {
	const [one, two, three, four, five, six] = heights
	assert.equal(one, two, `two rows hold two lines: ${heights}`)
	assert.ok(three > two && four > three, `the box grows with the third and fourth lines: ${heights}`)
	assert.deepEqual([five, six], [four, four], `the box stops growing at four rows: ${heights}`)
	assert.equal(scrolls, true, 'beyond its rows the text scrolls')
}

test(`UIComposer in ${browserName}`, { timeout: 240_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)

	await context.test('without JavaScript it is a form that can be sent', async () => {
		const page = await browser.newPage({ javaScriptEnabled: false })
		await page.goto(`${origin}/components/composer`)
		const { area, button } = composer(page, 'composer-usage')
		assert.equal(await area.getAttribute('aria-label'), 'Mensaje')
		assert.equal(await button.getAttribute('type'), 'submit')
		assert.equal(await button.getAttribute('aria-label'), 'Enviar')
		assert.equal(await button.isDisabled(), false, 'the server does not disable the button: nothing would enable it again')
		await page.close()
	})

	const { page, errors, load } = await openComposers(browser, origin)
	await load()

	await context.test('an empty message is not sent', async () => {
		const { area, button, status } = composer(page, 'composer-usage')
		assert.equal(await button.isDisabled(), true)
		await area.click()
		await area.press('Enter')
		await area.pressSequentially('   ')
		await area.press('Enter')
		assert.equal(await area.inputValue(), '   ', 'Enter does nothing to a text of only spaces')
		assert.equal(await button.isDisabled(), true)
		assert.equal(await status(), 'Todavía no has enviado nada.')
		await area.fill('')
	})

	await context.test('Shift+Enter breaks the line and Enter sends, empties the box and keeps the focus', async () => {
		const { area, button, status, focused } = composer(page, 'composer-usage')
		await area.click()
		await typeLines(area, ['hola', 'segunda'])
		assert.equal(await area.inputValue(), 'hola\nsegunda')
		assert.equal(await button.isDisabled(), false)
		await area.press('Enter')
		await page.waitForFunction(() => globalThis.document.getElementById('composer-usage-status').textContent.includes('Enviados (1)'))
		assert.match(await status(), /hola\s+segunda/)
		assert.equal(await area.inputValue(), '')
		assert.equal(await focused(), true)
	})

	await context.test('the Enter that confirms an IME composition does not send', async () => {
		const { area, status } = composer(page, 'composer-usage')
		await area.fill('にほん')
		const before = await status()
		const prevented = await area.evaluate((element) => !element.dispatchEvent(new globalThis.KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })))
		assert.equal(prevented, false, 'the key is left to the IME')
		assert.equal(await area.inputValue(), 'にほん')
		assert.equal(await status(), before)
		await area.fill('')
	})

	await context.test('the button sends and gives the focus back to the box', async () => {
		const { area, button, focused } = composer(page, 'composer-usage')
		await area.fill('por botón')
		await button.click()
		await page.waitForFunction(() => globalThis.document.getElementById('composer-usage-status').textContent.includes('por botón'))
		assert.equal(await area.inputValue(), '')
		assert.equal(await focused(), true)
	})

	await context.test('while a reply arrives the button stops it, and the next message waits in the box', async () => {
		const { area, button, status } = composer(page, 'composer-loading')
		await area.click()
		await area.pressSequentially('pregunta')
		await area.press('Enter')
		await page.waitForFunction(() => [...globalThis.document.querySelectorAll('#composer-loading button')].at(-1)?.getAttribute('aria-label') === 'Detener')
		assert.equal(await button.getAttribute('type'), 'button', 'the stop button does not send the form')
		assert.equal(await status(), 'Respondiendo…')
		// The box stays editable, and Enter neither sends nor loses the text.
		await area.pressSequentially('siguiente')
		await area.press('Enter')
		assert.equal(await area.inputValue(), 'siguiente')
		assert.equal(await status(), 'Respondiendo…')
		// Stopping with a text in the box must not send it: the button turns into the send button during the click.
		await button.click()
		await page.waitForFunction(() => globalThis.document.getElementById('composer-loading-status').textContent.trim() === 'Respuesta detenida.')
		assert.equal(await button.getAttribute('aria-label'), 'Enviar')
		assert.equal(await area.inputValue(), 'siguiente')
		assert.equal(await status(), 'Respuesta detenida.', 'the waiting text was not sent by the click that stopped the reply')
		await area.fill('')
	})

	await context.test('with submitOn="mod-enter", Enter breaks the line and Ctrl+Enter sends', async () => {
		const { area, status } = composer(page, 'composer-mod-enter', 'composer-submit-on-status')
		await area.click()
		await area.pressSequentially('uno')
		await area.press('Enter')
		await area.pressSequentially('dos')
		assert.equal(await area.inputValue(), 'uno\ndos')
		assert.doesNotMatch(await status(), /uno/)
		await area.press('Control+Enter')
		await page.waitForFunction(() => globalThis.document.getElementById('composer-submit-on-status').textContent.includes('uno'))
		assert.equal(await area.inputValue(), '')
	})

	await context.test('a message of only attachments is sent with allowEmpty', async () => {
		const { form, button, status } = composer(page, 'composer-extras')
		assert.equal(await form.locator('li').count(), 2)
		assert.equal(await button.isDisabled(), false, 'no text is needed')
		await button.click()
		await page.waitForFunction(() => globalThis.document.getElementById('composer-extras-status').textContent.includes('Enviado con 2 adjuntos'))
		assert.equal(await status(), 'Enviado con 2 adjuntos')
		assert.equal(await form.locator('li').count(), 0)
	})

	await context.test('the box grows from rows to maxRows and then scrolls', async () => {
		assertGrowth(await growth(page))
	})

	await context.test('the page logs no error', () => {
		assert.deepEqual(errors, [])
	})
	await page.close()

	await context.test('with a coarse pointer Enter breaks the line and the button sends', async () => {
		const touch = await openComposers(browser, origin)
		// The composer asks for the pointer when the key arrives: a phone has no Shift+Enter on its keyboard.
		await touch.page.addInitScript(() => {
			const matchMedia = globalThis.matchMedia.bind(globalThis)
			globalThis.matchMedia = (query) => (query.includes('pointer: coarse') ? { matches: true, media: query, addEventListener() {}, removeEventListener() {} } : matchMedia(query))
		})
		await touch.load()
		const { area, button } = composer(touch.page, 'composer-usage')
		await area.click()
		await area.pressSequentially('uno')
		await area.press('Enter')
		await area.pressSequentially('dos')
		assert.equal(await area.inputValue(), 'uno\ndos')
		await button.click()
		await touch.page.waitForFunction(() => globalThis.document.getElementById('composer-usage-status').textContent.includes('Enviados (1)'))
		assert.equal(await area.inputValue(), '')
		await touch.page.close()
	})

	// Only Chromium is sure to know `field-sizing`, which the test turns off to reach the fallback of the other engines.
	await context.test('without field-sizing the script fits the height of the box', { skip: skipUnlessChromium('field-sizing is turned off to compare') }, async () => {
		const fallback = await openComposers(browser, origin)
		await fallback.page.addInitScript(() => {
			const supports = globalThis.CSS.supports.bind(globalThis.CSS)
			globalThis.CSS.supports = (...query) => (query[0] === 'field-sizing' ? false : supports(...query))
			globalThis.document.addEventListener('DOMContentLoaded', () => {
				const style = globalThis.document.createElement('style')
				style.textContent = 'textarea { field-sizing: fixed !important }'
				globalThis.document.head.append(style)
			})
		})
		await fallback.load()
		assertGrowth(await growth(fallback.page))
		assert.deepEqual(fallback.errors, [])
		await fallback.page.close()
	})
})
