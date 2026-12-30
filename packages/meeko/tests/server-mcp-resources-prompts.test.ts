import assert from 'node:assert/strict'
import test from 'node:test'

import type { McpServerOptions, McpTool, McpToolResult, Schema } from '../src/framework-server.ts'

import { ApiError, defineMcpPrompt, defineMcpResource, defineMcpServer, defineMcpTool } from '../src/framework-server.ts'
import { RateLimitedError } from '../src/server/contract-runtime.ts'
import { call, type Json, post } from './helpers/mcp-client.ts'

const serverInfo = { 'io.modelcontextprotocol/serverInfo': { name: 'shop', version: '1.0.0' } }
const legacy = { 'mcp-protocol-version': '2025-11-25' }

/** `plan` is `free` or `pro`, optional. */
const planSchema: Schema<{ plan?: string }> = {
	'~standard': { version: 1, validate: (value) => (['free', 'pro', undefined].includes((value as Json).plan as string) ? { value: value as { plan?: string } } : { issues: [{ message: 'Elige un plan', path: ['plan'] }] }) },
}
const toJsonSchema = (): Json => ({ type: 'object', properties: { plan: { type: 'string', description: 'El plan' } } })

const message = (text: string) => [{ role: 'user' as const, content: { type: 'text' as const, text } }]
const fail = (error: Error) => (): never => {
	throw error
}

const panel = defineMcpResource({
	uri: 'ui://shop/panel',
	name: 'Panel',
	mimeType: 'text/html;profile=mcp-app',
	meta: { ui: { csp: { connectDomains: [] }, prefersBorder: false } },
	read: () => ({ text: '<!doctype html><title>Panel</title>' }),
})

const open: McpServerOptions = {
	name: 'shop',
	version: '1.0.0',
	authorize: () => true,
	toJsonSchema,
	resources: {
		panel,
		logo: defineMcpResource({ uri: 'shop://logo', name: 'logo', title: 'Logotipo', description: 'El logotipo', read: () => ({ blob: 'aGk=', mimeType: 'image/png', meta: { version: 2 } }) }),
		gone: defineMcpResource({ uri: 'shop://gone', name: 'gone', read: fail(new ApiError('FILE_NOT_FOUND', 404, { message: 'internal text', details: { id: 7 } })) }),
		broken: defineMcpResource({ uri: 'shop://broken', name: 'broken', read: fail(new Error('password=hunter2')) }),
	},
	prompts: {
		onboarding: defineMcpPrompt({ description: 'Guía de inicio', args: planSchema, meta: { icon: 'x' }, handler: ({ args }) => message(`Plan ${args.plan ?? 'free'}`) }),
		today: defineMcpPrompt({ title: 'Hoy', handler: () => message('Resume el día') }),
		broken: defineMcpPrompt({ handler: fail(new Error('password=hunter2')) }),
	},
	tools: {
		open_panel: defineMcpTool({ description: 'Abre el panel', meta: { ui: { resourceUri: panel.uri } }, handler: () => ({ text: 'Tres pedidos', structuredContent: { pending: 3 }, meta: { trace: 'a1' } }) }),
		both: defineMcpTool({ description: 'Los dos', handler: () => ({ content: [{ type: 'text', text: 'From content' }], text: 'From text' }) as McpToolResult }),
		list: defineMcpTool({ description: 'Una lista', handler: () => ({ text: 'Uno', structuredContent: [1] }) }),
	},
}

const result = async (method: string, params?: Json): Promise<Json> => (await call(open, method, params)).body!.result as Json

test('defineMcpServer announces resources and prompts only when it has them', async () => {
	assert.deepEqual((await result('server/discover')).capabilities, { tools: {}, resources: {}, prompts: {} })
	const bare: McpServerOptions = { ...open, resources: {}, prompts: {}, tools: {} }
	assert.deepEqual((await call(bare, 'server/discover')).body!.result.capabilities, { tools: {} })
	for (const method of ['resources/list', 'resources/templates/list', 'resources/read', 'prompts/list', 'prompts/get']) assert.equal((await call(bare, method)).body!.error.code, -32601, method)
})

