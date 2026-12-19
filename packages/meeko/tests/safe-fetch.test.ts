import type { AddressInfo } from 'node:net'

import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { describe, test } from 'node:test'
import { gzipSync } from 'node:zlib'

import { isPublicAddress, SafeFetchError } from '../src/framework-server.ts'
import { nodeTransport } from '../src/server/safe-fetch/node-transport.ts'
import { createSafeFetch, type PinnedRequest, type SafeFetchLookup, type SafeFetchTransport } from '../src/server/safe-fetch/safe-fetch.ts'

const PUBLIC_IP = '93.184.216.34'
const OTHER_PUBLIC_IP = '8.8.8.8'

/** Names the fake resolver knows; any other name fails like NXDOMAIN. */
const zone: Readonly<Record<string, readonly string[]>> = {
	'public.example': [PUBLIC_IP],
	'other.example': [OTHER_PUBLIC_IP],
	'api.example.com': [PUBLIC_IP],
	'img.cdn.example': [PUBLIC_IP],
	'evil.example': [PUBLIC_IP],
	'internal.example': ['10.0.0.7'],
	'mixed.example': [PUBLIC_IP, '127.0.0.1'],
	'metadata.google.internal': ['169.254.169.254'],
	'v6-loopback.example': ['::1'],
	'empty.example': [],
}

interface Recorder {
	readonly lookups: string[]
	readonly requests: PinnedRequest[]
}

/** A resolver over `zone` that records every name it is asked for. */
function fakeLookup(recorder: Recorder): SafeFetchLookup {
	return async (host) => {
		recorder.lookups.push(host)
		const addresses = zone[host]
		if (!addresses) throw new Error(`getaddrinfo ENOTFOUND ${host}`)
		return addresses
	}
}

type Reply = (request: PinnedRequest, index: number) => Response | Promise<Response>

/** A transport that records each pinned request and answers with `reply`. */
function fakeTransport(recorder: Recorder, reply: Reply): SafeFetchTransport {
	return async (request) => {
		recorder.requests.push(request)
		return reply(request, recorder.requests.length - 1)
	}
}

const ok: Reply = () => new Response('ok')
const redirectTo =
	(location: string, status = 302): Reply =>
	() =>
		new Response(null, { status, headers: { location } })

function setup(reply: Reply = ok, withLookup = true) {
	const recorder: Recorder = { lookups: [], requests: [] }
	const safeFetch = createSafeFetch({ ...(withLookup ? { lookup: fakeLookup(recorder) } : {}), transport: fakeTransport(recorder, reply) })
	return { recorder, safeFetch }
}

async function rejectsWith(promise: Promise<unknown>, code: string): Promise<void> {
	await assert.rejects(promise, (error: unknown) => {
		assert.ok(error instanceof SafeFetchError, `expected a SafeFetchError, got ${String(error)}`)
		assert.equal(error.code, code)
		return true
	})
}

describe('safeFetch refuses destinations outside the Internet', () => {
	const blocked: readonly (readonly [string, string])[] = [
		['IPv4 loopback', 'http://127.0.0.1/'],
		['a decimal IPv4 that is loopback', 'http://2130706433/'],
		['the unspecified address', 'http://0.0.0.0:8080/'],
		['a private 10/8 address', 'http://10.0.0.5/'],
		['a private 172.16/12 address', 'http://172.16.3.4/'],
		['a private 192.168/16 address', 'http://192.168.1.1/'],
		['CGNAT', 'http://100.64.0.1/'],
		['cloud metadata', 'http://169.254.169.254/latest/meta-data/'],
		['IPv6 loopback', 'http://[::1]/'],
		['IPv6 link-local', 'http://[fe80::1]/'],
		['IPv6 unique local (AWS IMDS)', 'http://[fd00:ec2::254]/'],
		['an IPv4-mapped loopback', 'http://[::ffff:127.0.0.1]/'],
		['an IPv4-mapped metadata address', 'http://[::ffff:169.254.169.254]/'],
		['NAT64 of a private address', 'http://[64:ff9b::a00:1]/'],
		['localhost', 'http://localhost:3000/'],
		['a subdomain of localhost', 'http://app.localhost/'],
		['a name that resolves to a private address', 'http://internal.example/'],
		['a name with a private address among public ones', 'http://mixed.example/'],
		['a cloud metadata name', 'http://metadata.google.internal/computeMetadata/v1/'],
		['a name that resolves to IPv6 loopback', 'https://v6-loopback.example/'],
	]
	for (const [name, url] of blocked) {
		test(`refuses ${name}`, async () => {
			const { recorder, safeFetch } = setup()
			await rejectsWith(safeFetch(url), 'BLOCKED_ADDRESS')
			assert.equal(recorder.requests.length, 0)
		})
	}
})

