import { Window } from 'happy-dom'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'

import type { RequestContext, Schema, ServerManifest } from '../src/framework-server.ts'
import type { ApiOperation, ClientError, ClientOptions, PublicApiEndpoint } from '../src/shared/clients.ts'

import { definePlugin, runPlugins } from '../src/app/definitions/define-plugin.ts'
import { createBrowserClientOptions } from '../src/app/runtime/browser-clients.ts'
import { discoverAutoImports, discoverAutoImportsSync } from '../src/autoimports/registry.ts'
import { applyAutoImports } from '../src/autoimports/transform.ts'
import { generateAutoImportTypes } from '../src/autoimports/typescript.ts'
import { createRoot, effect, signal } from '../src/core/reactivity.ts'
import { generateServerContracts } from '../src/framework/contracts-generate.ts'
import { defineApiRoute } from '../src/server/api/define-api-route.ts'
import { dispatchApiRoute } from '../src/server/api/runtime.ts'
import { ApiError } from '../src/server/errors.ts'
import { defineRpc } from '../src/server/rpc/define-rpc.ts'
import { createServerClientOptions } from '../src/server/runtime/auto-clients.ts'
import { createLocalServerFetch, createServerDispatcher } from '../src/server/runtime/discovery.ts'
import { applyResponseState, createRequestContext, getRequestContext, withRequestContext } from '../src/server/runtime/request-context.ts'
import { MemorySessionStore, SessionManager } from '../src/server/runtime/sessions.ts'
import { createApiClient, createRpcClient, isClientError } from '../src/shared/clients.ts'
import { removeDirectory } from './helpers/remove-directory.ts'

const execFileAsync = promisify(execFile)

