// F5: the administrator login. The rules (durations, open redirect, production refusal) without a
// server; then the real `meeko dev` against a temporary schema with migration 005, so the sessions
// and rate limit counters live in PostgreSQL as in production. The test account exists only in the
// environment of that server. The tables of the database it connects to are never read or written.
// The HTTP part is skipped without DATABASE_URL (apps/dashboard/.env is loaded).
import type { LoginGuard } from '@meekojs/meeko/auth'

import { discoverConfiguredRoutes, discoverServerManifest } from '@meekojs/meeko/build'
import { ApiError } from '@meekojs/meeko/server'
import { createDatabase, migrate } from 'meeko-docs-content/db'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { assertProductionAuth, authConfig, loginLocation, logoutLocation, parseDuration, safeNext } from '../server/dashboard/auth'
import { mcpResource } from '../server/dashboard/mcp'
import { createDashboardSessions } from '../server/dashboard/sessions'
import runtime from '../server/runtime'
import { startDashboard, testAdmin } from './fixtures/auth.mjs'

const app = fileURLToPath(new URL('../', import.meta.url))
if (!process.env.DATABASE_URL && existsSync(join(app, '.env'))) process.loadEnvFile(join(app, '.env'))
const url = process.env.DATABASE_URL

describe('login rules', () => {
	test('durations and limits come from the environment, with safe defaults', () => {
		assert.equal(parseDuration('30m', 'X'), 1_800_000)
		assert.equal(parseDuration('12h', 'X'), 43_200_000)
		assert.equal(parseDuration('45s', 'X'), 45_000)
		for (const bad of ['', '30', '-1m', '1.5h', '0m', 'una hora']) assert.throws(() => parseDuration(bad, 'X'), TypeError, bad)
		const defaults = authConfig({})
		assert.deepEqual(defaults, { admin: null, ttlMs: 7 * 86_400_000, idleMs: 8 * 3_600_000, sameSite: 'Lax', ipLimit: 20, userLimit: 5, windowMs: 15 * 60_000 })
		const hash = 'scrypt$131072$8$1$c2FsdA$a2V5'
		assert.deepEqual(authConfig({ ADMIN_USERNAME: ' ada ', ADMIN_PASSWORD_HASH: hash, DASHBOARD_SESSION_SAMESITE: 'Lax' }).admin, { username: 'ada', passwordHash: hash })
		assert.equal(authConfig({ ADMIN_USERNAME: 'ada' }).admin, null, 'both variables or none')
		// A `$` lost to a shell or an interpolation leaves something that is not a hash: refuse to start.
		assert.throws(() => authConfig({ ADMIN_USERNAME: 'ada', ADMIN_PASSWORD_HASH: 'scrypt131072814' }), /ADMIN_PASSWORD_HASH/)
		assert.throws(() => authConfig({ DASHBOARD_SESSION_SAMESITE: 'None' }), /Strict or Lax/)
		assert.throws(() => authConfig({ DASHBOARD_LOGIN_USER_LIMIT: '0' }), /positive integer/)
	})

	test('next only goes to a path of the dashboard: no open redirect', () => {
		for (const [given, expected] of [
			['/sources?site=ui#x', '/sources?site=ui#x'],
			['/sources/12/edit', '/sources/12/edit'],
			['//evil.example', '/'],
			['/\\evil.example', '/'],
			['\\\\evil.example', '/'],
			['https://evil.example/', '/'],
			['http:evil.example', '/'],
			['javascript:alert(1)', '/'],
			['/%2F%2Fevil.example', '/%2F%2Fevil.example'],
			['/./../..//evil.example', '/'],
			['/x\nLocation: https://evil.example', '/'],
			['evil.example', '/'],
			['/login?next=/x', '/'],
			['', '/'],
		] as const) {
			assert.equal(safeNext(given), expected, given)
		}
		assert.equal(safeNext(undefined), '/')
		assert.equal(safeNext(['/x']), '/')
		assert.equal(loginLocation('/sources', '?site=ui'), '/login?next=%2Fsources%3Fsite%3Dui')
		assert.equal(loginLocation('/'), '/login')
	})

	test('the login keeps the language of the address: /en goes to /en/login and back to /en', () => {
		assert.equal(loginLocation('/en/sources', '?site=ui'), '/en/login?next=%2Fen%2Fsources%3Fsite%3Dui')
		assert.equal(loginLocation('/en'), '/en/login')
		assert.equal(safeNext('/en/metrics?lang=en'), '/en/metrics?lang=en')
		// The login page itself, in either language, goes to the overview of its language.
		assert.equal(safeNext('/en/login?next=/x'), '/en')
		assert.equal(safeNext('/login'), '/')
		// The fallback is the overview of the language of the page that asks.
		assert.equal(safeNext(undefined, 'en'), '/en')
		assert.equal(safeNext('//evil.example', 'en'), '/en')
		// The logout goes to the login of the page it was sent from, only from this origin.
		assert.equal(logoutLocation('http://127.0.0.1:4310/en/sources', 'http://127.0.0.1:4310'), '/en/login')
		assert.equal(logoutLocation('http://127.0.0.1:4310/sources', 'http://127.0.0.1:4310'), '/login')
		assert.equal(logoutLocation('https://evil.example/en/x', 'http://127.0.0.1:4310'), '/login')
		assert.equal(logoutLocation(null, 'http://127.0.0.1:4310'), '/login')
	})

	test('production does not start without the login or the database', async () => {
		assert.throws(() => assertProductionAuth(authConfig({}), { DATABASE_URL: 'postgresql://x' }), /ADMIN_USERNAME y ADMIN_PASSWORD_HASH/)
		assert.throws(() => assertProductionAuth(authConfig({ ADMIN_USERNAME: 'a', ADMIN_PASSWORD_HASH: 'scrypt$1$1$1$a$b' }), {}), /DATABASE_URL/)
		assert.doesNotThrow(() => assertProductionAuth(authConfig({ ADMIN_USERNAME: 'a', ADMIN_PASSWORD_HASH: 'scrypt$1$1$1$a$b' }), { DATABASE_URL: 'postgresql://x' }))
		// The audience of the tokens of the MCP server: the public origin, which development may leave out.
		assert.throws(() => mcpResource({}, true), /MEEKO_PUBLIC_ORIGIN/)
		assert.equal(mcpResource({ MEEKO_PUBLIC_ORIGIN: 'https://dashboard.example' }, true), 'https://dashboard.example/api/mcp')
		assert.equal(mcpResource({ PORT: '4999' }, false), 'http://127.0.0.1:4999/api/mcp')
		// The runtime itself refuses, so `meeko start` fails before listening; the prerender of the build does not.
		const context = { production: true, prerendering: false, platform: 'node', root: app }
		await assert.rejects(async () => runtime({ ...context, env: { DATABASE_URL: 'postgresql://x' } } as never), /no arranca en producción sin login/)
		const prerender = await runtime({ ...context, prerendering: true, env: {} } as never)
		await prerender.close?.()
	})

	test('the production cookie is __Host-, Secure, HttpOnly and SameSite; development drops only Secure', () => {
		const config = authConfig({ DASHBOARD_SESSION_TTL: '8h' })
		const development = createDashboardSessions(config, null, false)
		assert.equal(development.manager.serializeCookie('x', config.ttlMs), 'meeko-dashboard.sid=x; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800')
		development.stop()
		// The SQL store opens no connection until a request: a pool that is never used is enough here.
		const production = createDashboardSessions(config, {} as never, true)
		assert.equal(production.manager.serializeCookie('x', config.ttlMs), '__Host-meeko-dashboard.sid=x; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800; Secure')
		production.stop()
		// Production never uses the memory store.
		assert.throws(() => createDashboardSessions(config, null, true), /Persistent session storage/)
	})

	test('the login guard of the runtime counts with the limits of the environment, and refuses with Retry-After', async () => {
		const context = { production: false, prerendering: true, platform: 'node', root: app }
		const hash = 'scrypt$131072$8$1$c2FsdA$a2V5'
		const started = await runtime({ ...context, env: { ADMIN_USERNAME: 'ada', ADMIN_PASSWORD_HASH: hash, DASHBOARD_LOGIN_USER_LIMIT: '2', DASHBOARD_LOGIN_WINDOW: '10m' } } as never)
		try {
			const { login } = (started.services as { auth: { login: LoginGuard } }).auth
			const responseHeaders = new Headers()
			const client = { clientAddress: '203.0.113.9', responseHeaders: { set: (name: string, value: string) => responseHeaders.set(name, value) } }
			const verify = async () => ({ username: 'ada' })
			// Every attempt of one user name from one client counts, also the right ones: the third is refused.
			assert.deepEqual(await login.attempt(client, 'Ada', verify), { username: 'ada' })
			assert.deepEqual(await login.attempt(client, ' ADA ', verify), { username: 'ada' }, 'the user name is the same one whatever its case')
			const refused = await login.attempt(client, 'ada', verify).catch((error: unknown) => error)
			assert.ok(refused instanceof ApiError)
			assert.equal(refused.status, 429)
			assert.equal(refused.code, 'RATE_LIMITED')
			assert.ok(Number(responseHeaders.get('retry-after')) > 0 && Number(responseHeaders.get('retry-after')) <= 600, 'within the window of 10 minutes')
			// Another client is not locked out by it.
			assert.deepEqual(await login.attempt({ clientAddress: '198.51.100.1' }, 'ada', verify), { username: 'ada' })
		} finally {
			await started.close?.()
		}
	})
})