describe('safeFetch connects to the address it checked', () => {
	const allowed: readonly (readonly [string, string, string])[] = [
		['a name that resolves to a public address', 'https://public.example/feed.xml', PUBLIC_IP],
		['a public IPv4 literal', 'http://93.184.216.34/', PUBLIC_IP],
		['a public IPv6 literal', 'https://[2606:4700::1111]/', '2606:4700::1111'],
		['a public IPv4-mapped literal', 'https://[::ffff:8.8.8.8]/', '::ffff:808:808'],
	]
	for (const [name, url, address] of allowed) {
		test(`pins ${name}`, async () => {
			const { recorder, safeFetch } = setup()
			const response = await safeFetch(url)
			assert.equal(await response.text(), 'ok')
			assert.equal(recorder.requests.length, 1)
			assert.equal(recorder.requests[0]?.address, address)
			assert.equal(recorder.requests[0]?.url.href, new URL(url).href)
		})
	}

	test('resolves the name once and keeps the checked address when DNS changes (rebinding)', async () => {
		const recorder: Recorder = { lookups: [], requests: [] }
		const answers = [[PUBLIC_IP], ['127.0.0.1']]
		const lookup: SafeFetchLookup = async (host) => {
			recorder.lookups.push(host)
			return answers[recorder.lookups.length - 1] ?? ['127.0.0.1']
		}
		const safeFetch = createSafeFetch({ lookup, transport: fakeTransport(recorder, ok) })

		await safeFetch('https://rebind.example/')

		assert.deepEqual(recorder.lookups, ['rebind.example'])
		assert.equal(recorder.requests[0]?.address, PUBLIC_IP)
	})

	test('without a resolver (workerd) it still refuses literal addresses and localhost, and leaves names unpinned', async () => {
		const { recorder, safeFetch } = setup(ok, false)
		await rejectsWith(safeFetch('http://169.254.169.254/'), 'BLOCKED_ADDRESS')
		await rejectsWith(safeFetch('http://localhost/'), 'BLOCKED_ADDRESS')
		await safeFetch('https://public.example/')
		assert.equal(recorder.requests.length, 1)
		assert.equal(recorder.requests[0]?.address, undefined)
	})
})

