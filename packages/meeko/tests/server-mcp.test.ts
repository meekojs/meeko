import assert from 'node:assert/strict'
import test from 'node:test'

import type { AuthorizeResult, McpOAuthOptions, McpServerOptions, Schema, StoredApiKeySubject } from '../src/framework-server.ts'

import { ApiError, apiKeyAuth, createApiKey, createRequestContext, defineMcpServer, defineMcpTool, dispatchApiRoute, generateOpenApi, mcpOAuth, MemoryApiKeyStore, MemorySessionStore, SessionManager } from '../src/framework-server.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON read by path in the assertions
type Json = Record<string, any>
const version = '2026-07-28'
const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })

const amount: Schema<{ amount: number }> = {
	'~standard': { version: 1, validate: (value) => (typeof (value as Json).amount === 'number' ? { value: value as { amount: number } } : { issues: [{ message: 'Escribe un número', path: ['amount'] }] }) },
}
const toJsonSchema = () => ({ type: 'object', properties: { amount: { type: 'number' } }, required: ['amount'] })

const tools = {
	ping: defineMcpTool({ description: 'Answers pong', handler: () => 'pong' }),
	double: defineMcpTool({ description: 'Doubles an amount', input: amount, output: amount, annotations: { readOnlyHint: true }, handler: ({ input }) => ({ amount: input.amount * 2 }) }),
	missing: defineMcpTool({
		description: 'Fails with a public error',
		handler: (): string => {
			throw new ApiError('ORDER_NOT_FOUND', 404, { message: 'internal text', details: { id: 7 } })
		},
	}),
	broken: defineMcpTool({
		description: 'Fails inside',
		handler: (): string => {
			throw new Error('password=hunter2')
		},
	}),
}

const open: McpServerOptions = { name: 'shop', version: '1.0.0', instructions: 'Use ping first', authorize: () => true, toJsonSchema, tools }

interface Sent {
	readonly status: number
	readonly headers: Headers
	readonly body: Json | undefined
	readonly errors: unknown[]
}

async function post<A extends AuthorizeResult>(options: McpServerOptions<unknown, A>, body: unknown, headers: Record<string, string> = {}): Promise<Sent> {
	const request = new Request('http://localhost/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
	const errors: unknown[] = []
	const response = await dispatchApiRoute(defineMcpServer(options), createRequestContext(request, {}, await sessions.load(request)), sessions, {}, (error) => void errors.push(error))
	const text = await response.text()
	return { status: response.status, headers: response.headers, body: text ? (JSON.parse(text) as Json) : undefined, errors }
}

/** A well-formed 2026-07-28 request, with its mirrored headers. */
function call<A extends AuthorizeResult>(options: McpServerOptions<unknown, A>, method: string, params: Json = {}, headers: Record<string, string> = {}): Promise<Sent> {
	const meta = { 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {} }
	return post(options, { jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: meta } }, { 'mcp-protocol-version': version, 'mcp-method': method, ...(typeof params.name === 'string' ? { 'mcp-name': params.name } : {}), ...headers })
}

test('defineMcpServer describes itself and its tools', async () => {
	const discovered = await call(open, 'server/discover')
	assert.equal(discovered.status, 200)
	assert.deepEqual(discovered.body, {
		jsonrpc: '2.0',
		id: 1,
		result: { resultType: 'complete', supportedVersions: [version, '2025-11-25', '2025-06-18'], capabilities: { tools: {} }, instructions: 'Use ping first', ttlMs: 60_000, cacheScope: 'private', _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'shop', version: '1.0.0' } } },
	})

	const listed = (await call(open, 'tools/list')).body!.result as Json
	assert.deepEqual(listed.tools.slice(0, 2), [
		{ name: 'ping', description: 'Answers pong', inputSchema: { type: 'object', additionalProperties: false } },
		{ name: 'double', description: 'Doubles an amount', inputSchema: toJsonSchema(), outputSchema: toJsonSchema(), annotations: { readOnlyHint: true } },
	])
})

