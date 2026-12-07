import assert from 'node:assert/strict'
import test from 'node:test'

import type { ChatStreamEvent } from '../src/types.ts'

import { AiError, createAnthropic } from '../src/anthropic.ts'
import { anthropicStream, chunkedResponse, fakeFetch, splitEvery } from './helpers.ts'

const conversation = [{ content: 'Hola', role: 'user' }] as const

async function collect(events: AsyncIterable<ChatStreamEvent>): Promise<ChatStreamEvent[]> {
	const all: ChatStreamEvent[] = []
	for await (const event of events) all.push(event)
	return all
}

test('stream turns the Anthropic events into text and a final done, even when chunks cut events in half', async () => {
	const fetch = fakeFetch(() => chunkedResponse(splitEvery(anthropicStream(['¡Ho', 'la!']), 7)))
	const claude = createAnthropic({ apiKey: 'test-key', effort: 'low', fetch })

	const events = await collect(claude.stream({ messages: conversation, system: 'Sé breve.' }))

	assert.deepEqual(events, [
		{ text: '¡Ho', type: 'text' },
		{ text: 'la!', type: 'text' },
		{ stopReason: 'end', type: 'done', usage: { inputTokens: 12, outputTokens: 7 } },
	])
	const [{ init, url }] = fetch.calls
	assert.equal(url, 'https://api.anthropic.com/v1/messages')
	assert.deepEqual(init.headers, { 'anthropic-beta': 'server-side-fallback-2026-07-01', 'anthropic-version': '2026-10-21', 'content-type': 'application/json', 'x-api-key': 'test-key' })
	assert.deepEqual(JSON.parse(String(init.body)), { fallbacks: 'default', max_tokens: 16_000, messages: conversation, model: 'claude-opus-5-5', output_config: { effort: 'low' }, stream: true, system: 'Sé breve.' })
})

test('generate joins the text blocks and reports why the answer stopped', async () => {
	const fetch = fakeFetch(() =>
		Response.json({
			content: [
				{ thinking: '', type: 'thinking' },
				{ text: 'Uno ', type: 'text' },
				{ text: 'dos', type: 'text' },
			],
			stop_reason: 'max_tokens',
			usage: { input_tokens: 3, output_tokens: 4 },
		}),
	)
	const claude = createAnthropic({ apiKey: 'test-key', fetch, model: 'claude-haiku-5-5' })

	const result = await claude.generate({ messages: conversation })

	assert.deepEqual(result, { stopReason: 'max_tokens', text: 'Uno dos', usage: { inputTokens: 3, outputTokens: 4 } })
	const body = JSON.parse(String(fetch.calls[0]!.init.body))
	assert.equal(body.model, 'claude-haiku-5-5')
	assert.equal(body.fallbacks, undefined, 'models without fallback support must not send it')
})

for (const [status, type, code] of [
	[401, 'authentication_error', 'auth'],
	[429, 'rate_limit_error', 'rate_limited'],
	[529, 'overloaded_error', 'overloaded'],
	[400, 'invalid_request_error', 'bad_request'],
	[500, 'api_error', 'provider'],
] as const) {
	test(`an HTTP ${status} from Anthropic becomes the safe code ${code}`, async () => {
		const fetch = fakeFetch(() => Response.json({ error: { message: 'internal detail', type }, type: 'error' }, { status }))
		const claude = createAnthropic({ apiKey: 'test-key', fetch })

		await assert.rejects(claude.generate({ messages: conversation }), (error: unknown) => error instanceof AiError && error.code === code && error.status === status && !error.message.includes('internal detail'))
		assert.deepEqual(await collect(claude.stream({ messages: conversation })), [{ code, type: 'error' }])
	})
}

test('an error event in the middle of the stream ends it with that error', async () => {
	const sse = `event: content_block_delta\ndata: ${JSON.stringify({ delta: { text: 'Hola', type: 'text_delta' }, type: 'content_block_delta' })}\n\nevent: error\ndata: ${JSON.stringify({ error: { type: 'overloaded_error' }, type: 'error' })}\n\n`
	const claude = createAnthropic({ apiKey: 'test-key', fetch: fakeFetch(() => chunkedResponse([sse])) })

	assert.deepEqual(await collect(claude.stream({ messages: conversation })), [
		{ text: 'Hola', type: 'text' },
		{ code: 'overloaded', type: 'error' },
	])
})

test('a stream cut before message_stop ends with a provider error instead of a silent done', async () => {
	const claude = createAnthropic({ apiKey: 'test-key', fetch: fakeFetch(() => chunkedResponse([anthropicStream(['Hola']).split('event: message_stop')[0]!])) })

	const events = await collect(claude.stream({ messages: conversation }))

	assert.deepEqual(events.at(-1), { code: 'provider', type: 'error' })
})

test('toResponse sends one JSON event per line for useChat', async () => {
	const claude = createAnthropic({ apiKey: 'test-key', fetch: fakeFetch(() => chunkedResponse([anthropicStream(['Hola'])])) })

	const response = claude.stream({ messages: conversation }).toResponse()

	assert.equal(response.headers.get('content-type'), 'application/x-ndjson; charset=utf-8')
	assert.equal(response.headers.get('cache-control'), 'no-store')
	const lines = (await response.text())
		.trimEnd()
		.split('\n')
		.map((line) => JSON.parse(line))
	assert.deepEqual(lines, [
		{ text: 'Hola', type: 'text' },
		{ stopReason: 'end', type: 'done', usage: { inputTokens: 12, outputTokens: 7 } },
	])
})

for (const [name, messages] of [
	['an empty conversation', []],
	['a conversation that starts with the assistant', [{ content: 'Hola', role: 'assistant' }]],
	['a blank message', [{ content: '  ', role: 'user' }]],
	['an unknown role', [{ content: 'Hola', role: 'system' }]],
] as const) {
	test(`rejects ${name} without calling Anthropic`, async () => {
		const fetch = fakeFetch(() => Response.json({}))
		const claude = createAnthropic({ apiKey: 'test-key', fetch })

		// Invalid on purpose, as it may arrive from an unchecked caller.
		await assert.rejects(claude.generate({ messages: messages as never }), (error: unknown) => error instanceof AiError && error.code === 'bad_request')
		assert.equal(fetch.calls.length, 0)
	})
}

test('without a key it fails when created, not on the first request', () => {
	const saved = process.env.ANTHROPIC_API_KEY
	delete process.env.ANTHROPIC_API_KEY
	try {
		assert.throws(() => createAnthropic(), /ANTHROPIC_API_KEY/)
	} finally {
		if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved
	}
})
