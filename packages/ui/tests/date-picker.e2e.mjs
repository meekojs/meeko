import assert from 'node:assert/strict'
import test from 'node:test'

import { startDemo } from './helpers/demo.mjs'

/** The page of the browser, with the errors that the test must not see. */
async function openPage(browser, url, errors, options = {}) {
	const page = await browser.newPage({ viewport: { width: 1280, height: 1400 }, ...options })
	page.on('pageerror', (error) => errors.push(error.message))
	// The brand assets of the site come from its `dev` script, which the test server does not run.
	page.on('response', (response) => {
		if (response.status() >= 400 && !new URL(response.url()).pathname.startsWith('/brand/')) errors.push(`${response.status()} ${response.url()}`)
	})
	page.on('console', (message) => {
		if (message.text().startsWith('Failed to load resource')) return
		if (message.type() === 'error' || /hydrat|mismatch/i.test(message.text())) errors.push(message.text())
	})
	await page.goto(url, { waitUntil: 'networkidle' })
	return page
}

const focusedDate = (page) => page.evaluate(() => globalThis.document.activeElement?.getAttribute('data-date') ?? null)

test('UIDatePicker on /components/date-picker: a native field that works without JavaScript', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	const page = await browser.newPage({ javaScriptEnabled: false })
	await page.goto(`${origin}/components/date-picker`)
	const input = page.getByLabel('Fecha de nacimiento', { exact: true })
	assert.equal(await input.getAttribute('type'), 'date')
	assert.equal(await input.getAttribute('name'), 'birthday')
	assert.equal(await input.getAttribute('max'), '2026-12-31')
	assert.match((await input.getAttribute('aria-describedby')) ?? '', /-hint$/)
	// The button of the calendar waits invisible: without JavaScript it could do nothing, and the native picker is still there.
	const trigger = page.locator('button[data-date-picker-trigger]').first()
	assert.equal(await page.locator('button[data-date-picker-trigger]').count(), 3)
	assert.equal(await trigger.isVisible(), false)
	assert.doesNotMatch((await input.getAttribute('class')) ?? '', /calendar-picker-indicator/, 'the native picker stays until the script arrives')
	// `required` is the browser's.
	assert.equal(await page.locator('#date-picker-form input[name="trip"]').getAttribute('required'), '')
	await page.close()
})

test('UIDatePicker on /components/date-picker: the calendar opens in a popover, the keyboard chooses and Esc gives the focus back', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	const errors = []
	const page = await openPage(browser, `${origin}/components/date-picker`, errors)
	const input = page.getByLabel('Fecha de nacimiento', { exact: true })
	const trigger = page.locator('button[aria-haspopup="dialog"][aria-label="Elegir fecha"]').first()
	const dialog = page.getByRole('dialog', { name: 'Calendario' })
	const status = page.locator('#date-picker-status')

	// Once the script is in, the button is there and the native indicator gives way to it.
	await page.waitForFunction(() => globalThis.document.querySelector('button[data-date-picker-trigger]')?.checkVisibility({ visibilityProperty: true }))
	await page.waitForFunction((value) => globalThis.document.querySelector('button[aria-haspopup="dialog"][aria-label="Elegir fecha"]')?.getAttribute('aria-expanded') === value, 'false')
	assert.match((await input.getAttribute('class')) ?? '', /calendar-picker-indicator/, 'and the native indicator gives way')
	assert.equal(await dialog.isVisible(), false)

	// Open: the focus enters the calendar, on a date that Tab reaches.
	await input.fill('2026-12-10')
	assert.equal((await status.textContent()).trim(), 'Fecha elegida: 2026-12-10')
	await trigger.click()
	await dialog.waitFor({ state: 'visible' })
	await page.waitForFunction((value) => globalThis.document.querySelector('button[aria-haspopup="dialog"][aria-label="Elegir fecha"]')?.getAttribute('aria-expanded') === value, 'true')
	assert.equal(await focusedDate(page), '2026-12-10', 'the date of the field')
	assert.equal((await dialog.locator('[aria-live="polite"]').textContent()).trim(), 'diciembre de 2026')
	assert.equal(await dialog.locator('td[aria-selected="true"] button').getAttribute('data-date'), '2026-12-10')

	// Esc closes it and the focus goes back to the button.
	await page.keyboard.press('Escape')
	await dialog.waitFor({ state: 'hidden' })
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.getAttribute('aria-label')), 'Elegir fecha')
	await page.waitForFunction((value) => globalThis.document.querySelector('button[aria-haspopup="dialog"][aria-label="Elegir fecha"]')?.getAttribute('aria-expanded') === value, 'false')
	assert.equal(await input.inputValue(), '2026-12-10', 'closing without choosing changes nothing')

	// Open again, move with the keyboard and choose: the field takes the date, the popover closes, the button has the focus.
	await page.keyboard.press('Enter')
	await dialog.waitFor({ state: 'visible' })
	assert.equal(await focusedDate(page), '2026-12-10')
	await page.keyboard.press('ArrowRight')
	await page.keyboard.press('ArrowDown')
	await page.keyboard.press('Enter')
	await dialog.waitFor({ state: 'hidden' })
	assert.equal(await input.inputValue(), '2026-12-18')
	assert.equal((await status.textContent()).trim(), 'Fecha elegida: 2026-12-18')
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.getAttribute('aria-label')), 'Elegir fecha')

	// The date in the field wins over where the calendar was left: it opens on its month, whatever it was.
	await trigger.click()
	await dialog.waitFor({ state: 'visible' })
	await page.keyboard.press('PageDown')
	await page.keyboard.press('PageDown')
	assert.equal(await focusedDate(page), '2026-12-31', 'the focus never goes past max')
	await page.keyboard.press('Escape')
	await dialog.waitFor({ state: 'hidden' })
	await input.fill('2026-03-02')
	await trigger.click()
	await dialog.waitFor({ state: 'visible' })
	assert.equal((await dialog.locator('[aria-live="polite"]').textContent()).trim(), 'marzo de 2026')
	assert.equal(await focusedDate(page), '2026-03-02')
	// Choosing the chosen date again keeps it (the calendar is `required`) and closes.
	await page.keyboard.press('Enter')
	await dialog.waitFor({ state: 'hidden' })
	assert.equal(await input.inputValue(), '2026-03-02')

	// A click outside closes it too, with the pointer.
	await trigger.click()
	await dialog.waitFor({ state: 'visible' })
	await page.mouse.click(5, 5)
	await dialog.waitFor({ state: 'hidden' })

	assert.deepEqual(errors, [])
	await page.close()
})

