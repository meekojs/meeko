import assert from 'node:assert/strict'
import test from 'node:test'

import type { AppManifest, McpOAuthServerOptions } from '../src/framework-server.ts'

import { createServerApp, defineApiRoute, defineMcpServer, defineMcpTool, defineServerRuntime, mcpOAuthServer, MemoryMcpOAuthStore, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { resetEnvWarnings } from '../src/server/runtime/env.ts'

// The whole flow runs through createServerApp, as an MCP client and the browser of a user would.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON read by path in the assertions
type Json = Record<string, any>
interface User {
	readonly id: string
	readonly allowed: boolean
}

const origin = 'https://shop.example'
const resource = `${origin}/api/mcp`
const callback = 'https://claude.ai/api/mcp/auth_callback'
const verifier = 'v'.repeat(43)
/** base64url(SHA-256(verifier)) */
const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString('base64url')

const manifest: AppManifest = {
	version: 1,
	routes: [],
	server: {
		api: [
			{ kind: 'api', file: '/login.ts', pathname: '/api/login', method: 'POST', clientKey: 'login' },
			{ kind: 'api', file: '/mcp.ts', pathname: '/api/mcp', method: 'POST', clientKey: 'mcp' },
		],
		rpc: [],
		socket: [],
	},
	routeMiddleware: [],
	serverMiddleware: [],
	client: { entry: '/entry.js', css: [], preload: [] },
	buildId: 'build-1',
}

const form = (fields: Json): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() })
const query = (response: Response): Json => Object.fromEntries(new URL(response.headers.get('location')!).searchParams)

async function setup(overrides: Partial<McpOAuthServerOptions<User>> = {}) {
	resetEnvWarnings()
	const store = new MemoryMcpOAuthStore()
	const users = new Map<string, User>([['ada', { id: 'ada', allowed: true }]])
	const errors: unknown[] = []
	const oauth = mcpOAuthServer<User>({ resource, store, scopes: { mcp: 'Consultar tus pedidos' }, findUser: (id) => users.get(id), canUseMcp: (user) => user.allowed, ...overrides })
	const modules: Record<string, unknown> = {
		'/login.ts': defineApiRoute({
			contentType: 'response',
			async handler({ context }) {
				await context.session.create({}, { subject: 'ada' })
				return new Response(null, { status: 204 })
			},
		}),
		'/mcp.ts': defineMcpServer({ name: 'shop', version: '1.0.0', authorize: oauth.authorize, tools: { whoami: defineMcpTool({ description: 'Who calls', handler: ({ subject }: { subject: User }) => subject.id }) } }),
	}
	const app = await createServerApp({
		manifest,
		production: false,
		runtime: defineServerRuntime(() => ({ sessions: new SessionManager({ store: new MemorySessionStore(), secure: false }), mcpOAuth: oauth, onError: (error) => void errors.push(error) })) as never,
		load: async (key) => ({ default: modules[key] }),
	})
	const fetch = (path: string, init?: RequestInit): Promise<Response> => app.fetch(new Request(new URL(path, origin), init))
	const register = (metadata: unknown = {}): Promise<Response> => fetch('/_meeko/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [callback], ...(metadata as Json) }) })
	const { client_id: clientId } = (await (await register()).json()) as Json
	const cookie = (await fetch('/api/login', { method: 'POST', headers: { origin } })).headers.get('set-cookie')!.split(';')[0]!
	const request = (changes: Json = {}): Json => Object.fromEntries(Object.entries({ response_type: 'code', client_id: clientId, redirect_uri: callback, code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', scope: 'mcp', resource, ...changes }).filter(([, value]) => value !== undefined))
	const open = (changes: Json = {}, headers: Record<string, string> = { cookie }): Promise<Response> => fetch(`/_meeko/oauth/authorize?${new URLSearchParams(request(changes))}`, { headers })
	/** The fields of the consent form, as the browser would send them. */
	const fields = async (): Promise<Json> => Object.fromEntries([...(await (await open()).text()).matchAll(/name="(\w+)" value="([^"]*)"/g)].map(([, name, value]) => [name, value!.replaceAll('&amp;', '&')]).filter(([name]) => name !== 'decision'))
	const answer = (values: Json, headers: Record<string, string> = { origin, cookie }): Promise<Response> => {
		const init = form(values)
		return fetch('/_meeko/oauth/authorize', { ...init, headers: { ...(init.headers as Record<string, string>), ...headers } })
	}
	const authorize = async (): Promise<string> => query(await answer({ ...(await fields()), decision: 'allow' })).code as string
	const send = async (path: 'token' | 'revoke', values: Json): Promise<{ status: number; body: Json }> => {
		const response = await fetch(`/_meeko/oauth/${path}`, form(Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))))
		const text = await response.text()
		return { status: response.status, body: text ? (JSON.parse(text) as Json) : {} }
	}
	const redeem = (code: string, changes: Json = {}) => send('token', { grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: callback, code_verifier: verifier, resource, ...changes })
	const renew = (token: string, changes: Json = {}) => send('token', { grant_type: 'refresh_token', refresh_token: token, client_id: clientId, ...changes })
	/** The status of a tool call, and what the tool said. */
	const call = async (token: string): Promise<[number, string | undefined]> => {
		const response = await fetch('/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${token}`, 'mcp-protocol-version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'whoami' } }) })
		return [response.status, ((await response.json()) as Json).result?.content[0].text as string | undefined]
	}
	const connect = async (): Promise<Json> => (await redeem(await authorize())).body
	return { oauth, answer, authorize, call, clientId: clientId as string, connect, cookie, errors, fetch, fields, open, redeem, register, renew, send, store, users }
}