test('tools/call validates the arguments and returns text or structured content', async () => {
	const results = async (name: string, args?: Json): Promise<Json> => {
		const { _meta, resultType, ...result } = (await call(open, 'tools/call', { name, ...(args ? { arguments: args } : {}) })).body!.result as Json
		return result
	}
	assert.deepEqual(await results('ping'), { content: [{ type: 'text', text: 'pong' }] })
	assert.deepEqual(await results('double', { amount: 4 }), { content: [{ type: 'text', text: '{"amount":8}' }], structuredContent: { amount: 8 } })
	assert.deepEqual(await results('double', { amount: 'x' }), { content: [{ type: 'text', text: 'INVALID_INPUT\namount: Escribe un número' }], isError: true })
	assert.equal((await results('ping', { extra: 1 })).isError, true)
})

test('a tool shows the model only the public part of its errors', async () => {
	const missing = await call(open, 'tools/call', { name: 'missing' })
	assert.deepEqual(missing.body!.result.content, [{ type: 'text', text: 'ORDER_NOT_FOUND\n{"id":7}' }])

	const broken = await call(open, 'tools/call', { name: 'broken' })
	assert.equal(broken.status, 500)
	assert.deepEqual([broken.body!.id, broken.body!.error.code, broken.body!.error.message], [1, -32603, 'Internal error'])
	assert.doesNotMatch(JSON.stringify(broken.body), /hunter2/)
	assert.equal(broken.errors.length, 1)
})

