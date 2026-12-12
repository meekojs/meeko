import assert from 'node:assert/strict'
import test from 'node:test'

import { startDemo } from './helpers/demo.mjs'

/**
 * The day of the browser. The dates of the test are relative to it and are typed digit by digit, so with the real
 * clock some days went through a valid range on the way to the one under test, and `change` announced it.
 */
const NOW = new Date(2026, 11, 10, 12)

/** The page of the browser, at `NOW`, with the errors that the test must not see. */
async function openPage(browser, url, errors, options = {}) {
	const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, ...options })
	await page.clock.setFixedTime(NOW)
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

/** Writes a date `YYYY-MM-DD` in a field of segments, in the Spanish order: day, month and year. */
async function typeDate(page, field, date) {
	await field.getByRole('spinbutton', { name: 'Día' }).click()
	await page.keyboard.type(`${date.slice(8, 10)}${date.slice(5, 7)}${date.slice(0, 4)}`)
}

test('UIDateRange on /components/date-range: without JavaScript, two named date fields and the button waiting', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	const page = await browser.newPage({ javaScriptEnabled: false })
	await page.goto(`${origin}/components/date-range`)
	const group = page.getByRole('group', { name: 'Periodo', exact: true })
	assert.equal(await page.locator('input[type="date"]').count(), 0, 'no native date fields')
	assert.equal(await group.getByRole('group', { name: 'Desde', exact: true }).count(), 1)
	assert.equal(await group.getByRole('group', { name: 'Hasta', exact: true }).count(), 1)
	assert.equal(await group.locator('button[data-date-range-trigger]').isVisible(), false)
	assert.equal(await page.getByRole('group', { name: 'Periodo de ventas', exact: true }).count(), 1, 'inside UIField, named by the label of the field')
	await page.close()
})

test('UIDateRange on /components/date-range: shortcuts and calendar in a popover, typed dates, the invalid state and change only with a valid range', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)
	const errors = []
	const page = await openPage(browser, `${origin}/components/date-range`, errors)
	const group = page.getByRole('group', { name: 'Periodo', exact: true })
	const from = group.getByRole('group', { name: 'Desde', exact: true })
	const to = group.getByRole('group', { name: 'Hasta', exact: true })
	const value = (name) => group.locator(`input[data-meeko-date-field-value][name="${name}"]`).inputValue()
	const trigger = group.getByRole('button', { name: 'Elegir periodo', exact: true })
	const dialog = page.getByRole('dialog', { name: 'Calendario del periodo' })
	const status = page.locator('#date-range-status')
	const shortcut = (name) => dialog.getByRole('button', { name, exact: true })

	// Once mounted the shortcuts take the local date of the browser.
	const days = await page.evaluate(() => {
		const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
		const now = new Date()
		return { today: iso(now), weekAgo: iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)), longAgo: iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 40)), tomorrow: iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)), first: iso(new Date(now.getFullYear(), now.getMonth(), 1)), second: iso(new Date(now.getFullYear(), now.getMonth(), 2)) }
	})
	await page.waitForFunction(() => globalThis.document.querySelector('#date-range-demo button[data-date-range-trigger]')?.checkVisibility({ visibilityProperty: true }))
	assert.equal((await status.textContent()).trim(), 'Sin rango aplicado.')

	// A shortcut fills both dates, closes the popover, gives the focus back to the button and emits change once.
	await trigger.click()
	await dialog.waitFor({ state: 'visible' })
	assert.equal(await dialog.getByRole('grid').count(), 2, 'two months on a wide screen')
	await shortcut('7 días').click()
	await dialog.waitFor({ state: 'hidden' })
	assert.equal(await value('desde'), days.weekAgo)
	assert.equal(await value('hasta'), days.today)
	assert.equal((await status.textContent()).trim(), `Rango aplicado: ${days.weekAgo} → ${days.today} (1)`)
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.hasAttribute('data-date-range-trigger')), true)
	await page.keyboard.press('Enter')
	await dialog.waitFor({ state: 'visible' })
	assert.equal(await shortcut('7 días').getAttribute('aria-pressed'), 'true')
	assert.equal(await shortcut('Hoy').getAttribute('aria-pressed'), 'false')
	await shortcut('7 días').click()
	assert.match((await status.textContent()).trim(), /\(1\)$/, 'the same range again emits nothing')

	// From after To: both dates invalid and described by the message; change does not come.
	await typeDate(page, from, days.tomorrow)
	const alert = group.getByRole('alert')
	assert.equal((await alert.textContent()).trim(), 'La fecha «Desde» no puede ser posterior a la fecha «Hasta».')
	const errorId = await alert.getAttribute('id')
	for (const field of [from, to]) {
		assert.equal(await field.getAttribute('aria-invalid'), 'true')
		assert.equal(await field.getByRole('spinbutton', { name: 'Día' }).getAttribute('aria-describedby'), errorId)
	}
	assert.match((await status.textContent()).trim(), /\(1\)$/)

	// Longer than maxDays (31).
	await typeDate(page, from, days.longAgo)
	assert.equal((await alert.textContent()).trim(), 'El rango no puede tener más de 31 días.')
	assert.match((await status.textContent()).trim(), /\(1\)$/)

	// A valid range typed by hand: the message goes and change carries it.
	await typeDate(page, from, days.today)
	assert.equal(await group.getByRole('alert').count(), 0)
	assert.equal(await from.getAttribute('aria-invalid'), null)
	// Each segment that completes a valid range announces it, as the native field did: the count depends on the dates.
	const typed = /^Rango aplicado: (\S+) → (\S+) \((\d+)\)$/.exec((await status.textContent()).trim())
	assert.deepEqual(typed?.slice(1, 3), [days.today, days.today])
	const count = Number(typed[3])
	assert.ok(count >= 2)

	// A range chosen in the calendar: the first click is the start, the second the end, and the popover closes.
	await trigger.click()
	await dialog.waitFor({ state: 'visible' })
	await dialog.locator(`button[data-date="${days.first}"]:not([data-outside])`).click()
	assert.equal(await value('hasta'), '', 'the first click starts a new range')
	await dialog.locator(`button[data-date="${days.second}"]:not([data-outside])`).click()
	await dialog.waitFor({ state: 'hidden' })
	assert.equal(await value('desde'), days.first)
	assert.equal(await value('hasta'), days.second)
	assert.equal((await status.textContent()).trim(), `Rango aplicado: ${days.first} → ${days.second} (${count + 1})`)

	// An emptied date empties the model without emitting, and a missing date is not an error.
	await to.getByRole('spinbutton', { name: 'Año' }).click()
	await page.keyboard.press('Delete')
	assert.equal(await value('hasta'), '')
	assert.match((await status.textContent()).trim(), new RegExp(`\\(${count + 1}\\)$`))
	assert.deepEqual(await group.getByRole('alert').allTextContents(), [])

	assert.deepEqual(errors, [])
	await page.close()

	// On a phone the popover shows one month.
	const phone = await openPage(browser, `${origin}/components/date-range`, [], { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
	await phone.waitForFunction(() => globalThis.document.querySelector('#date-range-demo button[data-date-range-trigger]')?.checkVisibility({ visibilityProperty: true }))
	await phone.locator('#date-range-demo button[data-date-range-trigger]').click()
	const small = phone.getByRole('dialog', { name: 'Calendario del periodo' })
	await small.waitFor({ state: 'visible' })
	assert.equal(await small.getByRole('grid').count(), 1)
	await phone.close()
})