const invalidGrant = { error: 'invalid_grant', error_description: 'The code or token is invalid, expired or already used' }

test('a client discovers the server, registers, gets consent and calls a tool as the user', async () => {
	const flow = await setup()
	const published = (await (await flow.fetch('/.well-known/oauth-authorization-server')).json()) as Json
	assert.deepEqual(published, {
		issuer: origin,
		authorization_endpoint: `${origin}/_meeko/oauth/authorize`,
		token_endpoint: `${origin}/_meeko/oauth/token`,
		registration_endpoint: `${origin}/_meeko/oauth/register`,
		revocation_endpoint: `${origin}/_meeko/oauth/revoke`,
		response_types_supported: ['code'],
		response_modes_supported: ['query'],
		grant_types_supported: ['authorization_code', 'refresh_token'],
		token_endpoint_auth_methods_supported: ['none'],
		revocation_endpoint_auth_methods_supported: ['none'],
		code_challenge_methods_supported: ['S256'],
		authorization_response_iss_parameter_supported: true,
		scopes_supported: ['mcp'],
	})
	assert.deepEqual(((await (await flow.fetch('/.well-known/oauth-protected-resource/api/mcp')).json()) as Json).authorization_servers, [origin])

	const back = await flow.answer({ ...(await flow.fields()), decision: 'allow' })
	const { code, ...rest } = query(back)
	assert.deepEqual([back.status, back.headers.get('location')!.split('?')[0], rest], [303, callback, { state: 'xyz', iss: origin }])
	const { status, body } = await flow.redeem(code as string)
	assert.deepEqual([status, body.token_type, body.expires_in, body.scope], [200, 'Bearer', 3600, 'mcp'])
	assert.deepEqual(await flow.call(body.access_token as string), [200, 'ada'])
	assert.deepEqual(flow.errors, [])
})

test('someone without a session signs in first and comes back to the same request', async () => {
	const flow = await setup()
	const response = await flow.open({}, {})
	const login = new URL(response.headers.get('location')!, origin)
	assert.deepEqual([response.status, login.pathname], [303, '/login'])
	const next = new URL(login.searchParams.get('next')!, origin)
	assert.deepEqual([next.origin, next.pathname, next.searchParams.get('client_id'), next.searchParams.get('redirect_uri')], [origin, '/_meeko/oauth/authorize', flow.clientId, callback])
})

