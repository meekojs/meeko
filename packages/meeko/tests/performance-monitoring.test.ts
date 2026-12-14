import assert from 'node:assert/strict'
import test from 'node:test'

import type { AppManifest, PerformanceReport } from '../src/framework-server.ts'

import { createErrorReporter, defineApiRoute, defineRpc, performanceBucket, performancePercentile } from '../src/framework-server.ts'
import { beacon, monitoredApp, monitoringEndpoint, monitoringEnv, recordingFetch } from './helpers/monitoring.ts'

// MEEKO_MONITORING_SAMPLE: the latency of each route and the Web Vitals of its pages, added up by the
// pattern of the route in the batches of the error monitoring.

const manifest: AppManifest = {
	version: 1,
	routes: [{ id: '/products/[id]', file: '/app/pages/product.meeko', layouts: [] }],
	server: {
		api: [{ kind: 'api', file: '/server/api/users.ts', pathname: '/api/users/[id]', method: 'GET', clientKey: 'users.get' }],
		rpc: [{ kind: 'rpc', file: '/server/rpc/cart.ts', pathname: '/_meeko/rpc/cart/total', id: 'cart.total' }],
		socket: [],
	},
	routeMiddleware: [],
	serverMiddleware: [],
	client: { entry: '/assets/entry.js', css: [], preload: [] },
}

const modules: Record<string, unknown> = {
	'/app/pages/product.meeko': { renderWithState: () => ({ html: '<p>ok</p>', state: {} }) },
	'/server/api/users.ts': { default: defineApiRoute({ contentType: 'response', handler: () => new Response('ok') }) },
	'/server/rpc/cart.ts': { default: defineRpc({ handler: () => undefined }) },
}

const measuring = { ...monitoringEnv, MEEKO_MONITORING_SAMPLE: '1' }
const appWith = (env: Record<string, string>) => monitoredApp(env, manifest, modules)
const page = (path: string) => new Request(`http://localhost${path}`, { headers: { accept: 'text/html' } })
const samples = ({ buckets }: PerformanceReport) => buckets.reduce((total, [, count]) => total + count, 0)

/** The measures one app sends after answering `requests`, and the answers. */
async function measuresOf(t: test.TestContext, env: Record<string, string>, requests: readonly Request[]) {
	const { fetch, sent } = recordingFetch()
	t.mock.method(globalThis, 'fetch', fetch)
	const app = await appWith(env)
	const responses: Response[] = []
	for (const request of requests) responses.push(await app.fetch(request))
	const html = await Promise.all(responses.map((response) => response.text()))
	await app.close()
	return { sent, responses, html, performance: sent.flatMap(({ batch }) => batch.performance ?? []) }
}

test('the latency of pages, API and RPC travels added up by the pattern of the route, never by its URL', async (t) => {
	const rpc = beacon('/_meeko/rpc/cart/total', '{}')
	rpc.headers.set('content-type', 'application/json')

	const { sent, performance } = await measuresOf(t, measuring, [page('/products/1?token=secret'), page('/products/2'), new Request('http://localhost/api/users/ana'), rpc, page('/wp-login.php')])

	assert.equal(sent.length, 1)
	assert.deepEqual(sent[0]!.batch.reports, [])
	assert.deepEqual(
		performance.map((report) => [report.metric, report.route, samples(report)]),
		[
			['server', '/products/[id]', 2],
			['server', 'GET /api/users/[id]', 1],
			['server', 'rpc cart.total', 1],
		],
	)
	assert.doesNotMatch(JSON.stringify(sent[0]!.batch), /secret|ana|wp-login/)
})

test('a page is measured when it is read or receives a form: a made-up method never adds a route', async (t) => {
	const { performance } = await measuresOf(
		t,
		measuring,
		['GET', 'HEAD', 'POST', 'M-SEARCH', 'PROPFIND', 'MADEUP'].map((method) => new Request('http://localhost/products/1', { method })),
	)

	assert.deepEqual(
		performance.map((report) => [report.route, samples(report)]),
		[
			['/products/[id]', 2],
			['POST /products/[id]', 1],
		],
	)
})

test('the addresses of one IPv6 network share the limit of /_meeko/vitals', async (t) => {
	const requests = Array.from({ length: 31 }, (_, index) => {
		const request = beacon('/_meeko/vitals', JSON.stringify({ route: '/products/[id]', lcp: 1 }))
		request.headers.set('x-forwarded-for', `2001:db8::${index.toString(16)}`)
		return request
	})

	const { responses } = await measuresOf(t, { ...measuring, MEEKO_TRUST_PROXY: '1' }, requests)

	assert.deepEqual([...new Set(responses.slice(0, 30).map(({ status }) => status)), responses[30]!.status], [204, 429])
})

