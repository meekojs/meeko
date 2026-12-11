import assert from 'node:assert/strict'
import test from 'node:test'

import type { AuthorizedContext, RequestContext, Schema } from '../src/framework-server.ts'

import { ApiError, createRequestContext, defineApiRoute, defineRpc, dispatchApiRoute, dispatchRpc, MemorySessionStore, SessionManager } from '../src/framework-server.ts'

type Equals<A, B> = (<V>() => V extends A ? 1 : 2) extends <V>() => V extends B ? 1 : 2 ? true : false
function expectType<_T extends true>(): void {}

const nameSchema: Schema<{ name: string }> = {
	'~standard': {
		version: 1,
		validate: (value) => (typeof (value as { name?: unknown } | null)?.name === 'string' ? { value: value as { name: string } } : { issues: [{ message: 'name' }] }),
	},
}
const textSchema: Schema<string> = { '~standard': { version: 1, validate: (value) => (typeof value === 'string' ? { value } : { issues: [{ message: 'text' }] }) } }

const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })

/** A JSON POST from this site, with an optional client key. */
function post(path: string, body: string, key?: string): Request {
	return new Request(`http://localhost${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost', ...(key ? { 'x-key': key } : {}) }, body })
}

async function contextFor(request: Request): Promise<RequestContext> {
	return createRequestContext(request, {}, await sessions.load(request))
}

/** The client a key belongs to, or a `401` that `authorize` throws before the input is read. */
function clientOf(context: RequestContext): { subject: { client: string } } | false {
	const key = context.request.headers.get('x-key')
	if (!key) throw new ApiError('UNAUTHORIZED', 401)
	return key === 'blocked' ? false : { subject: { client: key } }
}

async function status(response: Promise<Response>): Promise<[number, unknown]> {
	const result = await response
	return [result.status, await result.json()]
}

test('an API route reads the subject that authorize returns in locals and the handler', async () => {
	const route = defineApiRoute({
		body: nameSchema,
		response: textSchema,
		authorize: async (context) => clientOf(context),
		locals: (context) => `${context.auth.subject.client}!`,
		handler: ({ body, context, locals }) => {
			expectType<Equals<typeof context.auth.subject, { client: string }>>()
			return `${context.auth.subject.client}:${locals}:${body.name}`
		},
	})
	const send = async (request: Request) => status(dispatchApiRoute(route, await contextFor(request), sessions))

	assert.deepEqual(await send(post('/api/orders', '{"name":"order"}', 'acme')), [200, 'acme:acme!:order'])
	assert.deepEqual((await send(post('/api/orders', '{"name":"order"}', 'blocked')))[0], 403)
	// Without a key, the 401 of authorize comes before the 400 of the body.
	const [code, body] = await send(post('/api/orders', '{}'))
	assert.equal(code, 401)
	assert.equal((body as { code: string }).code, 'UNAUTHORIZED')
})

test('an RPC procedure reads the subject that authorize returns in locals and the handler', async () => {
	const procedure = defineRpc({
		input: nameSchema,
		output: textSchema,
		authorize: clientOf,
		locals: (context) => context.auth.subject.client.length,
		handler: ({ input, context, locals }) => {
			expectType<Equals<typeof context.auth.subject, { client: string }>>()
			return `${context.auth.subject.client}:${locals}:${input.name}`
		},
	})
	const send = async (request: Request) => status(dispatchRpc(procedure, await contextFor(request), sessions))

	assert.deepEqual(await send(post('/_meeko/rpc/orders', '{"name":"order"}', 'acme')), [200, 'acme:4:order'])
	assert.equal((await send(post('/_meeko/rpc/orders', '{"name":"order"}', 'blocked')))[0], 403)
	assert.equal((await send(post('/_meeko/rpc/orders', '{}')))[0], 401)
})

test('without a subject, context.auth.subject is undefined', async () => {
	// Without a possible subject the type has no auth, but it is there.
	const read = (context: object) => `${'auth' in context}:${String((context as { auth?: { subject?: unknown } }).auth?.subject)}`
	const open = defineApiRoute({ response: textSchema, handler: ({ context }) => read(context) })
	const allowed = defineRpc({ input: nameSchema, output: textSchema, authorize: () => true, handler: ({ context }) => read(context) })
	const sometimes = defineApiRoute({ response: textSchema, authorize: (context): boolean | { subject: number } => (context.request.headers.has('x-key') ? { subject: 1 } : true), handler: ({ context }) => read(context) })

	assert.deepEqual(await status(dispatchApiRoute(open, await contextFor(new Request('http://localhost/api/open')), sessions)), [200, 'true:undefined'])
	assert.deepEqual(await status(dispatchRpc(allowed, await contextFor(post('/_meeko/rpc/allowed', '{"name":"a"}')), sessions)), [200, 'true:undefined'])
	assert.deepEqual(await status(dispatchApiRoute(sometimes, await contextFor(new Request('http://localhost/api/sometimes')), sessions)), [200, 'true:undefined'])
})

test('the subject type follows what authorize can return', () => {
	defineApiRoute({ response: textSchema, handler: ({ context }) => (expectType<Equals<typeof context, RequestContext>>(), context.requestId) })
	defineRpc({ input: nameSchema, output: textSchema, authorize: () => true, handler: ({ context }) => (expectType<Equals<typeof context, RequestContext>>(), context.requestId) })
	// `true` lets the request through without a subject; `false` never reaches the handler.
	defineApiRoute({
		response: textSchema,
		authorize: (context): boolean | { subject: { role: 'admin' } } => context.request.headers.has('x-admin') && { subject: { role: 'admin' } },
		handler: ({ context }) => (expectType<Equals<typeof context.auth.subject, { role: 'admin' } | undefined>>(), context.auth.subject?.role ?? 'guest'),
	})
	// @ts-expect-error authorize returns a boolean or { subject }
	defineRpc({ input: nameSchema, output: textSchema, authorize: () => 'acme', handler: () => 'x' })
	// The handler's context is still a RequestContext, with auth on top.
	const handler = ({ context }: { context: AuthorizedContext<unknown, string> }): RequestContext => context
	// Without a possible subject, a test can still call the handler with a plain RequestContext.
	const direct = defineRpc({ input: nameSchema, output: textSchema, handler: ({ input }) => input.name })
	const call = (context: RequestContext) => direct.handler({ input: { name: 'a' }, context, locals: undefined })
	void [handler, call]
})