test('registration refuses addresses outside the allowed hosts', async () => {
	const flow = await setup()
	const hostile = ['http://claude.ai/cb', 'https://evil.example/cb', 'https://claude.ai.evil.example/cb', 'https://evil.claude.ai/cb', 'https://claude.ai:8443/cb', 'https://claude.ai@evil.example/cb', 'https://user@claude.ai/cb', 'https://claude.ai/cb#x', 'javascript:alert(1)', 'http://127.0.0.1.evil.example/cb', '/cb', 7]
	for (const uri of hostile) {
		const response = await flow.register({ redirect_uris: [callback, uri] })
		assert.deepEqual([response.status, ((await response.json()) as Json).error], [400, 'invalid_redirect_uri'], String(uri))
	}
	for (const uri of ['http://localhost:53682/cb', 'http://127.0.0.1:1/cb', 'http://[::1]:1/cb', 'https://chatgpt.com/cb']) assert.equal((await flow.register({ redirect_uris: [uri] })).status, 201, uri)
})

test('registration bounds its body, its lists and its frequency', async () => {
	const flow = await setup({ rateLimits: { register: { limit: 4, window: '1h' } } })
	assert.equal((await flow.register({ redirect_uris: Array.from({ length: 11 }, (_, index) => `${callback}/${index}`) })).status, 400)
	assert.equal((await flow.register({ padding: 'x'.repeat(20_000) })).status, 413)
	assert.equal((await flow.register()).status, 201)
	const limited = await flow.register()
	assert.equal(limited.status, 429)
	assert.ok(Number(limited.headers.get('retry-after')) > 0)
})

test('an address that is not exactly a registered one never receives anything', async () => {
	const flow = await setup()
	for (const changes of [{ redirect_uri: `${callback}/` }, { redirect_uri: `${callback}?x=1` }, { redirect_uri: callback.toUpperCase() }, { redirect_uri: 'https://claude.ai/other' }, { redirect_uri: undefined }, { client_id: 'unknown' }]) {
		const response = await flow.open(changes)
		assert.deepEqual([response.status, response.headers.get('location')], [400, null], JSON.stringify(changes))
	}
})

test('an authorization without PKCE S256, or for another resource or scope, returns to the client as an error', async () => {
	const flow = await setup()
	const cases: [Json, string][] = [
		[{ code_challenge: undefined }, 'invalid_request'],
		[{ code_challenge_method: 'plain' }, 'invalid_request'],
		[{ code_challenge_method: undefined }, 'invalid_request'],
		[{ code_challenge: 'short' }, 'invalid_request'],
		[{ response_type: 'token' }, 'unsupported_response_type'],
		[{ resource: 'https://other.example/mcp' }, 'invalid_target'],
		[{ scope: 'admin' }, 'invalid_scope'],
	]
	for (const [changes, error] of cases) {
		const { error_description: _, ...values } = query(await flow.open(changes))
		assert.deepEqual(values, { error, state: 'xyz', iss: origin }, JSON.stringify(changes))
	}
})

test('a repeated parameter is refused instead of being read in two ways', async () => {
	const flow = await setup()
	const response = await flow.fetch(`/_meeko/oauth/authorize?${new URLSearchParams({ client_id: flow.clientId, redirect_uri: callback })}&redirect_uri=https://evil.example`, { headers: { cookie: flow.cookie } })
	assert.deepEqual([response.status, response.headers.get('location')], [400, null])
})

test('the consent page cannot be framed, shows where the access goes and escapes the name of the client', async () => {
	const flow = await setup()
	const { client_id: hostile } = (await (await flow.register({ client_name: '<img src=x onerror=alert(1)>‮google' })).json()) as Json
	const response = await flow.open({ client_id: hostile })
	const html = await response.text()
	assert.equal(response.headers.get('x-frame-options'), 'DENY')
	assert.match(response.headers.get('content-security-policy')!, /frame-ancestors 'none'; base-uri 'none'; form-action 'self' https:\/\/claude\.ai$/)
	assert.equal(response.headers.get('cache-control'), 'no-store')
	assert.ok(!html.includes('<img') && !html.includes('‮'))
	assert.match(html, /<strong>claude\.ai<\/strong>/)
	assert.match(html, /Consultar tus pedidos/)
})

