import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import test from 'node:test'

import type { ClientComponent } from '../src/app/runtime/client.ts'

import { mountClientApp } from '../src/app/runtime/client.ts'
import { MAX_CLIENT_ERRORS_PER_PAGE } from '../src/app/runtime/monitoring.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { createFrameworkHandler } from '../src/server/runtime/framework-render.ts'
import { CLIENT_ERRORS_PATH, MONITORING_META_NAME } from '../src/shared/monitoring.ts'

// The browser half of the monitoring: with the meta that the server writes when it reports errors,
// the page's errors travel to /_meeko/errors by beacon, without the query of the URL.

const home: ClientComponent = { renderWithState: () => ({ html: '<p>home</p>', state: {} }), renderToString: () => '<p>home</p>', hydrateScope: () => () => {} }
const routes = createRouteManifest([{ id: '/', file: 'home.meeko', layouts: [] }])

/** A hydrated page of `/?token=secret`, with or without the monitoring meta, and its beacons. */
async function mountedPage(t: test.TestContext, monitored: boolean) {
	const handler = createFrameworkHandler({ routes, loadPage: async () => home, clientEntry: '/client.js', document: { head: monitored ? `<meta name="${MONITORING_META_NAME}" content="${CLIENT_ERRORS_PATH}">` : '' } })
	const browser = new HappyWindow({ url: 'https://example.test/?token=secret' })
	browser.document.write(await (await handler(new Request('https://example.test/', { headers: { accept: 'text/html' } }))).text())
	const beacons: Array<{ url: string; body: Blob }> = []
	Object.defineProperty(browser.navigator, 'sendBeacon', { value: (url: string, body: Blob) => beacons.push({ url, body }) > 0 })
	t.mock.method(console, 'error', () => {})
	await mountClientApp({ routes, root: browser.document.getElementById('app') as unknown as Element, payload: browser.document.getElementById('meeko-payload')!.textContent!, loadPage: async () => home, browser: browser as unknown as Window })
	const fail = (error: Error) => browser.dispatchEvent(new browser.ErrorEvent('error', { cancelable: true, error, message: error.message, filename: 'https://example.test/app.js' }))
	const reject = (reason: unknown) => {
		const event = new browser.Event('unhandledrejection', { cancelable: true })
		Object.defineProperty(event, 'reason', { value: reason })
		browser.dispatchEvent(event)
	}
	return { beacons, fail, reject }
}

test('an uncaught error of a monitored page is sent to the server without the query, and still logged', async (t) => {
	const { beacons, fail } = await mountedPage(t, true)

	fail(new TypeError('x is undefined'))

	assert.equal(beacons.length, 1)
	assert.equal(beacons[0]!.url, CLIENT_ERRORS_PATH)
	const { name, message, path } = JSON.parse(await beacons[0]!.body.text()) as Record<string, unknown>
	assert.deepEqual({ name, message, path }, { name: 'TypeError', message: 'x is undefined', path: '/' })
	assert.equal((console.error as unknown as { mock: { callCount(): number } }).mock.callCount(), 1)
})

test('a page without the meta sends nothing', async (t) => {
	const { beacons, fail } = await mountedPage(t, false)

	fail(new TypeError('x is undefined'))

	assert.equal(beacons.length, 0)
})

test(`a page sends at most ${MAX_CLIENT_ERRORS_PER_PAGE} errors`, async (t) => {
	const { beacons, fail } = await mountedPage(t, true)

	for (let index = 0; index < MAX_CLIENT_ERRORS_PER_PAGE + 5; index++) fail(new Error(`failure ${index}`))

	assert.equal(beacons.length, MAX_CLIENT_ERRORS_PER_PAGE)
})

/** An error as `browser` throws it: V8 repeats the message before the frames, WebKit does not. */
const thrown = (message: string, stack: string): Error => Object.assign(new Error(message), { stack })

const injected = [
	['the reader mode of Firefox for iOS', thrown("undefined is not an object (evaluating 'window.__firefox__.reader')", 'global code@https://example.test/:1:19')],
	['the in-app browser of an Android app', thrown('Error invoking postMessage: Java object is gone', 'Error: Error invoking postMessage: Java object is gone\n    at sendDataToNative (iabjs://navigation_performance_logger_android:1:11722)')],
	['a Chromium extension', thrown('boom', 'Error: boom\n    at chrome-extension://abcdef/content.js:1:20')],
	['a Safari extension', thrown('boom', 'run@webkit-masked-url://hidden/:3:15')],
] as const

for (const [name, error] of injected) {
	test(`an error of code that the page did not load is not sent: ${name}`, async (t) => {
		const { beacons, fail } = await mountedPage(t, true)

		fail(error)

		assert.equal(beacons.length, 0)
	})
}

test('an error of the application that an extension called into is sent', async (t) => {
	const { beacons, fail } = await mountedPage(t, true)

	fail(thrown('boom', 'Error: boom\n    at save (https://example.test/app.js:1:5)\n    at chrome-extension://abcdef/content.js:1:20'))

	assert.equal(beacons.length, 1)
})

test('an unattended AbortError rejection is not sent, but any other rejection is', async (t) => {
	const { beacons, reject } = await mountedPage(t, true)

	reject(new DOMException('This operation was aborted', 'AbortError'))
	reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
	assert.equal(beacons.length, 0)

	reject(new DOMException('The operation timed out', 'TimeoutError'))
	reject(new TypeError('x is undefined'))
	assert.equal(beacons.length, 2)
})

test('an AbortError thrown as an uncaught error is still sent', async (t) => {
	const { beacons, fail } = await mountedPage(t, true)

	fail(Object.assign(new Error('aborted'), { name: 'AbortError' }))

	assert.equal(beacons.length, 1)
})
