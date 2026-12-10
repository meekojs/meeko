import assert from 'node:assert/strict'
import test from 'node:test'

import type { RpcDefinition, Schema } from '../src/framework-server.ts'

import { createRequestContext, defineRpc, dispatchRpc, executeRpc, generateOpenApi, MemorySessionStore, SessionManager } from '../src/framework-server.ts'

type Equals<A, B> = (<V>() => V extends A ? 1 : 2) extends <V>() => V extends B ? 1 : 2 ? true : false
function expectType<_T extends true>(): void {}

const textSchema: Schema<string> = { '~standard': { version: 1, validate: (value) => (typeof value === 'string' ? { value } : { issues: [{ message: 'text' }] }) } }
const optionalText: Schema<string | undefined> = { '~standard': { version: 1, validate: (value) => (value === undefined || typeof value === 'string' ? { value } : { issues: [{ message: 'text' }] }) } }

const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })

/** A same-origin RPC call; `body` undefined sends none, and without a body no content type either. */
function call(body?: string): Request {
	return new Request('http://localhost/_meeko/rpc/auth/me', { method: 'POST', headers: { origin: 'http://localhost', ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body }) })
}

async function send<I extends Schema | undefined, O extends Schema | undefined>(procedure: RpcDefinition<I, O>, request: Request): Promise<[number, unknown]> {
	const response = await dispatchRpc(procedure, await createRequestContext(request, {}, await sessions.load(request)), sessions)
	const body = (await response.json()) as unknown
	return [response.status, response.ok ? body : (body as { code: string }).code]
}

test('an RPC without input is called without a body and rejects any input it is sent', async () => {
	const me = defineRpc({
		output: textSchema,
		handler: ({ input }) => {
			expectType<Equals<typeof input, undefined>>()
			return `ada:${String(input)}`
		},
	})

	assert.deepEqual(await send(me, call()), [200, 'ada:undefined'])
	assert.deepEqual(await send(me, call('')), [200, 'ada:undefined'], 'an empty body is no input')
	for (const body of ['{}', 'null', '"x"']) assert.deepEqual(await send(me, call(body)), [400, 'INVALID_INPUT'], body)
})

test('an RPC without output answers null, whatever its handler returns', async () => {
	const logout = defineRpc({ input: textSchema, handler: () => {} })
	// A handler written without types may still return a value: it never reaches the client.
	const leaky = { handler: () => 'secret' } as unknown as RpcDefinition<undefined, undefined>

	assert.deepEqual(await send(logout, call('"ada"')), [200, null])
	assert.deepEqual(await send(leaky, call()), [200, null])
	const request = call()
	const output = await executeRpc(leaky, undefined, await createRequestContext(request, {}, await sessions.load(request)), sessions)
	expectType<Equals<typeof output, null>>()
	assert.equal(output, null)
})

test('an RPC whose input accepts undefined may be called without a body', async () => {
	const greet = defineRpc({ input: optionalText, output: textSchema, handler: ({ input }) => input ?? 'nobody' })

	assert.deepEqual(await send(greet, call()), [200, 'nobody'])
	assert.deepEqual(await send(greet, call('"ada"')), [200, 'ada'])
	assert.deepEqual(await send(defineRpc({ input: textSchema, output: textSchema, handler: ({ input }) => input }), call()), [400, 'INVALID_INPUT'])
})

test('the handler of an RPC without output returns nothing', () => {
	defineRpc({ handler: async () => {} })
	defineRpc({ output: textSchema, handler: () => 'x' })
	// @ts-expect-error without output, the handler has nothing to return
	defineRpc({ handler: () => 'secret' })
	// @ts-expect-error with output, the handler returns its value
	defineRpc({ output: textSchema, handler: () => 1 })
})

test('OpenAPI documents an RPC without input with no request body and one without output as null', async () => {
	const modules = new Map<string, unknown>([['me.ts', { default: defineRpc({ handler: () => {} }) }]])
	const document = await generateOpenApi({
		manifest: { api: [], rpc: [{ kind: 'rpc', file: 'me.ts', pathname: '/_meeko/rpc/auth/me', id: 'auth.me' }] },
		info: { title: 'Meeko', version: '1' },
		publicSchemas: {},
		toJsonSchema: () => undefined,
		load: async (file: string) => modules.get(file),
	})
	const operation = (document.paths as Record<string, Record<string, Record<string, unknown>>>)['/_meeko/rpc/auth/me']!.post!

	assert.equal('requestBody' in operation, false)
	assert.deepEqual(operation.responses, { '200': { description: 'OK', content: { 'application/json': { schema: { type: 'null' } } } } })
})
