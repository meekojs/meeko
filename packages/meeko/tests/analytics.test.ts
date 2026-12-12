import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import test from 'node:test'

import type { AnalyticsPluginOptions } from '../src/analytics.ts'
import type { PluginApp } from '../src/framework.ts'

import { createAnalytics } from '../src/analytics-server.ts'
import { analyticsPlugin, sendFeedback, trackEvent, valueRange } from '../src/analytics.ts'
import { signal } from '../src/core/reactivity.ts'

// `@meekojs/meeko/analytics`: what the browser sends and how the collection fails. The tables are
// tested against PostgreSQL in packages/docs-content/tests/core-analytics.test.ts.

interface Sent {
	readonly url: string
	readonly headers: Headers
	readonly body: unknown
}

/** A browser at `/orders/7?token=secret` with the plugin running, its route and what it sent. */
async function browserWith(t: test.TestContext, options: AnalyticsPluginOptions = {}, webdriver = false) {
	const browser = new HappyWindow({ url: 'https://example.test/orders/7?token=secret' })
	const globals: Record<string, unknown> = { document: browser.document, location: browser.location, navigator: { webdriver } }
	for (const [name, value] of Object.entries(globals)) {
		const previous = Object.getOwnPropertyDescriptor(globalThis, name)
		Object.defineProperty(globalThis, name, { configurable: true, value })
		t.after(() => (previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)))
	}
	const sent: Sent[] = []
	t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
		sent.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) })
		return new Response(null, { status: 204 })
	})
	const path = signal('/orders/7')
	await analyticsPlugin(options).setup({ side: 'client', route: { path } } as unknown as PluginApp, undefined)
	return { browser, path, sent }
}

test('each page shown counts once, with its path and without its query', async (t) => {
	const { path, sent } = await browserWith(t)

	path.value = '/pricing'
	path.value = '/pricing'

	assert.deepEqual(
		sent.map(({ url, body }) => [url, body]),
		[
			['/api/analytics', { kind: 'view', path: '/orders/7' }],
			['/api/analytics', { kind: 'view', path: '/pricing' }],
		],
	)
})

test('events and answers travel with the CSRF token of a page with a session', async (t) => {
	const { browser, sent } = await browserWith(t, { endpoint: '/api/visits' })
	browser.document.head.innerHTML = '<meta name="meeko-csrf-token" content="token-1">'

	trackEvent('image_resize', { format: 'webp' })
	const received = await sendFeedback({ helpful: false, comment: '  Falta un ejemplo ' })

	assert.equal(received, true)
	assert.deepEqual(
		sent.slice(1).map(({ url, headers, body }) => [url, headers.get('x-meeko-csrf'), body]),
		[
			['/api/visits', 'token-1', { kind: 'event', name: 'image_resize', params: { format: 'webp' } }],
			['/api/visits', 'token-1', { kind: 'feedback', path: '/orders/7', helpful: false, comment: 'Falta un ejemplo' }],
		],
	)
})

for (const { title, options, webdriver, count } of [
	{ title: 'turned off', options: { enabled: false }, webdriver: false, count: 0 },
	{ title: 'in an automated browser', options: {}, webdriver: true, count: 0 },
	{ title: 'in an automated browser that asks to count', options: { automated: true }, webdriver: true, count: 1 },
]) {
	test(`the plugin ${title} sends ${count} views`, async (t) => {
		const { sent } = await browserWith(t, options, webdriver)

		assert.equal(sent.length, count)
	})
}

for (const { value, range } of [
	{ value: 9, range: '<10' },
	{ value: 10, range: '10-100' },
	{ value: 99.9, range: '10-100' },
	{ value: 100, range: '>=100' },
]) {
	test(`valueRange puts ${value} in ${range}`, () => {
		assert.equal(valueRange(value, [10, 100]), range)
	})
}

test('a failing database is reported once, without the values, and never reaches the page', async () => {
	const messages: string[] = []
	const analytics = createAnalytics({ query: () => Promise.reject(new Error('insert failed for ana@example.com')) }, { page: (path) => path, log: (message) => messages.push(message) })
	const context = { request: new Request('https://example.test/api/analytics', { method: 'POST', headers: { 'user-agent': 'Mozilla/5.0' } }) }

	await analytics.collect({ body: { kind: 'view', path: '/' }, context })
	await analytics.collect({ body: { kind: 'view', path: '/' }, context })

	assert.equal(messages.length, 1)
	assert.doesNotMatch(messages[0]!, /ana@example/)
})
