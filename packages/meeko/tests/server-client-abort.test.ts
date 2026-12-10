import assert from 'node:assert/strict'
import test from 'node:test'

import type { Schema } from '../src/framework-server.ts'

import { createRequestContext, defineApiRoute, defineRpc, dispatchApiRoute, dispatchRpc, MemorySessionStore, SessionManager } from '../src/framework-server.ts'

const anything: Schema<unknown> = { '~standard': { version: 1, validate: (value) => ({ value }) } }
const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })

/** A request whose client aborts while the handler works, so the handler fails with the signal's reason. */
function abortingRequest(path: string, controller: AbortController): Request {
	return new Request(`http://localhost${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost' }, body: '{}', signal: controller.signal })
}

/** The handler of an aborted request fails with an `AbortError` while another one with the same error stays a failure. */
const cases = [
	{ name: 'API', run: (controller: AbortController, observer: (error: unknown) => void, fail: (signal: AbortSignal) => never) => dispatch(defineApiRoute({ body: anything, response: anything, handler: ({ context }) => fail(context.signal) }), controller, observer) },
	{ name: 'RPC', run: (controller: AbortController, observer: (error: unknown) => void, fail: (signal: AbortSignal) => never) => dispatchRpcWith(defineRpc({ input: anything, output: anything, handler: ({ context }) => fail(context.signal) }), controller, observer) },
]

async function dispatch(route: ReturnType<typeof defineApiRoute>, controller: AbortController, observer: (error: unknown) => void): Promise<void> {
	const request = abortingRequest('/api/work', controller)
	await dispatchApiRoute(route, createRequestContext(request, {}, await sessions.load(request)), sessions, {}, observer)
}

async function dispatchRpcWith(rpc: ReturnType<typeof defineRpc>, controller: AbortController, observer: (error: unknown) => void): Promise<void> {
	const request = abortingRequest('/_meeko/rpc/work', controller)
	await dispatchRpc(rpc, createRequestContext(request, {}, await sessions.load(request)), sessions, observer)
}

for (const { name, run } of cases) {
	test(`${name}: an AbortError after the client left is not reported as a server error`, async () => {
		const controller = new AbortController()
		const reported: unknown[] = []
		await run(
			controller,
			(error) => reported.push(error),
			(signal) => {
				controller.abort()
				throw signal.reason
			},
		)
		assert.deepEqual(reported, [])
	})

	test(`${name}: an error that is not an abort is still reported while the client is gone`, async () => {
		const controller = new AbortController()
		const reported: unknown[] = []
		await run(
			controller,
			(error) => reported.push(error),
			() => {
				controller.abort()
				throw new Error('database down')
			},
		)
		assert.equal(reported.length, 1)
	})
}

test('an AbortError while the client is still connected is reported', async () => {
	const reported: unknown[] = []
	const route = defineApiRoute({
		body: anything,
		response: anything,
		handler: () => {
			throw new DOMException('timed out upstream', 'AbortError')
		},
	})
	const request = abortingRequest('/api/work', new AbortController())
	await dispatchApiRoute(route, createRequestContext(request, {}, await sessions.load(request)), sessions, {}, (error) => reported.push(error))
	assert.equal(reported.length, 1)
})