test('generated API/RPC autoimports use public descriptors and separate client/server ESM files', async () => {
	await mkdir(resolve('.meeko'), { recursive: true })
	const root = await mkdtemp(resolve('.meeko/automatic-clients-'))
	try {
		const files = {
			'shared/schemas/user.ts': `const schema = <T>() => ({ "~standard": { version: 1 as const, types: undefined as unknown as { input: T; output: T }, validate: (value: unknown) => ({ value: value as T }) } });
export const user = schema<{ id: string }>();`,
			'server/api/users/index.get.ts': `import { user } from "../../../shared/schemas/user.js";
export default defineApiRoute({ response: user, handler: async () => ({ id: "1" }) });`,
			'server/rpc/users/get.ts': `import { user } from "../../../shared/schemas/user.js";
export default defineRpc({ input: user, output: user, handler: async ({ input }) => input });`,
			'server/socket/chat.ts': `import { user } from "../../shared/schemas/user.js";
export default defineSocketChannel({ clientToServer: { message: user }, serverToClient: { message: user } });`,
			'server/services/private.ts': `export const privateService = () => "private";`,
			'layers/base/app/pages/layer-demo.meeko': `<script lang="ts">const label = layerGreeting();</script><template><p>{label}</p></template>`,
			'layers/base/app/utils/greeting.ts': `export const layerGreeting = () => "from layer";`,
			'app/pages/index.meeko': `<script lang="ts">const data = api.users.get();</script><template><p>ok</p></template>`,
			'meeko.config.ts': `export default { extends: ["./layers/base"], imports: { serverDirs: ["server/services"] } };`,
		}
		for (const [name, source] of Object.entries(files)) {
			const file = join(root, name)
			await mkdir(dirname(file), { recursive: true })
			await writeFile(file, source)
		}
		await generateServerContracts(root)
		const registry = await discoverAutoImports(root)
		assert.equal(registry.filter((entry) => entry.name === 'api').length, 2)
		assert.equal(registry.filter((entry) => entry.name === 'socket').length, 2)
		assert.equal(registry.find((entry) => entry.name === 'privateService')?.scope, 'server')
		assert.equal(registry.find((entry) => entry.name === 'layerGreeting')?.scope, 'app')
		assert.equal(discoverAutoImportsSync(root).find((entry) => entry.name === 'layerGreeting')?.scope, 'app')
		const clientImport = applyAutoImports("const users = api.users.get(); const result = rpc.users.get({ id: '1' });", join(root, 'app', 'pages', 'index.meeko'), registry, 'client')
		assert.match(clientImport, /clients\.client\.js/)
		assert.doesNotMatch(clientImport, /clients\.server\.js|server\/services/)
		const serverImport = applyAutoImports('const users = api.users.get(); const service = privateService();', join(root, 'server', 'entry.ts'), registry, 'server')
		assert.match(serverImport, /clients\.server\.js/)
		assert.match(serverImport, /privateService/)
		assert.match(applyAutoImports('layerGreeting();', join(root, 'server', 'entry.ts'), registry, 'server'), /layerGreeting/)
		assert.throws(() => applyAutoImports('layerGreeting();', join(root, 'shared', 'utils', 'source.ts'), registry, 'shared'), /no está disponible en el ámbito shared/)
		assert.throws(() => applyAutoImports('privateService()', join(root, 'app', 'entry-client.ts'), registry, 'client'), /no está disponible en el ámbito client/)
		const clientFile = await readFile(join(root, '.meeko/generated/clients.client.ts'), 'utf8')
		assert.doesNotMatch(clientFile, /@meekojs\/meeko\/server|server\/api|server\/rpc|server\/services/)
		assert.match(await readFile(join(root, '.meeko/generated/clients.server.ts'), 'utf8'), /createServerClientOptions/)
		assert.match(clientFile, /socketContracts|createSocketRegistry|useSocketChannel/)
		const types = await generateAutoImportTypes(root)
		assert.match(await readFile(types.client, 'utf8'), /const api:/)
		assert.match(await readFile(types.server, 'utf8'), /const rpc:/)
		const clientsFile = join(root, '.meeko/generated/clients.client.ts')
		const before = [(await stat(clientsFile)).mtimeMs, (await stat(types.client)).mtimeMs]
		await generateServerContracts(root)
		await generateAutoImportTypes(root)
		assert.deepEqual([(await stat(clientsFile)).mtimeMs, (await stat(types.client)).mtimeMs], before)
		await writeFile(
			join(root, 'app', 'feature.ts'),
			`
const users: Promise<{ id: string }> = api.users.get();
const user: Promise<{ id: string }> = rpc.users.get({ id: "1" });
const chat = useSocket("chat");
chat.on("message", (message) => { const id: string = message.id; void id; });
void chat.emit("message", { id: "1" });
void socket.chat.emit("message", { id: "2" });
void users; void user;
// @ts-expect-error RPC input is inferred from shared schema
rpc.users.get({ id: 1 });
// @ts-expect-error Socket input is inferred from shared schema
socket.chat.emit("message", { id: 1 });
// @ts-expect-error server-only symbol is unavailable to app code
privateService();
`,
		)
		await writeFile(
			join(root, 'tsconfig.app.json'),
			JSON.stringify({
				compilerOptions: {
					target: 'ES2022',
					module: 'NodeNext',
					moduleResolution: 'NodeNext',
					strict: true,
					noEmit: true,
					skipLibCheck: true,
				},
				include: ['app/feature.ts', '.meeko/types/autoimports/client.d.ts'],
			}),
		)
		await execFileAsync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '-p', join(root, 'tsconfig.app.json')])
		const duplicate = join(root, 'app', 'utils', 'duplicate.ts')
		await mkdir(dirname(duplicate), { recursive: true })
		await writeFile(duplicate, `export const layerGreeting = () => "collision";`)
		await assert.rejects(generateAutoImportTypes(root), /Autoimport ambiguo layerGreeting/)
	} finally {
		await removeDirectory(root)
	}
})

test('automatic SSR clients bind headers and local dispatch independently for concurrent requests', async () => {
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const manifest = {
		api: [{ clientKey: 'users', pathname: '/api/users', method: 'GET' as const }],
		rpc: [{ id: 'users.get', pathname: '/_meeko/rpc/users/get' }],
	}
	const options = createServerClientOptions()
	const api = createApiClient<{ users: { get: { params: undefined; query: undefined; body: undefined; output: { cookie: string } } } }>(manifest, options)
	const rpc = createRpcClient<{ 'users.get': { input: { id: string }; output: { cookie: string } } }>(manifest, options)
	const seen: Array<{ cookie: string | null; requestId: string; pathname: string; origin: string | null }> = []
	const run = async (user: string) => {
		const request = new Request(`https://meeko.test/dashboard?user=${user}`, {
			headers: {
				cookie: `meeko.sid=${user}`,
				authorization: `Bearer ${user}`,
				origin: 'https://meeko.test',
				'x-meeko-csrf': user,
			},
		})
		const session = await sessions.load(request)
		const context = createRequestContext(request, { user }, session)
		return withRequestContext(
			context,
			async (incoming, active) => {
				await new Promise((resolve) => setTimeout(resolve, user === 'alice' ? 8 : 1))
				seen.push({ cookie: incoming.headers.get('cookie'), requestId: active.requestId, pathname: new URL(incoming.url).pathname, origin: incoming.headers.get('origin') })
				return Response.json({ cookie: incoming.headers.get('cookie') })
			},
			async () => {
				const users = await api.users.get()
				const result = await rpc.users.get({ id: user })
				return { users, result, requestId: context.requestId }
			},
		)
	}
	const [alice, bob] = await Promise.all([run('alice'), run('bob')])
	assert.deepEqual(alice.users, { cookie: 'meeko.sid=alice' })
	assert.deepEqual(alice.result, { cookie: 'meeko.sid=alice' })
	assert.deepEqual(bob.users, { cookie: 'meeko.sid=bob' })
	assert.deepEqual(bob.result, { cookie: 'meeko.sid=bob' })
	assert.notEqual(alice.requestId, bob.requestId)
	assert.equal(seen.length, 4)
	assert.ok(seen.every((entry) => entry.origin === 'https://meeko.test'))
	assert.deepEqual(new Set(seen.map((entry) => entry.pathname)), new Set(['/api/users', '/_meeko/rpc/users/get']))
	await assert.rejects(api.users.get(), /active Meeko request context/)
})