test('resources/list describes the resources and resources/read gives their content with its _meta', async () => {
	const listed = await result('resources/list')
	assert.deepEqual([listed.ttlMs, listed.cacheScope], [60_000, 'private'])
	assert.deepEqual(listed.resources.slice(0, 2), [
		{ uri: 'ui://shop/panel', name: 'Panel', mimeType: 'text/html;profile=mcp-app', _meta: { ui: { csp: { connectDomains: [] }, prefersBorder: false } } },
		{ uri: 'shop://logo', name: 'logo', title: 'Logotipo', description: 'El logotipo' },
	])
	assert.deepEqual(await result('resources/read', { uri: panel.uri }), {
		resultType: 'complete',
		contents: [{ uri: 'ui://shop/panel', mimeType: 'text/html;profile=mcp-app', text: '<!doctype html><title>Panel</title>', _meta: { ui: { csp: { connectDomains: [] }, prefersBorder: false } } }],
		ttlMs: 0,
		cacheScope: 'private',
		_meta: serverInfo,
	})
	assert.deepEqual((await result('resources/templates/list')).resourceTemplates, [])
	assert.deepEqual((await result('resources/read', { uri: 'shop://logo' })).contents, [{ uri: 'shop://logo', mimeType: 'image/png', blob: 'aGk=', _meta: { version: 2 } }])
})

test('prompts/list describes the arguments and prompts/get validates them on the server', async () => {
	assert.deepEqual((await result('prompts/list')).prompts.slice(0, 2), [
		{ name: 'onboarding', description: 'Guía de inicio', arguments: [{ name: 'plan', description: 'El plan', required: false }], _meta: { icon: 'x' } },
		{ name: 'today', title: 'Hoy' },
	])
	assert.deepEqual(await result('prompts/get', { name: 'onboarding', arguments: { plan: 'pro' } }), { resultType: 'complete', description: 'Guía de inicio', messages: message('Plan pro'), _meta: serverInfo })
	assert.deepEqual((await result('prompts/get', { name: 'onboarding' })).messages, message('Plan free'))

	const cases: [string, Json, Json[]][] = [
		['a value that the schema refuses', { name: 'onboarding', arguments: { plan: 'gold' } }, [{ path: 'plan', message: 'Elige un plan' }]],
		['a value that is not text', { name: 'onboarding', arguments: { plan: 3 } }, [{ path: '', message: 'arguments must be an object of strings' }]],
		['arguments as a list', { name: 'onboarding', arguments: [] }, [{ path: '', message: 'arguments must be an object of strings' }]],
		['arguments for a prompt without them', { name: 'today', arguments: { a: 'b' } }, [{ path: '', message: 'This prompt takes no arguments' }]],
	]
	for (const [label, params, issues] of cases) {
		const answer = await call(open, 'prompts/get', params)
		assert.deepEqual([answer.status, answer.body!.error, answer.errors.length], [200, { code: -32602, message: 'INVALID_INPUT', data: { issues } }, 0], label)
	}
})

test('a tool declares its view with _meta and returns structuredContent and _meta', async () => {
	const { tools } = await result('tools/list')
	assert.deepEqual(tools[0]._meta, { ui: { resourceUri: 'ui://shop/panel' } })
	assert.deepEqual(await result('tools/call', { name: 'open_panel' }), { resultType: 'complete', content: [{ type: 'text', text: 'Tres pedidos' }], structuredContent: { pending: 3 }, _meta: { trace: 'a1', ...serverInfo } })
	assert.deepEqual((await result('tools/call', { name: 'list' })).structuredContent, [1])
	assert.deepEqual((await result('tools/call', { name: 'both' })).content, [{ type: 'text', text: 'From content' }], 'content wins over text')
})