describe('safeFetch validates the URL', () => {
	const invalid: readonly (readonly [string, string | URL, string, Parameters<ReturnType<typeof createSafeFetch>>[1]?])[] = [
		['a file URL', 'file:///etc/passwd', 'PROTOCOL_NOT_ALLOWED'],
		['an FTP URL', 'ftp://public.example/', 'PROTOCOL_NOT_ALLOWED'],
		['a data URL', 'data:text/plain,hello', 'PROTOCOL_NOT_ALLOWED'],
		['a gopher URL', 'gopher://public.example:70/', 'PROTOCOL_NOT_ALLOWED'],
		['http when only https is allowed', 'http://public.example/', 'PROTOCOL_NOT_ALLOWED', { protocols: ['https:'] }],
		['a relative URL', '/api/internal', 'INVALID_URL'],
		['text that is not a URL', 'not a url', 'INVALID_URL'],
		['credentials in the URL', 'https://user:secret@public.example/', 'INVALID_URL'],
		['a host outside allowedHosts', 'https://evil.example/', 'HOST_NOT_ALLOWED', { allowedHosts: ['api.example.com', '*.cdn.example'] }],
		['an allowed host that resolves to a private address', 'https://internal.example/', 'BLOCKED_ADDRESS', { allowedHosts: ['internal.example'] }],
		['a name that does not resolve', 'https://missing.example/', 'DNS_FAILED'],
		['a name without addresses', 'https://empty.example/', 'DNS_FAILED'],
	]
	for (const [name, url, code, init] of invalid) {
		test(`refuses ${name} with ${code}`, async () => {
			const { recorder, safeFetch } = setup()
			await rejectsWith(safeFetch(url, init), code)
			assert.equal(recorder.requests.length, 0)
		})
	}

	test('accepts the hosts of allowedHosts, wildcards included', async () => {
		const { recorder, safeFetch } = setup()
		const allowedHosts = ['api.example.com', '*.cdn.example']
		await safeFetch('https://api.example.com/v1', { allowedHosts })
		await safeFetch(new URL('https://img.cdn.example/a.png'), { allowedHosts })
		assert.equal(recorder.requests.length, 2)
	})
})

describe('safeFetch follows redirects by hand', () => {
	test('refuses a redirect to cloud metadata after connecting only once', async () => {
		const { recorder, safeFetch } = setup(redirectTo('http://169.254.169.254/latest/meta-data/'))
		await rejectsWith(safeFetch('https://public.example/'), 'BLOCKED_ADDRESS')
		assert.equal(recorder.requests.length, 1)
	})

	test('resolves the new host on each hop and refuses one that is internal', async () => {
		const { recorder, safeFetch } = setup(redirectTo('http://internal.example/admin'))
		await rejectsWith(safeFetch('https://public.example/'), 'BLOCKED_ADDRESS')
		assert.deepEqual(recorder.lookups, ['public.example', 'internal.example'])
	})

	test('refuses a redirect to a scheme that is not allowed', async () => {
		const { safeFetch } = setup(redirectTo('file:///etc/passwd'))
		await rejectsWith(safeFetch('https://public.example/'), 'PROTOCOL_NOT_ALLOWED')
	})

	test('refuses a redirect to a host outside allowedHosts', async () => {
		const { safeFetch } = setup(redirectTo('https://evil.example/'))
		await rejectsWith(safeFetch('https://public.example/', { allowedHosts: ['public.example'] }), 'HOST_NOT_ALLOWED')
	})

	test('stops after maxRedirects hops', async () => {
		const { recorder, safeFetch } = setup(redirectTo('/again'))
		await rejectsWith(safeFetch('https://public.example/', { maxRedirects: 2 }), 'TOO_MANY_REDIRECTS')
		assert.equal(recorder.requests.length, 3)
	})

	test('returns the final response, pinned to the address of its own host', async () => {
		const { recorder, safeFetch } = setup((_request, index) => (index === 0 ? new Response(null, { status: 301, headers: { location: 'https://other.example/final' } }) : new Response('final')))
		const response = await safeFetch('https://public.example/start')
		assert.equal(await response.text(), 'final')
		assert.equal(response.url, 'https://other.example/final')
		assert.equal(response.redirected, true)
		assert.deepEqual(
			recorder.requests.map((request) => request.address),
			[PUBLIC_IP, OTHER_PUBLIC_IP],
		)
	})

	const methods: readonly (readonly [number, string, string, boolean])[] = [
		[301, 'POST', 'GET', false],
		[302, 'POST', 'GET', false],
		[303, 'PUT', 'GET', false],
		[307, 'POST', 'POST', true],
		[308, 'PUT', 'PUT', true],
	]
	for (const [status, method, nextMethod, keepsBody] of methods) {
		test(`a ${status} after ${method} continues with ${nextMethod}${keepsBody ? ' and the same body' : ' without a body'}`, async () => {
			const { recorder, safeFetch } = setup((_request, index) => (index === 0 ? new Response(null, { status, headers: { location: '/next' } }) : new Response('ok')))
			await safeFetch('https://public.example/', { method, body: 'payload', headers: { 'content-type': 'text/plain' } })
			const next = recorder.requests[1]
			assert.equal(next?.method, nextMethod)
			assert.equal(next?.body === undefined ? undefined : new TextDecoder().decode(next.body), keepsBody ? 'payload' : undefined)
			assert.equal(next?.headers.has('content-type'), keepsBody)
		})
	}

	test('drops credentials when a redirect changes origin', async () => {
		const { recorder, safeFetch } = setup((_request, index) => (index === 0 ? redirectTo('https://other.example/')(_request, index) : new Response('ok')))
		await safeFetch('https://public.example/', { headers: { authorization: 'Bearer token', cookie: 'sid=1', accept: 'text/html' } })
		const next = recorder.requests[1]
		assert.equal(next?.headers.has('authorization'), false)
		assert.equal(next?.headers.has('cookie'), false)
		assert.equal(next?.headers.get('accept'), 'text/html')
	})

	test('with redirect: "manual" returns the redirect without following it', async () => {
		const { recorder, safeFetch } = setup(redirectTo('http://169.254.169.254/'))
		const response = await safeFetch('https://public.example/', { redirect: 'manual' })
		assert.equal(response.status, 302)
		assert.equal(recorder.requests.length, 1)
	})

	test('with redirect: "error" refuses any redirect', async () => {
		const { safeFetch } = setup(redirectTo('https://other.example/'))
		await rejectsWith(safeFetch('https://public.example/', { redirect: 'error' }), 'REDIRECT_NOT_ALLOWED')
	})
})