test('browser automatic clients use the current CSRF meta token for authenticated mutations', async () => {
	const previous = globalThis.document
	const previousFetch = globalThis.fetch
	const window = new Window({ url: 'https://meeko.test/' })
	globalThis.document = window.document as unknown as Document
	try {
		window.document.head.innerHTML = '<meta name="meeko-csrf-token" content="first">'
		const tokens: Array<string | null> = []
		globalThis.fetch = async (_input, init) => {
			tokens.push(new Headers(init?.headers).get('x-meeko-csrf'))
			return Response.json('pong', { headers: { 'x-meeko-csrf-token': tokens.length === 1 ? 'second' : '' } })
		}
		const rpc = createRpcClient<{ ping: { input: string; output: string } }>({ rpc: [{ id: 'ping', pathname: '/_meeko/rpc/ping' }] }, createBrowserClientOptions())
		assert.equal(await rpc.ping('first'), 'pong')
		assert.equal(window.document.querySelector('meta[name="meeko-csrf-token"]')?.getAttribute('content'), 'second')
		assert.equal(await rpc.ping('second'), 'pong')
		assert.equal(window.document.querySelector('meta[name="meeko-csrf-token"]'), null)
		assert.equal(await rpc.ping('after logout'), 'pong')
		assert.deepEqual(tokens, ['first', 'second', null])
	} finally {
		globalThis.document = previous
		globalThis.fetch = previousFetch
		await window.happyDOM.close()
	}
})

/** Runs `inTab` as the code of a page of `https://meeko.test/` whose plugins ran, with the requests its clients send. */
async function withPluginHeaders(side: 'client' | 'server', provider: () => HeadersInit, inTab: (sent: Array<Record<string, string>>) => Promise<void>): Promise<void> {
	const previousDocument = globalThis.document
	const previousFetch = globalThis.fetch
	const browser = new Window({ url: 'https://meeko.test/app/' })
	globalThis.document = browser.document as unknown as Document
	const sent: Array<Record<string, string>> = []
	globalThis.fetch = async (_input, init) => {
		sent.push(Object.fromEntries(new Headers(init?.headers)))
		return Response.json('ok')
	}
	try {
		const route = {} as Parameters<typeof runPlugins>[1]['route']
		await runPlugins([{ plugin: definePlugin((app) => app.requestHeaders(provider)) }], { side, route })
		await inTab(sent)
	} finally {
		// The next application of the tab starts without the headers of this one.
		await runPlugins([], { side: 'client', route: {} as Parameters<typeof runPlugins>[1]['route'] })
		globalThis.document = previousDocument
		globalThis.fetch = previousFetch
		await browser.happyDOM.close()
	}
}

const headerManifest = { rpc: [{ id: 'ping', pathname: '/_meeko/rpc/ping' }], api: [{ clientKey: 'items', pathname: '/api/items', method: 'GET' }] } as const
type Ping = { ping: { input: string; output: string } }
type Items = { items: { get: ApiOperation<undefined, undefined, undefined, string> } }

test('app.requestHeaders adds its headers to each request to the page origin, under those of the call', async () => {
	let organization: string | undefined = 'first'
	const provider = () => (organization ? { 'x-organization': organization, 'content-type': 'text/plain' } : new Headers())
	await withPluginHeaders('client', provider, async (sent) => {
		const rpc = createRpcClient<Ping>(headerManifest, createBrowserClientOptions())
		const api = createApiClient<Items>(headerManifest, createBrowserClientOptions())
		await rpc.ping('a')
		organization = 'second'
		await api.items.get()
		organization = undefined
		await api.items.get()
		organization = 'third'
		await createApiClient<Items>(headerManifest, { ...createBrowserClientOptions(), baseUrl: 'https://other.test' }).items.get()
		await createApiClient<Items>(headerManifest, { ...createBrowserClientOptions(), baseUrl: 'https://meeko.test' }).items.get()
		assert.deepEqual(
			sent.map((headers) => headers['x-organization']),
			['first', 'second', undefined, undefined, 'third'],
		)
		assert.equal(sent[0]!['content-type'], 'application/json', 'the headers of the call win')
	})
})

