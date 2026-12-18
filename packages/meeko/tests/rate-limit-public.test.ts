import assert from 'node:assert/strict'
import test from 'node:test'

import type { AppManifest, PublicRateLimit, ServerApp } from '../src/framework-server.ts'

import { createServerApp, defineApiRoute, defineRpc } from '../src/framework-server.ts'
import { setSocketAddress } from '../src/server/runtime/env.ts'

const manifest: AppManifest = {
	version: 1,
	routes: [],
	server: {
		api: [
			{ kind: 'api', file: '/public', pathname: '/api/contact', method: 'POST', clientKey: 'contact.post' },
			{ kind: 'api', file: '/optional', pathname: '/api/comments', method: 'PUT', clientKey: 'comments.put' },
			{ kind: 'api', file: '/bare', pathname: '/api/bare', method: 'DELETE', clientKey: 'bare.delete' },
			{ kind: 'api', file: '/search', pathname: '/api/search', method: 'GET', clientKey: 'search.get' },
			{ kind: 'api', file: '/account', pathname: '/api/account', method: 'PATCH', clientKey: 'account.patch' },
			{ kind: 'api', file: '/own', pathname: '/api/own', method: 'POST', clientKey: 'own.post' },
			{ kind: 'api', file: '/off', pathname: '/api/webhook', method: 'POST', clientKey: 'webhook.post' },
			{ kind: 'api', file: '/form', pathname: '/api/subscribe', method: 'POST', clientKey: 'subscribe.post' },
		],
		rpc: [
			{ kind: 'rpc', file: '/rpc-public', pathname: '/_meeko/rpc/vote', id: 'vote' },
			{ kind: 'rpc', file: '/rpc-required', pathname: '/_meeko/rpc/profile', id: 'profile' },
		],
	},
	routeMiddleware: [],
	serverMiddleware: [],
	client: { entry: '/assets/entry.js', css: [], preload: [] },
}

const ok = (): Response => new Response('ok')

function routes(calls: string[]): Record<string, unknown> {
	const count = (name: string) => () => {
		calls.push(name)
		return ok()
	}
	return {
		'/public': { default: defineApiRoute({ auth: 'public', contentType: 'response', handler: count('public') }) },
		'/optional': { default: defineApiRoute({ auth: 'optional', contentType: 'response', handler: count('optional') }) },
		'/bare': { default: defineApiRoute({ contentType: 'response', handler: count('bare') }) },
		'/search': { default: defineApiRoute({ auth: 'public', contentType: 'response', handler: count('search') }) },
		'/account': { default: defineApiRoute({ auth: 'required', contentType: 'response', handler: count('account') }) },
		'/own': { default: defineApiRoute({ auth: 'public', rateLimit: { limit: 3, window: '1m' }, contentType: 'response', handler: count('own') }) },
		'/off': { default: defineApiRoute({ auth: 'public', rateLimit: false, contentType: 'response', handler: count('off') }) },
		'/form': { default: defineApiRoute({ auth: 'public', form: true, status: 204, handler: () => void calls.push('form') }) },
		'/rpc-public': { default: defineRpc({ auth: 'public', handler: () => void calls.push('vote') }) },
		'/rpc-required': { default: defineRpc({ auth: 'required', handler: () => void calls.push('profile') }) },
	}
}

async function app(publicRateLimit: PublicRateLimit | undefined, env: Record<string, string> = {}, calls: string[] = []): Promise<ServerApp> {
	const table = routes(calls)
	return createServerApp({
		manifest,
		production: false,
		load: async (key) => table[key],
		platform: { name: 'node', env, waitUntil() {} },
		...(publicRateLimit === undefined ? {} : { runtime: () => ({ publicRateLimit }) }),
	})
}

function request(method: string, path: string, address: string, headers: Record<string, string> = {}): Request {
	// A procedure without input takes a call without a body.
	const body = method === 'GET' || path.startsWith('/_meeko/rpc/') ? undefined : (headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded') ? 'email=a%40b.c' : '{}'
	return setSocketAddress(new Request(`https://shop.example${path}`, { method, headers: { origin: 'https://shop.example', 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body }) }), address)
}

/** Statuses of `times` requests from one client, in order. */
async function statuses(server: ServerApp, method: string, path: string, times: number, address = '203.0.113.7'): Promise<number[]> {
	const result: number[] = []
	for (let index = 0; index < times; index++) result.push((await server.fetch(request(method, path, address))).status)
	return result
}

const oneAMinute: PublicRateLimit = { limit: 1, window: '1m' }

