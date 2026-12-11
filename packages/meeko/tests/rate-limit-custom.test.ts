import assert from 'node:assert/strict'
import test from 'node:test'

import type { AppManifest } from '../src/framework-server.ts'

import { createRequestContext, createServerApp, defineApiRoute, enforceRateLimit, MemorySessionStore, RateLimitedError, SessionManager } from '../src/framework-server.ts'

async function contextOf(sessions: SessionManager) {
	const request = new Request('https://shop.example/api/x')
	return createRequestContext(request, {}, await sessions.load(request))
}

test('enforceRateLimit lets a key use its limit, then throws RateLimitedError with the seconds to wait', async () => {
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const context = await contextOf(sessions)
	await enforceRateLimit(context, 'user:1', { limit: 2, window: '1m' })
	await enforceRateLimit(context, 'user:1', { limit: 2, window: '1m' })
	await assert.rejects(enforceRateLimit(context, 'user:1', { limit: 2, window: '1m' }), (error: unknown) => {
		assert.ok(error instanceof RateLimitedError)
		assert.equal(error.code, 'RATE_LIMITED')
		assert.equal(error.status, 429)
		assert.ok(error.retryAfter >= 59 && error.retryAfter <= 60, String(error.retryAfter))
		return true
	})
	// Another key has its own counter.
	await enforceRateLimit(context, 'user:2', { limit: 2, window: '1m' })
})

test('enforceRateLimit from a handler answers 429 with Retry-After', async () => {
	const manifest: AppManifest = {
		version: 1,
		routes: [],
		server: { api: [{ kind: 'api', file: '/keyed', pathname: '/api/keyed', method: 'GET', clientKey: 'keyed.get' }], rpc: [] },
		routeMiddleware: [],
		serverMiddleware: [],
		client: { entry: '/assets/entry.js', css: [], preload: [] },
	}
	const route = defineApiRoute({
		contentType: 'response',
		handler: async ({ context }) => {
			await enforceRateLimit(context, 'me', { limit: 1, window: '1m' })
			return new Response('ok')
		},
	})
	const server = await createServerApp({ manifest, production: false, load: async () => ({ default: route }), platform: { name: 'node', env: {}, waitUntil() {} } })
	try {
		assert.equal((await server.fetch(new Request('https://shop.example/api/keyed'))).status, 200)
		const limited = await server.fetch(new Request('https://shop.example/api/keyed'))
		assert.equal(limited.status, 429)
		assert.ok(Number(limited.headers.get('retry-after')) >= 59)
	} finally {
		await server.close()
	}
})

test('enforceRateLimit rejects an empty key or an invalid limit as a server fault', async () => {
	const context = await contextOf(new SessionManager({ store: new MemorySessionStore(), secure: false }))
	await assert.rejects(enforceRateLimit(context, '', { limit: 1, window: '1m' }), { code: 'INVALID_RATE_LIMIT', status: 500 })
	await assert.rejects(enforceRateLimit(context, 'a', { limit: 0, window: '1m' }), { code: 'INVALID_RATE_LIMIT', status: 500 })
})