test('a signal that an app.requestHeaders provider reads does not subscribe whoever sends the request', async () => {
	const organization = signal('first')
	await withPluginHeaders(
		'client',
		() => ({ 'x-organization': organization.value }),
		async (sent) => {
			const rpc = createRpcClient<Ping>(headerManifest, createBrowserClientOptions())
			let runs = 0
			const dispose = createRoot((release) => {
				effect(() => {
					runs++
					void rpc.ping('a')
				})
				return release
			})
			organization.value = 'second'
			await new Promise((resolve) => setTimeout(resolve, 0))
			dispose()
			assert.deepEqual([runs, sent.length], [1, 1])
		},
	)
})

test('a request whose app.requestHeaders provider fails is not sent, and a server plugin registers none', async () => {
	const failing = () => {
		throw new Error('no organization')
	}
	await withPluginHeaders('client', failing, async (sent) => {
		await assert.rejects(createRpcClient<Ping>(headerManifest, createBrowserClientOptions()).ping('a'), /no organization/)
		assert.deepEqual(sent, [])
	})
	await withPluginHeaders('server', failing, async (sent) => {
		await createRpcClient<Ping>(headerManifest, createBrowserClientOptions()).ping('a')
		assert.equal(sent.length, 1)
	})
})

test('a stale API response cannot restore a CSRF token after logout', async () => {
	const previousDocument = globalThis.document
	const previousFetch = globalThis.fetch
	const browser = new Window({ url: 'https://meeko.test/' })
	globalThis.document = browser.document as unknown as Document
	browser.document.head.innerHTML = '<meta name="meeko-csrf-token" content="first">'
	const pending: Array<(response: Response) => void> = []
	globalThis.fetch = async () =>
		new Promise<Response>((resolve) => {
			pending.push(resolve)
		})
	try {
		const api = createApiClient<{
			users: { get: { params: undefined; query: undefined; body: undefined; output: string } }
			session: { post: { params: undefined; query: undefined; body: undefined; output: string } }
		}>(
			{
				api: [
					{ clientKey: 'users', pathname: '/api/users', method: 'GET' },
					{ clientKey: 'session', pathname: '/api/session', method: 'POST' },
				],
			},
			createBrowserClientOptions(),
		)
		const stale = api.users.get()
		const logout = api.session.post()
		assert.equal(pending.length, 2)
		pending[1]!(Response.json('logged out', { headers: { 'x-meeko-csrf-token': '' } }))
		assert.equal(await logout, 'logged out')
		assert.equal(browser.document.querySelector('meta[name="meeko-csrf-token"]') === null, true)
		pending[0]!(Response.json('old data', { headers: { 'x-meeko-csrf-token': 'first' } }))
		assert.equal(await stale, 'old data')
		assert.equal(browser.document.querySelector('meta[name="meeko-csrf-token"]') === null, true)
	} finally {
		globalThis.document = previousDocument
		globalThis.fetch = previousFetch
		await browser.happyDOM.abort()
	}
})

test('an API response cannot overwrite a token changed by navigation', async () => {
	const previousDocument = globalThis.document
	const previousFetch = globalThis.fetch
	const browser = new Window({ url: 'https://meeko.test/' })
	globalThis.document = browser.document as unknown as Document
	browser.document.head.innerHTML = '<meta name="meeko-csrf-token" content="first">'
	let finish: ((response: Response) => void) | undefined
	globalThis.fetch = async () =>
		new Promise<Response>((resolve) => {
			finish = resolve
		})
	try {
		const api = createApiClient<{
			users: { get: { params: undefined; query: undefined; body: undefined; output: string } }
		}>({ api: [{ clientKey: 'users', pathname: '/api/users', method: 'GET' }] }, createBrowserClientOptions())
		const pending = api.users.get()
		browser.document.querySelector('meta[name="meeko-csrf-token"]')!.setAttribute('content', 'navigation-token')
		finish!(Response.json('old data', { headers: { 'x-meeko-csrf-token': 'first' } }))
		assert.equal(await pending, 'old data')
		assert.equal(browser.document.querySelector('meta[name="meeko-csrf-token"]')?.getAttribute('content'), 'navigation-token')
	} finally {
		globalThis.document = previousDocument
		globalThis.fetch = previousFetch
		await browser.happyDOM.abort()
	}
})

