import type { ChildProcess } from 'node:child_process'

import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { stripVTControlCharacters } from 'node:util'

const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

async function availablePort(exclude = new Set<number>()) {
	for (;;) {
		const listener = createServer()
		listener.listen(0, '127.0.0.1')
		await once(listener, 'listening')
		const address = listener.address()
		if (!address || typeof address === 'string') throw new Error('Expected a TCP address')
		const port = address.port
		await new Promise((done) => listener.close(done))
		if (!exclude.has(port)) return port
	}
}

/** Espera a que el registro lleve `quiet` milisegundos sin cambiar, como mucho 30 segundos. */
async function quietLog(logs: () => string, quiet: number) {
	const deadline = Date.now() + 30_000
	for (let previous = logs(), since = Date.now(); Date.now() - since < quiet && Date.now() < deadline; await delay(100)) {
		if (logs() !== previous) [previous, since] = [logs(), Date.now()]
	}
}

function signalGroup(pid: number, signal: NodeJS.Signals) {
	try {
		process.kill(-pid, signal)
	} catch (error) {
		if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ESRCH') throw error
	}
}

/** Detiene únicamente el árbol del proceso iniciado por este helper. */
export async function stopProcess(child: ChildProcess) {
	if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
	const closed = once(child, 'close').catch(() => undefined)
	if (process.platform === 'win32') {
		await new Promise<void>((done) => execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 10_000 }, () => done()))
		if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
	} else {
		// SIGTERM lets the server close its database and finish what it writes; whatever is left of its group is killed.
		signalGroup(child.pid, 'SIGTERM')
		await Promise.race([closed, delay(5_000)])
		signalGroup(child.pid, 'SIGKILL')
	}
	let timer: NodeJS.Timeout | undefined
	try {
		await Promise.race([
			closed,
			new Promise((done) => {
				timer = setTimeout(done, 10_000)
				timer.unref()
			}),
		])
	} finally {
		clearTimeout(timer)
	}
}

/** El mensaje de Meeko o el código de Node y Bun cuando otro proceso tiene el puerto. */
const PORT_TAKEN = /EADDRINUSE|ya est(?:á|án) en uso/

interface ServerOptions {
	/** Carpeta del proyecto, en la que se ejecuta. */
	root: string
	/** Variables que se añaden a las del proceso; `undefined` quita una. */
	env?: Readonly<Record<string, string | undefined>>
	/** Ruta que tiene que responder bien para darlo por iniciado. */
	path?: string
	/** Puerto fijo; sin él se elige uno libre, y otro si alguien lo toma antes. */
	port?: number
	/** Milisegundos sin escribir nada en el registro antes de darlo por iniciado. */
	quiet?: number
	/** Vida máxima del proceso, en milisegundos. */
	timeout?: number
	startupTimeout?: number
}

interface DevServerOptions extends ServerOptions {
	/** Ruta de `cli.js` de Meeko. */
	cli: string
}

/** Inicia meeko dev y confirma su puerto. */
export function startDevServer({ cli, ...options }: DevServerOptions) {
	return startServer(['--bun', cli, 'dev', options.root], options)
}

/**
 * Inicia con Bun un servidor de Meeko, `meeko dev` o la salida de `meeko build`, y espera a que responda.
 * El puerto queda libre desde que se elige hasta que el servidor escucha: si algo lo toma en medio, como
 * una conexión a PostgreSQL, vuelve a empezar en otro.
 */
export async function startServer(args: readonly string[], { root, env, path = '/', port, quiet = 0, timeout = 600_000, startupTimeout = 60_000 }: ServerOptions) {
	for (let attempt = 0; attempt < (port ? 1 : 3); attempt++) {
		const httpPort = port ?? (await availablePort())
		const hmrPort = await availablePort(new Set([httpPort]))
		const origin = `http://127.0.0.1:${httpPort}`
		const child = spawn('bun', args, {
			cwd: root,
			detached: process.platform !== 'win32',
			// PORTLESS=0: a test must not take over the address of the `meeko dev` that someone has open.
			env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=8192', PORTLESS: '0', ...env, PORT: String(httpPort), MEEKO_PORT: String(httpPort), MEEKO_HMR_PORT: String(hmrPort), MEEKO_EDITOR_BRIDGE: '0' },
			windowsHide: true,
			stdio: ['ignore', 'pipe', 'pipe'],
		})
		let logs = ''
		let spawnError: Error | undefined
		child.once('error', (error) => {
			spawnError = error
			logs += `\nthe server could not start: ${error.message}`
		})
		child.stdout.on('data', (chunk) => (logs += chunk))
		child.stderr.on('data', (chunk) => (logs += chunk))
		const lifetime = setTimeout(() => {
			logs += `\nthe server exceeded ${timeout} ms`
			void stopProcess(child)
		}, timeout)
		lifetime.unref()
		child.once('close', () => clearTimeout(lifetime))
		const stop = async () => {
			clearTimeout(lifetime)
			await stopProcess(child)
		}
		const started = Date.now()
		try {
			while (Date.now() - started < startupTimeout) {
				if (spawnError) throw new Error(`the server could not start: ${logs}`, { cause: spawnError })
				if (child.exitCode !== null || child.signalCode !== null) throw new Error(`the server exited: ${logs}`)
				// A response alone could belong to another process that won the port race.
				const output = stripVTControlCharacters(logs).replace(/\r\n/g, '\n')
				if (output.includes(`http://localhost:${httpPort}\n`) || output.includes(`${origin}\n`)) {
					try {
						if ((await fetch(new URL(path, origin), { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(10_000) })).ok) {
							await quietLog(() => logs, quiet)
							return { origin, child, logs: () => logs, stop }
						}
					} catch {
						/* Listening precedes route readiness. */
					}
				}
				await delay(100)
			}
			throw new Error(`the server startup timed out: ${logs}`)
		} catch (error) {
			await stop()
			if (!port && attempt < 2 && PORT_TAKEN.test(logs)) continue
			throw error
		}
	}
	throw new Error('the server could not start after all attempts')
}
