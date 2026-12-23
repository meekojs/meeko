import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import type { ApiEndpoint, Schema } from '../src/framework-server.ts'

import { discoverServerManifest } from '../src/build.ts'
import { createRequestContext, createServerDispatcher, defineApiRoute, defineRpc, dispatchRpc, MemorySessionStore, SessionManager } from '../src/framework-server.ts'
import { removeDirectory } from './helpers/remove-directory.ts'

const textSchema: Schema<string> = {
	'~standard': {
		version: 1,
		validate(value) {
			return typeof value === 'string' ? { value } : { issues: [{}] }
		},
	},
}
const objectSchema: Schema<{ value: string }> = {
	'~standard': {
		version: 1,
		validate(value) {
			return value && typeof value === 'object' && typeof (value as { value?: unknown }).value === 'string' ? { value: value as { value: string } } : { issues: [{}] }
		},
	},
}
const idSchema: Schema<{ id: string }> = {
	'~standard': {
		version: 1,
		validate(value) {
			return value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string' ? { value: value as { id: string } } : { issues: [{}] }
		},
	},
}

async function fixture(t: { after: (fn: () => Promise<void>) => void }, paths: string[]): Promise<{ root: string; files: string[] }> {
	await mkdir(join(process.cwd(), '.meeko'), { recursive: true })
	const root = await mkdtemp(join(process.cwd(), '.meeko', 'server-discovery-'))
	t.after(() => removeDirectory(root))
	const files: string[] = []
	for (const path of paths) {
		const file = join(root, 'server', path)
		await mkdir(dirname(file), { recursive: true })
		await writeFile(file, 'export default {};\n', 'utf8')
		files.push(file)
	}
	return { root, files }
}