test('revoking a session clears the CSRF token in the API response', async () => {
	const stringSchema: Schema<string> = {
		'~standard': {
			version: 1,
			validate(value) {
				return typeof value === 'string' ? { value } : { issues: [{}] }
			},
		},
	}
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const anonymous = await sessions.load(new Request('https://meeko.test/'))
	const record = await anonymous.create({ user: 'alice' })
	const request = new Request('https://meeko.test/api/logout', {
		method: 'POST',
		headers: {
			cookie: `meeko.sid=${record.id}`,
			origin: 'https://meeko.test',
			'x-meeko-csrf': record.csrfToken,
		},
	})
	const context = createRequestContext(request, {}, await sessions.load(request))
	const route = defineApiRoute({
		response: stringSchema,
		auth: 'required',
		handler: async ({ context: active }) => {
			await active.session.revoke()
			return 'signed out'
		},
	})
	const response = await dispatchApiRoute(route, context, sessions)
	assert.equal(response.status, 200)
	assert.equal(response.headers.get('x-meeko-csrf-token'), '')
	assert.match(response.headers.get('set-cookie') ?? '', /Max-Age=0/)
	assert.equal((await sessions.load(request)).current, undefined)
})

test('in-process automatic clients use the HTTP contract pipeline and original SSR session', async () => {
	const stringSchema: Schema<string> = {
		'~standard': {
			version: 1,
			validate(value) {
				return typeof value === 'string' ? { value } : { issues: [{}] }
			},
		},
	}
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const anonymous = await sessions.load(new Request('https://meeko.test/'))
	const record = await anonymous.create({ user: 'alice' })
	const source = new Request('https://meeko.test/dashboard', {
		headers: {
			cookie: `meeko.sid=${record.id}`,
		},
	})
	const context = createRequestContext(source, { owner: 'alice' }, await sessions.load(source))
	const manifest: ServerManifest = {
		api: [{ kind: 'api', file: 'api.ts', pathname: '/api/users', clientKey: 'users', method: 'POST' }],
		rpc: [{ kind: 'rpc', file: 'rpc.ts', pathname: '/_meeko/rpc/users/get', id: 'users.get' }],
	}
	const modules = new Map<string, unknown>([
		[
			'api.ts',
			{
				default: defineApiRoute({
					body: stringSchema,
					response: stringSchema,
					auth: 'required',
					handler: ({ body, context: current }) => {
						assert.equal(current.requestId, context.requestId)
						assert.equal(current.services, context.services)
						assert.equal(current.state, context.state)
						return body
					},
				}),
			},
		],
		['rpc.ts', { default: defineRpc({ input: stringSchema, output: stringSchema, auth: 'required', handler: ({ input }) => input }) }],
	])
	const serverFetch = createLocalServerFetch({ manifest, sessions, load: async (file) => modules.get(file) })
	const options = createServerClientOptions()
	const api = createApiClient<{ users: { post: { params: undefined; query: undefined; body: string; output: string } } }>(manifest, options)
	const rpc = createRpcClient<{ 'users.get': { input: string; output: string } }>(manifest, options)
	await withRequestContext(context, serverFetch, async () => {
		assert.equal(await api.users.post({ body: 'ok' }), 'ok')
		assert.equal(await rpc.users.get('rpc'), 'rpc')
		await assert.rejects(api.users.post({ body: 42 as never }), (error: unknown) => error instanceof Error && 'code' in error && error.code === 'INVALID_BODY')
	})
	const validHeaders = new Headers(source.headers)
	validHeaders.set('content-type', 'application/json')
	validHeaders.set('origin', 'https://meeko.test')
	validHeaders.set('x-meeko-csrf', record.csrfToken)
	const valid = new Request('https://meeko.test/api/users', { method: 'POST', headers: validHeaders, body: JSON.stringify('ok') })
	assert.equal((await serverFetch(valid, context)).headers.get('x-meeko-csrf-token'), record.csrfToken)
	const forged = new Request('https://meeko.test/api/users', { method: 'POST', headers: { cookie: 'meeko.sid=forged' }, body: JSON.stringify('x') })
	assert.equal((await serverFetch(forged, context)).status, 403)
})

