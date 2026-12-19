import assert from 'node:assert/strict'
import test from 'node:test'

import type { Schema } from '../src/framework-server.ts'

import { createRequestContext, defineApiRoute, dispatchApiRoute, MemorySessionStore, SessionManager } from '../src/framework-server.ts'

const mebibyte = 1024 * 1024
const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })

const textBody: Schema<{ text: string }> = {
	'~standard': {
		version: 1,
		validate: (value) => (typeof (value as { text?: unknown } | null)?.text === 'string' ? { value: value as { text: string } } : { issues: [{ message: 'text' }] }),
	},
}
const sizeSchema: Schema<number> = { '~standard': { version: 1, validate: (value) => (typeof value === 'number' ? { value } : { issues: [{ message: 'size' }] }) } }

/** A route that answers the length of `text`, with the given `bodyLimit` (the default one if omitted). */
function routeWith(bodyLimit?: number) {
	return defineApiRoute({ auth: 'public', ...(bodyLimit === undefined ? {} : { bodyLimit }), body: textBody, response: sizeSchema, handler: ({ body }) => body.text.length })
}

function jsonOf(text: string): string {
	return JSON.stringify({ text })
}

/** A JSON POST; `chunked` sends it as a stream, so it has no `Content-Length`. */
function post(payload: string, chunked = false): Request {
	const headers = { 'content-type': 'application/json', origin: 'http://localhost' }
	if (!chunked) return new Request('http://localhost/api/import', { method: 'POST', headers, body: payload })
	const bytes = new TextEncoder().encode(payload)
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (let offset = 0; offset < bytes.length; offset += 64 * 1024) controller.enqueue(bytes.subarray(offset, offset + 64 * 1024))
			controller.close()
		},
	})
	return new Request('http://localhost/api/import', { method: 'POST', headers, body, duplex: 'half' } as RequestInit)
}

async function answer(route: ReturnType<typeof routeWith>, request: Request): Promise<[number, unknown]> {
	const response = await dispatchApiRoute(route, createRequestContext(request, {}, await sessions.load(request)), sessions)
	return [response.status, await response.json()]
}

const cases: { name: string; limit: number | undefined; size: number; chunked: boolean; status: number }[] = [
	{ name: 'no bodyLimit keeps the 1 MiB default', limit: undefined, size: 2 * mebibyte, chunked: false, status: 413 },
	{ name: 'no bodyLimit accepts a body under the default', limit: undefined, size: mebibyte / 2, chunked: false, status: 200 },
	{ name: 'bodyLimit accepts a body above the default', limit: 4 * mebibyte, size: 2 * mebibyte, chunked: false, status: 200 },
	{ name: 'bodyLimit rejects a body above it by Content-Length', limit: 4 * mebibyte, size: 5 * mebibyte, chunked: false, status: 413 },
	{ name: 'bodyLimit rejects a streamed body above it', limit: 4 * mebibyte, size: 5 * mebibyte, chunked: true, status: 413 },
	{ name: 'bodyLimit accepts a streamed body above the default', limit: 4 * mebibyte, size: 2 * mebibyte, chunked: true, status: 200 },
	{ name: 'a lower bodyLimit also lowers the limit of that route', limit: 1024, size: 2048, chunked: false, status: 413 },
]

for (const { name, limit, size, chunked, status } of cases) {
	test(`defineApiRoute: ${name}`, async () => {
		const [code, body] = await answer(routeWith(limit), post(jsonOf('x'.repeat(size - 100)), chunked))
		assert.equal(code, status)
		if (status === 413) assert.equal((body as { code: string }).code, 'BODY_TOO_LARGE')
	})
}

test('defineApiRoute: a Content-Length over bodyLimit is refused without reading the body', async () => {
	let pulled = false
	// A zero high-water mark: the stream is pulled only when someone reads it.
	const body = new ReadableStream<Uint8Array>(
		{
			pull() {
				pulled = true
			},
		},
		{ highWaterMark: 0 },
	)
	const request = new Request('http://localhost/api/import', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost', 'content-length': String(5 * mebibyte) }, body, duplex: 'half' } as RequestInit)
	const [code] = await answer(routeWith(4 * mebibyte), request)
	assert.equal(code, 413)
	assert.equal(pulled, false)
})

const invalid: unknown[] = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER, 128 * mebibyte + 1, '24mb', null]

for (const value of invalid) {
	test(`defineApiRoute: bodyLimit ${String(value)} fails when the route is defined`, () => {
		assert.throws(() => routeWith(value as number), RangeError)
	})
}

test('defineApiRoute: bodyLimit accepts the largest allowed value', () => {
	assert.doesNotThrow(() => routeWith(128 * mebibyte))
})