test('the application draws the consent, and cannot loosen the protection against framing', async () => {
	const flow = await setup({ renderConsent: ({ clientName, user }) => new Response(`${clientName} + ${user.id}`, { headers: { 'content-security-policy': 'frame-ancestors *', 'x-frame-options': 'SAMEORIGIN' } }) })
	const response = await flow.open()
	assert.equal(await response.text(), 'Claude + ada')
	assert.equal(response.headers.get('x-frame-options'), 'DENY')
	assert.match(response.headers.get('content-security-policy')!, /frame-ancestors \*, frame-ancestors 'none'/)
})

test('only the user, from this site, can give the consent', async () => {
	const flow = await setup()
	const fields = { ...(await flow.fields()), decision: 'allow' }
	const { _csrf, ...withoutToken } = fields as Json
	assert.ok(_csrf)
	const cases: [Json, Record<string, string>][] = [
		[withoutToken, { origin, cookie: flow.cookie }],
		[
			{ ...fields, _csrf: 'forged' },
			{ origin, cookie: flow.cookie },
		],
		[fields, { origin: 'https://evil.example', cookie: flow.cookie }],
		[fields, { cookie: flow.cookie }],
		[fields, { origin, 'sec-fetch-site': 'cross-site', cookie: flow.cookie }],
	]
	for (const [values, headers] of cases) {
		const response = await flow.answer(values, headers)
		assert.deepEqual([response.status, response.headers.get('location')], [403, null], JSON.stringify(headers))
	}
	for (const decision of ['deny', 'yes', '']) assert.deepEqual(query(await flow.answer({ ...fields, decision })), { error: 'access_denied', state: 'xyz', iss: origin })
})

test('a code needs its client, its address and its verifier', async () => {
	const flow = await setup()
	const { client_id: other } = (await (await flow.register()).json()) as Json
	const code = await flow.authorize()
	for (const changes of [{ client_id: other }, { redirect_uri: `${callback}/` }, { code_verifier: 'w'.repeat(43) }, { code_verifier: undefined }, { code_verifier: 'short' }]) assert.deepEqual((await flow.redeem(code, changes)).body, invalidGrant, JSON.stringify(changes))
	assert.equal((await flow.redeem(code, { resource: 'https://other.example/mcp' })).body.error, 'invalid_target')
	assert.deepEqual([(await flow.redeem(code, { client_id: 'unknown' })).status, (await flow.redeem(code)).status], [401, 200])
})

test('a code used twice revokes what it gave', async () => {
	const flow = await setup()
	const code = await flow.authorize()
	const { body } = await flow.redeem(code)
	assert.deepEqual((await flow.redeem(code)).body, invalidGrant)
	assert.equal((await flow.call(body.access_token as string))[0], 401)
	assert.deepEqual((await flow.renew(body.refresh_token as string)).body, invalidGrant)
})

test('a refresh token is used once, and a second use revokes the whole family', async () => {
	const flow = await setup()
	const first = await flow.connect()
	const second = (await flow.renew(first.refresh_token as string)).body
	assert.deepEqual([(await flow.call(first.access_token as string))[0], await flow.call(second.access_token as string)], [401, [200, 'ada']])
	assert.deepEqual((await flow.renew(first.refresh_token as string)).body, invalidGrant)
	assert.equal((await flow.call(second.access_token as string))[0], 401)
	assert.deepEqual((await flow.renew(second.refresh_token as string)).body, invalidGrant)
})

