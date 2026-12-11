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
const focusedSegment = (page) => page.evaluate(() => globalThis.document.activeElement?.getAttribute('data-segment') ?? null)
/** The value that the field sends to the form. */
const valueOf = (page, name) => page.locator(`input[data-meeko-date-field-value][name="${name}"]`).inputValue()
/** The segments as the field shows them, separators included. */
const shown = (group) => group.evaluate((element) => [...element.querySelectorAll('[data-segment], [data-literal]')].map((part) => part.textContent).join(''))
const hydrated = (page) => page.waitForFunction(() => globalThis.document.querySelector('button[data-date-picker-trigger]')?.checkVisibility({ visibilityProperty: true }))

test('UIDatePicker on /components/date-picker: without JavaScript the date is painted, not editable', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	const page = await browser.newPage({ javaScriptEnabled: false })
	await page.goto(`${origin}/components/date-picker`)
	const group = page.getByRole('group', { name: 'Fecha de nacimiento', exact: true })
	assert.equal(await page.locator('input[type="date"]').count(), 0, 'no native date field')
	assert.equal(await shown(group), 'dd/mm/aaaa')
	assert.equal(await group.locator('[contenteditable]').count(), 0, 'the segments are edited once hydrated')
	assert.equal(await page.locator('input[data-meeko-date-field-value][name="birthday"]').count(), 1)
	assert.equal(await page.locator('button[data-date-picker-trigger]').first().isVisible(), false, 'the button waits invisible')
	await page.close()
})

test('UIDatePicker on /components/date-picker: the segments take the keyboard and the calendar opens in a popover', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	const errors = []
	const page = await openPage(browser, `${origin}/components/date-picker`, errors)
	const group = page.getByRole('group', { name: 'Fecha de nacimiento', exact: true })
	const day = group.getByRole('spinbutton', { name: 'Día' })
	const trigger = page.locator('button[aria-haspopup="dialog"][aria-label="Elegir fecha"]').first()
	const dialog = page.getByRole('dialog', { name: 'Calendario' })
	const status = page.locator('#date-picker-status')
	await hydrated(page)
	assert.match((await day.getAttribute('aria-describedby')) ?? '', /-hint$/)

	// Typing: each segment moves on when it is full, and the value arrives with the whole date.
	await day.click()
	await page.keyboard.type('1012')
	assert.equal(await focusedSegment(page), 'year')
	assert.equal((await status.textContent()).trim(), 'Ninguna fecha elegida.', 'a half date is no value')
	await page.keyboard.type('2026')
	assert.equal(await shown(group), '10/12/2026')
	assert.equal((await status.textContent()).trim(), 'Fecha elegida: 2026-12-10')
	assert.equal(await valueOf(page, 'birthday'), '2026-12-10')
	// The arrows, Backspace and the label.
	await page.keyboard.press('ArrowLeft')
	await page.keyboard.press('ArrowUp')
	assert.equal(await valueOf(page, 'birthday'), '2026-01-10', 'December goes round to January')
	await page.keyboard.press('ArrowDown')
	await page.keyboard.press('Backspace')
	await page.keyboard.press('Backspace')
	await page.keyboard.press('Backspace')
	assert.equal(await focusedSegment(page), 'day', 'Backspace in an empty segment goes back')
	assert.equal(await valueOf(page, 'birthday'), '')
	await page.keyboard.type('1012')
	await page.keyboard.press('Tab')
	assert.equal(await valueOf(page, 'birthday'), '2026-12-10')

	// Open: the focus enters the calendar, on the date of the field.
	await trigger.click()
	await dialog.waitFor({ state: 'visible' })
	await page.waitForFunction(() => globalThis.document.querySelector('button[aria-haspopup="dialog"][aria-label="Elegir fecha"]')?.getAttribute('aria-expanded') === 'true')
	assert.equal(await focusedDate(page), '2026-12-10')
	assert.equal((await dialog.locator('[aria-live="polite"]').textContent()).trim(), 'diciembre de 2026')

	// Esc closes it and the focus goes back to the button.
	await page.keyboard.press('Escape')
	await dialog.waitFor({ state: 'hidden' })
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.getAttribute('aria-label')), 'Elegir fecha')
	assert.equal(await valueOf(page, 'birthday'), '2026-12-10', 'closing without choosing changes nothing')

	// Open again, move with the keyboard and choose: the field takes the date, the popover closes, the button has the focus.
	await page.keyboard.press('Enter')
	await dialog.waitFor({ state: 'visible' })
	await page.keyboard.press('ArrowRight')
	await page.keyboard.press('ArrowDown')
	await page.keyboard.press('Enter')
	await dialog.waitFor({ state: 'hidden' })
	assert.equal(await shown(group), '18/12/2026')
	assert.equal((await status.textContent()).trim(), 'Fecha elegida: 2026-12-18')
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.getAttribute('aria-label')), 'Elegir fecha')

	// A pasted date fills the field, and the calendar opens on its month.
	await day.click()
	await page.evaluate(() => {
		const data = new globalThis.DataTransfer()
		data.setData('text/plain', '02/03/2026')
		globalThis.document.activeElement?.dispatchEvent(new globalThis.ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
	})
	assert.equal(await valueOf(page, 'birthday'), '2026-03-02')
	await trigger.click()
	await dialog.waitFor({ state: 'visible' })
	assert.equal((await dialog.locator('[aria-live="polite"]').textContent()).trim(), 'marzo de 2026')
	// A click outside closes it too, with the pointer.
	await page.mouse.click(5, 5)
	await dialog.waitFor({ state: 'hidden' })

	assert.deepEqual(errors, [])
	await page.close()
})

