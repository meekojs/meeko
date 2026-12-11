import assert from 'node:assert/strict'
import test from 'node:test'

import { boundedJson, boundedText } from '../src/framework-server.ts'

/** A POST whose body streams in chunks, so it has no `content-length`. */
function streamed(chunks: string[]): Request {
	const encoder = new TextEncoder()
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
			controller.close()
		},
	})
	return new Request('https://app.example/hook', { method: 'POST', body, duplex: 'half' } as RequestInit)
}

function declared(body: string, length: number): Request {
	return new Request('https://app.example/hook', { method: 'POST', body, headers: { 'content-length': String(length) } })
}

const cases: ReadonlyArray<[string, Request, string | undefined]> = [
	['a body within the limit', new Request('https://app.example/hook', { method: 'POST', body: 'a=1&b' }), 'a=1&b'],
	['a request without a body', new Request('https://app.example/hook'), ''],
	['a streamed body within the limit', streamed(['abc', 'def']), 'abcdef'],
	['a streamed body over the limit, without content-length', streamed(['abcd', 'efgh']), undefined],
	['a content-length over the limit', declared('abcd', 9999), undefined],
]

for (const [name, request, expected] of cases) {
	test(`boundedText reads ${name}`, async () => {
		assert.equal(await boundedText(request, 6), expected)
	})
}

test('boundedJson parses the body, and answers undefined past the limit', async () => {
	assert.deepEqual(await boundedJson(streamed(['{"a":', '1}']), 64), { a: 1 })
	assert.equal(await boundedJson(streamed(['{"a":', '"long value"}']), 8), undefined)
})

test('boundedJson throws INVALID_JSON (400) when the body is not JSON', async () => {
	await assert.rejects(boundedJson(streamed(['nope']), 64), { code: 'INVALID_JSON', status: 400 })
	await assert.rejects(boundedJson(new Request('https://app.example/hook'), 64), { code: 'INVALID_JSON', status: 400 })
})
