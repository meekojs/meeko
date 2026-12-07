import assert from 'node:assert/strict'
import test from 'node:test'

import type { AppManifest, ErrorReportBatch, ErrorReporterOptions } from '../src/framework-server.ts'

import { createErrorReporter, createServerApp } from '../src/framework-server.ts'
import { createDetachedPlatform } from '../src/server/runtime/platform.ts'

// Monitoring: errors grouped by a fingerprint that survives deploys, sent in batches to the
// endpoint of MEEKO_MONITORING_URL with its key, without ever breaking the request or the host.

const endpoint = 'https://monitor.example/api/ingest'

interface Sent {
	readonly url: string
	readonly authorization: string | null
	readonly batch: ErrorReportBatch
}

/** A fetch that records each batch and answers `status`, or rejects with `failure`. */
function recordingFetch(options: { status?: number; failure?: Error } = {}): { fetch: typeof fetch; sent: Sent[] } {
	const sent: Sent[] = []
	const fake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		if (options.failure) throw options.failure
		sent.push({ url: String(input), authorization: new Headers(init?.headers).get('authorization'), batch: JSON.parse(String(init?.body)) as ErrorReportBatch })
		return new Response(null, { status: options.status ?? 202 })
	}
	return { fetch: fake as typeof fetch, sent }
}

function reporter(overrides: Partial<ErrorReporterOptions> = {}) {
	const recorder = recordingFetch()
	return { ...recorder, reporter: createErrorReporter({ endpoint, key: 'secret-key', app: 'shop', release: 'abc123', fetch: recorder.fetch, now: () => 0, ...overrides }) }
}

/** An error thrown by `functionName` in the built chunk `chunk` at `line`. */
function errorAt(functionName: string, chunk: string, line: number): Error {
	const error = new TypeError('Cannot read properties of undefined')
	error.stack = `TypeError: Cannot read properties of undefined\n    at ${functionName} (/srv/app/dist/${chunk}?v=1:${line}:17)\n    at render (/srv/app/dist/server.js:10:3)`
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

for (const { title, other, same } of [
	{ title: 'another deploy (line, chunk hash and query change)', other: errorAt('loadUser', 'page-Z9y8X7w6.js', 40), same: true },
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
	routes: [{ id: '/broken', file: '/app/pages/broken.meeko', layouts: [] }],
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
}

function appWith(env: Record<string, string>) {
	return createServerApp({ manifest, production: false, appName: 'shop', platform: createDetachedPlatform(env, 'node'), load: async (key) => modules[key], runtime: () => ({ onError: () => {} }) })
}

test('MEEKO_MONITORING_URL and MEEKO_MONITORING_KEY send the failures of a request when the app closes', async (t) => {
	const { fetch: recording, sent } = recordingFetch()
	t.mock.method(globalThis, 'fetch', recording)
	const app = await appWith({ MEEKO_MONITORING_URL: endpoint, MEEKO_MONITORING_KEY: 'secret-key', MEEKO_MONITORING_RELEASE: 'abc123' })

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

test('only one of the monitoring variables stops startup', async () => {
	await assert.rejects(appWith({ MEEKO_MONITORING_URL: endpoint }), /MEEKO_MONITORING_KEY/)
})
