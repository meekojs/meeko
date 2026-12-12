import assert from 'node:assert/strict'
import test from 'node:test'

import type { OutboundClick, OutboundRedirectOptions } from '../src/framework-server.ts'

import { defineOutboundRedirect } from '../src/framework-server.ts'
import { outboundLink } from '../src/framework.ts'

const links = { desk: 'https://shop.example/desk?utm_source=own', chair: { url: 'https://shop.example/chair', params: { utm_campaign: 'spring' } } }

/** The answer of the redirector, or `next` when it lets the request through. */
async function visit(options: OutboundRedirectOptions, path: string, init: RequestInit = {}): Promise<Response | 'next'> {
	const passed = new Response('next')
	const response = await defineOutboundRedirect(options)(new Request(new URL(path, 'http://localhost'), init), () => Promise.resolve(passed))
	return response === passed ? 'next' : response
}

const locationOf = (response: Response | 'next'): string | null => (response === 'next' ? response : response.headers.get('location'))

test('a stored slug redirects to its destination with the origin parameters and reports the click without personal data', async () => {
	const clicks: OutboundClick[] = []
	const options: OutboundRedirectOptions = { links, params: { utm_source: 'my-site' }, clickParam: 'subid', onClick: (click) => void clicks.push(click) }
	const response = (await visit(options, '/go/chair?from=home', { headers: { 'user-agent': 'Secret/1.0', 'x-forwarded-for': '203.0.113.7', referer: 'http://localhost/me' } })) as Response

	const [click] = clicks
	assert.equal(response.status, 302)
	assert.equal(locationOf(response), `https://shop.example/chair?utm_source=my-site&utm_campaign=spring&subid=${click!.id}`)
	assert.equal(response.headers.get('cache-control'), 'private, no-store')
	assert.deepEqual({ ...click, id: '', at: 0 }, { id: '', slug: 'chair', host: 'shop.example', at: 0, source: 'home' })
	// A parameter that the stored URL already has stays.
	assert.match(locationOf(await visit(options, '/go/desk'))!, /\?utm_source=own&subid=/)
})

test('the request cannot choose the destination', async () => {
	for (const path of ['/go/desk?url=https://evil.example', '/go/desk?utm_source=x&subid=y']) assert.equal(locationOf(await visit({ links }, path)), links.desk, path)
	for (const path of ['/go/unknown', '/go/', '/go', '/go/constructor', '/go/https://evil.example', '/go/%2F%2Fevil.example', '/going/desk']) assert.equal(await visit({ links }, path), 'next', path)
	assert.equal(((await visit({ links }, '/go/desk', { method: 'POST' })) as Response).status, 405)
})

test('a looked-up destination outside allowedHosts is not followed', async (t) => {
	const logged = t.mock.method(console, 'error', () => {})
	const cases: [string, boolean][] = [
		['https://shop.example/a', true],
		['https://eu.partner.example/a', true],
		['https://partner.example/a', false],
		['https://evilshop.example/a', false],
		['https://shop.example.evil.example/a', false],
		['https://shop.example@evil.example/a', false],
		['javascript:alert(1)', false],
		['//evil.example', false],
	]
	for (const [url, followed] of cases) assert.equal(locationOf(await visit({ links: () => Promise.resolve({ url }), allowedHosts: ['shop.example', '*.partner.example'] }, '/go/a')), followed ? url : 'next', url)
	assert.equal(logged.mock.callCount(), cases.filter(([, followed]) => !followed).length)
	assert.doesNotMatch(JSON.stringify(logged.mock.calls.map((call) => call.arguments)), /evil/)
})

test('HEAD, a prefetch and an invalid source are not recorded as such', async () => {
	const clicks: OutboundClick[] = []
	const options: OutboundRedirectOptions = { links, clickParam: 'subid', onClick: (click) => void clicks.push(click) }
	for (const init of [{ method: 'HEAD' }, { headers: { 'sec-purpose': 'prefetch;prerender' } }]) assert.equal(locationOf(await visit(options, '/go/desk', init)), links.desk)
	assert.equal(clicks.length, 0)
	await visit(options, '/go/desk?from=ana%40example.com')
	assert.equal('source' in clicks[0]!, false)
})

test('a click that fails or hangs does not stop the redirect', async (t) => {
	const logged = t.mock.method(console, 'error', () => {})
	const failing = () => Promise.reject(new Error('insert into clicks: password'))
	assert.equal(locationOf(await visit({ links, onClick: failing }, '/go/desk')), links.desk)
	assert.doesNotMatch(String(logged.mock.calls[0]!.arguments[0]), /password/)

	t.mock.timers.enable({ apis: ['setTimeout'] })
	const pending = visit({ links, onClick: () => new Promise(() => {}) }, '/go/desk')
	await new Promise((resolve) => setImmediate(resolve))
	t.mock.timers.tick(1_000)
	assert.equal(locationOf(await pending), links.desk)
})

test('defineOutboundRedirect refuses options that could redirect anywhere', () => {
	const cases: OutboundRedirectOptions[] = [{ links: () => null }, { links: { a: 'javascript:alert(1)' } }, { links: { a: '/relative' } }, { links: { 'a/b': links.desk } }, { links, allowedHosts: ['other.example'] }, { links, allowedHosts: ['*'] }, { links, path: '/' }]
	for (const options of cases) assert.throws(() => defineOutboundRedirect(options), TypeError, JSON.stringify(options))
})

test('outboundLink sends a link with a slug through the redirector and the rest straight', () => {
	const url = 'https://shop.example/desk'
	assert.deepEqual(outboundLink({ url, slug: 'desk' }, { from: 'blog/desks' }), { href: '/go/desk?from=blog%2Fdesks', rel: 'sponsored nofollow noopener' })
	assert.deepEqual(outboundLink({ url, slug: 'desk', sponsored: false }, { path: '/out' }), { href: '/out/desk', rel: 'nofollow noopener' })
	assert.deepEqual(outboundLink({ url }), { href: url, rel: 'noopener' })
	assert.deepEqual(outboundLink({ url, sponsored: true }), { href: url, rel: 'sponsored nofollow noopener' })
	for (const link of [{ url: 'javascript:alert(1)' }, { url: '/relative' }, { url, slug: '../admin' }]) assert.throws(() => outboundLink(link), TypeError, JSON.stringify(link))
})