test('discovers API methods and RPC procedures and dispatches path parameters', async (t) => {
	const { root, files } = await fixture(t, ['api/users/index.get.ts', 'api/users/[id].get.ts', 'api/users/index.post.ts', 'rpc/users/get.ts'])
	const manifest = await discoverServerManifest(root)
	assert.deepEqual(
		manifest.api.map((entry) => `${entry.method} ${entry.pathname}`),
		['GET /api/users/[id]', 'GET /api/users', 'POST /api/users'],
	)
	assert.deepEqual(
		manifest.rpc.map((entry) => entry.id),
		['users.get'],
	)
	const definitions = new Map<string, unknown>([
		[files[0]!, { default: defineApiRoute({ response: textSchema, handler: () => 'list' }) }],
		[files[1]!, { default: defineApiRoute({ params: idSchema, response: textSchema, handler: ({ params }) => params.id }) }],
		[files[2]!, { default: defineApiRoute({ response: textSchema, handler: () => 'created' }) }],
		[files[3]!, { default: defineRpc({ input: objectSchema, output: textSchema, handler: ({ input }) => input.value }) }],
	])
	const dispatcher = createServerDispatcher({ manifest, sessions: new SessionManager({ store: new MemorySessionStore(), secure: false }), services: {}, load: async (file) => definitions.get(file) })
	assert.equal(await (await dispatcher(new Request('http://localhost/api/users'))).json(), 'list')
	assert.equal(await (await dispatcher(new Request('http://localhost/api/users/a%20b'))).json(), 'a b')
	assert.equal((await dispatcher(new Request('http://localhost/api/users', { method: 'DELETE' }))).headers.get('allow'), 'GET, POST')
	assert.equal(await (await dispatcher(new Request('http://localhost/_meeko/rpc/users/get', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost' }, body: '{"value":"rpc"}' }))).json(), 'rpc')
	const rpcGet = await dispatcher(new Request('http://localhost/_meeko/rpc/users/get'))
	assert.equal(rpcGet.status, 405)
	assert.equal(rpcGet.headers.get('allow'), 'POST', 'a procedure only accepts POST')
	assert.equal(((await rpcGet.json()) as { code: string }).code, 'METHOD_NOT_ALLOWED')
	assert.equal((await dispatcher(new Request('http://localhost/api/absent'))).status, 404)
	// A host that dispatches the procedure itself gets the same answer.
	const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })
	const request = new Request('http://localhost/_meeko/rpc/users/get')
	const context = createRequestContext(request, {}, await sessions.load(request))
	const direct = await dispatchRpc((definitions.get(files[3]!) as { default: Parameters<typeof dispatchRpc>[0] }).default, context, sessions)
	assert.equal(direct.status, 405)
	assert.equal(direct.headers.get('allow'), 'POST')
})

test('discovers the tasks of server/tasks by file name and rejects two with the same one', async (t) => {
	const { root, files } = await fixture(t, ['tasks/purge-sessions.ts'])
	assert.deepEqual((await discoverServerManifest(root)).tasks, [{ kind: 'task', file: files[0], name: 'purge-sessions' }])

	await writeFile(join(root, 'server', 'tasks', 'purge-sessions.mjs'), 'export default {};\n')
	await assert.rejects(discoverServerManifest(root), /Colisión de tareas/)
})

test('the dispatcher prefers static segments, then parameters, then catch-alls, whatever the manifest order', async () => {
	const endpoint = (pathname: string): ApiEndpoint => ({ kind: 'api', file: pathname, pathname, method: 'GET', clientKey: pathname })
	const paramsSchema: Schema<Record<string, string>> = { '~standard': { version: 1, validate: (value) => ({ value: value as Record<string, string> }) } }
	const echo = (pathname: string) => ({ default: defineApiRoute({ params: paramsSchema, response: textSchema, handler: ({ params }) => `${pathname} ${JSON.stringify(params)}` }) })
	const manifest = { api: ['/api/files/[...path]', '/api/users/[id]', '/api/users/me'].map(endpoint), rpc: [] }
	const dispatcher = createServerDispatcher({ manifest, sessions: new SessionManager({ store: new MemorySessionStore(), secure: false }), services: {}, load: async (file) => echo(file) })
	const cases: readonly (readonly [string, number, string?])[] = [
		['/api/users/me', 200, '/api/users/me {}'],
		['/api/users/42', 200, '/api/users/[id] {"id":"42"}'],
		['/api/users/a%20b', 200, '/api/users/[id] {"id":"a b"}'],
		['/api/files/a/b%20c', 200, '/api/files/[...path] {"path":"a/b c"}'],
		['/api/files', 404],
		['/api/users/42/more', 404],
		['/api/users/a%2Fb', 404],
		['/api/users/%E0', 404],
	]
	for (const [path, status, body] of cases) {
		const response = await dispatcher(new Request(`http://localhost${path}`))
		assert.equal(response.status, status, path)
		if (body !== undefined) assert.equal(await response.json(), body, path)
	}
})

test('rejects ambiguous API URL and generated client names', async (t) => {
	const rootApi = await fixture(t, ['api/index.get.ts'])
	await assert.rejects(discoverServerManifest(rootApi.root), (error: unknown) => {
		assert.match(String(error), /no puede atender \/api/)
		assert.match(String(error), /api[\\/]index\.get\.ts/)
		return true
	})
	const ambiguous = await fixture(t, ['api/users/[id].get.ts', 'api/users/[slug].get.ts'])
	await assert.rejects(discoverServerManifest(ambiguous.root), /Colisión de rutas de API/)
	const client = await fixture(t, ['api/users/[id].get.ts', 'api/users/byId.get.ts'])
	await assert.rejects(discoverServerManifest(client.root), /Colisión de nombres del cliente de API/)
	const nestedApi = await fixture(t, ['api/users/index.get.ts', 'api/users/get.post.ts'])
	await assert.rejects(discoverServerManifest(nestedApi.root), (error: unknown) => {
		assert.match(String(error), /Colisión de nombres del cliente de API/)
		assert.match(String(error), /users[\\/]index\.get\.ts/)
		assert.match(String(error), /users[\\/]get\.post\.ts/)
		assert.match(String(error), /users\.get(?:\.post)?/)
		return true
	})
	// `byId` is the client segment of `[id]`, so it cannot also be static or belong to `[Id]`.
	for (const paths of [
		['api/users/[id].get.ts', 'api/users/byId/posts.get.ts'],
		['api/users/byId/posts.get.ts', 'api/users/[id].post.ts'],
		['api/users/[id].get.ts', 'api/users/[Id]/posts.get.ts'],
	]) {
		const segments = await fixture(t, paths)
		await assert.rejects(discoverServerManifest(segments.root), (error: unknown) => {
			assert.match(String(error), /Colisión de nombres del cliente de API: .+ resuelven los dos a users\.byId/)
			assert.match(String(error), /\[(?:id|Id)\]/)
			return true
		})
	}
	const sameRoute = await fixture(t, ['api/orgs/[id]/byId.get.ts'])
	await assert.rejects(discoverServerManifest(sameRoute.root), /Colisión de nombres del cliente de API: en .+, el segmento estático byId y el segmento \[id\] resuelven los dos a byId/)
	const sameRouteParams = await fixture(t, ['api/orgs/[id]/[Id].get.ts'])
	await assert.rejects(discoverServerManifest(sameRouteParams.root), /el segmento \[id\] y el segmento \[Id\] resuelven los dos a byId/)
	const siblings = await fixture(t, ['api/users/index.get.ts', 'api/users/name.get.ts', 'api/users/[id].get.ts', 'api/users/[slug]/posts.get.ts'])
	assert.deepEqual((await discoverServerManifest(siblings.root)).api.map((entry) => entry.clientKey).sort(), ['users', 'users.byId', 'users.bySlug.posts', 'users.name'])
	// A URL allows hyphens and leading digits; the client names them as identifiers.
	const hyphens = await fixture(t, ['api/cron/compras-meta.get.ts', 'api/auth/2fa.post.ts', 'api/mcp/oauth/client-info.get.ts'])
	assert.deepEqual((await discoverServerManifest(hyphens.root)).api.map((entry) => entry.clientKey).sort(), ['auth._2fa', 'cron.comprasMeta', 'mcp.oauth.clientInfo'])
	const sameName = await fixture(t, ['api/cron/compras-meta.get.ts', 'api/cron/comprasMeta.post.ts'])
	await assert.rejects(discoverServerManifest(sameName.root), /Colisión de nombres del cliente de API: .+ \(el segmento estático (?:compras-meta|comprasMeta)\) y .+ resuelven los dos a cron\.comprasMeta/)
	const nestedRpc = await fixture(t, ['rpc/users.ts', 'rpc/users/get.ts'])
	await assert.rejects(discoverServerManifest(nestedRpc.root), (error: unknown) => {
		assert.match(String(error), /Colisión de procedimientos RPC/)
		assert.match(String(error), /rpc[\\/]users\.ts/)
		assert.match(String(error), /rpc[\\/]users[\\/]get\.ts/)
		assert.match(String(error), /users(?:\.get)?/)
		return true
	})
})

test('HTTP dispatcher reports internal API and RPC failures with their public request IDs', async () => {
	const observed: { error: unknown; requestId: string }[] = []
	const manifest = {
		api: [{ kind: 'api' as const, file: 'api.ts', pathname: '/api/broken', method: 'GET' as const, clientKey: 'broken' }],
		rpc: [{ kind: 'rpc' as const, file: 'rpc.ts', pathname: '/_meeko/rpc/broken', id: 'broken' }],
	}
	const dispatcher = createServerDispatcher({
		manifest,
		sessions: new SessionManager({ store: new MemorySessionStore(), secure: false }),
		services: {},
		load: async (file) =>
			file === 'api.ts'
				? {
						default: defineApiRoute({
							response: textSchema,
							handler() {
								throw new Error('private API detail')
							},
						}),
					}
				: {
						default: defineRpc({
							input: textSchema,
							output: textSchema,
							handler() {
								throw new Error('private RPC detail')
							},
						}),
					},
		onError(error, requestId) {
			observed.push({ error, requestId })
		},
	})
	const api = await dispatcher(new Request('http://localhost/api/broken'))
	const rpc = await dispatcher(
		new Request('http://localhost/_meeko/rpc/broken', {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin: 'http://localhost' },
			body: '"hello"',
		}),
	)
	for (const [index, response] of [api, rpc].entries()) {
		assert.equal(response.status, 500)
		const body = (await response.json()) as { code: string; status: number; requestId: string }
		assert.deepEqual({ code: body.code, status: body.status }, { code: 'INTERNAL_ERROR', status: 500 })
		assert.equal(response.headers.get('x-request-id'), body.requestId)
		assert.equal(observed[index]?.requestId, body.requestId)
		assert.ok(observed[index]?.error instanceof Error)
		assert.doesNotMatch(JSON.stringify(body), /private/)
	}
	const missing = await dispatcher(new Request('http://localhost/api/missing'))
	assert.equal(missing.status, 404)
	assert.equal(observed.length, 2)
})
