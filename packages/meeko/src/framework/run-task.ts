import type { InternalServerApp, ServerApp, ServerAppOptions } from '../server/runtime/app'

import { discoverServerManifest } from '../server/api/manifest-discovery'
import { runTask } from '../server/runtime/app'
import { frameworkServerEntry } from './app-manifest'
import { loadConfiguredModules } from './config'
import { importNodeOutput } from './prerender'
import { prepareProject } from './project'
import { withModules } from './vite-config'

function assertTask(name: string, names: readonly string[]): void {
	if (names.includes(name)) return
	throw new Error(names.length ? `No existe la tarea ${name}. Tareas de server/tasks: ${names.join(', ')}` : `No existe la tarea ${name}: el proyecto no tiene ninguna en server/tasks`)
}

async function runIn(app: ServerApp, name: string): Promise<void> {
	try {
		await (app as InternalServerApp)[runTask](name)
	} finally {
		await app.close()
	}
}

/**
 * Runs one task of `server/tasks` by hand, in this process, and closes the application. The source
 * runs as in `meeko dev`, through Vite without listening; with `build`, the Node output does, in
 * production mode. The scheduled ones do not start.
 */
export async function runProjectTask(root: string, name: string, options: { readonly build: boolean }): Promise<void> {
	process.env.MEEKO_TASKS = '0'
	if (options.build) {
		const output = await importNodeOutput(root)
		const app = await output.createNodeApp()
		try {
			assertTask(
				name,
				(app.manifest.server.tasks ?? []).map((task) => task.name),
			)
		} catch (error) {
			await app.close()
			throw error
		}
		return runIn(app, name)
	}
	assertTask(
		name,
		((await discoverServerManifest(root)).tasks ?? []).map((task) => task.name),
	)
	await prepareProject(root)
	const { modules } = await loadConfiguredModules(root)
	const { createServer } = await import('vite')
	const { meeko } = await import('../vite')
	const vite = await createServer(
		withModules(
			modules,
			{
				root,
				configFile: false,
				plugins: [meeko()],
				// One Meeko instance, as in `meeko dev`.
				ssr: { external: ['@meekojs/meeko'] },
				server: { middlewareMode: true, hmr: false, ws: false, watch: null },
				optimizeDeps: { noDiscovery: true },
				appType: 'custom',
			},
			'serve',
		),
	)
	try {
		const entry = (await vite.ssrLoadModule(`/${frameworkServerEntry}`)) as { createApp(options: Omit<ServerAppOptions, 'manifest' | 'load' | 'runtime'>): Promise<ServerApp> }
		// createServerApp tracks the background work and reports its failures.
		await runIn(await entry.createApp({ production: false, root, platform: { name: 'node', env: process.env, waitUntil() {} } }), name)
	} finally {
		await vite.close()
	}
}
