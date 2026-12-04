import assert from 'node:assert/strict'
import test from 'node:test'

import { startDemo } from './helpers/demo.mjs'

/** The page of the browser, with the errors that the test must not see. */
async function openPage(browser, url, errors) {
	const page = await browser.newPage({ viewport: { width: 1280, height: 1400 } })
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

/** The day button of a date inside a calendar; the one of the month itself, not of a neighbor. */
const day = (calendar, date) => calendar.locator(`button[data-date="${date}"]:not([data-outside])`)

/** The date of the element that has the focus. */
const focusedDate = (page) => page.evaluate(() => globalThis.document.activeElement?.getAttribute('data-date') ?? null)

test('UICalendar on /components/calendar: the server paints the month of `today`, and without one an empty grid', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	// Without JavaScript: the month of `today` is in the HTML; the calendar that does not know its month waits empty and busy.
	const ssr = await browser.newPage({ javaScriptEnabled: false })
	await ssr.goto(`${origin}/components/calendar`)
	const limited = ssr.getByRole('group', { name: 'Calendario con límites', exact: true })
	assert.equal((await limited.getByRole('grid').getAttribute('aria-labelledby')) !== null, true)
	assert.equal((await limited.locator('[aria-live="polite"]').first().textContent()).trim(), 'diciembre de 2026')
	assert.deepEqual(await limited.locator('thead th').evaluateAll((cells) => cells.map((cell) => cell.textContent.trim())), ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'], 'Monday first in Spanish')
	assert.equal(await limited.locator('thead th').first().getAttribute('abbr'), 'lunes')
	const today = limited.locator('button[aria-current="date"]')
	assert.equal(await today.getAttribute('data-date'), '2026-12-04')
	assert.equal(await today.getAttribute('aria-label'), 'viernes, 4 de diciembre de 2026')
	assert.equal(await limited.locator('button[data-date="2026-11-30"]').getAttribute('data-outside'), 'true', 'the neighbor that completes the week')
	assert.equal(await limited.locator('button[data-date]').count(), 42, 'six weeks, the neighbors included')
	const empty = ssr.locator('#calendar-single')
	assert.equal(await empty.getAttribute('aria-busy'), 'true')
	assert.equal(await empty.locator('button[data-date]').count(), 0)
	await ssr.close()

	// The English page: Sunday first.
	const english = await browser.newPage({ javaScriptEnabled: false })
	await english.goto(`${origin}/en/components/calendar`)
	const group = english.getByRole('group', { name: 'Calendar with limits', exact: true })
	assert.deepEqual(await group.locator('thead th').evaluateAll((cells) => cells.map((cell) => cell.textContent.trim())), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])
	assert.equal((await group.locator('[aria-live="polite"]').first().textContent()).trim(), 'December 2026')
	await english.close()
})