test('UIDatePicker on /components/date-picker: limits, two months and a native form', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	const errors = []
	const page = await openPage(browser, `${origin}/components/date-picker`, errors)
	await page.waitForFunction(() => globalThis.document.querySelector('button[data-date-picker-trigger]')?.checkVisibility({ visibilityProperty: true }))

	// min, max, isDisabled and two months, with `today` set.
	const delivery = page.getByLabel('Entrega', { exact: true })
	assert.equal(await delivery.getAttribute('min'), '2026-12-04')
	await page.locator('button[data-date-picker-trigger]').nth(1).click()
	const dialog = page.getByRole('dialog', { name: 'Calendario' })
	await dialog.waitFor({ state: 'visible' })
	assert.equal(await dialog.locator('table[role="grid"]').count(), 2)
	assert.equal(await focusedDate(page), '2026-12-04', 'today, with no date in the field')
	assert.equal(await dialog.locator('button[data-date="2026-12-04"]').getAttribute('aria-current'), 'date')
	// Saturday and Sunday are not for choosing, and the days before `min` neither.
	assert.equal(await dialog.locator('button[data-date="2026-12-05"]:not([data-outside])').getAttribute('aria-disabled'), 'true')
	assert.equal(await dialog.locator('button[data-date="2026-12-03"]').getAttribute('aria-disabled'), 'true', 'before min')
	assert.equal(await dialog.locator('button[data-date="2026-11-30"]').count(), 0, 'no neighbors with two months')
	await dialog.locator('button[data-date="2026-12-05"]:not([data-outside])').click({ force: true })
	assert.equal(await delivery.inputValue(), '')
	assert.equal(await dialog.isVisible(), true, 'a date that cannot be chosen does not close it')
	await dialog.locator('button[data-date="2026-12-07"]').click()
	await dialog.waitFor({ state: 'hidden' })
	assert.equal(await delivery.inputValue(), '2026-12-07')

	// The form: empty, the browser refuses it; with a date chosen in the calendar it goes.
	const form = page.locator('#date-picker-form')
	const trip = form.locator('input[name="trip"]')
	assert.equal(await trip.evaluate((element) => element.validity.valueMissing), true)
	await form.getByRole('button', { name: 'Enviar', exact: true }).click()
	assert.equal((await page.locator('#date-picker-sent').textContent()).trim(), 'Aún no se ha enviado.', 'the native validation stopped the submit')
	await form.locator('button[data-date-picker-trigger]').click()
	const popover = page.getByRole('dialog', { name: 'Calendario' })
	await popover.waitFor({ state: 'visible' })
	await page.keyboard.press('Enter')
	await popover.waitFor({ state: 'hidden' })
	const chosen = await trip.inputValue()
	assert.match(chosen, /^\d{4}-\d{2}-\d{2}$/)
	await form.getByRole('button', { name: 'Enviar', exact: true }).click()
	assert.equal((await page.locator('#date-picker-sent').textContent()).trim(), `Enviado: trip=${chosen}`)

	assert.deepEqual(errors, [])
	await page.close()

	// With a coarse pointer (a phone) the field keeps the system's picker and there is no button.
	const phone = await openPage(browser, `${origin}/components/date-picker`, [], { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
	await phone.waitForFunction(() => globalThis.document.querySelector('button[data-date-picker-trigger]') !== null)
	assert.equal(await phone.locator('button[data-date-picker-trigger]').first().isVisible(), false)
	await phone.close()
})