test('in-process automatic clients dispatch segment calls with their params', async () => {
	const anySchema: Schema<unknown> = { '~standard': { version: 1, validate: (value) => ({ value }) } }
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const anonymous = await sessions.load(new Request('https://meeko.test/'))
	const record = await anonymous.create({ user: 'alice' })
	const source = new Request('https://meeko.test/menu', { headers: { cookie: `meeko.sid=${record.id}` } })
	const context = createRequestContext(source, {}, await sessions.load(source))
	const manifest: ServerManifest = {
		api: [
			{ kind: 'api', file: 'member.ts', pathname: '/api/orgs/[org]/users/[id]', clientKey: 'orgs.byOrg.users.byId', method: 'GET' },
			{ kind: 'api', file: 'archive.ts', pathname: '/api/menu/categories/[id]/archive', clientKey: 'menu.categories.byId.archive', method: 'POST' },
			{ kind: 'api', file: 'file.ts', pathname: '/api/files/[...path]', clientKey: 'files.byPath', method: 'GET' },
		],
		rpc: [],
	}
	const read = defineApiRoute({ params: anySchema, query: anySchema, response: anySchema, handler: ({ params, query }) => ({ params, query, body: null }) })
	const write = defineApiRoute({ params: anySchema, query: anySchema, body: anySchema, response: anySchema, handler: ({ params, query, body }) => ({ params, query, body }) })
	const modules = new Map<string, unknown>([
		['member.ts', { default: read }],
		['archive.ts', { default: write }],
		['file.ts', { default: read }],
	])
	const serverFetch = createLocalServerFetch({ manifest, sessions, load: async (file) => modules.get(file) })
	type Echo = { params: Record<string, string>; query: Record<string, string>; body: unknown }
	const api = createApiClient<{
		'orgs.byOrg.users.byId': { get: ApiOperation<{ org: string; id: string }, { tab?: string }, undefined, Echo> }
		'menu.categories.byId.archive': { post: ApiOperation<{ id: string }, undefined, { reason: string }, Echo> }
		'files.byPath': { get: ApiOperation<{ path: string }, undefined, undefined, Echo> }
	}>(manifest, createServerClientOptions())
	await withRequestContext(context, serverFetch, async () => {
		assert.deepEqual(
			await api
				.orgs({ org: 'acme' })
				.users({ id: 'a b' })
				.get({ query: { tab: 'x' } }),
			{ params: { org: 'acme', id: 'a b' }, query: { tab: 'x' }, body: null },
		)
		assert.deepEqual(await api.menu.categories({ id: '7' }).archive.post({ body: { reason: 'old' } }), { params: { id: '7' }, query: {}, body: { reason: 'old' } })
		assert.deepEqual(await api.files({ path: 'docs/a b.txt' }).get(), { params: { path: 'docs/a b.txt' }, query: {}, body: null })
	})
})

const anyValue: Schema<unknown> = { '~standard': { version: 1, validate: (value) => ({ value }) } }
const numberValue: Schema<number> = { '~standard': { version: 1, validate: (value) => (typeof value === 'number' ? { value } : { issues: [{ message: 'Expected a number', path: ['n'] }] }) } }

type Call = { readonly kind: 'api'; readonly method: 'GET' | 'POST'; readonly contentType?: 'response'; readonly input?: object } | { readonly kind: 'rpc'; readonly input?: unknown }
type Settled = { readonly value?: unknown; readonly error?: unknown; readonly requestId?: unknown }

/** One call to one endpoint, with the SSR client inside a page request and with a client over HTTP. */
async function callBothWays(definition: unknown, call: Call): Promise<{ local: Settled; http: Settled; pageRequestId: string }> {
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const manifest: ServerManifest = call.kind === 'api' ? { api: [{ kind: 'api', file: 'route.ts', pathname: '/api/thing', clientKey: 'thing', method: call.method, ...(call.contentType ? { contentType: call.contentType } : {}) }], rpc: [] } : { api: [], rpc: [{ kind: 'rpc', file: 'route.ts', pathname: '/_meeko/rpc/thing', id: 'thing' }] }
	const load = async () => ({ default: definition })
	const send = async (options: ClientOptions): Promise<Settled> => {
		const api = createApiClient(manifest, options) as unknown as { thing: Record<string, (input?: object) => Promise<unknown>> }
		const rpc = createRpcClient(manifest, options) as unknown as { thing: (input?: unknown) => Promise<unknown> }
		try {
			return { value: await (call.kind === 'api' ? api.thing[call.method.toLowerCase()]!(call.input) : rpc.thing(call.input)) }
		} catch (error) {
			const { code, status, issues, details, requestId } = error as ClientError
			return { error: { code, status, issues, details }, requestId }
		}
	}
	const source = new Request('https://meeko.test/page')
	const context = createRequestContext(source, {}, await sessions.load(source))
	const local = await withRequestContext(context, createLocalServerFetch({ manifest, sessions, load }), () => send(createServerClientOptions()))
	const dispatch = createServerDispatcher({ manifest, sessions, services: {}, load })
	const http = await send({ baseUrl: 'https://meeko.test', headers: { origin: 'https://meeko.test' }, fetch: (input, init) => dispatch(new Request(input, init)) })
	return { local, http, pageRequestId: context.requestId }
}

