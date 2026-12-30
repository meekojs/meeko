import assert from 'node:assert/strict'
import test from 'node:test'

import type { AppManifest, ErrorReporterOptions } from '../src/framework-server.ts'

import { monitoringObserver } from '../src/app/runtime/monitoring.ts'
import { SocketTransportError } from '../src/app/runtime/socket-error.ts'
import { ApiError, createErrorReporter, createServerApp } from '../src/framework-server.ts'
import { createDetachedPlatform } from '../src/server/runtime/platform.ts'
import { ClientError } from '../src/shared/clients.ts'
import { beacon, monitoringEndpoint as endpoint, monitoredApp, monitoringEnv, recordingFetch } from './helpers/monitoring.ts'

// Monitoring: errors grouped by a fingerprint that survives deploys, sent in batches to the
// endpoint of MEEKO_MONITORING_URL with its key, without ever breaking the request or the host.

function reporter(overrides: Partial<ErrorReporterOptions> = {}) {
	const recorder = recordingFetch()
	return { ...recorder, reporter: createErrorReporter({ endpoint, key: 'secret-key', app: 'shop', release: 'abc123', fetch: recorder.fetch, now: () => 0, ...overrides }) }
}

/** An error thrown by `functionName` in the built chunk `chunk` at `line`. */
/** Frames of the runtime under the application: they change with the path to the error, such as an `await`. */
const syncRuntime = '\n    at Module._compile (node:internal/modules/cjs/loader:1554:14)\n    at Array.forEach (<anonymous>)'
const asyncRuntime = '\n    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)\n    at async Promise.all (index 0)'
/** Bun gives its own frames a position, or `unknown`. */
const bunRuntime = '\n    at parse (unknown)\n    at forEach (native:1:11)\n    at processTicksAndRejections (native:7:39)'

function errorAt(functionName: string, chunk: string, line: number, runtime = syncRuntime): Error {
	const error = new TypeError('Cannot read properties of undefined')
	error.stack = `TypeError: Cannot read properties of undefined\n    at ${functionName} (/srv/app/dist/${chunk}?v=1:${line}:17)\n    at render (/srv/app/dist/server.js:10:3)${runtime}`
	return error
}

test('repeated errors travel once per batch with their count, the app and the key', async () => {
	const { reporter: monitor, sent } = reporter()

	monitor.observe(errorAt('loadUser', 'page-a1B2c3D4.js', 12), 'req-1')
	monitor.observe(errorAt('loadUser', 'page-a1B2c3D4.js', 12), 'req-2')
	monitor.observe(new RangeError('out of range'), 'req-3', { kind: 'unhandledRejection', inRequest: false })
	await monitor.flush()

	assert.equal(sent.length, 1)
	assert.equal(sent[0]!.url, endpoint)
	assert.equal(sent[0]!.authorization, 'Bearer secret-key')
	const { reports, ...meta } = sent[0]!.batch
	assert.deepEqual(meta, { version: 1, app: 'shop', environment: 'production', release: 'abc123', dropped: 0 })
	assert.deepEqual(
		reports.map(({ kind, name, count, requestId }) => ({ kind, name, count, requestId })),
		[
			{ kind: 'request', name: 'TypeError', count: 2, requestId: 'req-2' },
			{ kind: 'unhandledRejection', name: 'RangeError', count: 1, requestId: 'req-3' },
		],
	)
})

test('the query and fragment of every URL and the email addresses never leave the server', async () => {
	const { reporter: monitor, sent } = reporter()
	const error = new Error('Failed to fetch https://api.example/users?token=abc#me for ana.perez@example.com')
	error.stack = `Error: ${error.message}\n    at load (https://cdn.example/assets/page.js?v=secret:3:7)\n    at render@https://cdn.example/app.js#frag:1:2`

	monitor.observe(error, 'req-1')
	await monitor.flush()

	const [report] = sent[0]!.batch.reports
	assert.equal(report!.message, 'Failed to fetch https://api.example/users for [email]')
	assert.equal(report!.stack, 'Error: Failed to fetch https://api.example/users for [email]\n    at load (https://cdn.example/assets/page.js:3:7)\n    at render@https://cdn.example/app.js:1:2')
})