test('a client that opens with initialize gets the results and the error codes of its revision', async () => {
	const ask = async (method: string, params: Json): Promise<Json> => (await post(open, { jsonrpc: '2.0', id: 1, method, params }, legacy)).body!
	assert.deepEqual((await ask('resources/read', { uri: 'shop://logo' })).result, { contents: [{ uri: 'shop://logo', mimeType: 'image/png', blob: 'aGk=', _meta: { version: 2 } }] })
	assert.deepEqual((await ask('prompts/get', { name: 'today' })).result, { messages: message('Resume el día') })
	assert.deepEqual((await ask('resources/read', { uri: 'shop://nope' })).error, { code: -32002, message: 'Resource not found' })
	assert.deepEqual((await ask('tools/call', { name: 'list' })).result, { content: [{ type: 'text', text: 'Uno' }] }, 'a list is not structured content before 2026-07-28')
})

test('a read or a prompt that fails shows only the public part of its error', async () => {
	assert.deepEqual((await call(open, 'resources/read', { uri: 'shop://gone' })).body!.error, { code: -32602, message: 'FILE_NOT_FOUND', data: { details: { id: 7 } } })
	for (const [method, params] of [
		['resources/read', { uri: 'shop://broken' }],
		['prompts/get', { name: 'broken' }],
	] as const) {
		const broken = await call(open, method, params)
		assert.deepEqual([broken.status, broken.body!.error.code, broken.body!.error.message, broken.errors.length], [500, -32603, 'Internal error', 1], method)
		assert.doesNotMatch(JSON.stringify(broken.body), /hunter2/)
	}
})

test('each resource, prompt and tool is authorized in its list and again when used, and a hidden one answers as one that does not exist', async () => {
	type Authorize = NonNullable<McpTool['authorize']>
	const refusals: [string, Authorize][] = [
		['false', () => false],
		['a 403', fail(new ApiError('FORBIDDEN', 403))],
		['a 402', fail(new ApiError('PLAN_REQUIRED', 402))],
		[
			'a 401 that writes headers and cookies',
			async (_subject, { cookies, responseHeaders }) => {
				await Promise.resolve()
				responseHeaders.set('www-authenticate', 'Bearer realm="secret"')
				cookies.set('upgrade', 'yes')
				throw new ApiError('UNAUTHENTICATED', 401)
			},
		],
	]
	for (const [label, authorize] of refusals) {
		let ran = false
		const run = <T>(value: T): T => {
			ran = true
			return value
		}
		const options: McpServerOptions = {
			...open,
			resources: { secret: defineMcpResource({ uri: 'shop://secret', name: 'secret', authorize, read: () => run({ text: 'x' }) }) },
			prompts: { secret: defineMcpPrompt({ args: planSchema, authorize, handler: () => run(message('x')) }) },
			tools: { secret: defineMcpTool({ description: 'x', authorize, handler: () => run('x') }) },
		}
		for (const [kind, use, key, hidden, unknown] of [
			['resources', 'read', 'uri', 'shop://secret', 'shop://nope'],
			['prompts', 'get', 'name', 'secret', 'nope'],
			['tools', 'call', 'name', 'secret', 'nope'],
		] as const) {
			const listed = await call(options, `${kind}/list`)
			const none = await call({ ...options, [kind]: { other: kind === 'resources' ? panel : kind === 'prompts' ? open.prompts!.today : open.tools.list } }, `${kind}/list`)
			assert.deepEqual([listed.status, listed.body!.result[kind], [...listed.headers.keys()]], [200, [], [...none.headers.keys()]], `${kind}, ${label}`)
			// Invalid arguments must not tell it apart either.
			const forbidden = await call(options, `${kind}/${use}`, { [key]: hidden, arguments: { plan: 'gold' } })
			const missing = await call(options, `${kind}/${use}`, { [key]: unknown, arguments: { plan: 'gold' } })
			assert.equal(missing.body!.error.code, -32602)
			assert.deepEqual([forbidden.status, forbidden.body, [...forbidden.headers.keys()], forbidden.errors], [missing.status, missing.body, [...missing.headers.keys()], missing.errors], `${kind}, ${label}`)
		}
		assert.equal(ran, false)
	}
})

