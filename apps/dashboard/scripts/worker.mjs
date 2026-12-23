// What the long-lived child processes of the dashboard share (preview-worker.mjs, docs-worker.mjs):
// Vite loads the TypeScript of meeko-docs-content once, and each message received over IPC is answered
// in the order they arrive. server/dashboard/worker-runner.ts starts the worker, retires it when its
// memory grows and kills it after a while without requests. It ends when the dashboard disconnects.
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

import { exitWithParent } from './parent-guard.mjs'

/**
 * Answers every message with what `setup` returns: a function of the message. `setup` receives
 * `load`, which loads a module, and `openDatabase`, which opens the pool of the documentation.
 */
export async function serveWorker(setup) {
	const setupDone = Promise.withResolvers()
	let handle
	let queue = setupDone.promise
	// Before `disconnect`: Bun reads the channel from the first listener of either, and drops a message without its own.
	process.on('message', (message) => {
		queue = queue.then(async () => {
			const { id, ...request } = message ?? {}
			let reply
			try {
				reply = { id, ok: true, result: await handle(request) }
			} catch (error) {
				reply = { id, ok: false, error: error instanceof Error ? error.message : String(error) }
			}
			globalThis.gc?.()
			process.send?.({ ...reply, rss: process.memoryUsage().rss })
		})
	})
	exitWithParent({ keepAlive: true })
	const vite = await createServer({
		root: resolve(dirname(fileURLToPath(import.meta.url)), '..'),
		configFile: false,
		logLevel: 'error',
		appType: 'custom',
		// No HMR WebSocket: with only `hmr: false` Vite still opens one, on a port another server may hold.
		server: { middlewareMode: true, hmr: false, ws: false, watch: null },
		optimizeDeps: { noDiscovery: true, include: [] },
	})
	const load = (id) => vite.ssrLoadModule(id)
	/** A pool in the schema of DASHBOARD_DATABASE_SCHEMA when it is set; it ends with the process. */
	const openDatabase = async () => {
		const { createDatabase } = await load('meeko-docs-content/db')
		const schema = process.env.DASHBOARD_DATABASE_SCHEMA?.trim()
		const pool = createDatabase(schema ? { searchPath: schema } : {})
		// An idle client that loses its connection must not take the worker down.
		pool.on('error', (error) => console.error('database client error:', error.message))
		return pool
	}
	handle = await setup({ load, openDatabase })
	setupDone.resolve()
	process.send?.({ ready: true })
}