test('publicRateLimit limits the mutations of routes that do not require a user, and nothing else', async (t) => {
	const cases: readonly { name: string; method: string; path: string; expected: number[] }[] = [
		{ name: 'POST with auth: "public"', method: 'POST', path: '/api/contact', expected: [200, 429] },
		{ name: 'PUT with auth: "optional"', method: 'PUT', path: '/api/comments', expected: [200, 429] },
		{ name: 'DELETE without auth', method: 'DELETE', path: '/api/bare', expected: [200, 429] },
		{ name: 'a public RPC', method: 'POST', path: '/_meeko/rpc/vote', expected: [200, 429] },
		{ name: 'GET of a public route is not a mutation', method: 'GET', path: '/api/search', expected: [200, 200] },
		{ name: 'PATCH with auth: "required"', method: 'PATCH', path: '/api/account', expected: [401, 401] },
		{ name: 'an RPC with auth: "required"', method: 'POST', path: '/_meeko/rpc/profile', expected: [401, 401] },
		{ name: "the route's own rateLimit replaces it", method: 'POST', path: '/api/own', expected: [200, 200, 200, 429] },
		{ name: 'rateLimit: false leaves the route without a limit', method: 'POST', path: '/api/webhook', expected: [200, 200, 200] },
	]
	for (const { name, method, path, expected } of cases) {
		await t.test(name, async () => {
			const server = await app(oneAMinute)
			try {
				assert.deepEqual(await statuses(server, method, path, expected.length), expected)
			} finally {
				await server.close()
			}
		})
	}
})

test('without publicRateLimit, a public mutation has no limit', async () => {
	const server = await app(undefined)
	try {
		assert.deepEqual(await statuses(server, 'POST', '/api/contact', 5), [200, 200, 200, 200, 200])
	} finally {
		await server.close()
	}
})

test('publicRateLimit: true allows 60 requests a minute per client and route', async () => {
	const server = await app(true)
	try {
		const answers = await statuses(server, 'POST', '/api/contact', 61)
		assert.deepEqual(answers.slice(0, 60), Array(60).fill(200))
		assert.equal(answers[60], 429)
		assert.equal((await server.fetch(request('POST', '/_meeko/rpc/vote', '203.0.113.7'))).status, 200, 'each route has its own counter')
	} finally {
		await server.close()
	}
})

test('a request over publicRateLimit answers 429 with Retry-After before running the handler', async () => {
	const calls: string[] = []
	const server = await app(oneAMinute, {}, calls)
	try {
		await server.fetch(request('POST', '/api/contact', '203.0.113.7'))
		const limited = await server.fetch(request('POST', '/api/contact', '203.0.113.7'))
		assert.equal(limited.status, 429)
		assert.equal(((await limited.json()) as { code: string }).code, 'RATE_LIMITED')
		const retryAfter = Number(limited.headers.get('retry-after'))
		assert.ok(retryAfter >= 59 && retryAfter <= 60, String(retryAfter))
		assert.deepEqual(calls, ['public'])
	} finally {
		await server.close()
	}
})

test('publicRateLimit counts each client apart, by X-Forwarded-For only with MEEKO_TRUST_PROXY', async () => {
	const behindProxy = (server: ServerApp, client: string) => server.fetch(request('POST', '/api/contact', '10.0.0.2', { 'x-forwarded-for': client })).then((response) => response.status)
	const untrusted = await app(oneAMinute)
	try {
		assert.equal(await behindProxy(untrusted, '198.51.100.1'), 200)
		assert.equal(await behindProxy(untrusted, '198.51.100.2'), 429, 'without trust, every client is the proxy')
	} finally {
		await untrusted.close()
	}
	const trusted = await app(oneAMinute, { MEEKO_TRUST_PROXY: '1' })
	try {
		assert.equal(await behindProxy(trusted, '198.51.100.1'), 200)
		assert.equal(await behindProxy(trusted, '198.51.100.2'), 200, 'another client has its own counter')
		assert.equal(await behindProxy(trusted, '198.51.100.1'), 429)
	} finally {
		await trusted.close()
	}
})

test('publicRateLimit limits native form submissions before reading their body', async () => {
	const calls: string[] = []
	const server = await app(oneAMinute, {}, calls)
	try {
		const submit = () => server.fetch(request('POST', '/api/subscribe', '203.0.113.7', { 'content-type': 'application/x-www-form-urlencoded', referer: 'https://shop.example/' }))
		assert.equal((await submit()).status, 303)
		assert.equal((await submit()).status, 303)
		assert.deepEqual(calls, ['form'], 'the second submission went back to the page with RATE_LIMITED')
	} finally {
		await server.close()
	}
})

test('an invalid publicRateLimit stops startup', async (t) => {
	for (const value of [{ limit: 0, window: '1m' }, { limit: 10, window: 'soon' }, 'yes']) {
		await t.test(JSON.stringify(value), async () => {
			await assert.rejects(app(value as PublicRateLimit), /server\/runtime\.ts: publicRateLimit must be true, false or \{ limit, window \}/)
		})
	}
})