test('a client that opens with initialize is served without a session', async () => {
	const legacy = { 'mcp-protocol-version': '2025-06-18' }
	const opened = await post(open, { jsonrpc: '2.0', id: 'a', method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } })
	assert.deepEqual(opened.body, { jsonrpc: '2.0', id: 'a', result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'shop', version: '1.0.0' }, instructions: 'Use ping first' } })
	assert.equal(opened.headers.has('mcp-session-id'), false)

	const notified = await post(open, { jsonrpc: '2.0', method: 'notifications/initialized' }, legacy)
	assert.deepEqual([notified.status, notified.body], [202, undefined])
	assert.deepEqual((await post(open, { jsonrpc: '2.0', id: 2, method: 'ping' }, legacy)).body!.result, {})
	assert.deepEqual((await post(open, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ping' } }, legacy)).body!.result, { content: [{ type: 'text', text: 'pong' }] })
})

test('a malformed or inconsistent message is refused with its JSON-RPC error, and is not a server failure', async () => {
	const meta = { 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {} }
	const request = (params: Json = {}): Json => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ping', _meta: meta, ...params } })
	const headers = { 'mcp-protocol-version': version, 'mcp-method': 'tools/call', 'mcp-name': 'ping' }
	const cases: [string, unknown, Record<string, string>, number, number][] = [
		['not JSON', '{', headers, 400, -32700],
		['a batch', [request()], headers, 400, -32600],
		['a null id', { ...request(), id: null }, headers, 400, -32600],
		['params as a list', { ...request(), params: [] }, headers, 400, -32602],
		['a header that names another tool', request(), { ...headers, 'mcp-name': 'double' }, 400, -32020],
		['a header that names another method', request(), { ...headers, 'mcp-method': 'tools/list' }, 400, -32020],
		['no version header', request(), { 'mcp-method': 'tools/call', 'mcp-name': 'ping' }, 400, -32020],
		['no metadata', request({ _meta: {} }), headers, 400, -32602],
		['an unknown version', request({ _meta: { ...meta, 'io.modelcontextprotocol/protocolVersion': '1999-01-01' } }), { ...headers, 'mcp-protocol-version': '1999-01-01' }, 400, -32022],
		['an unknown method', { ...request(), method: 'resources/list' }, { ...headers, 'mcp-method': 'resources/list' }, 404, -32601],
		['an inherited name', request({ name: 'constructor' }), { ...headers, 'mcp-name': 'constructor' }, 200, -32602],
		['arguments as text', request({ arguments: 'x' }), headers, 200, -32602],
	]
	for (const [label, body, sent, status, code] of cases) {
		const answer = await post(open, body, sent)
		assert.deepEqual([answer.status, answer.body?.error.code, answer.errors.length], [status, code, 0], label)
	}
	// A name that is not ASCII travels encoded.
	const encoded = await post(open, request(), { ...headers, 'mcp-name': `=?base64?${btoa('ping')}?=` })
	assert.equal(encoded.status, 200)
})

test('only an authorized client reaches the server, and each tool filters its own', async () => {
	const store = new MemoryApiKeyStore()
	const reader = await createApiKey(store, { client: 'reader', permissions: ['mcp'] })
	const writer = await createApiKey(store, { client: 'writer', permissions: ['mcp', 'write'] })
	const stranger = await createApiKey(store, { client: 'stranger' })
	const options = {
		name: 'shop',
		version: '1.0.0',
		authorize: apiKeyAuth(store, { permissions: ['mcp'] }),
		tools: {
			whoami: defineMcpTool({ description: 'Who calls', handler: ({ subject }: { subject: StoredApiKeySubject }) => subject.client }),
			cancel: defineMcpTool({ description: 'Cancels', authorize: (subject: StoredApiKeySubject) => subject.permissions.includes('write'), handler: () => 'done' }),
		},
	}
	const as = (key: string) => ({ authorization: `Bearer ${key}` })

	const anonymous = await call(options, 'tools/list')
	assert.deepEqual([anonymous.status, anonymous.body!.error.message, anonymous.headers.get('www-authenticate')], [401, 'UNAUTHENTICATED', 'Bearer'])
	assert.equal((await call(options, 'tools/list', {}, as(stranger.key))).status, 403)

	const names = async (key: string) => ((await call(options, 'tools/list', {}, as(key))).body!.result.tools as Json[]).map((tool) => tool.name)
	assert.deepEqual(await names(reader.key), ['whoami'])
	assert.deepEqual(await names(writer.key), ['whoami', 'cancel'])
	assert.equal((await call(options, 'tools/call', { name: 'whoami' }, as(reader.key))).body!.result.content[0].text, 'reader')
	// A forbidden tool answers the same as one that does not exist.
	const forbidden = await call(options, 'tools/call', { name: 'cancel' }, as(reader.key))
	const unknown = await call(options, 'tools/call', { name: 'nope' }, as(reader.key))
	assert.deepEqual(forbidden.body, unknown.body)
})

test('a web page, an oversized body and a flood are refused', async () => {
	const origin = { origin: 'https://evil.example' }
	assert.equal((await call(open, 'tools/list', {}, origin)).status, 403)
	assert.equal((await call({ ...open, allowedOrigins: [origin.origin] }, 'tools/list', {}, origin)).status, 200)
	assert.equal((await call({ ...open, maxBytes: 64 }, 'tools/list')).status, 413)

	const limited: McpServerOptions = { ...open, rateLimit: { limit: 1, window: '1m', key: () => 'mcp-test' } }
	await call(limited, 'tools/list')
	const second = await call(limited, 'tools/list')
	assert.equal(second.status, 429)
	assert.ok(Number(second.headers.get('retry-after')) > 0)
})

test('an MCP server is left out of the OpenAPI document', async () => {
	const manifest = { api: [{ kind: 'api' as const, file: 'mcp.post.ts', clientKey: 'mcp', pathname: '/api/mcp', method: 'POST' as const, pattern: /^\/api\/mcp$/, params: [] }], rpc: [], socket: [] }
	const document = await generateOpenApi({ manifest, info: { title: 'Shop', version: '1' }, publicSchemas: {}, toJsonSchema, load: () => Promise.resolve({ default: defineMcpServer(open) }) } as unknown as Parameters<typeof generateOpenApi>[0])
	assert.deepEqual(document.paths, {})
})

test('defineMcpServer refuses a definition that is not safe to serve', () => {
	const cases: [string, Json, RegExp][] = [
		['without authorize', { authorize: undefined }, /requires authorize/],
		['an invalid tool name', { tools: { 'a b': tools.ping } }, /invalid tool name/],
		['a schema without a converter', { toJsonSchema: undefined }, /toJsonSchema is required/],
		['an input that is not an object', { toJsonSchema: () => ({ type: 'string' }) }, /object schema/],
		['a mirrored argument', { toJsonSchema: () => ({ type: 'object', properties: { a: { type: 'string', 'x-mcp-header': 'A' } } }) }, /x-mcp-header/],
	]
	for (const [label, change, message] of cases) assert.throws(() => defineMcpServer({ ...open, ...change } as McpServerOptions), message, label)
})

const resource = 'https://shop.example/api/mcp'
const oauthOptions: McpOAuthOptions<{ userId: string }> = {
	resource,
	authorizationServers: ['https://id.example'],
	scopes: ['mcp'],
	verifyToken: (token) => {
		const valid = { subject: { userId: 'u1' }, audience: [resource], expiresAt: Date.now() + 60_000, scopes: ['mcp'] }
		return { good: valid, foreign: { ...valid, audience: 'https://other.example' }, expired: { ...valid, expiresAt: 1 }, undated: { ...valid, expiresAt: Number.NaN }, narrow: { ...valid, scopes: [] } }[token] ?? null
	},
}

test('mcpOAuth accepts only a current token issued for this server with its scopes', async () => {
	const options = { ...open, authorize: mcpOAuth(oauthOptions).authorize }
	const metadata = 'resource_metadata="https://shop.example/.well-known/oauth-protected-resource/api/mcp", scope="mcp"'
	const cases: [string | undefined, number, string | null][] = [
		['Bearer good', 200, null],
		[undefined, 401, `Bearer ${metadata}`],
		['Basic good', 401, `Bearer error="invalid_token", ${metadata}`],
		['Bearer unknown', 401, `Bearer error="invalid_token", ${metadata}`],
		['Bearer foreign', 401, `Bearer error="invalid_token", ${metadata}`],
		['Bearer expired', 401, `Bearer error="invalid_token", ${metadata}`],
		['Bearer undated', 401, `Bearer error="invalid_token", ${metadata}`],
		['Bearer narrow', 403, `Bearer error="insufficient_scope", ${metadata}`],
	]
	for (const [authorization, status, challenge] of cases) {
		const answer = await call(options, 'tools/list', {}, authorization ? { authorization } : {})
		assert.deepEqual([answer.status, answer.headers.get('www-authenticate')], [status, challenge], authorization)
	}
})

test('mcpOAuth publishes the metadata of the protected resource and nothing else', async () => {
	const { metadata } = mcpOAuth(oauthOptions)
	const next = () => Promise.resolve(new Response('next'))
	const published = await metadata(new Request('https://shop.example/.well-known/oauth-protected-resource/api/mcp'), next)
	assert.deepEqual(await published.json(), { resource, authorization_servers: ['https://id.example'], bearer_methods_supported: ['header'], scopes_supported: ['mcp'] })
	assert.equal(await (await metadata(new Request('https://shop.example/.well-known/oauth-protected-resource'), next)).text(), 'next')
})

test('mcpOAuth refuses insecure URLs and scopes that would break the header', () => {
	for (const change of [{ resource: 'http://shop.example/mcp' }, { resource: '/mcp' }, { authorizationServers: [] }, { authorizationServers: ['http://id.example'] }, { scopes: ['a"b'] }]) assert.throws(() => mcpOAuth({ ...oauthOptions, ...change }), TypeError, JSON.stringify(change))
})