describe('login over HTTP', { skip: url ? false : 'DATABASE_URL is not set', timeout: 300_000 }, () => {
	const schema = `dash_auth_${process.pid}_${randomBytes(4).toString('hex')}`
	const admin = createDatabase({ connectionString: url ?? 'postgresql://unused' })
	const db = createDatabase({ connectionString: url ?? 'postgresql://unused', searchPath: schema })
	let account: Awaited<ReturnType<typeof testAdmin>>
	let server: Awaited<ReturnType<typeof startDashboard>>
	let origin = ''
	const cookieName = 'meeko-dashboard.sid'

	before(async () => {
		await admin.query(`CREATE SCHEMA ${schema}`)
		await migrate(db)
		account = await testAdmin()
		server = await startDashboard({
			ADMIN_USERNAME: account.username,
			ADMIN_PASSWORD_HASH: account.hash,
			DASHBOARD_DATABASE_SCHEMA: schema,
			DASHBOARD_LOGIN_IP_LIMIT: '40',
			DASHBOARD_LOGIN_USER_LIMIT: '8',
			DASHBOARD_LOGIN_WINDOW: '15m',
			DASHBOARD_SESSION_TTL: '2h',
			DASHBOARD_SESSION_IDLE: '20m',
			// X-Forwarded-For gives the client IP, so a test can log in from another address.
			MEEKO_TRUST_PROXY: '1',
		})
		origin = server.origin
	})

	after(async () => {
		await server?.stop()
		await db.end()
		await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
		await admin.end()
	})

	const json = { 'content-type': 'application/json', origin: '' }
	const headers = (extra: Record<string, string> = {}) => ({ ...json, origin, ...extra })
	const sessionCookie = (response: Response) => response.headers.getSetCookie().find((line) => line.startsWith(`${cookieName}=`))
	const cookieValue = (line: string | undefined) => line?.split(';')[0]?.slice(cookieName.length + 1) ?? ''
	const login = (username: string, password: string, extra: Record<string, string> = {}) => fetch(`${origin}/api/auth/login`, { method: 'POST', headers: headers(extra), body: JSON.stringify({ username, password, next: '/sources?site=ui' }), redirect: 'manual' })
	const redirected = (response: Response) => [302, 303, 307].includes(response.status) && new URL(response.headers.get('location')!, origin).pathname === '/login'
	const page = (path: string, cookie?: string) => fetch(`${origin}${path}`, { headers: cookie ? { cookie: `${cookieName}=${cookie}` } : {}, redirect: 'manual' })
	/** The CSRF token of a session, from the meta of a page. */
	async function csrf(cookie: string): Promise<string> {
		const html = await (await page('/health', cookie)).text()
		const token = /<meta name="meeko-csrf-token" content="([^"]+)"/.exec(html)?.[1]
		assert.ok(token, 'the page carries the CSRF token of the session')
		return token
	}

	test('without a session every page redirects to /login and every RPC and API answers 401', async () => {
		const routes = await discoverConfiguredRoutes(app)
		const pages = routes.map((route) => route.id).filter((id) => id !== '/login' && id !== '/en/login')
		assert.ok(pages.length >= 16, 'the manifest has the pages of the dashboard in both languages')
		assert.ok(pages.includes('/en/sources/[id]/edit'), 'the English versions are pages too')
		for (const id of pages) {
			const path = id.replace(/\[[^\]]+\]/g, '1')
			const response = await page(path)
			assert.ok([302, 303, 307].includes(response.status), `${path}: ${response.status}`)
			const location = new URL(response.headers.get('location')!, origin)
			// The login of the language of the page, which comes back to the same address.
			const english = path === '/en' || path.startsWith('/en/')
			assert.equal(location.pathname, english ? '/en/login' : '/login', path)
			assert.equal(location.searchParams.get('next') ?? (english ? '/en' : '/'), path, `${path} comes back after the login`)
		}
		// The login page itself is open, in both languages, and so are the assets.
		assert.equal((await page('/login')).status, 200)
		assert.equal((await page('/en/login')).status, 200)
		assert.equal((await page('/brand/meeko-logo.svg')).status, 200)

		// Every procedure, with an allowed Origin: 401, so a new one cannot stay open by mistake.
		// The only exception says who is logged in, and answers about the request's own session.
		const manifest = await discoverServerManifest(app)
		const open = new Set(['auth.session'])
		assert.ok(manifest.rpc.length >= 28)
		for (const procedure of manifest.rpc) {
			const response = await fetch(`${origin}${procedure.pathname}`, { method: 'POST', headers: headers(), body: '{}' })
			if (open.has(procedure.id)) {
				assert.equal(response.status, 200, procedure.id)
				assert.deepEqual(await response.json(), { user: null })
				continue
			}
			assert.equal(response.status, 401, `${procedure.id} must declare auth: 'required'`)
			assert.equal(((await response.json()) as { code: string }).code, 'UNAUTHENTICATED', procedure.id)
		}
		// These prove who calls with a credential of their own instead of the session, and refuse this request as follows.
		const ownKey = new Map([
			['POST /api/mcp', 403], // The MCP server refuses any `Origin`, like the one of this request, before it looks at the token.
			['GET /api/mcp', 405],
			['DELETE /api/mcp', 405],
			['POST /api/monitoring/ingest', 400], // The body is checked before the key of the project.
		])
		for (const endpoint of manifest.api) {
			if (endpoint.pathname === '/api/auth/login') continue
			const response = await fetch(`${origin}${endpoint.pathname}`, { method: endpoint.method, headers: headers(), body: endpoint.method === 'GET' ? null : '{}' })
			const call = `${endpoint.method} ${endpoint.pathname}`
			assert.equal(response.status, ownKey.get(call) ?? 401, call)
		}
	})

	test('a wrong user and a wrong password fail the same way, after the same time', async () => {
		for (const [username, password] of [
			[account.username, 'not-the-password'],
			['someone', account.password],
		] as const) {
			const started = performance.now()
			const response = await login(username, password)
			const elapsed = performance.now() - started
			assert.equal(response.status, 401)
			assert.equal(((await response.json()) as { code: string }).code, 'INVALID_CREDENTIALS')
			assert.equal(sessionCookie(response), undefined, 'no session')
			assert.ok(elapsed >= 950, `${elapsed} ms`)
		}
	})

	test('the right account logs in, with a session in PostgreSQL and a new ID at each login', async () => {
		const first = await login(account.username, account.password)
		assert.equal(first.status, 200)
		assert.deepEqual(await first.json(), { next: '/sources?site=ui' })
		const line = sessionCookie(first)
		assert.match(line ?? '', /; HttpOnly/)
		assert.match(line ?? '', /SameSite=Lax/)
		assert.match(line ?? '', /Max-Age=7200/, 'the absolute lifetime of DASHBOARD_SESSION_TTL')
		const id = cookieValue(line)
		const rows = await db.query<{ data_json: string; subject_id: string | null; last_seen_at: string }>('SELECT data_json, subject_id, last_seen_at FROM dashboard_sessions WHERE id = $1', [id])
		assert.deepEqual(JSON.parse(rows.rows[0]!.data_json), { user: account.username })
		assert.equal(rows.rows[0]!.subject_id, account.username, 'the session belongs to the account, so the core can list and revoke it')
		assert.ok(Date.now() - Number(rows.rows[0]!.last_seen_at) < 60_000, 'the activity is recorded from the login')

		const overview = await page('/', id)
		assert.equal(overview.status, 200)
		assert.match(await overview.text(), new RegExp(`aria-label="${account.username}\\. Tu cuenta"`))
		// Logged in, /login goes on to `next`, and /en/login without one to the English overview.
		assert.equal(new URL((await page('/login?next=%2Fhealth', id)).headers.get('location')!, origin).pathname, '/health')
		assert.equal(new URL((await page('/en/login', id)).headers.get('location')!, origin).pathname, '/en')
		assert.equal((await page('/en/sources', id)).status, 200, 'the English pages open with the same session')

		// Logging in again with that cookie rotates the ID: the old one no longer opens anything. With
		// a live session the login is an authenticated mutation, so it needs the session's CSRF token
		// (the login page sends a logged-in browser on to `next` anyway).
		const second = await login(account.username, account.password, { cookie: `${cookieName}=${id}`, 'x-meeko-csrf': await csrf(id) })
		assert.equal(second.status, 200)
		const rotated = cookieValue(sessionCookie(second))
		assert.ok(rotated && rotated !== id)
		assert.ok(redirected(await page('/', id)))
		assert.equal((await page('/', rotated)).status, 200)
	})

	test('mutations need the session CSRF token and the Origin; logout is a POST with both', async () => {
		const response = await login(account.username, account.password)
		const id = cookieValue(sessionCookie(response))
		const cookie = `${cookieName}=${id}`
		const token = await csrf(id)
		const call = (extra: Record<string, string>) => fetch(`${origin}/_meeko/rpc/jobs/start`, { method: 'POST', headers: headers({ cookie, ...extra }), body: JSON.stringify({ kind: 'nothing' }) })
		assert.equal(((await (await call({})).json()) as { code: string }).code, 'INVALID_CSRF')
		assert.equal(((await (await call({ 'x-meeko-csrf': token, origin: 'https://evil.example' })).json()) as { code: string }).code, 'INVALID_ORIGIN')
		assert.equal((await call({ 'x-meeko-csrf': token })).status, 400, 'with both, the input is validated')
		// A read is a POST too, so it also needs the token.
		const overview = await fetch(`${origin}/_meeko/rpc/overview/get`, { method: 'POST', headers: headers({ cookie, 'x-meeko-csrf': token }), body: '{}' })
		assert.equal(overview.status, 200)

		// Logout without the token is refused; with it, the family is deleted and the cookie emptied.
		assert.equal((await fetch(`${origin}/api/auth/logout`, { method: 'POST', headers: headers({ cookie }) })).status, 403)
		const out = await fetch(`${origin}/api/auth/logout`, { method: 'POST', headers: headers({ cookie, 'x-meeko-csrf': token }) })
		assert.equal(out.status, 204)
		assert.match(sessionCookie(out) ?? '', /Max-Age=0/)
		assert.equal((await db.query('SELECT 1 FROM dashboard_sessions WHERE id = $1', [id])).rowCount, 0)
		assert.ok(redirected(await page('/', id)))
	})

	test('the native form logs in without JavaScript, and logs out with the _csrf field', async () => {
		const form = (body: Record<string, string>, cookie?: string) => fetch(`${origin}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin, ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(body), redirect: 'manual' })
		const failed = await form({ username: account.username, password: 'wrong', next: '/metrics', return: '/login?next=%2Fmetrics' })
		assert.equal(failed.status, 303)
		const back = new URL(failed.headers.get('location')!, origin)
		assert.deepEqual([back.pathname, back.searchParams.get('next')], ['/login', '/metrics'])
		const flash = failed.headers.getSetCookie().find((line) => line.startsWith('meeko-form='))
		assert.ok(flash, 'the result travels in the one-use cookie')
		// The login page paints the generic error from it, with the user name and never the password.
		const painted = await (await fetch(`${origin}/login?next=%2Fmetrics`, { headers: { cookie: flash.split(';')[0]! } })).text()
		assert.match(painted, /El usuario o la contraseña no son correctos\./)
		assert.match(painted, new RegExp(`value="${account.username}"`))
		assert.doesNotMatch(painted, /value="wrong"/)

		const ok = await form({ username: account.username, password: account.password, next: '//evil.example', return: '/login' })
		assert.equal(ok.status, 303)
		assert.equal(new URL(ok.headers.get('location')!, origin).href, `${origin}/`, 'an outside next goes to the overview')
		const cookie = sessionCookie(ok)!.split(';')[0]!
		const token = await csrf(cookie.slice(cookieName.length + 1))
		const out = await fetch(`${origin}/api/auth/logout`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin, cookie }, body: new URLSearchParams({ _csrf: token }), redirect: 'manual' })
		assert.equal(out.status, 303)
		assert.equal(new URL(out.headers.get('location')!, origin).pathname, '/login')
		// Another site's form cannot log in: no Origin of the dashboard, no session (login CSRF).
		const forged = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' }, body: new URLSearchParams({ username: account.username, password: account.password }), redirect: 'manual' })
		assert.equal(forged.status, 403)
		assert.equal(sessionCookie(forged), undefined)
	})

	test('a client connects to the MCP server with OAuth, over the session of the administrator', async () => {
		const at = (address: string) => `${origin}${new URL(address).pathname}`
		const initialize = (token?: string) =>
			fetch(`${origin}/api/mcp`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
				body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' } } }),
			})
		const form = (fields: Record<string, string>, extra: Record<string, string> = {}) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...extra }, body: new URLSearchParams(fields), redirect: 'manual' as const })
		// What a client reads first: the 401 says where the metadata of the resource is, and it names the authorization server.
		const refused = await initialize()
		const resourceMetadata = /resource_metadata="([^"]+)"/.exec(refused.headers.get('www-authenticate') ?? '')![1]!
		const {
			resource,
			authorization_servers: [issuer],
		} = (await (await fetch(at(resourceMetadata))).json()) as { resource: string; authorization_servers: string[] }
		const endpoints = (await (await fetch(`${origin}/.well-known/oauth-authorization-server`)).json()) as Record<string, string>
		const callback = 'https://claude.ai/api/mcp/auth_callback'
		const registered = (await (await fetch(at(endpoints.registration_endpoint!), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [callback] }) })).json()) as { client_id: string }
		const verifier = randomBytes(32).toString('base64url')
		const request = new URLSearchParams({ response_type: 'code', client_id: registered.client_id, redirect_uri: callback, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state: 'xyz', resource })
		const authorize = `${at(endpoints.authorization_endpoint!)}?${request}`

		// Without a session, the login comes first and brings the browser back to the consent.
		const anonymous = await fetch(authorize, { redirect: 'manual' })
		// From an address of its own: the last test counts the logins of this client.
		const cookie = cookieValue(sessionCookie(await login(account.username, account.password, { 'x-forwarded-for': '198.51.100.68' })))
		const consent = await (await fetch(authorize, { headers: { cookie: `${cookieName}=${cookie}` } })).text()
		const fields = Object.fromEntries([...consent.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, name, value]) => [name!, value!.replaceAll('&amp;', '&')]))
		const allowed = await fetch(at(endpoints.authorization_endpoint!), form({ ...fields, decision: 'allow' }, { cookie: `${cookieName}=${cookie}`, origin }))
		const back = new URL(allowed.headers.get('location')!)
		const token = (await (await fetch(at(endpoints.token_endpoint!), form({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, client_id: registered.client_id, code_verifier: verifier, redirect_uri: callback, resource }))).json()) as { access_token: string }
		const connected = await initialize(token.access_token)

		assert.equal(refused.status, 401)
		assert.equal(issuer, new URL(resource).origin)
		assert.equal(new URL(anonymous.headers.get('location')!, origin).pathname, '/login')
		assert.match(consent, /Claude/)
		assert.deepEqual([`${back.origin}${back.pathname}`, back.searchParams.get('state')], [callback, 'xyz'])
		assert.equal(connected.status, 200)
		assert.match(await connected.text(), /"name":"meeko-dashboard".*"icons":\[\{"src":"https:\/\/meekojs\.com\/brand\/favicon-64\.png"/)
	})

	test('a session ends when it goes idle and when it expires', async () => {
		const idle = cookieValue(sessionCookie(await login(account.username, account.password)))
		assert.equal((await page('/', idle)).status, 200)
		// 21 minutes without requests, with DASHBOARD_SESSION_IDLE=20m.
		await db.query('UPDATE dashboard_sessions SET last_seen_at = last_seen_at - 21 * 60000 WHERE id = $1', [idle])
		assert.ok(redirected(await page('/', idle)))
		assert.equal((await db.query('SELECT 1 FROM dashboard_sessions WHERE id = $1', [idle])).rowCount, 0, 'and it is deleted')

		const expired = cookieValue(sessionCookie(await login(account.username, account.password)))
		await db.query('UPDATE dashboard_sessions SET expires_at = $2 WHERE id = $1', [expired, Date.now() - 1])
		assert.ok(redirected(await page('/', expired)))
	})

	test('activity keeps a session alive, and a session opened before migration 007 stays valid', async () => {
		// From another address, so the attempts of the client of the tests above are not spent.
		const busy = cookieValue(sessionCookie(await login(account.username, account.password, { 'x-forwarded-for': '192.0.2.50' })))
		// 15 minutes without requests, with DASHBOARD_SESSION_IDLE=20m: still alive, and the request is activity.
		await db.query('UPDATE dashboard_sessions SET last_seen_at = last_seen_at - 15 * 60000 WHERE id = $1', [busy])
		assert.equal((await page('/', busy)).status, 200)
		const seen = await db.query<{ last_seen_at: string }>('SELECT last_seen_at FROM dashboard_sessions WHERE id = $1', [busy])
		assert.ok(Date.now() - Number(seen.rows[0]!.last_seen_at) < 60_000, 'the read recorded the activity')

		// A row of migration 005: no user, no device, only the columns that existed. It opens as before
		// and ends by inactivity like any other.
		const now = Date.now()
		const legacy = randomBytes(32).toString('base64url')
		await db.query('INSERT INTO dashboard_sessions (id, family_id, csrf_token, data_json, created_at, expires_at, last_seen_at) VALUES ($1, $1, $2, $3, $4, $5, $4)', [legacy, randomBytes(16).toString('hex'), JSON.stringify({ user: account.username }), now - 60_000, now + 3_600_000])
		assert.equal((await page('/', legacy)).status, 200)
		await db.query('UPDATE dashboard_sessions SET last_seen_at = last_seen_at - 21 * 60000 WHERE id = $1', [legacy])
		assert.ok(redirected(await page('/', legacy)))
	})

	test('production starts with the columns of migration 007 and refuses a database without them', async () => {
		const old = `${schema}_old`
		await admin.query(`CREATE SCHEMA ${old}`)
		const outdated = createDatabase({ connectionString: url ?? 'postgresql://unused', searchPath: old })
		try {
			await migrate(outdated)
			const context = { production: true, prerendering: false, platform: 'node', root: app }
			const env = { ADMIN_USERNAME: account.username, ADMIN_PASSWORD_HASH: account.hash, DATABASE_URL: url, MEEKO_PUBLIC_ORIGIN: 'https://dashboard.example' }
			const ready = await runtime({ ...context, env: { ...env, DASHBOARD_DATABASE_SCHEMA: schema } } as never)
			await ready.close?.()
			await outdated.query('ALTER TABLE dashboard_sessions DROP COLUMN subject_id, DROP COLUMN user_agent')
			await assert.rejects(async () => runtime({ ...context, env: { ...env, DASHBOARD_DATABASE_SCHEMA: old } } as never), /columnas subject_id, user_agent.*007_dashboard_session_users/)
			await outdated.query('DROP TABLE dashboard_sessions')
			await assert.rejects(async () => runtime({ ...context, env: { ...env, DASHBOARD_DATABASE_SCHEMA: old } } as never), /Falta la tabla dashboard_sessions/)
		} finally {
			await outdated.end()
			await admin.query(`DROP SCHEMA IF EXISTS ${old} CASCADE`)
		}
	})

	test('login attempts are limited per user name and IP, for any name, and per IP', async () => {
		// This client already used its 8 attempts of the window in the tests above, logins included.
		const blocked = await login(account.username, account.password)
		assert.equal(blocked.status, 429)
		assert.equal(((await blocked.json()) as { code: string }).code, 'RATE_LIMITED')
		assert.equal(sessionCookie(blocked), undefined, 'not even with the right password')
		assert.ok(Number(blocked.headers.get('retry-after')) > 0, 'with the time to wait')
		// Another client still logs in: failures from one IP do not lock the administrator out.
		const elsewhere = await login(account.username, account.password, { 'x-forwarded-for': '198.51.100.7' })
		assert.equal(elsewhere.status, 200)
		assert.ok(sessionCookie(elsewhere))
		// Failures from many IPs (3 above, 6 here, with a limit of 8) make each refusal wait longer.
		let elapsed = 0
		for (let attempt = 1; attempt <= 6; attempt++) {
			const started = performance.now()
			const response = await login(account.username, 'not-the-password', { 'x-forwarded-for': `203.0.113.${attempt}` })
			elapsed = performance.now() - started
			assert.equal(response.status, 401)
		}
		assert.ok(elapsed >= 1950, `${elapsed} ms`)
		// And still the right password from a new IP logs in.
		assert.equal((await login(account.username, account.password, { 'x-forwarded-for': '198.51.100.8' })).status, 200)
		// A name that does not exist is limited the same way, so the limit does not reveal accounts.
		let last = 0
		for (let attempt = 1; attempt <= 9; attempt++) last = (await login('Nadie', 'x')).status
		assert.equal(last, 429)
		// Per IP, before reading the body: invalid bodies count too, until 429 with Retry-After.
		let response: Response | undefined
		for (let attempt = 0; attempt < 45; attempt++) {
			response = await fetch(`${origin}/api/auth/login`, { method: 'POST', headers: headers(), body: '{}' })
			if (response.status === 429) break
		}
		assert.equal(response?.status, 429)
		assert.ok(Number(response?.headers.get('retry-after')) > 0)
		const counters = await db.query<{ key: Buffer }>('SELECT key FROM dashboard_rate_limits')
		assert.ok(counters.rowCount! >= 3, 'the counters live in PostgreSQL')
	})
})