test('an item whose authorize is rate limited tells the client, and one that is allowed keeps the headers it wrote', async () => {
	const options: McpServerOptions = {
		...open,
		resources: {
			busy: defineMcpResource({ uri: 'shop://busy', name: 'busy', authorize: fail(new RateLimitedError(9)), read: () => ({ text: 'x' }) }),
			mine: defineMcpResource({ uri: 'shop://mine', name: 'mine', authorize: (_subject, { responseHeaders }) => (responseHeaders.set('x-plan', 'pro'), true), read: () => ({ text: 'x' }) }),
		},
		tools: {},
	}
	const busy = await call(options, 'resources/read', { uri: 'shop://busy' })
	assert.deepEqual([busy.status, busy.body!.error.message, busy.headers.get('retry-after')], [429, 'RATE_LIMITED', '9'])
	assert.equal((await call(options, 'resources/read', { uri: 'shop://mine' })).headers.get('x-plan'), 'pro')
})

test('the authorize of the server receives the caller and its subject reaches each item', async () => {
	const options = {
		name: 'shop',
		version: '1.0.0',
		authorize: ({ request }: { request: Request }) => {
			const user = request.headers.get('x-user')
			if (!user) throw new ApiError('UNAUTHENTICATED', 401)
			return { subject: { user } }
		},
		tools: {},
		resources: { me: defineMcpResource({ uri: 'shop://me', name: 'me', authorize: (subject: { user: string }) => subject.user === 'ana', read: ({ subject }) => ({ text: subject.user }) }) },
		prompts: { me: defineMcpPrompt({ handler: ({ subject }: { subject: { user: string } }) => message(subject.user) }) },
	}
	for (const [method, params] of [
		['resources/list', {}],
		['resources/read', { uri: 'shop://me' }],
		['prompts/list', {}],
		['prompts/get', { name: 'me' }],
	] as const) {
		assert.equal((await call(options, method, params)).status, 401, method)
	}
	assert.equal((await call(options, 'resources/read', { uri: 'shop://me' }, { 'x-user': 'ana' })).body!.result.contents[0].text, 'ana')
	assert.equal((await call(options, 'resources/read', { uri: 'shop://me' }, { 'x-user': 'eva' })).body!.error.message, 'Resource not found')
	assert.deepEqual((await call(options, 'prompts/get', { name: 'me' }, { 'x-user': 'eva' })).body!.result.messages, message('eva'))
})

test('the new methods keep the size limit, the rate limit, the mirrored header and the cursor check', async () => {
	for (const [method, params] of [
		['resources/read', { uri: 'ui://shop/panel' }],
		['prompts/get', { name: 'today' }],
	] as const) {
		assert.equal((await call({ ...open, maxBytes: 64 }, method, params)).status, 413, method)
		assert.equal((await call(open, method, params, { 'mcp-name': 'other' })).body!.error.code, -32020, method)
		const limited: McpServerOptions = { ...open, rateLimit: { limit: 1, window: '1m', key: () => `mcp-${method}` } }
		await call(limited, method, params)
		assert.equal((await call(limited, method, params)).status, 429, method)
	}
	for (const method of ['resources/list', 'resources/templates/list', 'prompts/list']) assert.equal((await call(open, method, { cursor: 'x' })).body!.error.code, -32602, method)
})

test('defineMcpServer refuses resources, prompts and views that it could not serve', () => {
	const cases: [string, Json, RegExp][] = [
		['a relative uri', { resources: { a: { ...panel, uri: '/panel' } } }, /needs an absolute uri/],
		['a repeated uri', { resources: { a: panel, b: panel } }, /two resources have the uri/],
		['a resource without read', { resources: { panel, a: { uri: 'shop://a', name: 'a' } } }, /needs a name and a read function/],
		['a view that no resource serves', { resources: {} }, /shows ui:\/\/shop\/panel, which is not in resources/],
		['an invalid prompt name', { prompts: { 'a b': open.prompts!.today } }, /invalid prompt name/],
		['a prompt without a converter', { toJsonSchema: undefined }, /prompt onboarding declares args, so toJsonSchema is required/],
		['an argument that is not text', { toJsonSchema: () => ({ type: 'object', properties: { plan: { type: 'number' } } }) }, /argument plan of prompt onboarding must accept a string/],
	]
	for (const [label, change, error] of cases) assert.throws(() => defineMcpServer({ ...open, ...change } as McpServerOptions), error, label)
})