test('UIDatePicker on /components/date-picker: limits, two months, a form and a phone', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	const errors = []
	const page = await openPage(browser, `${origin}/components/date-picker`, errors)
	await hydrated(page)

	// min, max, isDisabled and two months, with `today` set.
	await page.locator('button[data-date-picker-trigger]').nth(1).click()
	const dialog = page.getByRole('dialog', { name: 'Calendario' })
	await dialog.waitFor({ state: 'visible' })
	assert.equal(await dialog.locator('table[role="grid"]').count(), 2)
	assert.equal(await focusedDate(page), '2026-12-04', 'today, with no date in the field')
	assert.equal(await dialog.locator('button[data-date="2026-12-05"]:not([data-outside])').getAttribute('aria-disabled'), 'true')
	assert.equal(await dialog.locator('button[data-date="2026-12-03"]').getAttribute('aria-disabled'), 'true', 'before min')
	await dialog.locator('button[data-date="2026-12-07"]').click()
	await dialog.waitFor({ state: 'hidden' })
	assert.equal(await valueOf(page, 'delivery'), '2026-12-07')

	// A date before `min`, typed, says why when the focus leaves.
	const delivery = page.getByRole('group', { name: 'Entrega', exact: true })
	await delivery.getByRole('spinbutton', { name: 'Año' }).click()
	await page.keyboard.type('2025')
	await page.keyboard.press('Tab')
	await page.keyboard.press('Tab')
	assert.equal(await delivery.getAttribute('aria-invalid'), 'true')
	assert.match((await page.getByRole('alert').filter({ hasText: 'Escribe una fecha a partir del' }).textContent()) ?? '', /4 de diciembre de 2026/)

	// The form: empty, it is refused and the field says why; with a date chosen in the calendar it goes.
	const form = page.locator('#date-picker-form')
	await form.getByRole('button', { name: 'Enviar', exact: true }).click()
	assert.equal((await page.locator('#date-picker-sent').textContent()).trim(), 'Aún no se ha enviado.', 'the validation stopped the submit')
	assert.equal(await focusedSegment(page), 'day', 'the field to fix takes the focus')
	assert.equal((await form.getByRole('alert').textContent()).trim(), 'Escribe una fecha.')
	await form.locator('button[data-date-picker-trigger]').click()
	await dialog.waitFor({ state: 'visible' })
	await page.keyboard.press('Enter')
	await dialog.waitFor({ state: 'hidden' })
	const chosen = await valueOf(page, 'trip')
	assert.match(chosen, /^\d{4}-\d{2}-\d{2}$/)
	assert.equal(await form.getByRole('alert').count(), 0)
	await form.getByRole('button', { name: 'Enviar', exact: true }).click()
	assert.equal((await page.locator('#date-picker-sent').textContent()).trim(), `Enviado: trip=${chosen}`)

	assert.deepEqual(errors, [])
	await page.close()

	// A phone has the same field and the button.
	const phone = await openPage(browser, `${origin}/components/date-picker`, [], { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
	await hydrated(phone)
	assert.equal(await phone.locator('button[data-date-picker-trigger]').first().isVisible(), true)
	assert.equal(await phone.locator('[data-segment="day"]').first().getAttribute('inputmode'), 'numeric')
	await phone.close()
})
