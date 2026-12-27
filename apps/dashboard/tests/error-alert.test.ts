// The alert to the scheduled task of Claude that fixes the errors, with its request captured.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { alertInterval, createErrorAlert } from '../server/dashboard/error-alert'

const env = { DASHBOARD_ALERT_URL: 'https://api.test/routines/trig_1/fire', DASHBOARD_ALERT_TOKEN: 'secret-token' }

/** An alert with a clock and the requests and warnings that it made. */
function alertWith(respond: () => Promise<Response> = async () => new Response('{}')) {
	const requests: { url: string; init: RequestInit }[] = []
	const warnings: string[] = []
	const clock = { now: 0 }
	const capture = (async (url: RequestInfo | URL, init?: RequestInit) => {
		requests.push({ url: String(url), init: init! })
		return respond()
	}) as typeof fetch
	const alert = createErrorAlert(env, { fetch: capture, now: () => clock.now, warn: (message) => warnings.push(message) })
	return { alert, clock, requests, warnings }
}

test('an error that opens starts the task, with the project and how many as its only data', () => {
	const { alert, requests } = alertWith()

	alert('shop', 2)

	assert.equal(requests.length, 1)
	assert.equal(requests[0]!.url, env.DASHBOARD_ALERT_URL)
	assert.equal(new Headers(requests[0]!.init.headers).get('authorization'), 'Bearer secret-token')
	assert.deepEqual(JSON.parse(String(requests[0]!.init.body)), { text: '2 new or reopened error(s) in shop. Read them with list_errors.' })
})

test('a batch that opens no error sends no alert', () => {
	const { alert, requests } = alertWith()

	alert('shop', 0)

	assert.equal(requests.length, 0)
})

test('a flood of new errors sends one alert per interval', () => {
	const { alert, clock, requests } = alertWith()

	for (const time of [0, 1, alertInterval - 1, alertInterval]) {
		clock.now = time
		alert('shop', 1)
	}

	assert.equal(requests.length, 2)
})

for (const { title, respond, warning } of [
	{ title: 'is refused', respond: async () => new Response('secret-token', { status: 429 }), warning: '[dashboard] the error alert was refused: HTTP 429' },
	{ title: 'does not arrive', respond: () => Promise.reject(new TypeError('secret-token')), warning: '[dashboard] the error alert failed: TypeError' },
]) {
	test(`an alert that ${title} is only a warning, without its token`, async () => {
		const { alert, warnings } = alertWith(respond)

		alert('shop', 1)
		await new Promise(setImmediate)

		assert.deepEqual(warnings, [warning])
	})
}

test('without its variables there is no alert', () => {
	assert.doesNotThrow(() => createErrorAlert({}, { fetch: () => assert.fail('it sent a request') })('shop', 1))
})

for (const [title, incomplete] of [
	['only the URL', { DASHBOARD_ALERT_URL: env.DASHBOARD_ALERT_URL }],
	['only the token', { DASHBOARD_ALERT_TOKEN: env.DASHBOARD_ALERT_TOKEN }],
	['a URL that would send the token in clear', { ...env, DASHBOARD_ALERT_URL: 'http://api.test/fire' }],
] as const) {
	test(`the dashboard does not start with ${title}`, () => {
		assert.throws(() => createErrorAlert(incomplete), TypeError)
	})
}
