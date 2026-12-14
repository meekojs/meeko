import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { startDevServer } from '../../../scripts/test-support/dev-server.ts'
import { launchBrowser } from './helpers/browser.mjs'
import { prepareDemo } from './helpers/demo.mjs'

const demo = fileURLToPath(new URL('../../../apps/ui/', import.meta.url))
const cli = fileURLToPath(new URL('../../meeko/dist/cli.js', import.meta.url))

/** The space between two boxes of the page, one above the other. */
const space = (above, below) => below.y - (above.y + above.height)
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) <= 1, `${message}: ${actual}, expected ${expected}`)

test('UIFieldGroup aligns the controls of a row, separates its legend and reaches the edges of its card', { timeout: 150_000 }, async (context) => {
	await prepareDemo()
	const { origin, stop } = await startDevServer({ root: demo, cli, path: '/components/field-group', startupTimeout: 75_000 })
	context.after(stop)
	const browser = await launchBrowser()
	context.after(() => browser.close())
	const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
	await page.goto(`${origin}/components/field-group`, { waitUntil: 'networkidle' })
	const box = (selector) => page.locator(selector).boundingBox()

	await context.test('a label of several lines leaves the controls of its row at the same height', async () => {
		const gap = space(await box('#group-name-label'), await box('#group-name'))
		const rows = space(await box('#group-name'), await box('#group-topic-label'))
		await page.locator('#group-name-label').evaluate((label) => (label.textContent = 'Nombre completo tal y como aparece en el documento de identidad de la persona '.repeat(2)))
		const [longLabel, shortLabel, name, email] = await Promise.all(['#group-name-label', '#group-email-label', '#group-name', '#group-email'].map(box))
		assert.ok(longLabel.height > shortLabel.height * 1.5, 'the label takes several lines')
		near(email.y, name.y, 'top of the controls')
		near(space(shortLabel, email), gap, 'the short label stays next to its control')
		near(space(name, await box('#group-topic-label')), rows, 'the space between rows does not change')
	})

	await context.test('a child that is not a field keeps its height and does not push the label of its row', async () => {
		const gap = space(await box('#group-email-label'), await box('#group-email'))
		const rows = space(await box('#group-email'), await box('#group-topic-label'))
		await page.locator('#group-name-label').evaluate((label) => {
			const child = globalThis.document.createElement('div')
			child.id = 'tall-child'
			child.style.minHeight = '10px'
			child.innerHTML = '<div style="height: 200px"></div>'
			label.parentElement.replaceWith(child)
		})
		near(space(await box('#group-email-label'), await box('#group-email')), gap, 'label and control together')
		near(space(await box('#tall-child'), await box('#group-topic-label')), rows, 'the space between rows does not change')
	})

	await context.test('a legend without a description keeps the gap of the group', async () => {
		const group = page.locator('fieldset:has(> div #group-locked-a)')
		const [legend, first, second] = await Promise.all([group.locator('legend').boundingBox(), box('#group-locked-a-label'), box('#group-locked-b-label')])
		near(space(legend, first), space(await box('#group-locked-a'), second), 'space under the legend')
	})

	await context.test('the divided rows of a card reach its edges', async () => {
		// The example has its card inside the one that frames the preview.
		const card = page.locator('section[class~="group/card"] section[class~="group/card"]').first()
		const edges = await card.evaluate((element) => {
			const outer = element.getBoundingClientRect()
			const inner = element.firstElementChild.firstElementChild.getBoundingClientRect()
			return [inner.top - outer.top, outer.bottom - inner.bottom, inner.left - outer.left, outer.right - inner.right]
		})
		for (const edge of edges) near(edge, 1, 'only the border is left')
	})
})