/** A body that sends `chunks` and then stays open until the reader cancels it. */
function chunkedBody(chunks: readonly string[], close = true): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder()
	return new ReadableStream({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
			if (close) controller.close()
		},
	})
}

describe('safeFetch limits the response', () => {
	test('refuses a declared Content-Length over maxBytes before reading the body', async () => {
		const { safeFetch } = setup(() => new Response('x'.repeat(20), { headers: { 'content-length': '20' } }))
		await rejectsWith(safeFetch('https://public.example/', { maxBytes: 10 }), 'RESPONSE_TOO_LARGE')
	})

	test('fails the body read once a stream without length goes past maxBytes', async () => {
		const { safeFetch } = setup(() => new Response(chunkedBody(['12345', '67890', 'abc'])))
		const response = await safeFetch('https://public.example/', { maxBytes: 12 })
		await rejectsWith(response.text(), 'RESPONSE_TOO_LARGE')
	})

	test('reads a body within maxBytes', async () => {
		const { safeFetch } = setup(() => new Response(chunkedBody(['12345', '67890'])))
		const response = await safeFetch('https://public.example/', { maxBytes: 10 })
		assert.equal(await response.text(), '1234567890')
	})

	test('times out a connection that does not answer', async (t) => {
		t.mock.timers.enable({ apis: ['setTimeout'] })
		let connected!: () => void
		const started = new Promise<void>((resolve) => (connected = resolve))
		const recorder: Recorder = { lookups: [], requests: [] }
		const transport: SafeFetchTransport = (request) => {
			connected()
			return new Promise((_resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason)))
		}
		const safeFetch = createSafeFetch({ lookup: fakeLookup(recorder), transport })

		const pending = safeFetch('https://public.example/', { timeoutMs: 5_000 })
		await started
		t.mock.timers.tick(5_000)

		await rejectsWith(pending, 'TIMEOUT')
	})

	test('times out a body that stops sending', async (t) => {
		t.mock.timers.enable({ apis: ['setTimeout'] })
		const { safeFetch } = setup(() => new Response(chunkedBody(['partial'], false)))

		const response = await safeFetch('https://public.example/', { timeoutMs: 5_000 })
		const reading = response.text()
		t.mock.timers.tick(5_000)

		await rejectsWith(reading, 'TIMEOUT')
	})

	test('rejects with the reason of the caller signal when it aborts', async () => {
		const recorder: Recorder = { lookups: [], requests: [] }
		const controller = new AbortController()
		const transport: SafeFetchTransport = (request) => {
			controller.abort(new Error('cancelled by caller'))
			return Promise.reject(request.signal.reason)
		}
		const safeFetch = createSafeFetch({ lookup: fakeLookup(recorder), transport })
		await assert.rejects(safeFetch('https://public.example/', { signal: controller.signal }), { message: 'cancelled by caller' })
	})
})