test('simultaneous renewals never leave two valid families', async () => {
	const flow = await setup()
	const { refresh_token: token } = await flow.connect()
	const answers = await Promise.all([flow.renew(token as string), flow.renew(token as string)])
	const issued = answers.filter(({ status }) => status === 200)
	assert.ok(issued.length <= 1)
	for (const { body } of issued) assert.equal((await flow.call(body.access_token as string))[0], 401)
})

test('each kind of token only works where it belongs', async () => {
	const flow = await setup()
	const code = await flow.authorize()
	assert.equal((await flow.call(code))[0], 401)
	const tokens = (await flow.redeem(code)).body
	assert.equal((await flow.call(tokens.refresh_token as string))[0], 401)
	assert.deepEqual((await flow.renew(tokens.access_token as string)).body, invalidGrant)
	assert.deepEqual(await flow.call(tokens.access_token as string), [200, 'ada'])
})

test('codes and tokens expire', async (t) => {
	const flow = await setup()
	const [late, code] = [await flow.authorize(), await flow.authorize()]
	const tokens = (await flow.redeem(code)).body
	const start = Date.now()
	t.mock.timers.enable({ apis: ['Date'], now: start + 61_000 })
	assert.deepEqual((await flow.redeem(late)).body, invalidGrant)
	t.mock.timers.setTime(start + 3_601_000)
	assert.equal((await flow.call(tokens.access_token as string))[0], 401)
	t.mock.timers.setTime(start + 31 * 86_400_000)
	assert.deepEqual((await flow.renew(tokens.refresh_token as string)).body, invalidGrant)
})

test('tokens are bound to the MCP server they were issued for', async () => {
	const flow = await setup()
	const { access_token: token } = await flow.connect()
	const other = await setup({ resource: `${origin}/api/other`, store: flow.store })
	assert.equal((await other.call(token as string))[0], 401)
	assert.equal((await flow.call(token as string))[0], 200)
})

test('canUseMcp is asked again at the consent, at each renewal and on each request', async () => {
	const flow = await setup()
	const tokens = await flow.connect()
	flow.users.set('ada', { id: 'ada', allowed: false })
	assert.equal((await flow.call(tokens.access_token as string))[0], 401)
	assert.deepEqual((await flow.renew(tokens.refresh_token as string)).body, invalidGrant)
	const consent = await flow.open()
	assert.deepEqual([consent.status, consent.headers.get('location')], [403, null])
	flow.users.delete('ada')
	assert.equal((await flow.call(tokens.access_token as string))[0], 401)
})

test('a client revokes its own access and nobody else can', async () => {
	const flow = await setup()
	const { client_id: other } = (await (await flow.register()).json()) as Json
	const tokens = await flow.connect()
	const access = tokens.access_token as string
	for (const values of [
		{ token: access, client_id: other },
		{ token: `${access.slice(0, -43)}${'A'.repeat(43)}`, client_id: flow.clientId },
		{ token: 'unknown', client_id: flow.clientId },
	])
		assert.equal((await flow.send('revoke', values)).status, 200)
	assert.equal((await flow.call(access))[0], 200)
	assert.equal((await flow.send('revoke', { token: tokens.refresh_token, client_id: flow.clientId })).status, 200)
	assert.equal((await flow.call(access))[0], 401)
})

test('the store never sees a code or a token', async () => {
	const seen: unknown[] = []
	const store = new Proxy(new MemoryMcpOAuthStore(), {
		get:
			(target, name) =>
			(...values: unknown[]) => {
				seen.push(values)
				return (Reflect.get(target, name) as (...values: unknown[]) => unknown).apply(target, values)
			},
	})
	const flow = await setup({ store })
	const code = await flow.authorize()
	const first = (await flow.redeem(code)).body
	const second = (await flow.renew(first.refresh_token as string)).body
	const written = JSON.stringify(seen)
	for (const token of [code, first.access_token, first.refresh_token, second.access_token, second.refresh_token]) assert.ok(!written.includes((token as string).split('.')[1]!))
})

