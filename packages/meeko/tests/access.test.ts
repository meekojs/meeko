import { Window as HappyWindow } from 'happy-dom'
import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'

import type { AppManifest, RequestContext, ServerApp, ServerRuntime, SocketPeer } from '../src/framework-server.ts'
import type { RequestRoles } from '../src/server/runtime/access.ts'

import { BrowserAuth } from '../src/app/runtime/auth-browser.ts'
import { createRouteManifest } from '../src/app/runtime/router.ts'
import { createRequestContext, createServerApp, createSocketHub, defineApiRoute, defineRpc, defineServerRuntime, defineSocketChannel, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { defineAccess, hasPermission, requirePermission, useAuth } from '../src/framework.ts'
import { defineServerRouteMiddleware } from '../src/server/middleware/definitions.ts'
import { requestPermissions } from '../src/server/runtime/access.ts'
import { registerServerAuth, resolveServerAuth } from '../src/server/runtime/auth.ts'
import { resetEnvWarnings } from '../src/server/runtime/env.ts'

const origin = 'http://local.test'

const access = defineAccess({
	permissions: ['orders.read', 'orders.refund', 'users.manage'],
	roles: { admin: '*', staff: ['orders.read', 'orders.refund'], client: ['orders.read'] },
})

/** The permissions of this file: the package's own tests declare no `MeekoAccess`. */
type Name = (typeof access.permissions)[number]
const can = (permission: Name | readonly string[]): { can: never } => ({ can: permission as never })

const roleOf = ({ session }: RequestContext): RequestRoles => (session.current?.data as { role?: RequestRoles } | undefined)?.role

const manifest: AppManifest = {
	version: 1,
	routes: createRouteManifest([{ id: '/users', file: '/app/pages/users.meeko', layouts: [], serverMiddleware: ['/app/middleware/users.server.ts'] }]),
	server: {
		api: [
			{ kind: 'api', file: '/server/api/login.post.ts', pathname: '/api/login', method: 'POST', clientKey: 'login' },
			{ kind: 'api', file: '/server/api/refund.get.ts', pathname: '/api/refund', method: 'GET', clientKey: 'refund' },
			{ kind: 'api', file: '/server/api/all.get.ts', pathname: '/api/all', method: 'GET', clientKey: 'all' },
			{ kind: 'api', file: '/server/api/empty.get.ts', pathname: '/api/empty', method: 'GET', clientKey: 'empty' },
			{ kind: 'api', file: '/server/api/typo.get.ts', pathname: '/api/typo', method: 'GET', clientKey: 'typo' },
			{ kind: 'api', file: '/server/api/ask.get.ts', pathname: '/api/ask', method: 'GET', clientKey: 'ask' },
			{ kind: 'api', file: '/server/api/open.get.ts', pathname: '/api/open', method: 'GET', clientKey: 'open' },
			{ kind: 'api', file: '/server/api/misspelt.get.ts', pathname: '/api/misspelt', method: 'GET', clientKey: 'misspelt' },
		],
		rpc: [{ kind: 'rpc', file: '/server/rpc/refund.ts', id: 'refund', pathname: '/_meeko/rpc/refund' }],
		socket: [],
	},
	routeMiddleware: [],
	serverMiddleware: [],
	client: { entry: '/assets/entry.js', css: [], preload: [] },
	buildId: 'build-1',
}

const guarded = (auth: { can: never }) => ({ default: defineApiRoute({ auth, contentType: 'response', handler: () => Response.json({ ok: true }) }) })

const modules: Record<string, unknown> = {
	'/app/pages/users.meeko': { default: {}, renderWithState: () => ({ html: `<p>manage:${useAuth().can('users.manage' as never)}</p>`, state: {} }) },
	'/app/middleware/users.server.ts': { default: defineServerRouteMiddleware(async () => void (await requirePermission('users.manage' as never)), { global: false }) },
	'/server/api/login.post.ts': {
		default: defineApiRoute({
			contentType: 'response',
			async handler({ context }) {
				await context.session.create({ role: JSON.parse(context.request.headers.get('x-role')!) as unknown })
				return Response.json({ ok: true })
			},
		}),
	},
	'/server/api/refund.get.ts': guarded(can('orders.refund')),
	'/server/api/all.get.ts': guarded(can(['orders.read', 'users.manage'])),
	'/server/api/empty.get.ts': guarded(can([])),
	'/server/api/typo.get.ts': guarded(can(['orders.reed'])),
	'/server/api/ask.get.ts': { default: defineApiRoute({ contentType: 'response', handler: async () => Response.json(await hasPermission('orders.refund' as never)) }) },
	'/server/api/open.get.ts': { default: defineApiRoute({ auth: 'public', contentType: 'response', handler: () => Response.json({ ok: true }) }) },
	// A typo that plain JavaScript or a cast lets through.
	'/server/api/misspelt.get.ts': { default: defineApiRoute({ auth: 'requierd' as never, contentType: 'response', handler: () => Response.json({ ok: true }) }) },
	'/server/rpc/refund.ts': { default: defineRpc({ auth: can('orders.refund'), handler: () => undefined }) },
}

async function serve(context: TestContext, auth: ServerRuntime['auth'] = { access, roles: roleOf }): Promise<{ app: ServerApp; errors: unknown[] }> {
	const errors: unknown[] = []
	const app = await createServerApp({
		manifest,
		production: false,
		runtime: defineServerRuntime(() => ({ sessions: new SessionManager({ store: new MemorySessionStore(), secure: false }), onError: (error: unknown) => void errors.push(error), ...(auth ? { auth } : {}) })) as never,
		load: async (key) => modules[key],
	})
	context.after(() => app.close())
	return { app, errors }
}

async function login(app: ServerApp, role: unknown): Promise<Record<string, string>> {
	const response = await app.fetch(new Request(`${origin}/api/login`, { method: 'POST', headers: { origin, 'x-role': JSON.stringify(role) } }))
	assert.equal(response.status, 200)
	return { cookie: /meeko\.sid=[^;]+/.exec(response.headers.get('set-cookie') ?? '')![0], 'x-meeko-csrf': response.headers.get('x-meeko-csrf-token')! }
}

const get = (app: ServerApp, path: string, headers: Record<string, string> = {}): Promise<Response> => app.fetch(new Request(`${origin}${path}`, { headers }))

test('defineAccess adds up the permissions of several roles, and an unknown role grants none', () => {
	assert.deepEqual(access.permissionsOf('admin'), ['orders.read', 'orders.refund', 'users.manage'])
	assert.deepEqual(access.permissionsOf(['client', 'staff']), ['orders.read', 'orders.refund'])
	for (const role of [null, undefined, [], 'owner', 'constructor', '__proto__', '*']) assert.deepEqual(access.permissionsOf(role), [], String(role))
})

test('defineAccess rejects a declaration that contradicts itself', () => {
	for (const [definition, message] of [
		[{ permissions: ['a'], roles: { staff: ['b'] } }, /staff grants "b"/],
		[{ permissions: ['a', 'a'], roles: {} }, /declared twice/],
		[{ permissions: ['*'], roles: {} }, /"\*" is not a valid permission/],
		[{ permissions: [' '], roles: {} }, /not a valid permission/],
	] as const) {
		assert.throws(() => defineAccess(definition as never), message)
	}
})

test('auth: { can } answers 401 without a session and 403 without every permission', async (context) => {
	const { app } = await serve(context)
	for (const [role, refund, all] of [
		[undefined, 401, 401],
		['client', 403, 403],
		['staff', 200, 403],
		[['client', 'admin'], 200, 200],
		[null, 403, 403],
	] as const) {
		const headers = role === undefined ? {} : await login(app, role)
		assert.equal((await get(app, '/api/refund', headers)).status, refund, `refund as ${String(role)}`)
		assert.equal((await get(app, '/api/all', headers)).status, all, `all as ${String(role)}`)
		const rpc = await app.fetch(new Request(`${origin}/_meeko/rpc/refund`, { method: 'POST', headers: { origin, ...headers } }))
		assert.equal(rpc.status, refund, `rpc as ${String(role)}`)
	}
})

test('an undeclared role is warned of and grants nothing', async (context) => {
	const written: string[] = []
	resetEnvWarnings()
	context.after(resetEnvWarnings)
	context.mock.method(console, 'warn', (message: unknown) => void written.push(String(message)))
	const { app } = await serve(context)
	assert.equal((await get(app, '/api/refund', await login(app, 'owner'))).status, 403)
	assert.equal(written.filter((message) => message.includes('"owner"')).length, 1)
})

test('a route that cannot be checked fails closed as a server fault', async (context) => {
	const { app, errors } = await serve(context)
	const headers = await login(app, 'admin')
	assert.equal((await get(app, '/api/empty', headers)).status, 500)
	assert.equal((await get(app, '/api/typo', headers)).status, 500)
	assert.match(String(errors[0]), /at least one/)
	assert.match(String(errors[1]), /"orders\.reed"/)
	const bare = await serve(context, {})
	assert.equal((await get(bare.app, '/api/refund', await login(bare.app, 'admin'))).status, 500)
	assert.match(String(bare.errors[0]), /declare auth\.access and auth\.roles/)
})

test('auth: "public" serves anyone, and a value Meeko does not know fails closed', async (context) => {
	const { app, errors } = await serve(context)
	assert.equal((await get(app, '/api/open')).status, 200)
	assert.equal((await get(app, '/api/misspelt')).status, 500)
	assert.match(String(errors[0]), /"requierd"/)
})

test('requirePermission redirects a visitor, refuses a user without it and renders the page with it', async (context) => {
	const { app } = await serve(context)
	const html = { accept: 'text/html' }
	const anonymous = await get(app, '/users', html)
	assert.equal(anonymous.status, 302)
	assert.equal(anonymous.headers.get('location'), '/login?next=%2Fusers')
	assert.equal((await get(app, '/users', { ...html, ...(await login(app, 'staff')) })).status, 403)
	const allowed = await get(app, '/users', { ...html, ...(await login(app, 'admin')) })
	assert.equal(allowed.status, 200)
	assert.match(await allowed.text(), /manage:true/)
})

test('GET /_meeko/session sends the permissions of the user, never the roles', async (context) => {
	const { app } = await serve(context)
	assert.deepEqual(await (await get(app, '/_meeko/session')).json(), { loggedIn: false, user: null })
	const headers = await login(app, 'staff')
	assert.deepEqual(await (await get(app, '/_meeko/session', headers)).json(), { loggedIn: true, user: null, permissions: ['orders.read', 'orders.refund'] })
	assert.equal(await (await get(app, '/api/ask', headers)).json(), true)
	assert.equal(await (await get(app, '/api/ask', await login(app, 'client'))).json(), false)
})

test('a request that changes its session does not keep the permissions of the previous user', async () => {
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const request = new Request(`${origin}/`)
	const session = await sessions.load(request)
	const context = createRequestContext(request, {}, session)
	const resolved = resolveServerAuth({ access, roles: roleOf }).access!
	await session.create({ role: 'admin' })
	assert.equal((await requestPermissions(context, resolved)).length, 3)
	await session.create({ role: 'client' })
	assert.deepEqual(await requestPermissions(context, resolved), ['orders.read'])
})

test('auth.access and auth.roles are checked at startup', () => {
	for (const [value, message] of [
		[{ access }, /auth\.access needs auth\.roles/],
		[{ roles: roleOf }, /auth\.access must be what defineAccess\(\) returns/],
		[{ access: { permissions: [] }, roles: roleOf }, /auth\.access must be what defineAccess\(\) returns/],
	] as const) {
		assert.throws(() => resolveServerAuth(value), message)
	}
})

test('a Socket channel checks the permission at the handshake, on each event and on each delivery', async () => {
	const text = { '~standard': { version: 1 as const, validate: (value: unknown) => ({ value: value as string }) } }
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	let role = 'client'
	registerServerAuth(sessions, resolveServerAuth({ access, roles: () => role }))
	const handle = await sessions.load(new Request(`${origin}/`))
	const { id } = await handle.create({})
	const channel = defineSocketChannel({ clientToServer: { say: text as never }, serverToClient: { say: text as never }, auth: can('orders.refund'), handlers: { say: async ({ payload, emit }) => emit('say', payload) } })
	const hub = createSocketHub({ channels: { orders: channel }, sessions, services: {}, sessionRefreshMs: 0 })
	const sent: string[] = []
	const peer: SocketPeer = { send: (message) => void sent.push(message), close() {}, bufferedAmount: 0 }
	const request = (cookie = `meeko.sid=${id}`): Request => new Request(`${origin}/socket/orders`, { headers: { origin, cookie } })

	await assert.rejects(hub.accept('orders', request(''), peer), { code: 'UNAUTHENTICATED' })
	await assert.rejects(hub.accept('orders', request(), peer), { code: 'FORBIDDEN' })
	role = 'staff'
	const connection = await hub.accept('orders', request(), peer)
	await connection.receive('{"event":"say","payload":"hi"}')
	assert.equal(sent.length, 1)
	role = 'client'
	await assert.rejects(connection.receive('{"event":"say","payload":"again"}'), { code: 'FORBIDDEN' })
	await assert.rejects(connection.emit('say', 'later'), { code: 'FORBIDDEN' })
	assert.equal(sent.length, 1)
	connection.close()
})

test('useAuth().can() follows the permissions the server sends', () => {
	const changes: boolean[] = []
	const browser = new HappyWindow({ url: origin })
	const auth = new BrowserAuth(browser as never, { fetch, server: false, identityChanged: (remote) => void changes.push(remote), report: () => {} }, { loggedIn: true, user: null, permissions: ['orders.read'] })
	auth.hydrated()
	const held = (permission: Name): boolean => auth.state.can(permission as never)
	assert.deepEqual([held('orders.read'), held('orders.refund')], [true, false])
	auth.receive({ loggedIn: true, user: null, permissions: ['orders.read', 'orders.refund'] })
	assert.equal(held('orders.refund'), true)
	// The same user with other permissions loads its data again.
	assert.equal(changes.length, 1)
	// A payload that does not have the shape is ignored, and a signed-out one grants nothing.
	auth.receive({ loggedIn: true, user: null, permissions: 'users.manage' })
	assert.equal(held('users.manage'), false)
	auth.receive({ loggedIn: false, user: null })
	assert.equal(held('orders.read'), false)
	auth.dispose()
	browser.close()
})
