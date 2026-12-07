// The client of the Claude Messages API, with `fetch` simulated: the shape of a request, the
// retries of transient failures, errors that never carry the key or the request, and a tool call
// whose assistant content goes back unchanged.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import type { ClaudeClientOptions, ContentBlock, ToolDefinition } from '../src/agent/client'

import { apiVersion, ClaudeError, createClaudeClient, defaultMaxTokens, defaultModel, isToolUse, maxAttempts } from '../src/agent/client'

const apiKey = 'sk-ant-test-0123456789abcdefghij'
const secretPrompt = 'system prompt marker 7f3a'

const tools: ToolDefinition[] = [
	{ name: 'read_document', description: 'Read a document.', input_schema: { type: 'object', properties: { file: { type: 'string' } }, required: ['file'] } },
	{ name: 'finish', description: 'End the run.', input_schema: { type: 'object', properties: {} } },
]

interface Call {
	readonly url: string
	readonly headers: Record<string, string>
	readonly body: Record<string, unknown>
}

/** A response of the API with JSON `body`. */
function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
}

/** A successful response of the API with `content`. */
function message(content: readonly ContentBlock[], stopReason = 'end_turn'): Response {
	return json(200, { id: 'msg_1', type: 'message', role: 'assistant', model: defaultModel, content, stop_reason: stopReason, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 3, cache_creation_input_tokens: 2 } })
}

/** A client whose `fetch` answers with `responses` in order and records each call; `sleep` records the waits. */
function scripted(responses: ReadonlyArray<Response | Error>, options: Partial<ClaudeClientOptions> = {}) {
	const calls: Call[] = []
	const waits: number[] = []
	let index = 0
	const fake: typeof fetch = async (input, init) => {
		calls.push({ url: String(input), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) as Record<string, unknown> })
		const next = responses[Math.min(index++, responses.length - 1)]!
		if (next instanceof Error) throw next
		return next.clone()
	}
	const client = createClaudeClient({ apiKey, fetch: fake, sleep: async (ms) => void waits.push(ms), ...options })
	return { client, calls, waits }
}

const request = { system: secretPrompt, tools, messages: [{ role: 'user' as const, content: 'Start.' }] }

