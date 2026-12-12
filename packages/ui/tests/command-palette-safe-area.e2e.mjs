import assert from 'node:assert/strict'
import test from 'node:test'

import { launchBrowser, skipUnlessChromium } from './helpers/browser.mjs'
import { createNativeApp } from './helpers/native-app.mjs'

/** An iPhone in landscape with a notch: the safe area takes room on every side. */
const insets = { top: 47, bottom: 34, left: 59, right: 59 }
const viewport = { width: 667, height: 375 }

// The safe area of a device is set with a command of the DevTools protocol: no other engine offers it.
test('the command palette stays inside the safe area of the device', { timeout: 180_000, skip: skipUnlessChromium('the safe area is emulated with the DevTools protocol') }, async (t) => {
	const { origin } = await createNativeApp(t)
	const browser = await launchBrowser()
	t.after(() => browser.close())
	const page = await browser.newPage({ viewport })
	const errors = []
	page.on('pageerror', (error) => errors.push(error.message))
	await page.goto(origin, { waitUntil: 'networkidle' })
	await page.waitForFunction(() => globalThis.performance.getEntriesByName('meeko-hydration').length > 0)
	const session = await page.context().newCDPSession(page)

	async function box() {
		await page.locator('#open-actions').click()
		const dialog = page.getByRole('dialog', { name: 'Acciones', exact: true })
		await dialog.waitFor()
		await page.evaluate(() =>
			Promise.all(
				globalThis.document
					.querySelector('dialog[open]')
					.getAnimations()
					.map((animation) => animation.finished.catch(() => {})),
			),
		)
		const rectangle = await dialog.boundingBox()
		await page.keyboard.press('Escape')
		await dialog.waitFor({ state: 'detached' })
		return rectangle
	}

	const free = await box()
	assert.ok(free.x < insets.left && free.y < insets.top, 'without a safe area it would sit under the notch: the test can fail')
	await session.send('Emulation.setSafeAreaInsetsOverride', { insets })
	const safe = await box()
	assert.ok(safe.x >= insets.left && safe.x + safe.width <= viewport.width - insets.right, `the sides stay out of the notch: ${JSON.stringify(safe)}`)
	assert.ok(safe.y >= insets.top && safe.y + safe.height <= viewport.height - insets.bottom, `the top and the bottom stay out of the status bar and the home indicator: ${JSON.stringify(safe)}`)
	assert.deepEqual(errors, [])
})
