import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'

import { observeVitals } from '../src/app/runtime/monitoring.ts'
import { CLIENT_VITALS_PATH, VITALS_META_NAME } from '../src/shared/monitoring.ts'

// The browser half of MEEKO_MONITORING_SAMPLE: with the meta of the server, one beacon with the Web
// Vitals of the page load once the page is hidden.

type Entry = Partial<PerformanceEntry> & Record<string, unknown>

/** A page whose browser has recorded `entries` by type, with the sample of its meta, and its beacons. */
function pageWith(entries: Record<string, readonly Entry[]>, sample?: string) {
	const browser = new HappyWindow({ url: 'https://example.test/products/1?token=secret' })
	if (sample !== undefined) browser.document.head.innerHTML = `<meta name="${VITALS_META_NAME}" content="${sample}">`
	const beacons: { url: string; body: Blob }[] = []
	Object.defineProperty(browser.navigator, 'sendBeacon', { value: (url: string, body: Blob) => beacons.push({ url, body }) > 0 })
	class Observer {
		static supportedEntryTypes = Object.keys(entries)
		private type = ''
		observe(options: { type: string }) {
			this.type = options.type
		}
		takeRecords() {
			return [...(entries[this.type] ?? [])]
		}
		disconnect() {}
	}
	Object.defineProperty(browser, 'PerformanceObserver', { value: Observer })
	const hide = () => {
		Object.defineProperty(browser.document, 'visibilityState', { configurable: true, value: 'hidden' })
		browser.document.dispatchEvent(new browser.Event('visibilitychange'))
	}
	return { browser: browser as unknown as Window & typeof globalThis, beacons, hide }
}

const recorded = {
	'largest-contentful-paint': [{ startTime: 400 }, { startTime: 900 }],
	'layout-shift': [
		{ startTime: 100, value: 0.05, hadRecentInput: false },
		{ startTime: 600, value: 0.07, hadRecentInput: false },
		{ startTime: 700, value: 0.9, hadRecentInput: true },
		{ startTime: 5000, value: 0.02, hadRecentInput: false },
	],
	event: [
		{ interactionId: 1, duration: 80 },
		{ interactionId: 1, duration: 120 },
		{ interactionId: 2, duration: 56 },
		{ interactionId: 0, duration: 900 },
	],
}

test('a hidden page sends once its last LCP, its worst burst of shifts and its slowest interaction, by route', async () => {
	const { browser, beacons, hide } = pageWith(recorded, '0.5')

	await observeVitals(browser, '/products/[id]', () => 0.4)
	hide()
	browser.dispatchEvent(new browser.Event('pagehide'))

	assert.equal(beacons.length, 1)
	assert.equal(beacons[0]!.url, CLIENT_VITALS_PATH)
	const { cls, ...vitals } = JSON.parse(await beacons[0]!.body.text()) as Record<string, number>
	assert.deepEqual(vitals, { route: '/products/[id]', lcp: 900, inp: 120 })
	assert.equal(cls!.toFixed(2), '0.12')
})

for (const { title, sample, route, random } of [
	{ title: 'without the meta', sample: undefined, route: '/', random: 0 },
	{ title: 'outside the sample', sample: '0.5', route: '/', random: 0.5 },
	{ title: 'of an error, which has no route', sample: '1', route: undefined, random: 0 },
]) {
	test(`a page ${title} measures nothing`, async () => {
		const { browser, beacons, hide } = pageWith(recorded, sample)

		await observeVitals(browser, route, () => random)
		hide()
		await setImmediate()

		assert.equal(beacons.length, 0)
	})
}