test('a failure of the store is reported and tells the client nothing', async () => {
	const store = new MemoryMcpOAuthStore()
	const flow = await setup({ store })
	store.findGrant = () => Promise.reject(new Error('password=hunter2'))
	const { status, body } = await flow.renew(`mcpr_${'a'.repeat(22)}.${'b'.repeat(43)}`)
	assert.deepEqual([status, body.error, JSON.stringify(body).includes('hunter2')], [500, 'server_error', false])
	assert.equal(flow.errors.length, 1)
})

test('text that PostgreSQL cannot store never reaches the store', async () => {
	const store = new MemoryMcpOAuthStore()
	const flow = await setup({ store })
	// `pg` rejects a NUL in any parameter: each of these would be a 500 that anyone can cause.
	const refuse = (): Promise<never> => Promise.reject(new Error('invalid byte sequence for encoding "UTF8": 0x00'))
	store.findClient = refuse
	store.insertClient = refuse
	assert.equal((await flow.open({ client_id: '\0' })).status, 400)
	assert.deepEqual(await flow.renew('x', { client_id: 'a\0' }), { status: 401, body: { error: 'invalid_client', error_description: 'Unknown client: register again' } })
	for (const uri of [`${callback}\0`, `${callback}\n`, ` ${callback}`]) assert.equal((await flow.register({ redirect_uris: [uri] })).status, 400, JSON.stringify(uri))
	assert.deepEqual(flow.errors, [])
})

test('the memory store keeps the clients in use and drops the oldest idle ones', async () => {
	const store = new MemoryMcpOAuthStore()
	const client = (id: string) => ({ id, redirectUris: [callback], createdAt: 1 })
	await store.insertClient(client('busy'), 2)
	await store.insertGrant({ id: 'g', clientId: 'busy', userId: 'ada', scopes: [], resource, digest: 'd', expiresAt: 10, createdAt: 1 })
	for (const id of ['a', 'b', 'c']) await store.insertClient(client(id), 2)
	assert.deepEqual(await Promise.all(['busy', 'a', 'b', 'c'].map(async (id) => (await store.findClient(id)) !== undefined)), [true, false, true, true])
})

test('mcpOAuthServer and server/runtime.ts refuse a wrong configuration', async () => {
	const options: McpOAuthServerOptions<User> = { resource, store: new MemoryMcpOAuthStore(), findUser: () => null, canUseMcp: () => true }
	for (const change of [{ resource: 'http://shop.example/mcp' }, { resource: '/mcp' }, { canUseMcp: undefined }, { findUser: undefined }, { store: undefined }, { accessTtl: 'soon' }, { accessTtl: '2d', refreshTtl: '1d' }, { scopes: { 'a"b': 'x' } }]) assert.throws(() => mcpOAuthServer({ ...options, ...change } as never), /mcpOAuth/, JSON.stringify(change))
	await assert.rejects(createServerApp({ manifest, production: false, load: async () => ({}), runtime: (() => ({ mcpOAuth: { authorize: () => true } })) as never }), /mcpOAuth must be what mcpOAuthServer/)
})

test('a desktop client may come back to its loopback address on another port, and only that', async () => {
	const flow = await setup()
	const { client_id: desktop } = (await (await flow.register({ redirect_uris: ['http://127.0.0.1:53682/cb', 'https://claude.ai/fixed'] })).json()) as Json
	const open = (redirect: string, clientId = desktop) => flow.open({ client_id: clientId, redirect_uri: redirect })
	for (const uri of ['http://127.0.0.1:53682/cb', 'http://127.0.0.1:60001/cb', 'http://127.0.0.1/cb']) assert.equal((await open(uri)).status, 200, uri)
	for (const uri of ['http://127.0.0.1:60001/other', 'http://127.0.0.1:60001/cb?x=1', 'http://localhost:60001/cb', 'http://[::1]:60001/cb', 'https://127.0.0.1:60001/cb', 'https://claude.ai:8443/fixed', 'https://evil.example/cb']) assert.equal((await open(uri)).status, 400, uri)
	// A fixed address of a site keeps being compared as text.
	assert.equal((await open('https://claude.ai/fixed')).status, 200)
	// The port is free only for a client that registered a loopback address.
	assert.equal((await flow.open({ redirect_uri: 'http://127.0.0.1:60001/cb' })).status, 400)
})

