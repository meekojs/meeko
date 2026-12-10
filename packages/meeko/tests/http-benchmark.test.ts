import type { AddressInfo } from 'node:net'

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'

import { runLoad } from '../benchmarks/http-load.ts'

/** A local server with one path per kind of response the load generator must tell apart. */
async function localServer(context: { after(fn: () => Promise<void>): void }): Promise<string> {
	const body = 'ok'
	const server = createServer((request, response) => {
		if (request.url === '/sized') response.writeHead(200, { 'content-length': body.length }).end(body)
		else if (request.url === '/chunked') response.writeHead(200).end(body)
		else if (request.url === '/missing') response.writeHead(404, { 'content-length': 0 }).end()
		else request.socket.destroy()
	})
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
	context.after(
		() =>
			new Promise<void>((done) => {
				server.closeAllConnections()
				server.close(() => done())
			}),
	)
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const options = { connections: 4, seconds: 0.2 }

for (const path of ['/sized', '/chunked']) {
	test(`the load generator counts every 2xx response of ${path} with its latency`, async (context) => {
		const origin = await localServer(context)

		const result = await runLoad({ ...options, url: origin + path })

		assert.ok(result.requests > options.connections, `only ${result.requests} requests`)
		assert.deepEqual({ non2xx: result.non2xx, socketErrors: result.socketErrors }, { non2xx: 0, socketErrors: 0 })
		assert.ok(result.p50 > 0 && result.p50 <= result.p95 && result.p95 <= result.max)
	})
}

test('the load generator reports the responses outside 2xx by status', async (context) => {
	const origin = await localServer(context)

	const result = await runLoad({ ...options, url: `${origin}/missing` })

	assert.ok(result.requests > 0)
	assert.equal(result.non2xx, result.requests)
	assert.deepEqual(result.statuses, { 404: result.requests })
})

test('the load generator reports the connections the server drops with a request in flight', async (context) => {
	const origin = await localServer(context)

	const result = await runLoad({ ...options, url: `${origin}/dropped` })

	assert.deepEqual({ requests: result.requests, socketErrors: result.socketErrors }, { requests: 0, socketErrors: options.connections })
})

test('a paced run sends the requested rate instead of all the server can answer', async (context) => {
	const origin = await localServer(context)
	const rate = 100

	const result = await runLoad({ connections: 4, seconds: 0.5, rate, url: `${origin}/sized` })

	// Half a second at 100 requests per second: 50, give or take the timer resolution.
	assert.ok(result.requests >= 40 && result.requests <= 50, `sent ${result.requests} requests`)
	assert.equal(result.socketErrors, 0)
})