test('UICalendar on /components/calendar: the keyboard moves through the grid, and Enter chooses and releases a date', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	const errors = []
	const page = await openPage(browser, `${origin}/components/calendar`, errors)
	const calendar = page.locator('#calendar-month')
	const status = page.locator('#calendar-month-status')
	await page.waitForFunction(() => !globalThis.document.querySelector('#calendar-month button[disabled]'))

	// A single stop for Tab: today, the one date with tabindex 0, and it is the first thing the keyboard finds in the grid.
	assert.deepEqual(await calendar.locator('button[data-date][tabindex="0"]').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-date'))), ['2026-12-04'])
	await day(calendar, '2026-12-04').focus()
	assert.equal(await focusedDate(page), '2026-12-04')

	await page.keyboard.press('ArrowRight')
	assert.equal(await focusedDate(page), '2026-12-05')
	await page.keyboard.press('ArrowDown')
	assert.equal(await focusedDate(page), '2026-12-12')
	await page.keyboard.press('ArrowLeft')
	await page.keyboard.press('ArrowUp')
	assert.equal(await focusedDate(page), '2026-12-04')
	// The roving stop follows the focus.
	assert.deepEqual(await calendar.locator('button[data-date][tabindex="0"]').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-date'))), ['2026-12-04'])
	await page.keyboard.press('ArrowRight')
	assert.deepEqual(await calendar.locator('button[data-date][tabindex="0"]').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-date'))), ['2026-12-05'])
	await page.keyboard.press('ArrowLeft')

	// Home and End: the week starts on Monday in Spanish; December 4, 2026 is a Friday.
	await page.keyboard.press('Home')
	assert.equal(await focusedDate(page), '2026-11-30')
	assert.equal((await status.textContent()).trim(), 'Mes visible: 2026-12', 'a neighbor that is on screen does not change the month')
	assert.deepEqual(await calendar.locator('button[data-date][tabindex="0"]').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-date'))), ['2026-11-30'], 'and it is the stop')
	await page.keyboard.press('End')
	assert.equal(await focusedDate(page), '2026-12-06')

	// PageDown and PageUp: a month, with the day clamped to the length of the month; the view follows the focus.
	await page.keyboard.press('PageDown')
	assert.equal(await focusedDate(page), '2027-01-06')
	assert.equal((await status.textContent()).trim(), 'Mes visible: 2027-01')
	assert.equal((await calendar.locator('[aria-live="polite"]').textContent()).trim(), 'enero de 2027')
	// `max` is 2027-01-20: Shift+PageDown, a year ahead, stops there.
	await page.keyboard.press('Shift+PageDown')
	assert.equal(await focusedDate(page), '2027-01-20')
	await page.keyboard.press('PageUp')
	await page.keyboard.press('PageUp')
	await page.keyboard.press('PageUp')
	// `min` is 2026-11-15: the focus never leaves the limits.
	assert.equal(await focusedDate(page), '2026-11-15')
	assert.equal((await status.textContent()).trim(), 'Mes visible: 2026-11')
	assert.equal(await page.locator('#calendar-month button[aria-label="Mes anterior"]').isDisabled(), true, 'nothing before min')

	// A date before min is a stop of the grid but cannot be chosen.
	await page.keyboard.press('ArrowLeft')
	assert.equal(await focusedDate(page), '2026-11-15', 'the arrow cannot cross min')
	await day(calendar, '2026-11-14').click({ force: true })
	assert.equal(await calendar.locator('[aria-selected="true"]').count(), 0)

	// Enter chooses; the cell says so, and Enter again releases it.
	await day(calendar, '2026-11-15').focus()
	await page.keyboard.press('ArrowRight')
	await page.keyboard.press('Enter')
	assert.equal(await calendar.locator('td[aria-selected="true"] button').getAttribute('data-date'), '2026-11-16')
	assert.equal(await day(calendar, '2026-11-16').getAttribute('data-selected'), 'true')
	assert.equal(await focusedDate(page), '2026-11-16', 'choosing keeps the focus')
	await page.keyboard.press('Space')
	assert.equal(await calendar.locator('[aria-selected="true"]').count(), 0)

	// The button of the next month and the controlled month: the page can move the calendar.
	await page.locator('#calendar-january').click()
	assert.equal((await status.textContent()).trim(), 'Mes visible: 2027-01')
	assert.equal(await page.locator('#calendar-month button[aria-label="Mes siguiente"]').isDisabled(), true, 'nothing after max')
	await page.locator('#calendar-month button[aria-label="Mes anterior"]').click()
	assert.equal((await status.textContent()).trim(), 'Mes visible: 2026-12')

	assert.deepEqual(errors, [])
	await page.close()
})

test('UICalendar on /components/calendar: range, two months and several dates', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	const errors = []
	const page = await openPage(browser, `${origin}/components/calendar`, errors)
	const range = page.locator('#calendar-range')
	const status = page.locator('#calendar-range-status')
	await page.waitForFunction(() => !globalThis.document.querySelector('#calendar-range button[disabled]'))

	assert.equal(await range.locator('table[role="grid"]').count(), 2, 'two months')
	assert.equal(await range.locator('table[role="grid"]').first().getAttribute('aria-multiselectable'), 'true')
	const first = (await range.locator('[aria-live="polite"]').first().textContent()).trim()
	const second = (await range.locator('[aria-live="polite"]').last().textContent()).trim()
	assert.notEqual(first, second)
	const month = await range.locator('table[role="grid"]').first().locator('button[data-date]:not([data-outside])').first().getAttribute('data-date')
	const prefix = month.slice(0, 8)

	// The first click is the start: not a complete range, so no change yet.
	await day(range, `${prefix}10`).click()
	assert.equal(await day(range, `${prefix}10`).getAttribute('data-selected'), 'true')
	assert.equal((await status.textContent()).trim(), 'Sin rango aplicado.')
	// While the end is chosen, the range previews under the pointer.
	await day(range, `${prefix}13`).hover()
	assert.equal(await day(range, `${prefix}11`).locator('xpath=..').getAttribute('data-range'), 'middle')
	assert.equal(await day(range, `${prefix}13`).locator('xpath=..').getAttribute('data-range'), 'end')
	await day(range, `${prefix}13`).click()
	assert.equal((await status.textContent()).trim(), `Rango aplicado: ${prefix}10 → ${prefix}13`)
	assert.equal(await range.locator('td[aria-selected="true"]').count(), 2)
	assert.equal(await range.locator('td[data-range]').count(), 4, 'the band: start, two in between and end')

	// A second click before the start starts over; one that makes more than maxDays (14) does too.
	await day(range, `${prefix}05`).click()
	assert.equal(await range.locator('td[aria-selected="true"]').count(), 1)
	await day(range, `${prefix}05`).press('ArrowDown')
	await day(range, `${prefix}12`).click()
	assert.equal((await status.textContent()).trim(), `Rango aplicado: ${prefix}05 → ${prefix}12`)
	await day(range, `${prefix}01`).click()
	await day(range, `${prefix}20`).click()
	assert.equal(await range.locator('td[aria-selected="true"]').count(), 1, '20 days is more than 14: the 20th starts a new range')
	assert.equal(await day(range, `${prefix}20`).getAttribute('data-selected'), 'true')
	assert.equal((await status.textContent()).trim(), `Rango aplicado: ${prefix}05 → ${prefix}12`, 'change did not come')

	// Several dates, and the weekends cannot be chosen.
	const multiple = page.locator('#calendar-multiple')
	await page.waitForFunction(() => !globalThis.document.querySelector('#calendar-multiple button[disabled]'))
	const monday = await multiple.locator('tbody tr').nth(1).locator('button[data-date]').nth(0).getAttribute('data-date')
	const saturday = await multiple.locator('tbody tr').nth(1).locator('button[data-date]').nth(5).getAttribute('data-date')
	assert.equal(await multiple.locator(`button[data-date="${saturday}"]`).getAttribute('aria-disabled'), 'true')
	await multiple.locator(`button[data-date="${saturday}"]`).click({ force: true })
	assert.equal((await page.locator('#calendar-multiple-status').textContent()).trim(), 'Fechas elegidas: 0')
	await multiple.locator(`button[data-date="${monday}"]`).click()
	await multiple.locator('tbody tr').nth(2).locator('button[data-date]').nth(1).click()
	assert.equal((await page.locator('#calendar-multiple-status').textContent()).trim(), 'Fechas elegidas: 2')
	assert.equal(await multiple.locator('td[aria-selected="true"]').count(), 2)

	assert.deepEqual(errors, [])
	await page.close()
})
