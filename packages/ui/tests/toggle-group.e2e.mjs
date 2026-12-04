import assert from 'node:assert/strict'
import test from 'node:test'

import { startDemo } from './helpers/demo.mjs'

const state = (buttons) => buttons.evaluateAll((elements) => elements.map((element) => `${element.tabIndex}:${element.getAttribute('aria-pressed')}`))
const focused = (buttons) => buttons.evaluateAll((elements) => elements.findIndex((element) => element === globalThis.document.activeElement))

test('UIToggle and UIToggleGroup render without JavaScript and, hydrated, flip their model and rove the focus with the keyboard', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)

	// Without JavaScript: a group of buttons with the right aria-pressed, all in the Tab order.
	const ssr = await browser.newPage({ javaScriptEnabled: false })
	await ssr.goto(`${origin}/components/toggle-group`)
	assert.deepEqual(await state(ssr.locator('[role="group"][aria-label="Alineación"] button')), ['0:true', '0:false', '0:false'])
	await ssr.close()

	const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' })
	const errors = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text())
	})
	await page.goto(`${origin}/components/toggle-group`, { waitUntil: 'networkidle' })

	// Hydrated: a single tab stop on the pressed item, and the arrows move the focus without pressing.
	const single = page.locator('[role="group"][aria-label="Alineación"] button')
	assert.deepEqual(await state(single), ['0:true', '-1:false', '-1:false'])
	await single.nth(0).focus()
	await page.keyboard.press('ArrowRight')
	assert.equal(await focused(single), 1)
	assert.deepEqual(await state(single), ['-1:true', '0:false', '-1:false'])
	await page.keyboard.press('End')
	assert.equal(await focused(single), 2)
	await page.keyboard.press('Home')
	assert.equal(await focused(single), 0)
	// Space presses the focused item, and in a single group it replaces the pressed one.
	await page.keyboard.press('ArrowRight')
	await page.keyboard.press('Space')
	assert.deepEqual(
		(await state(single)).map((entry) => entry.split(':')[1]),
		['false', 'true', 'false'],
	)

	// A multiple group presses several, and the arrows skip the disabled item.
	const multiple = page.locator('[role="group"][aria-label="Formato del texto"] button')
	const before = await multiple.evaluateAll((elements) => elements.map((element) => element.getAttribute('aria-pressed')))
	await multiple.nth(2).click()
	const after = await multiple.evaluateAll((elements) => elements.map((element) => element.getAttribute('aria-pressed')))
	assert.equal(before[2], 'false')
	assert.equal(after[2], 'true')
	assert.equal(before[0], after[0])
	await multiple.nth(1).focus()
	await page.keyboard.press('ArrowRight')
	await page.keyboard.press('ArrowRight')
	assert.equal(await focused(multiple), 0)

	// UIToggle: the model flips on click and the page shows it.
	await page.goto(`${origin}/components/toggle`, { waitUntil: 'networkidle' })
	const toggle = page.locator('button[aria-pressed]').first()
	assert.equal(await toggle.getAttribute('aria-pressed'), 'false')
	await toggle.click()
	assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
	await toggle.press('Space')
	assert.equal(await toggle.getAttribute('aria-pressed'), 'false')

	assert.deepEqual(errors, [])
})