test('isPublicAddress tells Internet addresses from the rest', () => {
	const cases: readonly (readonly [string, boolean])[] = [
		// Public.
		[PUBLIC_IP, true],
		[OTHER_PUBLIC_IP, true],
		['100.63.255.255', true],
		['100.128.0.1', true],
		['172.15.0.1', true],
		['172.32.0.1', true],
		['2606:4700:4700::1111', true],
		['2001:4860:4860::8888', true],
		['2606:4700::1%eth0', true],
		['::ffff:8.8.8.8', true],
		['64:ff9b::808:808', true],
		['2002:808:808::1', true],
		// Non-public IPv4.
		['0.0.0.0', false],
		['10.1.2.3', false],
		['100.64.0.1', false],
		['100.127.255.255', false],
		['127.0.0.1', false],
		['169.254.169.254', false],
		['172.16.0.1', false],
		['172.31.255.255', false],
		['192.0.0.1', false],
		['192.0.2.1', false],
		['192.88.99.1', false],
		['192.168.1.1', false],
		['198.18.0.1', false],
		['198.19.255.255', false],
		['198.51.100.1', false],
		['203.0.113.1', false],
		['224.0.0.1', false],
		['240.0.0.1', false],
		['255.255.255.255', false],
		// Non-public IPv6.
		['::', false],
		['::1', false],
		['fc00::1', false],
		['fd12:3456::1', false],
		['fe80::1', false],
		['fe80::1%eth0', false],
		['fec0::1', false],
		['ff02::1', false],
		['2001:db8::1', false],
		['2001::1', false],
		['2001:1ff::1', false],
		['3fff::1', false],
		['64:ff9b::7f00:1', false],
		['2002:7f00:1::1', false],
		// IPv4 mapped into IPv6.
		['::ffff:127.0.0.1', false],
		['::ffff:7f00:1', false],
		['::ffff:169.254.169.254', false],
		['::ffff:10.0.0.1', false],
		// Not an IP: a leading zero is octal for `inet_aton` (`0177.0.0.1` is 127.0.0.1), and a zone needs a name.
		['', false],
		['example.com', false],
		['256.1.1.1', false],
		['1.2.3', false],
		['0x7f.1', false],
		['0177.0.0.1', false],
		['08.8.8.8', false],
		['::ffff:0177.0.0.1', false],
		['2606:4700::1%', false],
		['2606:4700::1%eth_0', false],
	]
	for (const [ip, expected] of cases) assert.equal(isPublicAddress(ip), expected, ip)
})

describe('nodeTransport', () => {
	test('connects to the pinned address, keeps the Host and decodes gzip', async () => {
		const server = createServer((request, response) => {
			response.writeHead(200, { 'content-encoding': 'gzip', 'x-host': request.headers.host ?? '' })
			response.end(gzipSync('pinned'))
		})
		server.listen(0, '127.0.0.1')
		await once(server, 'listening')
		const { port } = server.address() as AddressInfo
		try {
			const controller = new AbortController()
			// `.invalid` never resolves (RFC 6761): only the pinned address can reach the server.
			const response = await nodeTransport({ url: new URL(`http://pinned.invalid:${port}/`), address: '127.0.0.1', method: 'GET', headers: new Headers(), body: undefined, signal: controller.signal })
			assert.equal(response.headers.get('x-host'), `pinned.invalid:${port}`)
			assert.equal(response.headers.has('content-encoding'), false)
			assert.equal(await response.text(), 'pinned')
		} finally {
			server.closeAllConnections()
			server.close()
		}
	})
})