test('without MEEKO_MONITORING_SAMPLE nothing is measured and the page does not know the Web Vitals', async (t) => {
	const vitals = beacon('/_meeko/vitals', JSON.stringify({ route: '/products/[id]', lcp: 900 }))

	const { sent, responses, html } = await measuresOf(t, monitoringEnv, [page('/products/1'), vitals])

	assert.equal(sent.length, 0)
	assert.doesNotMatch(html[0]!, /meeko-vitals/)
	assert.equal(responses[1]!.status, 405)
})

test('the Web Vitals of a page load travel with the latency, and the page knows the sample', async (t) => {
	const { performance, responses, html } = await measuresOf(t, measuring, [page('/products/1'), beacon('/_meeko/vitals', JSON.stringify({ route: '/products/[id]', lcp: 1800, inp: 120, cls: 0.1 }))])

	assert.match(html[0]!, /<meta name="meeko-vitals" content="1">/)
	assert.equal(responses[1]!.status, 204)
	assert.deepEqual(
		performance.filter(({ metric }) => metric !== 'server').map(({ metric, route, buckets }) => ({ metric, route, buckets })),
		[
			{ metric: 'lcp', route: '/products/[id]', buckets: [[performanceBucket(1800), 1]] },
			{ metric: 'inp', route: '/products/[id]', buckets: [[performanceBucket(120), 1]] },
			{ metric: 'cls', route: '/products/[id]', buckets: [[performanceBucket(100), 1]] },
		],
	)
})

for (const { title, body, origin, status } of [
	{ title: 'from another origin', body: { route: '/products/[id]', lcp: 1 }, origin: 'https://evil.example', status: 403 },
	{ title: 'of a URL instead of a route', body: { route: '/products/1?token=secret', lcp: 1 }, status: 400 },
	{ title: 'with a negative value', body: { route: '/products/[id]', lcp: -1 }, status: 400 },
	{ title: 'with a value that is not a number', body: { route: '/products/[id]', cls: '1' }, status: 400 },
	{ title: 'without values', body: { route: '/products/[id]' }, status: 400 },
	{ title: 'larger than 1 KiB', body: { route: '/products/[id]', lcp: 1, extra: 'x'.repeat(2000) }, status: 413 },
]) {
	test(`/_meeko/vitals refuses a body ${title} and records nothing`, async (t) => {
		const { responses, sent } = await measuresOf(t, measuring, [beacon('/_meeko/vitals', JSON.stringify(body), origin)])

		assert.equal(responses[0]!.status, status)
		assert.equal(sent.length, 0)
	})
}

for (const { title, env } of [
	{ title: 'is not a share', env: { ...monitoringEnv, MEEKO_MONITORING_SAMPLE: '10' } },
	{ title: 'has nowhere to send the measures', env: { MEEKO_MONITORING_SAMPLE: '0.1' } },
]) {
	test(`a MEEKO_MONITORING_SAMPLE that ${title} stops startup`, async () => {
		await assert.rejects(appWith(env), /MEEKO_MONITORING_SAMPLE/)
	})
}

test('an error does not wait for the measures: it takes them along', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] })
	const { fetch, sent } = recordingFetch()
	const reporter = createErrorReporter({ endpoint: monitoringEndpoint, key: 'secret-key', app: 'shop', fetch })

	reporter.measure('server', '/', 12)
	reporter.observe(new Error('boom'), 'req-1')
	t.mock.timers.tick(2000)

	assert.equal(sent.length, 1)
	assert.equal(sent[0]!.batch.reports.length, 1)
	assert.equal(sent[0]!.batch.performance?.length, 1)
})

for (const { quantile, expected } of [
	{ quantile: 0.5, expected: 100 },
	{ quantile: 0.75, expected: 400 },
	{ quantile: 0.95, expected: 2500 },
]) {
	test(`the percentile ${quantile * 100} of several batches is exact within 5 %`, () => {
		const histogram = (value: number, count: number) => [performanceBucket(value), count] as const

		const value = performancePercentile([histogram(2500, 10), histogram(100, 30), histogram(400, 35), histogram(100, 25)], quantile)!

		assert.ok(Math.abs(value - expected) / expected <= 0.05, `${value} is not ${expected}`)
	})
}