test('in-process automatic clients return what an HTTP client reads, values and errors alike', async (t) => {
	const jsonEdges = () => {
		const nested = Object.assign(Object.create(null) as object, { negativeZero: -0, list: [1, 'two', null, { deep: true }] })
		const value: Record<string, unknown> = { nested }
		Object.defineProperty(value, '__proto__', { value: { own: 1 }, enumerable: true, writable: true, configurable: true })
		Object.defineProperty(value, 'hidden', { value: 'skipped', enumerable: false })
		return value
	}
	const cases: ReadonlyArray<{ readonly name: string; readonly definition: unknown; readonly call: Call }> = [
		{ name: 'a JSON value with -0, an own __proto__, null prototypes and hidden fields', definition: defineApiRoute({ response: anyValue, handler: jsonEdges }), call: { kind: 'api', method: 'GET' } },
		{ name: 'a value JSON cannot carry', definition: defineApiRoute({ response: anyValue, handler: () => ({ at: new Date(0) }) }), call: { kind: 'api', method: 'GET' } },
		{ name: 'a response that breaks its schema', definition: defineApiRoute({ response: numberValue, handler: () => 'text' as never }), call: { kind: 'api', method: 'GET' } },
		{
			name: 'an ApiError with issues and details',
			definition: defineApiRoute({
				response: anyValue,
				handler: () => {
					throw new ApiError('VERSION_CONFLICT', 409, { issues: [{ path: 'n', message: 'stale' }], details: { actual: 2 } })
				},
			}),
			call: { kind: 'api', method: 'GET' },
		},
		{ name: 'an invalid query', definition: defineApiRoute({ query: numberValue, response: anyValue, handler: () => null }), call: { kind: 'api', method: 'GET', input: { query: { n: 'x' } } } },
		{ name: 'a JSON body', definition: defineApiRoute({ body: anyValue, response: anyValue, handler: ({ body }) => body }), call: { kind: 'api', method: 'POST', input: { body: { n: 1, at: new Date(0) } } } },
		{ name: 'a 201 status', definition: defineApiRoute({ status: 201, response: anyValue, handler: () => ({ created: true }) }), call: { kind: 'api', method: 'POST' } },
		{ name: 'a 204 status', definition: defineApiRoute({ status: 204, handler: () => undefined }), call: { kind: 'api', method: 'POST' } },
		{ name: 'an RPC output', definition: defineRpc({ input: anyValue, output: anyValue, handler: ({ input }) => ({ input, n: -0 }) }), call: { kind: 'rpc', input: { a: [1] } } },
		{ name: 'an RPC without output', definition: defineRpc({ handler: () => undefined }), call: { kind: 'rpc' } },
		{ name: 'an RPC with an invalid input', definition: defineRpc({ input: numberValue, output: anyValue, handler: () => null }), call: { kind: 'rpc', input: 'x' } },
	]
	for (const { name, definition, call } of cases) {
		await t.test(name, async () => {
			const { local, http, pageRequestId } = await callBothWays(definition, call)
			assert.deepStrictEqual(local.value, http.value)
			assert.deepStrictEqual(local.error, http.error)
			// An error carries the ID of the page request, whose context the call shares.
			if (local.error) assert.equal(local.requestId, pageRequestId)
		})
	}
	await t.test('a route that answers its own Response', async () => {
		const definition = defineApiRoute({ contentType: 'response', handler: () => new Response('raw', { headers: { 'x-own': '1' } }) })
		const { local, pageRequestId } = await callBothWays(definition, { kind: 'api', method: 'GET', contentType: 'response' })
		const response = local.value as Response
		assert.equal(await response.text(), 'raw')
		assert.equal(response.headers.get('x-own'), '1')
		assert.equal(response.headers.get('x-request-id'), pageRequestId)
	})
})

