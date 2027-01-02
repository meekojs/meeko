import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import test from 'node:test'
import WebSocket from 'ws'

import type { BunServerLike } from '../src/bun.ts'
import type { DurableObjectNamespaceLike } from '../src/cloudflare.ts'
import type { AppManifest, Schema, ServerApp, ServerAppOptions, ServerPlatform, ServerRuntime } from '../src/framework-server.ts'

import { createBunServer } from '../src/bun.ts'
import { createWorker, DurableObjectSocketPubSub } from '../src/cloudflare.ts'
import { serveDeno } from '../src/deno.ts'
import { createServerApp, defineApiRoute, defineRpc, defineServerMiddleware, defineSocketChannel, defineTask, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { serveNode } from '../src/node.ts'
import { runTask } from '../src/server/runtime/app.ts'
import { resetEnvWarnings, setSocketAddress, setWarningSink } from '../src/server/runtime/env.ts'

// One application served on several public origins, such as a subdomain per customer.

const list = 'https://ejemplo.app, https://*.ejemplo.app'
const shop = 'https://tienda.ejemplo.app'
const other = 'https://otra.ejemplo.app'

const anySchema: Schema<unknown> = { '~standard': { version: 1, validate: (value) => ({ value }) } }
const text: Schema<{ text: string }> = { '~standard': { version: 1, validate: (value) => ({ value: value as { text: string } }) } }

const manifest: AppManifest = {
	version: 1,
	routes: [],
	server: {
		api: [
			{ kind: 'api', file: '/where', pathname: '/api/where', method: 'GET', clientKey: 'where.get' },
			{ kind: 'api', file: '/login', pathname: '/api/auth/login', method: 'POST', clientKey: 'auth.login.post' },
			{ kind: 'api', file: '/form', pathname: '/api/form', method: 'POST', clientKey: 'form.post' },
		],
		rpc: [{ kind: 'rpc', file: '/rpc', pathname: '/_meeko/rpc/items/add', id: 'items.add' }],
		socket: [{ kind: 'socket', file: '/chat', name: 'chat', pathname: '/_meeko/socket/chat' }],
		tasks: [{ kind: 'task', file: '/task', name: 'report' }],
	} as AppManifest['server'],
	routeMiddleware: [],
	serverMiddleware: ['/middleware'],
	client: { entry: '/assets/entry.js', css: [], preload: [] },
}

interface Setup {
	readonly app: ServerApp
	/** What ran: middleware, handlers and the services of a task, with the URL each one saw. */
	readonly seen: string[]
	readonly errors: unknown[]
}

async function setup(env: Record<string, string> = {}, runtime: Partial<ServerRuntime> = {}, options: Partial<ServerAppOptions<Record<string, string>>> = {}): Promise<Setup> {
	const seen: string[] = []
	const errors: unknown[] = []
	const modules: Record<string, unknown> = {
		'/middleware': {
			default: defineServerMiddleware((request, next) => {
				seen.push(`middleware ${request.url}`)
				return next(request)
			}),
		},
		'/where': { default: defineApiRoute({ response: anySchema, handler: ({ context }) => ({ origin: new URL(context.request.url).origin }) }) },
		'/login': { default: defineApiRoute({ response: anySchema, handler: async ({ context }) => ({ csrf: (await context.session.create({ user: 'ada' })).csrfToken }) }) },
		'/form': { default: defineApiRoute({ form: true, status: 204, handler: () => {} }) },
		'/rpc': { default: defineRpc({ input: anySchema, output: anySchema, handler: ({ input }) => input }) },
		'/chat': { default: defineSocketChannel({ clientToServer: { message: text }, serverToClient: { message: text }, handlers: { message: ({ payload, emit }) => emit('message', payload) } }) },
		'/task': { default: defineTask({ every: '1h', run: () => {} }) },
	}
	const app = await createServerApp<Record<string, string>>({
		manifest,
		production: false,
		load: async (key) => modules[key],
		platform: platform(env),
		runtime: () => ({
			sessions: new SessionManager({ store: new MemorySessionStore(), production: false }),
			services: (request: Request) => {
				if (request.url.includes('/_meeko/tasks/')) seen.push(request.url)
				return {}
			},
			onError: (error) => {
				errors.push(error)
			},
			...runtime,
		}),
		...options,
	})
	return { app, seen, errors }
}

function platform(env: Record<string, string>): ServerPlatform<Record<string, string>> {
	return { name: 'node', env: { MEEKO_TASKS: '0', ...env }, waitUntil() {} }
}

async function codeOf(response: Response): Promise<string | undefined> {
	return ((await response.json()) as { code?: string }).code
}

/** A request on the wire, with the `Host` that the proxy passes on, which `fetch` does not let choose. */
async function send(port: number, path: string, headers: Record<string, string>, method = 'POST'): Promise<{ status: number; body: string }> {
	const outgoing = httpRequest({ host: '127.0.0.1', port, path, method, headers })
	outgoing.end()
	const [incoming] = (await once(outgoing, 'response')) as [AsyncIterable<Buffer> & { statusCode: number }]
	let body = ''
	for await (const chunk of incoming) body += chunk.toString()
	return { status: incoming.statusCode, body }
}

const upgrade = { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' }

/** Runs `check` against the real server of Node and, when Bun runs the tests, that of Bun. */
async function onEveryServer(env: Record<string, string>, check: (name: string, port: number) => Promise<void>): Promise<void> {
	const node = await setup(env)
	const nodeServer = await serveNode(node.app, { port: 0, platform: platform(env) })
	try {
		await check('node', Number(new URL(nodeServer.url).port))
	} finally {
		await nodeServer.close()
	}
	const runtime = (globalThis as { Bun?: { serve(options: object): { readonly port: number; stop(force: boolean): Promise<void> } } }).Bun
	if (!runtime) return
	const bun = await setup(env)
	const bunServer = runtime.serve({ hostname: '127.0.0.1', port: 0, ...createBunServer(bun.app, { platform: platform(env) }) })
	try {
		await check('bun', bunServer.port)
	} finally {
		await bunServer.stop(true)
		await bun.app.close()
	}
}

/** What `serveDeno` gives to `Deno.serve`, on a simulated `Deno` that the test removes at its end. */
async function denoHandlerOf(app: ServerApp, env: Record<string, string>): Promise<(request: Request) => Promise<Response>> {
	let served!: (request: Request) => Promise<Response>
	const fake = {
		env: { toObject: () => env },
		build: { os: 'linux' },
		upgradeWebSocket: () => ({ socket: {}, response: { status: 101 } }),
		serve(_options: unknown, handler: (request: Request) => Promise<Response>) {
			served = handler
			return { addr: { hostname: '127.0.0.1', port: 8000 }, finished: Promise.resolve(), shutdown: async () => {} }
		},
	}
	Object.assign(globalThis, { Deno: fake })
	await serveDeno(app)
	return served
}

test.beforeEach(() => {
	resetEnvWarnings()
	setWarningSink(() => {})
})
test.after(() => setWarningSink(undefined))

test('a malformed list of public origins stops startup and names the entry', async () => {
	const cases: readonly [value: string, entry: string][] = [
		['https://ejemplo.app, ejemplo.app', 'ejemplo.app'],
		['*', '*'],
		['https://*', 'https://*'],
		['https://*.app', 'https://*.app'],
		['https://*ejemplo.app', 'https://*ejemplo.app'],
		['https://*.*.ejemplo.app', 'https://*.*.ejemplo.app'],
		['https://a.*.ejemplo.app', 'https://a.*.ejemplo.app'],
		['https://*.10.0.0.1', 'https://*.10.0.0.1'],
		['https://*.[::1]', 'https://*.[::1]'],
		['https://ejemplo.app/tienda', 'https://ejemplo.app/tienda'],
		['https://ejemplo.app?x', 'https://ejemplo.app?x'],
		['https://ana@ejemplo.app', 'https://ana@ejemplo.app'],
		['https://ejemplo.app.', 'https://ejemplo.app.'],
		['https://ejemplo.app:99999', 'https://ejemplo.app:99999'],
		['ftp://ejemplo.app', 'ftp://ejemplo.app'],
	]
	for (const [value, entry] of cases) {
		await assert.rejects(setup({ MEEKO_PUBLIC_ORIGINS: value }), (error: Error) => error instanceof TypeError && error.message.startsWith('MEEKO_PUBLIC_ORIGINS must list origins') && error.message.endsWith(`not ${JSON.stringify(entry)}`), value)
	}
	await assert.rejects(setup({ MEEKO_PUBLIC_ORIGINS: ' , ' }), /MEEKO_PUBLIC_ORIGINS must list at least one origin/)
	await assert.rejects(setup({}, { publicOrigins: [] }), /server\/runtime\.ts: publicOrigins must list at least one origin/)
	await assert.rejects(setup({}, { publicOrigins: ['https://ejemplo.app', 7 as never] }), /server\/runtime\.ts: publicOrigins must list origins .* not 7/)
})

test('a list serves only its hosts: any other gets 421 before middleware, and each request keeps its origin', async () => {
	const { app, seen, errors } = await setup({ MEEKO_PUBLIC_ORIGINS: `${list}, https://panel.ejemplo.app:8443, http://localhost:3000, https://xn--pea-8ma.ejemplo.app` })
	const allowed: readonly [url: string, origin: string][] = [
		['https://ejemplo.app', 'https://ejemplo.app'],
		[shop, shop],
		// The proxy ended TLS: the list says that the public scheme is https.
		['http://tienda.ejemplo.app', shop],
		['http://tienda.ejemplo.app:443', shop],
		// A host name has no case: the application always sees it in lowercase.
		['https://TIENDA.Ejemplo.App', shop],
		['https://panel.ejemplo.app:8443', 'https://panel.ejemplo.app:8443'],
		['http://localhost:3000', 'http://localhost:3000'],
		['https://peña.ejemplo.app', 'https://xn--pea-8ma.ejemplo.app'],
	]
	const refused = [
		'https://evil.com',
		'https://evil-ejemplo.app',
		'https://ejemplo.app.evil.com',
		'https://tienda.ejemplo.app.evil.com',
		'https://a.b.ejemplo.app',
		'https://ejemplo.app.',
		'https://tienda.ejemplo.app.',
		'https://.ejemplo.app',
		'https://-tienda.ejemplo.app',
		'https://mi_tienda.ejemplo.app',
		'https://tienda.ejemplo.app:8443',
		'http://tienda.ejemplo.app:8080',
		'https://tienda.ejemplo.app:80',
		'https://localhost:3000',
		'http://127.0.0.1:3000',
		// Punycode under the wildcard, and a Cyrillic «а» in the domain.
		'https://xn--80ak6aa92e.ejemplo.app',
		'https://tienda.ejemplo.аpp',
	]
	try {
		for (const [url, origin] of allowed) {
			const response = await app.fetch(new Request(`${url}/api/where`))
			assert.equal(response.status, 200, url)
			assert.deepEqual(await response.json(), { origin }, url)
		}
		assert.equal(seen.length, allowed.length)
		for (const url of refused) {
			const response = await app.fetch(new Request(`${url}/api/where`))
			assert.equal(response.status, 421, url)
			assert.equal(await codeOf(response), 'UNKNOWN_HOST', url)
		}
		assert.equal(seen.length, allowed.length, 'a refused request reaches no middleware')
		assert.deepEqual(errors, [], 'any visitor can send another host: it is not an error of the application')
	} finally {
		await app.close()
	}
})

test('an unknown host never reaches the static files, and warns once with what to change', async () => {
	const warnings: string[] = []
	setWarningSink((_key, message) => warnings.push(message))
	const asked: string[] = []
	const { app } = await setup(
		{ MEEKO_PUBLIC_ORIGINS: list },
		{},
		{
			assets: {
				get: async (pathname) => {
					asked.push(pathname)
					return new Response('file')
				},
			},
		},
	)
	try {
		for (const host of ['uno.evil.com', 'dos.evil.com']) assert.equal((await app.fetch(new Request(`https://${host}/logo.svg`))).status, 421)
		assert.equal((await app.fetch(new Request(`${shop}/logo.svg`))).status, 200)
		assert.deepEqual(asked, ['/logo.svg'])
		assert.equal(warnings.length, 1)
		assert.match(warnings[0]!, /421 UNKNOWN_HOST.*"uno\.evil\.com".*https:\/\/\*\.ejemplo\.app.*MEEKO_PUBLIC_ORIGINS/)
	} finally {
		await app.close()
	}
})

test('a mutation accepts only the origin of its own host, never that of another allowed one', async () => {
	const { app } = await setup({ MEEKO_PUBLIC_ORIGINS: list })
	const cases: readonly [origin: string, headers: Record<string, string>, status: 200 | 403][] = [
		[shop, {}, 200],
		[shop, { 'sec-fetch-site': 'same-origin' }, 200],
		[other, {}, 403],
		[other, { 'sec-fetch-site': 'same-site' }, 403],
		['https://ejemplo.app', {}, 403],
		['https://*.ejemplo.app', {}, 403],
		['http://tienda.ejemplo.app', {}, 403],
		['https://tienda.ejemplo.app:8443', {}, 403],
		['https://TIENDA.ejemplo.app', {}, 403],
		['https://tienda.ejemplo.app.', {}, 403],
		['https://evil.com', {}, 403],
		['null', {}, 403],
	]
	try {
		for (const [origin, headers, status] of cases) {
			for (const path of ['/api/auth/login', '/_meeko/rpc/items/add', '/api/form', '/_meeko/session/logout']) {
				const type = path === '/api/form' || path.endsWith('logout') ? 'application/x-www-form-urlencoded' : 'application/json'
				const response = await app.fetch(new Request(`http://tienda.ejemplo.app${path}`, { method: 'POST', headers: { origin, 'content-type': type, accept: 'application/json', ...headers }, body: type.endsWith('json') ? '{}' : '' }))
				const label = `${path} ${origin} ${JSON.stringify(headers)}`
				if (status === 403) assert.equal(await codeOf(response), 'INVALID_ORIGIN', label)
				// A native form that was accepted answers with a redirect.
				else assert.ok(response.status < 400, `${label}: ${response.status}`)
			}
		}
	} finally {
		await app.close()
	}
})

test('X-Forwarded-Host and X-Forwarded-Proto count only from a trusted proxy', async () => {
	const internal = 'http://app:3000'
	const cases: readonly { readonly trust?: string; readonly url?: string; readonly address?: string; readonly host?: string; readonly proto?: string; readonly origin: string | undefined }[] = [
		// Nobody declared a proxy: a client wrote them.
		{ host: 'tienda.ejemplo.app', proto: 'https', origin: undefined },
		{ url: shop, host: 'otra.ejemplo.app', proto: 'http', origin: shop },
		{ trust: '1', host: 'tienda.ejemplo.app', proto: 'https', origin: shop },
		{ trust: '1', host: 'tienda.ejemplo.app', origin: shop },
		{ trust: '1', url: 'http://tienda.ejemplo.app', proto: 'https', origin: shop },
		{ trust: '1', url: 'http://tienda.ejemplo.app', proto: 'wss', origin: shop },
		{ trust: 'true', host: 'tienda.ejemplo.app, app:3000', proto: 'https, http', origin: shop },
		{ trust: '2', host: 'evil.com, tienda.ejemplo.app, app:3000', proto: 'https, http', origin: shop },
		// What the client wrote stays on the left of what its proxy added.
		{ trust: '1', host: 'otra.ejemplo.app, tienda.ejemplo.app', proto: 'https', origin: shop },
		// The visitor opened http://, which the list does not declare.
		{ trust: '1', host: 'tienda.ejemplo.app', proto: 'http', origin: undefined },
		{ trust: '1', host: 'tienda.ejemplo.app', proto: 'javascript', origin: undefined },
		// A declared Host wins: a proxy that keeps it may let the visitor's X-Forwarded-Host through, and a
		// shared cache would store the page of one subdomain under the address of another.
		...['1', '2', 'true', 'cloudflare'].flatMap((trust) => [
			{ trust, address: '10.0.0.2', url: 'http://tienda.ejemplo.app', host: 'otra.ejemplo.app', proto: 'https', origin: shop },
			{ trust, address: '10.0.0.2', url: 'http://tienda.ejemplo.app', host: 'evil.com', proto: 'https', origin: shop },
			{ trust, address: '10.0.0.2', url: 'http://tienda.ejemplo.app', host: 'otra.ejemplo.app', proto: 'http', origin: undefined },
		]),
		{ trust: '1', host: 'evil.com', proto: 'https', origin: undefined },
		{ trust: '1', host: 'tienda.ejemplo.app:8443', proto: 'https', origin: undefined },
		{ trust: '1', host: 'tienda.ejemplo.app/../evil', proto: 'https', origin: undefined },
		{ trust: '1', host: 'evil.com@tienda.ejemplo.app', proto: 'https', origin: undefined },
		{ trust: '1', host: 'evil.com#.ejemplo.app', proto: 'https', origin: undefined },
		// Cloudflare Tunnel keeps Host and passes on the X-Forwarded-Host of the visitor: it never counts.
		{ trust: 'cloudflare', address: '10.0.0.2', host: 'tienda.ejemplo.app', proto: 'https', origin: undefined },
		{ trust: 'cloudflare', address: '10.0.0.2', url: 'http://evil.com', host: 'tienda.ejemplo.app', proto: 'https', origin: undefined },
		// Its X-Forwarded-Proto does, from a private network, as the client's address.
		{ trust: 'cloudflare', address: '10.0.0.2', url: 'http://tienda.ejemplo.app', proto: 'http', origin: undefined },
		{ trust: 'cloudflare', address: '203.0.113.9', url: 'http://tienda.ejemplo.app', proto: 'http', origin: shop },
	]
	for (const { trust, url = internal, address, host, proto, origin } of cases) {
		const { app } = await setup({ MEEKO_PUBLIC_ORIGINS: list, ...(trust ? { MEEKO_TRUST_PROXY: trust } : {}) })
		const request = new Request(`${url}/api/where`, { headers: { ...(host ? { 'x-forwarded-host': host } : {}), ...(proto ? { 'x-forwarded-proto': proto } : {}) } })
		const response = await app.fetch(setSocketAddress(request, address))
		const label = JSON.stringify({ trust, url, address, host, proto })
		assert.equal(response.status, origin ? 200 : 421, label)
		if (origin) assert.deepEqual(await response.json(), { origin }, label)
		await app.close()
	}
})

test('a Host whose name is declared decides alone, whatever its port or final dot, in HTTP and in the Socket handshake', async () => {
	// A proxy that keeps Host may send the page to a cache that ignores the port and the final dot.
	const cases: readonly [host: string, origin: string | undefined][] = [
		['tienda.ejemplo.app', shop],
		['TIENDA.Ejemplo.App', shop],
		['tienda.ejemplo.app:443', shop],
		['tienda.ejemplo.app:8443', undefined],
		['tienda.ejemplo.app.', undefined],
		['tienda.ejemplo.app..', undefined],
		['tienda.ejemplo.app.:8443', undefined],
		['TIENDA.Ejemplo.App.:8443', undefined],
		['.tienda.ejemplo.app', undefined],
		['ejemplo.app:8443', undefined],
		['panel.otro.app', undefined],
		['[2001:db8::1]:8443', undefined],
		['[2001:DB8:0::1]:8443', undefined],
		// Short forms of 127.0.0.1, which only the URL parser knows.
		['127.0.0.1..', undefined],
		['127.1', undefined],
		['127.1..', undefined],
		['0x7f.1..:3000', undefined],
	]
	for (const trust of ['1', 'true']) {
		await onEveryServer({ MEEKO_PUBLIC_ORIGINS: `${list}, https://panel.otro.app:8443, https://[2001:db8::1], http://127.0.0.1:3000`, MEEKO_TRUST_PROXY: trust }, async (name, port) => {
			for (const [host, origin] of cases) {
				const label = `${name} ${trust} ${host}`
				const headers = { host, 'x-forwarded-host': 'otra.ejemplo.app', 'x-forwarded-proto': 'https' }
				const reply = await send(port, '/api/where', headers, 'GET')
				assert.equal(reply.status, origin ? 200 : 421, `${label}: ${reply.body}`)
				if (origin) assert.deepEqual(JSON.parse(reply.body), { origin }, label)
				assert.equal((await send(port, '/_meeko/socket/chat', { ...headers, ...upgrade, origin: other }, 'GET')).status, origin ? 403 : 421, `socket ${label}`)
			}
		})
	}
})

test('no variant of the Host of a subdomain is ever served as another one', async () => {
	// A fixed seed: the same variants in every run.
	let state = 1328
	const pick = <T>(values: readonly T[]): T => {
		state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0
		return values[(state >>> 16) % values.length]!
	}
	for (const trust of ['1', '2', 'true', 'cloudflare']) {
		await onEveryServer({ MEEKO_PUBLIC_ORIGINS: `${list}, http://*.ejemplo.app:8080`, MEEKO_TRUST_PROXY: trust }, async (name, port) => {
			for (let round = 0; round < 150; round++) {
				const letters = [...'tienda.ejemplo.app'].map((letter) => pick([letter, letter.toUpperCase()])).join('')
				const host = `${pick(['', '', '', 'evil.com@', '.'])}${letters}${pick(['', '', '.', '..'])}${pick(['', '', ':', ':80', ':443', ':0443', ':8080', ':8443', ':99999'])}${pick(['', '', '', '/x', '?x', '#x', '\\x'])}`
				const proto = pick([undefined, 'http', 'https', 'wss', 'https, http'])
				const headers = { host, 'x-forwarded-host': pick(['otra.ejemplo.app', 'OTRA.ejemplo.app:443', 'otra.ejemplo.app:8080', 'otra.ejemplo.app, otra.ejemplo.app']), ...(proto ? { 'x-forwarded-proto': proto } : {}) }
				const reply = await send(port, '/api/where', headers, 'GET')
				const label = `${name} ${trust} ${JSON.stringify(headers)}: ${reply.status} ${reply.body}`
				if (reply.status === 200) assert.equal(new URL((JSON.parse(reply.body) as { origin: string }).origin).hostname, 'tienda.ejemplo.app', label)
				else assert.ok(reply.status === 421 || reply.status === 400, label)
			}
		})
	}
})

test('behind a proxy that ends TLS, signing in on a subdomain goes from 403 to accepted with the list (#1328)', async () => {
	const proxied = { host: 'tienda.localhost', origin: 'https://tienda.localhost', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'tienda.localhost', 'content-length': '0' }
	for (const [origins, status, code] of [
		[undefined, 403, 'INVALID_ORIGIN'],
		['https://*.localhost', 200, undefined],
	] as const) {
		const env = { MEEKO_TRUST_PROXY: '1', ...(origins ? { MEEKO_PUBLIC_ORIGINS: origins } : {}) }
		const node = await setup(env)
		const nodeServer = await serveNode(node.app, { port: 0, platform: platform(env) })
		try {
			const reply = await send(Number(new URL(nodeServer.url).port), '/api/auth/login', proxied)
			assert.equal(reply.status, status, `node: ${reply.body}`)
			assert.equal((JSON.parse(reply.body) as { code?: string }).code, code)
		} finally {
			await nodeServer.close()
		}
		// The real Bun.serve, when Bun runs the tests.
		const runtime = (globalThis as { Bun?: { serve(options: object): { readonly port: number; stop(force: boolean): Promise<void> } } }).Bun
		if (!runtime) continue
		const bun = await setup(env)
		const bunServer = runtime.serve({ hostname: '127.0.0.1', port: 0, ...createBunServer(bun.app, { platform: platform(env) }) })
		try {
			const reply = await send(bunServer.port, '/api/auth/login', proxied)
			assert.equal(reply.status, status, `bun: ${reply.body}`)
			assert.equal((JSON.parse(reply.body) as { code?: string }).code, code)
			// Without a Host, or with one that is not a name, Bun gives no absolute URL.
			if (origins) assert.equal((await send(bunServer.port, '/api/where', { host: 'tienda.localhost/x' }, 'GET')).status, 421)
		} finally {
			await bunServer.stop(true)
			await bun.app.close()
		}
	}
})

test('Node refuses a Host that is not a plain name and port, in HTTP and in the Socket handshake', async () => {
	const env = { MEEKO_PUBLIC_ORIGINS: list, MEEKO_TRUST_PROXY: '1' }
	const { app, errors } = await setup(env)
	const server = await serveNode(app, { port: 0, platform: platform(env) })
	const port = Number(new URL(server.url).port)
	// The URL parser reads all of these as tienda.ejemplo.app.
	const cases: readonly [host: string, target?: string][] = [
		['evil.com@tienda.ejemplo.app'],
		['ana:clave@tienda.ejemplo.app'],
		['tienda.ejemplo.app/x'],
		['tienda.ejemplo.app?x'],
		['tienda.ejemplo.app#x'],
		['tienda.ejem\tplo.app'],
		['tienda.ejemplo.app\\x'],
		['tienda%2Eejemplo.app'],
		['tienda.ejemplo.app', 'http://evil.com@tienda.ejemplo.app'],
	]
	try {
		for (const [host, target = ''] of cases) {
			const label = JSON.stringify([host, target])
			const forwarded = { host, 'x-forwarded-host': 'tienda.ejemplo.app' }
			for (const headers of [{ host }, forwarded]) {
				const reply = await send(port, `${target}/api/where`, headers, 'GET')
				assert.equal(reply.status, 421, `http ${label}: ${reply.body}`)
				assert.equal((JSON.parse(reply.body) as { code?: string }).code, 'UNKNOWN_HOST', label)
				assert.equal((await send(port, `${target}/_meeko/socket/chat`, { ...headers, ...upgrade, origin: shop }, 'GET')).status, 421, `socket ${label}`)
			}
		}
		assert.deepEqual(errors, [], 'any visitor can send them: they are not errors of the application')
		assert.equal((await send(port, `${shop}/api/where`, { host: 'tienda.ejemplo.app' }, 'GET')).status, 200)
		// The name of a container, which a proxy that replaces Host puts there.
		assert.equal((await send(port, '/api/where', { host: 'mi_app:3000', 'x-forwarded-host': 'tienda.ejemplo.app' }, 'GET')).status, 200)
	} finally {
		await server.close()
	}
})

test('Node refuses an absolute request target that names another host than Host', async () => {
	const env = { MEEKO_PUBLIC_ORIGINS: `${list}, http://local.ejemplo.app:8080` }
	const { app } = await setup(env)
	const server = await serveNode(app, { port: 0, platform: platform(env) })
	const port = Number(new URL(server.url).port)
	const cases: readonly [target: string, host: string, origin: string | undefined][] = [
		[shop, 'tienda.ejemplo.app', shop],
		['http://tienda.ejemplo.app', 'TIENDA.ejemplo.app', shop],
		['http://tienda.ejemplo.app:80', 'tienda.ejemplo.app', shop],
		['http://local.ejemplo.app:8080', 'local.ejemplo.app:8080', 'http://local.ejemplo.app:8080'],
		['http://otra.ejemplo.app', 'tienda.ejemplo.app', undefined],
		[other, 'tienda.ejemplo.app', undefined],
		[shop, 'evil.com', undefined],
		['http://local.ejemplo.app:8080', 'local.ejemplo.app', undefined],
	]
	try {
		for (const [target, host, origin] of cases) {
			const label = `${target} ${host}`
			const reply = await send(port, `${target}/api/where`, { host }, 'GET')
			assert.equal(reply.status, origin ? 200 : 421, `${label}: ${reply.body}`)
			if (origin) assert.deepEqual(JSON.parse(reply.body), { origin }, label)
			else assert.equal((await send(port, `${target}/_meeko/socket/chat`, { host, ...upgrade, origin: target }, 'GET')).status, 421, `socket ${label}`)
		}
	} finally {
		await server.close()
	}
})

test('a repeated Host gets 400 with a list, in HTTP and in the Socket handshake', async () => {
	/** The status of a request written by hand, because `node:http` sends only one Host. */
	const statusOf = async (port: number, path: string, headers: readonly string[]): Promise<number> => {
		const socket = connect(port, '127.0.0.1')
		socket.end([`GET ${path} HTTP/1.1`, ...headers, '', ''].join('\r\n'))
		let reply = ''
		for await (const chunk of socket) reply += String(chunk)
		return Number(/^HTTP\/1\.1 (\d{3})/.exec(reply)?.[1])
	}
	const handshake = Object.entries({ ...upgrade, origin: shop }).map(([name, value]) => `${name}: ${value}`)
	const hosts: readonly (readonly string[])[] = [
		['Host: tienda.ejemplo.app', 'Host: otra.ejemplo.app'],
		['Host: tienda.ejemplo.app', 'host: tienda.ejemplo.app'],
		['Host: evil.com', 'Host: tienda.ejemplo.app'],
	]
	await onEveryServer({ MEEKO_PUBLIC_ORIGINS: list }, async (name, port) => {
		for (const repeated of hosts) {
			const label = `${name} ${repeated.join(', ')}`
			assert.equal(await statusOf(port, '/api/where', [...repeated, 'Connection: close']), 400, label)
			assert.equal(await statusOf(port, '/_meeko/socket/chat', [...repeated, ...handshake]), 400, `socket ${label}`)
		}
	})
	await onEveryServer({}, async (name, port) => {
		if (name === 'node') assert.equal(await statusOf(port, '/api/where', [...hosts[0]!, 'Connection: close']), 200, 'without a list, Node keeps the first one')
	})
})

test('Deno, which builds the URL on an absolute target, refuses one that names another host than Host', async () => {
	// Deno gives `request.url` with the host of the target and leaves the Host header as it came.
	const cases: readonly [env: Record<string, string>, url: string, host: string, status: number, socket: number][] = [
		[{ MEEKO_PUBLIC_ORIGINS: list }, 'http://tienda.ejemplo.app', 'TIENDA.ejemplo.app', 200, 101],
		[{ MEEKO_PUBLIC_ORIGINS: list }, 'http://otra.ejemplo.app', 'tienda.ejemplo.app', 421, 421],
		[{ MEEKO_PUBLIC_ORIGINS: list }, 'http://tienda.ejemplo.app', 'evil.com', 421, 421],
		[{ MEEKO_PUBLIC_ORIGINS: list }, 'http://tienda.ejemplo.app', 'tienda.ejemplo.app:8443', 421, 421],
		[{ MEEKO_PUBLIC_ORIGIN: shop }, 'http://otra.ejemplo.app', 'tienda.ejemplo.app', 200, 101],
	]
	for (const [env, url, host, status, socket] of cases) {
		const { app } = await setup(env, env.MEEKO_PUBLIC_ORIGIN ? { publicOrigin: env.MEEKO_PUBLIC_ORIGIN } : {})
		try {
			const handler = await denoHandlerOf(app, env)
			const label = `${url} ${host} ${JSON.stringify(env)}`
			const response = await handler(new Request(`${url}/api/where`, { headers: { host } }))
			assert.equal(response.status, status, label)
			if (status === 421) assert.equal(await codeOf(response), 'UNKNOWN_HOST', label)
			const origin = env.MEEKO_PUBLIC_ORIGIN ?? url.replace('http:', 'https:')
			assert.equal((await handler(new Request(`${url}/_meeko/socket/chat`, { headers: { host, origin, upgrade: 'websocket' } }))).status, socket, `socket ${label}`)
		} finally {
			delete (globalThis as { Deno?: unknown }).Deno
			await app.close()
		}
	}
})

test('the Socket handshake of every adapter accepts the origin of its own host and no other', async () => {
	const cases: readonly [host: string, origin: string, status: number][] = [
		['tienda.ejemplo.app', shop, 101],
		['tienda.ejemplo.app', other, 403],
		['tienda.ejemplo.app', 'http://tienda.ejemplo.app', 403],
		['otra.ejemplo.app', shop, 403],
		['evil.com', 'https://evil.com', 421],
		['evil.com', shop, 421],
	]
	const env = { MEEKO_PUBLIC_ORIGINS: list }
	const handshake = (host: string, origin: string, scheme = 'http'): Request => new Request(`${scheme}://${host}/_meeko/socket/chat`, { headers: { upgrade: 'websocket', origin } })

	const node = await setup(env)
	const nodeServer = await serveNode(node.app, { port: 0, platform: platform(env) })
	try {
		for (const [host, origin, status] of cases) {
			const peer = new WebSocket(`${nodeServer.url.replace('http:', 'ws:')}/_meeko/socket/chat`, { headers: { host, origin } })
			const opened = await Promise.race([once(peer, 'open').then(() => 101), once(peer, 'unexpected-response').then(([, response]) => (response as { statusCode: number }).statusCode)])
			assert.equal(opened, status, `node ${host} ${origin}`)
			peer.on('error', () => {})
			peer.terminate()
		}
	} finally {
		await nodeServer.close()
	}

	const { app } = await setup(env)
	const bun = createBunServer(app, { platform: platform(env) })
	const rooms = { idFromName: (name: string) => name, get: () => ({ fetch: async (request: Request) => ({ status: 101, url: request.url }) }) } as unknown as DurableObjectNamespaceLike
	const edge = await setup(env, {}, { defaultSocketPubSub: new DurableObjectSocketPubSub(rooms) })
	const worker = createWorker(edge.app)
	try {
		const denoHandler = await denoHandlerOf(app, env)
		for (const [host, origin, status] of cases) {
			let upgraded = false
			const server: BunServerLike = {
				upgrade: () => {
					upgraded = true
					return true
				},
			}
			const response = await bun.fetch(handshake(host, origin), server)
			assert.equal(upgraded ? 101 : response?.status, status, `bun ${host} ${origin}`)
			assert.equal((await denoHandler(handshake(host, origin))).status, status, `deno ${host} ${origin}`)
			const routed = await worker.fetch(handshake(host, origin, 'https'), { ...env, MEEKO_SOCKET: rooms }, { waitUntil() {} })
			assert.equal(routed.status, status, `cloudflare ${host} ${origin}`)
			if (status === 101) assert.ok(routed.url.startsWith(`${shop}/`), 'the room receives the validated origin')
		}
	} finally {
		delete (globalThis as { Deno?: unknown }).Deno
		await app.close()
		await edge.app.close()
	}
})

test('a Worker receives the public URL: a plain http request is not served as the https origin', async () => {
	const env = { MEEKO_PUBLIC_ORIGINS: `${list}, http://local.ejemplo.app` }
	const rooms = { idFromName: (name: string) => name, get: () => ({ fetch: async () => ({ status: 101 }) }) } as unknown as DurableObjectNamespaceLike
	const { app } = await setup(env, {}, { defaultSocketPubSub: new DurableObjectSocketPubSub(rooms), platform: { ...platform(env), name: 'cloudflare' } })
	const worker = createWorker(app)
	const cases: readonly [origin: string, declared: boolean][] = [
		[shop, true],
		['http://tienda.ejemplo.app', false],
		['http://local.ejemplo.app', true],
	]
	try {
		for (const [origin, declared] of cases) {
			const ask = (path: string, headers: Record<string, string> = {}) => worker.fetch(new Request(`${origin}${path}`, { headers }), { ...env, MEEKO_SOCKET: rooms }, { waitUntil() {} })
			const page = await ask('/api/where')
			assert.equal(page.status, declared ? 200 : 421, origin)
			if (declared) assert.deepEqual(await page.json(), { origin })
			assert.equal((await ask('/_meeko/socket/chat', { upgrade: 'websocket', origin })).status, declared ? 101 : 421, `socket ${origin}`)
		}
	} finally {
		await app.close()
	}
})

test('with a list, publicOrigin is the main origin: it must be declared, and only what no request names uses it', async () => {
	const main = 'https://ejemplo.app'
	const env = { MEEKO_PUBLIC_ORIGINS: list }
	const { app, seen } = await setup(env, {}, { publicOrigin: `${main}/` })
	try {
		assert.equal(app.publicOrigin, main)
		assert.deepEqual(app.publicOrigins, ['https://ejemplo.app', 'https://*.ejemplo.app'])
		assert.deepEqual(await (await app.fetch(new Request(`${shop}/api/where`))).json(), { origin: shop })
		seen.length = 0
		await (app as ServerApp & { [runTask](name: string): Promise<void> })[runTask]('report')
		assert.deepEqual(seen, [`${main}/_meeko/tasks/report`])
		// The same rule for the option of an adapter, which cannot bring every host to one origin.
		const bun = createBunServer(app, { publicOrigin: main, platform: platform(env) })
		assert.deepEqual(await (await bun.fetch(new Request(`${shop}/api/where`), {} as BunServerLike))!.json(), { origin: shop })
		assert.throws(() => createBunServer(app, { publicOrigin: 'https://www.otro.app', platform: platform(env) }), /https:\/\/www\.otro\.app is not in the list of public origins/)
	} finally {
		await app.close()
	}
	await assert.rejects(setup(env, { publicOrigin: 'https://www.otro.app' }), /publicOrigin \(MEEKO_PUBLIC_ORIGIN\) https:\/\/www\.otro\.app is not in the list of public origins/)
})

test('MEEKO_PUBLIC_ORIGINS replaces publicOrigins of server/runtime.ts, and prerendering ignores both', async () => {
	const { app } = await setup({}, { publicOrigins: ['https://*.runtime.app'] })
	const replaced = await setup({ MEEKO_PUBLIC_ORIGINS: list }, { publicOrigins: ['https://*.runtime.app'] })
	const build = await setup({ MEEKO_PUBLIC_ORIGINS: list }, {}, { prerendering: true })
	try {
		const status = async (target: ServerApp, url: string) => (await target.fetch(new Request(`${url}/api/where`))).status
		assert.equal(await status(app, 'https://tienda.runtime.app'), 200)
		assert.equal(await status(app, shop), 421)
		assert.equal(await status(replaced.app, 'https://tienda.runtime.app'), 421)
		assert.equal(await status(replaced.app, shop), 200)
		assert.equal(await status(build.app, 'http://meeko.local'), 200)
	} finally {
		for (const { app: target } of [{ app }, replaced, build]) await target.close()
	}
})
