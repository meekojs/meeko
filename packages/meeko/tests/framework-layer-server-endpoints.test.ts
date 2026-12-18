import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { createServerApp, defineApiRoute, defineRpc } from '../src/framework-server.ts'
import { discoverAppManifest } from '../src/framework/app-manifest.ts'
import { discoverConfiguredServerManifest } from '../src/framework/config.ts'
import { loadAppIndex } from '../src/language-server/app-index.ts'
import { tempProject } from './helpers/temp-project.ts'

async function put(root: string, path: string, source: string): Promise<void> {
	const file = join(root, path)
	await mkdir(dirname(file), { recursive: true })
	await writeFile(file, source)
}

const client = { entry: '/assets/entry.js', css: [], preload: [] }
const origin = 'http://local.test'

/** A project with an API route and a layer `catalog` that brings another API route and an RPC procedure. */
async function application(root: string, layer = 'layers/catalog'): Promise<void> {
	await put(root, 'package.json', JSON.stringify({ type: 'module' }))
	await put(root, 'meeko.config.mjs', `export default { layers: [${JSON.stringify(`./${layer}`)}] };\n`)
	await put(root, 'app/pages/index.meeko', '<template><p>home</p></template>\n')
	await put(root, 'server/api/health.get.ts', 'export default {};\n')
	await put(root, `${layer}/app/pages/catalog.meeko`, '<template><p>catalog</p></template>\n')
	await put(root, `${layer}/server/api/products/list.get.ts`, 'export default {};\n')
	await put(root, `${layer}/server/rpc/catalog/count.ts`, 'export default {};\n')
}

test('the server/api and server/rpc of a layer are discovered and served like the project ones', async (context) => {
	const root = await tempProject(context, 'layer-server-endpoints')
	await application(root)

	const { manifest, modules } = await discoverAppManifest(root, client)
	assert.deepEqual(new Set(manifest.server.api.map((endpoint) => `${endpoint.method} ${endpoint.pathname} ${endpoint.file}`)), new Set(['GET /api/health /server/api/health.get.ts', 'GET /api/products/list /layers/catalog/server/api/products/list.get.ts']))
	assert.deepEqual(
		manifest.server.rpc.map((endpoint) => [endpoint.id, endpoint.file]),
		[['catalog.count', '/layers/catalog/server/rpc/catalog/count.ts']],
	)
	for (const key of ['/layers/catalog/server/api/products/list.get.ts', '/layers/catalog/server/rpc/catalog/count.ts']) assert.ok(modules.includes(key), key)

	const handlers: Record<string, unknown> = {
		'/server/api/health.get.ts': { default: defineApiRoute({ contentType: 'response', handler: () => Response.json({ ok: true }) }) },
		'/layers/catalog/server/api/products/list.get.ts': { default: defineApiRoute({ contentType: 'response', handler: () => Response.json(['lamp']) }) },
		'/layers/catalog/server/rpc/catalog/count.ts': { default: defineRpc({ handler: () => undefined }) },
	}
	const app = await createServerApp({
		manifest,
		production: false,
		load: async (key) => {
			if (!(key in handlers)) throw new Error(`Missing ${key}`)
			return handlers[key]
		},
	})
	context.after(() => app.close())
	const list = await app.fetch(new Request(`${origin}/api/products/list`))
	assert.equal(list.status, 200)
	assert.deepEqual(await list.json(), ['lamp'])
	const count = await app.fetch(new Request(`${origin}/_meeko/rpc/catalog/count`, { method: 'POST', headers: { origin } }))
	assert.equal(count.status, 200)
})

test('the Socket channels and tasks of a layer are discovered', async (context) => {
	const root = await tempProject(context, 'layer-server-socket-tasks')
	await application(root)
	await put(root, 'layers/catalog/server/socket/stock.ts', 'export default {};\n')
	await put(root, 'layers/catalog/server/tasks/reindex.ts', 'export default {};\n')
	const manifest = await discoverConfiguredServerManifest(root)
	assert.deepEqual(
		manifest.socket?.map((endpoint) => [endpoint.name, endpoint.file]),
		[['stock', join(root, 'layers/catalog/server/socket/stock.ts')]],
	)
	assert.deepEqual(
		manifest.tasks?.map((task) => [task.name, task.file]),
		[['reindex', join(root, 'layers/catalog/server/tasks/reindex.ts')]],
	)
})

test('an endpoint of a layer that collides with one of the project fails, naming both files', async (context) => {
	const root = await tempProject(context, 'layer-server-collision')
	await application(root)
	await put(root, 'server/api/products/list.get.ts', 'export default {};\n')
	await assert.rejects(discoverConfiguredServerManifest(root), (error: Error) => {
		assert.match(error.message, /Colisión de rutas de API/)
		assert.match(error.message, /server[\\/]api[\\/]products[\\/]list\.get\.ts/)
		assert.match(error.message, /layers[\\/]catalog[\\/]server[\\/]api[\\/]products[\\/]list\.get\.ts/)
		return true
	})
})

test('the editor index knows the API and RPC endpoints of a layer', async (context) => {
	const root = await tempProject(context, 'layer-server-editor')
	await application(root)
	const index = await loadAppIndex(root, false)
	assert.ok(
		index.api.some((endpoint) => endpoint.pathname === '/api/products/list'),
		'the layer API route',
	)
	assert.ok(
		index.rpc.some((endpoint) => endpoint.id === 'catalog.count'),
		'the layer procedure',
	)
})