for (const { title, other, same } of [
	{ title: 'another deploy (line, chunk hash and query change)', other: errorAt('loadUser', 'page-Z9y8X7w6.js', 40), same: true },
	{ title: 'another way through the runtime (after an await)', other: errorAt('loadUser', 'page-a1B2c3D4.js', 12, asyncRuntime), same: true },
	{ title: 'another way through the runtime of Bun', other: errorAt('loadUser', 'page-a1B2c3D4.js', 12, bunRuntime), same: true },
	{ title: 'another function', other: errorAt('saveCart', 'page-a1B2c3D4.js', 12), same: false },
]) {
	test(`the fingerprint ${same ? 'stays' : 'changes'} with ${title}`, async () => {
		const { reporter: monitor, sent } = reporter()

		monitor.observe(errorAt('loadUser', 'page-a1B2c3D4.js', 12), 'req-1')
		monitor.observe(other, 'req-2')
		await monitor.flush()

		assert.equal(sent[0]!.batch.reports.length, same ? 1 : 2)
	})
}

/** A browser error without frames, such as a chunk that did not load: only its message groups it. */
const moduleNotLoaded = (url: string) => ({ name: 'TypeError', message: `Failed to fetch dynamically imported module: ${url}`, stack: `TypeError: Failed to fetch dynamically imported module: ${url}`, path: '/products/1' })

for (const { title, other, same } of [
	{ title: 'another deploy of the same chunk', other: 'https://shop.example/chunks/page-Z9y8X7w6.js', same: true },
	{ title: 'a hash after a dot', other: 'https://shop.example/chunks/page.B_x1Yz9Q.js', same: true },
	{ title: 'another chunk', other: 'https://shop.example/chunks/cart-a1B2c3D4.js', same: false },
]) {
	test(`a module that does not load ${same ? 'stays one error' : 'is another error'} with ${title}`, async () => {
		const { reporter: monitor, sent } = reporter()

		monitor.observeClient(moduleNotLoaded('https://shop.example/chunks/page-a1B2c3D4.js'))
		monitor.observeClient(moduleNotLoaded(other))
		await monitor.flush()

		assert.equal(sent[0]!.batch.reports.length, same ? 1 : 2)
	})
}

test('errors beyond maxPending distinct fingerprints are counted as dropped', async () => {
	const { reporter: monitor, sent } = reporter({ maxPending: 1 })

	monitor.observe(new Error('first'), 'req-1')
	monitor.observe(new TypeError('second'), 'req-2')
	await monitor.flush()

	assert.equal(sent[0]!.batch.reports.length, 1)
	assert.equal(sent[0]!.batch.dropped, 1)
})

test('a failed send neither rejects nor writes the key', async (t) => {
	const warn = t.mock.method(console, 'warn', () => {})
	const { fetch: failing } = recordingFetch({ failure: new Error('connect ECONNREFUSED') })
	const monitor = createErrorReporter({ endpoint, key: 'secret-key', app: 'shop', fetch: failing })

	monitor.observe(new Error('boom'), 'req-1')
	await monitor.close()

	assert.equal(warn.mock.callCount(), 1)
	assert.doesNotMatch(String(warn.mock.calls[0]!.arguments[0]), /secret-key/)
})

const manifest: AppManifest = {
	version: 1,
	routes: [
		{ id: '/broken', file: '/app/pages/broken.meeko', layouts: [] },
		{ id: '/ok', file: '/app/pages/ok.meeko', layouts: [] },
	],
	server: { api: [], rpc: [], socket: [] },
	routeMiddleware: [],
	serverMiddleware: [],
	client: { entry: '/assets/entry.js', css: [], preload: [] },
}

const modules: Record<string, unknown> = {
	'/app/pages/broken.meeko': {
		renderWithState: () => {
			throw new Error('private render failure')
		},
	},
	'/app/pages/ok.meeko': { renderWithState: () => ({ html: '<p>ok</p>', state: {} }) },
}

const appWith = (env: Record<string, string>) => monitoredApp(env, manifest, modules)

