import assert from 'node:assert/strict'
import test from 'node:test'

import { startDemo } from './helpers/demo.mjs'

const group = (page) => page.getByRole('radiogroup', { name: 'Colores de la marca' })

test('UIColorInput: swatches, the picker and the clear button keep the model, the keyboard and a form in step', { timeout: 120_000 }, async (context) => {
	const { browser, origin } = await startDemo(context)

	// Without JavaScript the markup already has the named swatches and the value as text.
	const ssr = await browser.newPage({ javaScriptEnabled: false })
	await ssr.goto(`${origin}/components/color-input`)
	assert.equal(await group(ssr).getByRole('radio').count(), 4)
	assert.equal(await group(ssr).getByRole('radio', { name: 'Crema' }).isChecked(), true)
	await ssr.close()

	const page = await browser.newPage({ viewport: { width: 1000, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' })
	const errors = []
	page.on('pageerror', (error) => errors.push(error.message))
	page.on('console', (message) => {
		if (message.type() === 'error') errors.push(message.text())
	})
	await page.goto(`${origin}/components/color-input`, { waitUntil: 'networkidle' })
	const status = page.locator('#color-model')
	const picker = page.locator('#color-brand')
	const hidden = page.locator('input[type="hidden"][name="brand"]')

	// A swatch sets the model, the picker, the text and the value that a form sends.
	await group(page).getByRole('radio', { name: 'Tinta' }).click()
	assert.match(await status.innerText(), /#1b3a4b/)
	assert.equal(await picker.inputValue(), '#1b3a4b')
	assert.equal(await hidden.inputValue(), '#1b3a4b')
	assert.equal(await page.locator('label', { has: picker }).innerText(), '#1b3a4b')

	// The arrows of the keyboard move through the swatches, and Tab goes through the group in one stop.
	await group(page).getByRole('radio', { name: 'Tinta' }).focus()
	await page.keyboard.press('ArrowRight')
	assert.match(await status.innerText(), /#5b7553/)
	assert.equal(await group(page).getByRole('radio', { name: 'Musgo' }).isChecked(), true)
	await page.keyboard.press('Tab')
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.id), 'color-brand', 'the focus leaves the swatches for the picker')

	// A color of the picker is not a swatch: none stays checked, and the model follows it.
	await picker.evaluate((input) => {
		input.value = '#123456'
		input.dispatchEvent(new Event('input', { bubbles: true }))
	})
	assert.match(await status.innerText(), /#123456/)
	assert.equal(await group(page).getByRole('radio', { checked: true }).count(), 0)
	assert.equal(await hidden.inputValue(), '#123456')

	// The model from outside reaches the swatches, and the swatches are no part of a form.
	await page.getByRole('button', { name: 'Poner el verde' }).click()
	assert.equal(await group(page).getByRole('radio', { name: 'Musgo' }).isChecked(), true)

	// Clearable: the button empties the color, the text says so, the form sends nothing, and the focus goes to the picker.
	const accent = page.locator('#color-accent')
	const clear = page.locator('[class*="flex-wrap"]:has(#color-accent)').getByRole('button', { name: 'Quitar el color' })
	assert.equal(await accent.inputValue(), '#b5532f')
	await clear.click()
	assert.equal(await page.locator('input[type="hidden"][name="accent"]').inputValue(), '')
	assert.equal(await page.locator('label', { has: accent }).innerText(), 'Sin color')
	assert.equal(await page.evaluate(() => globalThis.document.activeElement?.id), 'color-accent')
	assert.equal(await clear.count(), 0, 'nothing to clear')

	assert.deepEqual(errors, [])
	await page.close()
})
