import assert from 'node:assert/strict'
import test from 'node:test'

import { createRequestContext, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { copySocketAddress, requestEnvironmentOf, requestPathname, setRequestEnvironment, setSocketAddress, socketAddressOf } from '../src/server/runtime/env.ts'

async function clientOf(headers: Record<string, string>, address?: string) {
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const request = setSocketAddress(new Request('https://app.example/login', { headers }), address)
	return createRequestContext(request, {}, await sessions.load(request)).client
}

test('context.client gives the address and user agent of the request', async () => {
	assert.deepEqual(await clientOf({ 'user-agent': 'Mozilla/5.0' }, '203.0.113.7'), { address: '203.0.113.7', userAgent: 'Mozilla/5.0' })
})

test('context.client leaves what the request does not tell as undefined', async () => {
	assert.deepEqual(await clientOf({}), { address: undefined, userAgent: undefined })
})

test('context.client cuts a very long user agent to 256 characters and drops an empty one', async () => {
	assert.equal((await clientOf({ 'user-agent': 'x'.repeat(1000) })).userAgent, 'x'.repeat(256))
	assert.equal((await clientOf({ 'user-agent': '   ' })).userAgent, undefined)
})

test('a copy of a request takes the address and environment of the original, keeping what it already records', () => {
	const original = setRequestEnvironment(setSocketAddress(new Request('https://app.example/'), '::FFFF:203.0.113.7'), { MEEKO_TRUST_PROXY: '1' })
	const blank = copySocketAddress(original, new Request(original))
	const own = copySocketAddress(original, setSocketAddress(new Request(original), '198.51.100.2'))

	assert.equal(socketAddressOf(original), '203.0.113.7')
	assert.equal(socketAddressOf(blank), '203.0.113.7')
	assert.deepEqual(requestEnvironmentOf(blank), { env: { MEEKO_TRUST_PROXY: '1' } })
	assert.equal(socketAddressOf(own), '198.51.100.2')
	assert.deepEqual(requestEnvironmentOf(own), { env: { MEEKO_TRUST_PROXY: '1' } })
	assert.equal(socketAddressOf(setSocketAddress(new Request('https://app.example/'), 'not an address')), undefined)
})

test('the path of a request is the one its URL has', () => {
	for (const url of ['http://a.test', 'http://a.test/', 'http://a.test?x=/y', 'https://a.test:8443/a/b?x=1#/c', 'http://a.test/a#b?c', 'http://a.test//evil.example/x', 'http://[::1]:3000/%C3%B1/../é']) assert.equal(requestPathname(new Request(url)), new URL(url).pathname, url)
})