test('the endpoints for programs answer a browser: preflight, and CORS on every answer', async () => {
	const flow = await setup()
	for (const path of ['token', 'register', 'revoke']) {
		const preflight = await flow.fetch(`/_meeko/oauth/${path}`, { method: 'OPTIONS', headers: { origin: 'https://app.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } })
		assert.deepEqual([preflight.status, preflight.headers.get('access-control-allow-origin'), preflight.headers.get('access-control-allow-methods'), preflight.headers.get('access-control-allow-headers')], [204, '*', 'POST, OPTIONS', 'content-type'], path)
		assert.equal((await flow.fetch(`/_meeko/oauth/${path}`, { method: 'GET' })).headers.get('access-control-allow-origin'), '*', path)
	}
	const registered = await flow.register()
	assert.equal(registered.headers.get('access-control-allow-origin'), '*')
	const response = await flow.fetch('/_meeko/oauth/token', { ...form({ grant_type: 'nope' }), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://app.example' } })
	assert.deepEqual([response.status, response.headers.get('access-control-allow-origin')], [400, '*'])
	// The page with the form is not for other sites.
	assert.equal((await flow.open()).headers.get('access-control-allow-origin'), null)
})

test('a user lists and disconnects their own accesses, and nobody else can', async () => {
	const flow = await setup()
	assert.deepEqual(await flow.oauth.listGrants('ada'), [])
	const tokens = await flow.connect()
	const other = await flow.connect()
	const grants = await flow.oauth.listGrants('ada')
	assert.equal(grants.length, 2)
	assert.deepEqual([grants[0]!.clientId, grants[0]!.clientName, grants[0]!.redirectHost, grants[0]!.scopes], [flow.clientId, 'Claude', 'claude.ai', ['mcp']])
	assert.ok(!JSON.stringify(grants).includes('digest') && !JSON.stringify(grants).includes(tokens.access_token as string))
	assert.deepEqual(await flow.oauth.listGrants('grace'), [])
	const id = grants[1]!.id
	assert.equal(await flow.oauth.revokeGrant('grace', id), false)
	assert.equal(await flow.oauth.revokeGrant('ada', 'unknown'), false)
	assert.equal((await flow.call(tokens.access_token as string))[0] + (await flow.call(other.access_token as string))[0], 400)
	assert.equal(await flow.oauth.revokeGrant('ada', id), true)
	assert.equal(await flow.oauth.revokeGrant('ada', id), false)
	assert.equal((await flow.oauth.listGrants('ada')).length, 1)
	const statuses = [(await flow.call(tokens.access_token as string))[0], (await flow.call(other.access_token as string))[0]].sort()
	assert.deepEqual(statuses, [200, 401])
	const [remaining] = await flow.oauth.listGrants('ada')
	assert.equal(await flow.oauth.revokeGrant('ada', remaining!.id), true)
	assert.deepEqual(await flow.oauth.listGrants('ada'), [])
})

test('listing the accesses needs a store that can find them by user', async () => {
	resetEnvWarnings()
	const memory = new MemoryMcpOAuthStore()
	const store = { insertClient: memory.insertClient.bind(memory), findClient: memory.findClient.bind(memory), insertGrant: memory.insertGrant.bind(memory), findGrant: memory.findGrant.bind(memory), replaceGrant: memory.replaceGrant.bind(memory), deleteGrant: memory.deleteGrant.bind(memory) }
	const oauth = mcpOAuthServer<User>({ resource, store, findUser: () => null, canUseMcp: () => true })
	await assert.rejects(async () => oauth.listGrants('ada'), TypeError)
	await assert.rejects(async () => oauth.revokeGrant('ada', 'x'), TypeError)
})