test('MEEKO_MONITORING_URL and MEEKO_MONITORING_KEY send the failures of a request when the app closes', async (t) => {
	const { fetch: recording, sent } = recordingFetch()
	t.mock.method(globalThis, 'fetch', recording)
	const app = await appWith({ ...monitoringEnv, MEEKO_MONITORING_RELEASE: 'abc123' })

	const response = await app.fetch(new Request('http://localhost/broken'))
	await response.body?.cancel()
	await app.close()

	assert.equal(response.status, 500)
	assert.equal(sent.length, 1)
	assert.equal(sent[0]!.batch.environment, 'development')
	assert.equal(sent[0]!.batch.release, 'abc123')
	assert.deepEqual(
		sent[0]!.batch.reports.map(({ kind, message }) => ({ kind, message })),
		[{ kind: 'request', message: 'private render failure' }],
	)
})

// Only a Socket gives its host a refusal: a page, an API route or an RPC answers it without reporting it.
for (const { title, error, reported } of [
	{ title: 'a Socket refused without a session', error: new ApiError('UNAUTHENTICATED', 401), reported: false },
	{ title: 'a Socket refused without permission', error: new ApiError('FORBIDDEN', 403), reported: false },
	{ title: 'a Socket with an invalid message', error: new ApiError('BAD_MESSAGE', 400), reported: true },
	{ title: 'a Socket whose handler fails', error: new Error('boom'), reported: true },
]) {
	test(`${title} ${reported ? 'reaches' : 'does not reach'} the monitoring`, async (t) => {
		const { fetch: recording, sent } = recordingFetch()
		t.mock.method(globalThis, 'fetch', recording)
		const app = await appWith(monitoringEnv)

		app.reportError(error, 'request-1')
		await app.close()

		assert.equal(sent.length, reported ? 1 : 0)
	})
}

test('a process failure with a 401 reaches the monitoring: nobody handled it', async (t) => {
	const { fetch: recording, sent } = recordingFetch()
	t.mock.method(globalThis, 'fetch', recording)
	const app = await appWith(monitoringEnv)

	app.reportError(new ApiError('UNAUTHENTICATED', 401), 'request-1', { kind: 'unhandledRejection', inRequest: false })
	await app.close()

	assert.deepEqual(
		sent[0]!.batch.reports.map(({ kind }) => kind),
		['unhandledRejection'],
	)
})

/** A page with monitoring on, and the paths its beacons go to. */
function monitoredPage(): { browser: Window; beacons: string[] } {
	const beacons: string[] = []
	const browser = {
		document: { querySelector: () => ({ getAttribute: () => '/_meeko/errors' }) },
		location: { pathname: '/tables' },
		navigator: { sendBeacon: (path: string) => beacons.push(path) > 0 },
	}
	return { browser: browser as unknown as Window, beacons }
}

for (const { title, error, source, reported } of [
	{ title: 'the Socket that the server refuses', error: new ClientError('UNAUTHENTICATED', 401), source: 'socket', reported: false },
	{ title: 'the Socket that loses its connection', error: new SocketTransportError(0), source: 'socket', reported: false },
	{ title: 'the Socket that does not get it back', error: new SocketTransportError(5), source: 'socket', reported: true },
	{ title: 'the Socket that keeps trying after that', error: new SocketTransportError(6), source: 'socket', reported: false },
	{ title: 'the Socket whose listener fails', error: new TypeError('Cannot read'), source: 'socket', reported: true },
	{ title: 'a call that nobody handled', error: new ClientError('UNAUTHENTICATED', 401), source: 'event', reported: true },
] as const) {
	test(`the browser ${reported ? 'sends' : 'does not send'} ${title}`, () => {
		const { browser, beacons } = monitoredPage()

		monitoringObserver(browser, false)!(error, source)

		assert.equal(beacons.length, reported ? 1 : 0)
	})
}

test('only one of the monitoring variables stops startup', async () => {
	await assert.rejects(appWith({ MEEKO_MONITORING_URL: endpoint }), /MEEKO_MONITORING_KEY/)
})

for (const monitored of [true, false]) {
	test(`a page ${monitored ? 'tells' : 'does not tell'} the browser where to send its errors ${monitored ? 'with' : 'without'} monitoring`, async () => {
		const app = await appWith(monitored ? monitoringEnv : {})

		const html = await (await app.fetch(new Request('http://localhost/ok', { headers: { accept: 'text/html' } }))).text()
		await app.close()

		assert.equal(html.includes('<meta name="meeko-monitoring" content="/_meeko/errors">'), monitored)
	})
}