describe('Claude client', () => {
	test('a request carries the key, the version, the model, adaptive thinking and cache breakpoints on the tools and the system prompt', async () => {
		const { client, calls } = scripted([message([{ type: 'text', text: 'Hello' }])])
		const response = await client.messages(request)

		assert.equal(calls.length, 1)
		const [call] = calls
		assert.equal(call!.url, 'https://api.anthropic.com/v1/messages')
		assert.deepEqual(call!.headers, { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': apiVersion })
		const body = call!.body as { model: string; max_tokens: number; thinking: unknown; cache_control: unknown; system: Array<Record<string, unknown>>; tools: Array<Record<string, unknown>>; messages: unknown; stream?: unknown }
		assert.deepEqual([body.model, body.max_tokens, body.thinking, body.cache_control, body.stream], [defaultModel, defaultMaxTokens, { type: 'adaptive' }, { type: 'ephemeral' }, undefined])
		assert.deepEqual(body.system, [{ type: 'text', text: secretPrompt, cache_control: { type: 'ephemeral' } }])
		assert.deepEqual(
			body.tools.map((tool) => tool.cache_control ?? null),
			[null, { type: 'ephemeral' }],
			'only the last tool carries the breakpoint',
		)
		assert.deepEqual(body.messages, request.messages)
		assert.deepEqual(response.usage, { inputTokens: 10, outputTokens: 5, cacheReadTokens: 3, cacheWriteTokens: 2 })
		assert.equal(response.stopReason, 'end_turn')
	})

	test('the model comes from the option, then DOCS_AGENT_MODEL, and a missing key fails before any request', () => {
		const previous = { key: process.env.ANTHROPIC_API_KEY, model: process.env.DOCS_AGENT_MODEL }
		try {
			process.env.DOCS_AGENT_MODEL = 'claude-from-env'
			assert.equal(createClaudeClient({ apiKey }).model, 'claude-from-env')
			assert.equal(createClaudeClient({ apiKey, model: 'claude-option' }).model, 'claude-option')
			delete process.env.ANTHROPIC_API_KEY
			assert.throws(
				() => createClaudeClient(),
				(error: unknown) => error instanceof ClaudeError && /ANTHROPIC_API_KEY is not set/.test(error.message),
			)
		} finally {
			for (const [name, value] of [
				['ANTHROPIC_API_KEY', previous.key],
				['DOCS_AGENT_MODEL', previous.model],
			] as const) {
				if (value === undefined) delete process.env[name]
				else process.env[name] = value
			}
		}
	})

	for (const { status, type, headers, wait } of [
		{ status: 429, type: 'rate_limit_error', headers: { 'retry-after': '7' }, wait: 7_000 },
		{ status: 529, type: 'overloaded_error', headers: {}, wait: 2_000 },
		{ status: 500, type: 'api_error', headers: {}, wait: 2_000 },
	]) {
		test(`a ${status} is retried after ${wait} ms and the next answer is returned`, async () => {
			const { client, calls, waits } = scripted([json(status, { type: 'error', error: { type, message: 'Try again' } }, headers), message([{ type: 'text', text: 'Done' }])])
			const response = await client.messages(request)
			assert.equal(calls.length, 2)
			assert.deepEqual(waits, [wait])
			assert.deepEqual(response.content, [{ type: 'text', text: 'Done' }])
		})
	}

	test('a transient failure that persists gives up after the last attempt, with backoff between attempts', async () => {
		const { client, calls, waits } = scripted([new TypeError('fetch failed')])
		await assert.rejects(client.messages(request), (error: unknown) => error instanceof ClaudeError && error.status === null && /could not be reached/.test(error.message))
		assert.equal(calls.length, maxAttempts)
		assert.deepEqual(waits, [2_000, 4_000, 8_000])
	})

	for (const { name, response } of [
		{ name: 'a 400 that quotes the key', response: json(400, { type: 'error', error: { type: 'invalid_request_error', message: `Bad key ${apiKey} for ${'x'.repeat(500)}` } }, { 'request-id': 'req_1' }) },
		{ name: 'a 401', response: json(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }) },
		{ name: 'a response of another shape', response: json(200, { content: 'nope' }) },
	]) {
		test(`${name} fails at once with an error that has neither the key nor the request`, async () => {
			const { client, calls } = scripted([response])
			const error = await client.messages(request).then(
				() => assert.fail('the request should fail'),
				(failure: unknown) => failure,
			)
			assert.ok(error instanceof ClaudeError)
			assert.equal(calls.length, 1, 'not retried')
			const visible = `${error.message} ${error.stack ?? ''} ${JSON.stringify(error)}`
			assert.ok(!visible.includes(apiKey), 'no key')
			assert.ok(!visible.includes(secretPrompt), 'no request body')
			assert.ok(error.message.length < 400, 'a bounded message')
		})
	}

	test('a tool call round trip passes the assistant content back unchanged, thinking blocks included', async () => {
		const assistant: ContentBlock[] = [
			{ type: 'thinking', thinking: 'I should read it.', signature: 'sig-abc' },
			{ type: 'tool_use', id: 'toolu_1', name: 'read_document', input: { file: 'docs/api.md' } },
		]
		const { client, calls } = scripted([message(assistant, 'tool_use'), message([{ type: 'text', text: 'Read.' }])])
		const first = await client.messages(request)
		assert.equal(first.stopReason, 'tool_use')
		const call = first.content.find(isToolUse)
		assert.deepEqual([call?.id, call?.name, call?.input], ['toolu_1', 'read_document', { file: 'docs/api.md' }])

		const messages = [...request.messages, { role: 'assistant' as const, content: first.content }, { role: 'user' as const, content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'the text' }] }]
		await client.messages({ ...request, messages })
		assert.deepEqual((calls[1]!.body as { messages: unknown }).messages, messages)
		assert.deepEqual((calls[1]!.body as { messages: Array<{ content: unknown }> }).messages[1]!.content, assistant)
	})

	test('the signal of the run aborts the request and stops the retries, and an aborted one sends nothing', async () => {
		const run = new AbortController()
		const signals: AbortSignal[] = []
		const overloaded: typeof fetch = async (_input, init) => {
			signals.push(init!.signal!)
			return json(529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })
		}
		// The run ends (its deadline, or a SIGTERM) while the client waits to retry.
		const client = createClaudeClient({ apiKey, fetch: overloaded, sleep: async () => run.abort() })
		const stopped = (error: unknown) => error instanceof ClaudeError && /was stopped/.test(error.message)

		await assert.rejects(client.messages({ ...request, signal: run.signal }), stopped)
		await assert.rejects(client.messages({ ...request, signal: run.signal }), stopped)

		assert.equal(signals.length, 1, 'no retry and no new request once the run ended')
		assert.equal(signals[0]!.aborted, true, 'the request follows the signal of the run')
	})

	test('max_tokens above the non-streaming limit is refused before any request', async () => {
		const { client, calls } = scripted([message([])])
		await assert.rejects(client.messages({ ...request, maxTokens: defaultMaxTokens + 1 }), RangeError)
		assert.equal(calls.length, 0)
	})
})
