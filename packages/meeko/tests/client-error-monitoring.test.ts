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
	return { beacons, fail }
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