const clientError = (body: string, origin?: string) => beacon('/_meeko/errors', body, origin)

test('the browser errors that /_meeko/errors receives travel with the server ones, without the query', async (t) => {
	const { fetch: recording, sent } = recordingFetch()
	t.mock.method(globalThis, 'fetch', recording)
	const app = await appWith(monitoringEnv)

	const response = await app.fetch(clientError(JSON.stringify({ name: 'TypeError', message: 'x is undefined', stack: 'TypeError: x is undefined\n    at render (https://localhost/assets/page-a1B2c3D4.js:1:2)', path: '/cart?coupon=secret' })))
	await app.close()

	assert.equal(response.status, 204)
	assert.deepEqual(
		sent[0]!.batch.reports.map(({ kind, name, path }) => ({ kind, name, path })),
		[{ kind: 'client', name: 'TypeError', path: '/cart' }],
	)
})

for (const { title, request, status } of [
	{ title: 'from another origin', request: clientError(JSON.stringify({ name: 'Error', message: 'spam' }), 'https://evil.example'), status: 403 },
	{ title: 'that is not an error', request: clientError(JSON.stringify({ message: 'no name' })), status: 400 },
	{ title: 'that is not JSON', request: clientError('not json'), status: 400 },
	{ title: 'larger than 16 KiB', request: clientError(JSON.stringify({ name: 'Error', message: 'x'.repeat(20_000) })), status: 413 },
	{
		title: 'larger than 16 KiB without Content-Length',
		request: new Request('http://localhost/_meeko/errors', {
			method: 'POST',
			headers: { origin: 'http://localhost', 'content-type': 'text/plain;charset=UTF-8' },
			body: new ReadableStream({
				pull(controller) {
					controller.enqueue(new TextEncoder().encode('x'.repeat(8192)))
				},
			}),
			duplex: 'half',
		} as RequestInit),
		status: 413,
	},
]) {
	test(`/_meeko/errors refuses a body ${title} and reports nothing`, async (t) => {
		const { fetch: recording, sent } = recordingFetch()
		t.mock.method(globalThis, 'fetch', recording)
		const app = await appWith(monitoringEnv)

		const response = await app.fetch(request)
		await app.close()

		assert.equal(response.status, status)
		assert.equal(sent.length, 0)
	})
}

const prerenderedHead = '<!doctype html><html><head><title>Home</title>'
const prerenderedHtml = `${prerenderedHead}</head><body><div id="app">home</div></body></html>`
const prerenderedSource = { get: async (pathname: string) => (pathname === '/' ? { html: prerenderedHtml, headOffset: prerenderedHead.length, etag: '"home-v1"' } : undefined) }

for (const monitored of [true, false]) {
	test(`a prerendered page ${monitored ? 'tells' : 'does not tell'} the browser where to send its errors ${monitored ? 'with' : 'without'} monitoring`, async () => {
		const app = await createServerApp({
			manifest: { ...manifest, routes: [{ id: '/', file: '/app/pages/home.meeko', layouts: [], render: 'prerender' }] },
			production: true,
			appName: 'shop',
			platform: createDetachedPlatform(monitored ? { ...monitoringEnv, MEEKO_MONITORING_SAMPLE: '1' } : {}, 'node'),
			load: async (key) => modules[key],
			runtime: () => ({ onError: () => {}, sessions: false }),
			prerender: prerenderedSource,
		})

		const first = await app.fetch(new Request('http://localhost/', { headers: { accept: 'text/html' } }))
		const html = await first.text()
		const etag = first.headers.get('etag')
		const revalidated = await app.fetch(new Request('http://localhost/', { headers: { 'if-none-match': etag! } }))
		await app.close()

		assert.equal(html.includes('<meta name="meeko-monitoring" content="/_meeko/errors">'), monitored)
		assert.equal(html.includes('<meta name="meeko-vitals" content="1">'), monitored)
		assert.equal(monitored ? html.replace(/<meta name="meeko-(monitoring|vitals)"[^>]*>/g, '') : html, prerenderedHtml)
		assert.equal(etag !== '"home-v1"', monitored, 'the ETag follows the HTML that is served')
		assert.equal(revalidated.status, 304)
	})
}
