import type { Server } from 'node:http'

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import type { MeekoAdapterName } from '../modules/define-meeko-config'

import { meekoEnv } from '../server/runtime/env'
import { adapterEntry, adapterOutput, cloudflareAdapter, nodeOutput } from './build-outputs'
import { resolveWrangler } from './cloudflare-build'
import { loadMeekoConfig } from './config'
import { startDevelopment } from './dev-server'
import { previewStatic } from './static-adapter'

const runtimes = {
	bun: { command: 'bun', args: (entry: string) => [entry], name: 'Bun', install: 'https://bun.sh' },
	deno: { command: 'deno', args: (entry: string) => ['run', '-A', entry], name: 'Deno', install: 'https://deno.com' },
} as const

/** The adapters whose output is a server of its own, which `meeko start` runs. */
const serverAdapters = ['node', 'bun', 'deno'] as const
type ServerAdapter = (typeof serverAdapters)[number]

interface Runtime {
	readonly name: string
	readonly install: string
}

/** Runs the output of `adapter` as a child process, whose exit code becomes this process's. */
async function runInRuntime(root: string, adapter: MeekoAdapterName, runtime: Runtime, command: string, args: readonly string[]): Promise<void> {
	const child = spawn(command, args, { cwd: root, stdio: 'inherit', windowsHide: true })
	const forward = (signal: NodeJS.Signals): void => {
		child.kill(signal)
	}
	process.on('SIGINT', forward)
	process.on('SIGTERM', forward)
	try {
		await new Promise<void>((done, fail) => {
			child.once('error', (error: NodeJS.ErrnoException) => {
				fail(error.code === 'ENOENT' ? new Error(`${runtime.name} no está instalado o no está en el PATH; instálalo desde ${runtime.install} para ejecutar el build de ${adapter}`) : error)
			})
			child.once('exit', (code, signal) => {
				process.exitCode = code ?? (signal ? 1 : 0)
				done()
			})
		})
	} finally {
		process.off('SIGINT', forward)
		process.off('SIGTERM', forward)
	}
}

/** Runs the self-contained bundle of the bun or deno adapter. */
async function runBundle(root: string, adapter: keyof typeof runtimes): Promise<void> {
	const entry = resolve(root, adapterEntry(adapter))
	if (!existsSync(entry)) throw new Error(`No hay build de producción en ${entry}; ejecuta meeko build --adapter ${adapter}`)
	const runtime = runtimes[adapter]
	await runInRuntime(root, adapter, runtime, runtime.command, runtime.args(entry))
}

/**
 * Runs a build output in its real runtime. Node runs in this process; Bun and
 * Deno run as a child process whose exit code becomes this process's.
 */
export async function previewProject(projectRoot: string, adapter?: MeekoAdapterName): Promise<void> {
	const root = resolve(projectRoot)
	const target = adapter ?? (await loadMeekoConfig(root)).server?.adapter ?? 'node'
	if (target === 'node') {
		await startProject(root, true)
		return
	}
	// A static site needs no runtime: a small server answers like a static host.
	if (target === 'static') {
		await previewStatic(root)
		return
	}
	if (target !== 'cloudflare') {
		await runBundle(root, target)
		return
	}
	const config = resolve(root, adapterOutput(target), cloudflareAdapter.config)
	if (!existsSync(config)) throw new Error(`No hay build de producción en ${config}; ejecuta meeko build --adapter cloudflare`)
	const wrangler = resolveWrangler(root)
	if (!wrangler) throw new Error('Wrangler no está instalado; añádelo con pnpm add -D wrangler para previsualizar el build de cloudflare')
	// wrangler dev runs the bundled Worker in workerd with local bindings.
	const port = meekoEnv(process.env, 'PORT')
	const host = meekoEnv(process.env, 'HOST')
	const args = [wrangler, 'dev', '--config', config, ...(port ? ['--port', port] : []), ...(host ? ['--ip', host] : [])]
	await runInRuntime(root, target, { name: 'Wrangler', install: 'https://developers.cloudflare.com/workers/wrangler/install-and-update/' }, process.execPath, args)
}

interface NodeStartModule {
	/** The server of one process, or the cluster of the primary process with server.workers. */
	start(options?: { readonly ownProcess?: boolean }): Promise<{ readonly server: Server } | { readonly workers: number }>
}

/**
 * Starts the package-owned Node 24 HTTP host for development or the built Node output. The HTTP
 * server is `undefined` in the primary process of `server.workers`, which serves through its workers.
 * `ownProcess` is for a process that only serves the output, as `meeko start`: it may restart itself.
 */
export async function startProject(projectRoot: string, production: boolean, options: { readonly ownProcess?: boolean } = {}): Promise<Server | undefined> {
	const root = resolve(projectRoot)
	if (production) {
		const entry = resolve(root, nodeOutput, 'index.mjs')
		if (!existsSync(entry)) {
			const other = builtServers(root)[0]
			throw new Error(`No hay build de producción en ${entry}; ejecuta meeko build${other ? `, o arranca la salida de ${other} con meeko preview --adapter ${other}` : ''}`)
		}
		const output = (await import(pathToFileURL(entry).href)) as Partial<NodeStartModule>
		if (typeof output.start !== 'function') throw new Error(`${entry} no es un build de Node de Meeko; ejecuta meeko build`)
		const started = await output.start(options)
		return 'server' in started ? started.server : undefined
	}
	return startDevelopment(root)
}

function builtServers(root: string): ServerAdapter[] {
	return serverAdapters.filter((adapter) => existsSync(resolve(root, adapterEntry(adapter))))
}

/**
 * Serves what `meeko build` wrote, in production: `meeko start`. The output of Node, when it is the only
 * one, needs no configuration, which a production image may not carry; otherwise the configured adapter decides.
 */
export async function startBuild(projectRoot: string): Promise<void> {
	const root = resolve(projectRoot)
	const built = builtServers(root)
	const adapter = built.length === 1 && built[0] === 'node' ? 'node' : ((await loadMeekoConfig(root)).server?.adapter ?? 'node')
	if (adapter === 'cloudflare' || adapter === 'static') throw new Error(`meeko start sirve los builds de Node, Bun y Deno; el del adaptador ${adapter} se publica en su plataforma: para probarlo aquí, usa meeko preview`)
	if (adapter === 'node') await startProject(root, true, { ownProcess: true })
	else await runBundle(root, adapter)
}
