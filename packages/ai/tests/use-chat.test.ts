import { createRoot } from '@meekojs/meeko'
import assert from 'node:assert/strict'
import test from 'node:test'

import type { ChatMessage, ChatStopReason } from '../src/types.ts'
import type { UseChatOptions } from '../src/use-chat.ts'

import { createAnthropic } from '../src/anthropic.ts'
import { useChat } from '../src/use-chat.ts'
import { anthropicStream, chunkedResponse, fakeFetch, splitEvery } from './helpers.ts'

/** Mounts useChat inside a reactive root, as a component would. */
function mountChat(options: UseChatOptions) {
	let dispose!: () => void
	const chat = createRoot((release) => {
		dispose = release
		return useChat(options)
	})
	return { chat, dispose }
}

/** A chat route served by the real server stream, as `stream.toResponse()` would answer it. */
function routeAnsweringWith(parts: readonly string[]) {
	const claude = createAnthropic({ apiKey: 'test-key', fetch: fakeFetch(() => chunkedResponse(splitEvery(anthropicStream(parts), 11))) })
	return fakeFetch(async (_url, init) => {
		const { messages } = JSON.parse(String(init.body)) as { messages: ChatMessage[] }
		return claude.stream({ messages }).toResponse()
	})
}

test('send shows the reply as it arrives and leaves the chat idle with the full conversation', async () => {
	const route = routeAnsweringWith(['¡Hola', ', Diego!'])
	const finished: [ChatMessage, ChatStopReason][] = []
	const { chat } = mountChat({ api: '/api/chat', body: () => ({ conversationId: 'c1' }), fetch: route, onFinish: (message, reason) => finished.push([message, reason]) })

	const sending = chat.send('  Hola  ')
	assert.equal(chat.status.value, 'streaming')
	await sending

	assert.equal(chat.status.value, 'idle')
	assert.equal(chat.error.value, null)
	assert.deepEqual(chat.messages.value, [
		{ content: 'Hola', role: 'user' },
		{ content: '¡Hola, Diego!', role: 'assistant' },
	])
	assert.deepEqual(finished, [[{ content: '¡Hola, Diego!', role: 'assistant' }, 'end']])
	assert.deepEqual(JSON.parse(String(route.calls[0]!.init.body)), { conversationId: 'c1', messages: [{ content: 'Hola', role: 'user' }] })
})

for (const [name, response, error] of [
	['the route answers with an HTTP error', () => Response.json({ code: 'FORBIDDEN' }, { status: 403 }), { code: 'http', status: 403 }],
	['the stream reports a provider error', () => chunkedResponse([`${JSON.stringify({ code: 'rate_limited', type: 'error' })}\n`]), { code: 'rate_limited' }],
	['the stream ends without done', () => chunkedResponse([`${JSON.stringify({ text: 'Ho', type: 'text' })}\n`]), { code: 'network' }],
	['the network fails', () => Promise.reject(new TypeError('fetch failed')), { code: 'network' }],
] as const) {
	test(`when ${name}, the chat shows an error and keeps the user's message to retry`, async () => {
		const { chat } = mountChat({ api: '/api/chat', fetch: fakeFetch(response) })

		await chat.send('Hola')

		assert.equal(chat.status.value, 'error')
		assert.deepEqual(chat.error.value, error)
		assert.equal(chat.messages.value[0]?.content, 'Hola')
		assert.notEqual(chat.messages.value.at(-1)?.content, '', 'an empty assistant reply must not stay in the conversation')
	})
}

test('stop keeps the text received so far and leaves the chat idle', async () => {
	let started!: () => void
	const startedStreaming = new Promise<void>((resolve) => (started = resolve))
	const route = fakeFetch((_url, init) => {
		const encoder = new TextEncoder()
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(encoder.encode(`${JSON.stringify({ text: 'Parcial', type: 'text' })}\n`))
				init.signal?.addEventListener('abort', () => controller.error(init.signal!.reason))
				started()
			},
		})
		return new Response(body)
	})
	const { chat } = mountChat({ api: '/api/chat', fetch: route })

	const sending = chat.send('Hola')
	await startedStreaming
	await new Promise((resolve) => setImmediate(resolve))
	chat.stop()
	await sending

	assert.equal(chat.status.value, 'idle')
	assert.equal(chat.error.value, null)
	assert.deepEqual(chat.messages.value.at(-1), { content: 'Parcial', role: 'assistant' })
})

test('ignores blank messages and a second send while a reply is streaming', async () => {
	const route = routeAnsweringWith(['Hola'])
	const { chat } = mountChat({ api: '/api/chat', fetch: route })

	await chat.send('   ')
	const first = chat.send('Uno')
	await chat.send('Dos')
	await first

	assert.equal(route.calls.length, 1)
	assert.deepEqual(
		chat.messages.value.map((message) => message.content),
		['Uno', 'Hola'],
	)
})

test('disposing the component aborts the reply in flight', async () => {
	let aborted = false
	const route = fakeFetch(
		(_url, init) =>
			new Promise<Response>((_resolve, reject) => {
				init.signal?.addEventListener('abort', () => {
					aborted = true
					reject(init.signal!.reason)
				})
			}),
	)
	const { chat, dispose } = mountChat({ api: '/api/chat', fetch: route })

	const sending = chat.send('Hola')
	dispose()
	await sending

	assert.equal(aborted, true)
})