test('in-process automatic clients share the request scope of the page and get their own copy of the data', async () => {
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const cached = { user: { name: 'Ada' } }
	const seen: Array<{ readonly context: RequestContext; readonly current: RequestContext }> = []
	const definition = defineApiRoute({
		response: anyValue,
		rateLimit: { limit: 2, window: '1m' },
		handler: ({ context }) => {
			seen.push({ context, current: getRequestContext() })
			context.cookies.set('theme', 'dark')
			context.responseHeaders.set('x-from-api', '1')
			return cached
		},
	})
	const manifest: ServerManifest = { api: [{ kind: 'api', file: 'route.ts', pathname: '/api/users', clientKey: 'users', method: 'GET' }], rpc: [] }
	const source = new Request('https://meeko.test/page')
	const context = createRequestContext(source, {}, await sessions.load(source))
	const api = createApiClient<{ users: { get: ApiOperation<undefined, undefined, undefined, typeof cached> } }>(manifest, createServerClientOptions())
	const controller = new AbortController()
	await withRequestContext(context, createLocalServerFetch({ manifest, sessions, load: async () => ({ default: definition }) }), async () => {
		const first = await api.users.get({ signal: controller.signal })
		first.user.name = 'changed'
		assert.deepEqual(await api.users.get(), { user: { name: 'Ada' } })
		await assert.rejects(api.users.get(), (error: unknown) => isClientError(error, 'RATE_LIMITED') && error.status === 429)
	})
	assert.equal(cached.user.name, 'Ada')
	assert.equal(seen[0]!.current, seen[0]!.context)
	assert.equal(seen[0]!.context.requestId, context.requestId)
	assert.equal(seen[0]!.context.state, context.state)
	controller.abort()
	assert.equal(seen[0]!.context.signal.aborted, true)
	assert.equal(seen[1]!.context.signal.aborted, false)
	const headers = new Headers()
	applyResponseState(headers, 200, context)
	assert.match(headers.get('set-cookie') ?? '', /^theme=dark/)
	assert.equal(headers.get('x-from-api'), '1')
})

test('an in-process call is aborted with the page that makes it or with the signal of the caller', async (t) => {
	const anySchema: Schema<unknown> = { '~standard': { version: 1, validate: (value) => ({ value }) } }
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const endpoints: ReadonlyArray<ServerManifest['api'][number] & PublicApiEndpoint> = [
		{ kind: 'api', file: 'slow.ts', pathname: '/api/slow', clientKey: 'slow', method: 'GET' },
		{ kind: 'api', file: 'raw.ts', pathname: '/api/raw', clientKey: 'raw', method: 'GET', contentType: 'response' },
	]
	const manifest: ServerManifest = {
		api: endpoints,
		rpc: [{ kind: 'rpc', file: 'rpc.ts', pathname: '/_meeko/rpc/slow', id: 'slow' }],
	}
	let started = 0
	/** Works until its own signal is aborted, as a query that accepts a signal does. */
	const work = (signal: AbortSignal): Promise<never> => {
		started++
		return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true }))
	}
	const modules = new Map<string, unknown>([
		['slow.ts', { default: defineApiRoute({ response: anySchema, handler: ({ context }) => work(context.signal) }) }],
		['raw.ts', { default: defineApiRoute({ contentType: 'response', handler: ({ context }) => work(context.signal) }) }],
		['rpc.ts', { default: defineRpc({ input: anySchema, output: anySchema, handler: ({ context }) => work(context.signal) }) }],
	])
	const options = createServerClientOptions()
	type Call = { params: undefined; query: undefined; body: undefined; output: unknown }
	const api = createApiClient<{ slow: { get: Call }; raw: { get: Call } }>(manifest, options)
	const rpc = createRpcClient<{ slow: { input: string; output: unknown } }>(manifest, options)

	for (const [name, call] of [
		['API', (signal?: AbortSignal) => api.slow.get({ ...(signal ? { signal } : {}) })],
		['API with its own Response', (signal?: AbortSignal) => api.raw.get({ ...(signal ? { signal } : {}) })],
		['RPC', (signal?: AbortSignal) => rpc.slow('', { ...(signal ? { signal } : {}) })],
	] as const) {
		for (const aborts of ['page', 'caller'] as const) {
			await t.test(`${name}: the ${aborts} aborts`, async () => {
				const page = new AbortController()
				const caller = new AbortController()
				const reported: unknown[] = []
				const serverFetch = createLocalServerFetch({ manifest, sessions, load: async (file) => modules.get(file), onError: (error) => reported.push(error) })
				const source = new Request('https://meeko.test/dashboard', { signal: page.signal })
				const context = createRequestContext(source, {}, await sessions.load(source))
				await withRequestContext(context, serverFetch, async () => {
					const before = started
					const pending = call(caller.signal)
					const rejected = assert.rejects(pending, { name: 'AbortError' })
					while (started === before) await new Promise((resolve) => setImmediate(resolve))
					;(aborts === 'page' ? page : caller).abort()
					await rejected
					// A page that is gone starts no more work.
					if (aborts === 'page') {
						await assert.rejects(call(), { name: 'AbortError' })
						assert.equal(started, before + 1)
					}
				})
				assert.deepEqual(reported, [])
			})
		}
	}
})
