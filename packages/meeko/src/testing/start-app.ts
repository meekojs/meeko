import type { ChildProcess } from 'node:child_process'

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Longest wait for a server to answer, by default. */
const START_TIMEOUT_MS = 30_000
/** How long a server has to end after `SIGTERM`, and again after `SIGKILL`. */
const STOP_TIMEOUT_MS = 5_000
/** Longest tail of the output of a server that is kept. */
const LOG_LIMIT = 1_000_000
const POLL_MS = 50

/**
 * Opciones de {@link startApp}.
 *
 * @example
 * ```ts
 * const options: StartAppOptions = { path: "/health", env: { FEATURE: "1" } };
 * ```
 */
export interface StartAppOptions {
	/** Carpeta del proyecto, ya construido con `meeko build`. Por defecto, `process.cwd()`. */
	readonly root?: string
	/** Variables que se añaden a las del proceso; `undefined` quita una. Mandan sobre el `.env` del proyecto. */
	readonly env?: Readonly<Record<string, string | undefined>>
	/** Ruta que se consulta hasta que responde con un estado menor que 500. Por defecto, `/`. */
	readonly path?: string
	/** Tiempo máximo para responder, en milisegundos. Por defecto, 30 000. */
	readonly timeout?: number
}

/**
 * Una aplicación en marcha. Con `await using` se detiene al salir del bloque.
 *
 * @example
 * ```ts
 * import { startApp } from "@meekojs/meeko/testing";
 * await using app = await startApp();
 * const response = await fetch(app.origin);
 * ```
 */
export interface TestApp extends AsyncDisposable {
	/** Origen del servidor, como `http://127.0.0.1:53124`. */
	readonly origin: string
	/** Lo que el servidor ha escrito hasta ahora en su salida normal y de errores. */
	logs(): string
	/** Detiene el servidor y sus procesos hijos. Se puede llamar varias veces. */
	stop(): Promise<void>
}

/** Servers still running: a test process that ends or is interrupted must not leave them behind. */
const running = new Set<ChildProcess>()
const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const

/** Sends `signal` to the server and everything it started; `0` only asks whether any of it is alive. */
function signalTree(child: ChildProcess, signal: NodeJS.Signals | 0): boolean {
	if (child.pid === undefined) return false
	try {
		// The server leads its own process group, which `meeko preview` shares with Bun, Deno or wrangler.
		process.kill(process.platform === 'win32' ? child.pid : -child.pid, signal)
		return true
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === 'EPERM'
	}
}

const killAll = (): void => {
	for (const child of running) signalTree(child, 'SIGKILL')
}

function interrupted(signal: NodeJS.Signals): void {
	killAll()
	for (const name of signals) process.off(name, interrupted)
	// Without another listener the signal must still end the process.
	if (process.listenerCount(signal) === 0) process.kill(process.pid, signal)
}

function track(child: ChildProcess): void {
	if (running.size === 0) {
		process.on('exit', killAll)
		for (const name of signals) process.on(name, interrupted)
	}
	running.add(child)
}

function untrack(child: ChildProcess): void {
	running.delete(child)
	if (running.size > 0) return
	process.off('exit', killAll)
	for (const name of signals) process.off(name, interrupted)
}

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

async function gone(child: ChildProcess): Promise<boolean> {
	const deadline = Date.now() + STOP_TIMEOUT_MS
	while (signalTree(child, 0)) {
		if (Date.now() > deadline) return false
		await sleep(POLL_MS)
	}
	return true
}

async function stopTree(child: ChildProcess): Promise<void> {
	if (process.platform === 'win32') {
		// Windows has no process groups: taskkill walks the tree, while the parent is still there.
		if (child.pid !== undefined && child.exitCode === null) await once(spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true }), 'exit')
	} else signalTree(child, 'SIGTERM')
	if (!(await gone(child))) {
		signalTree(child, 'SIGKILL')
		if (!(await gone(child))) throw new Error(`El servidor (pid ${child.pid}) sigue vivo después de SIGKILL`)
	}
	child.stdout?.destroy()
	child.stderr?.destroy()
	untrack(child)
}

async function freePort(): Promise<number> {
	const server = createServer().listen(0, '127.0.0.1')
	await once(server, 'listening')
	const address = server.address()
	await new Promise((done) => server.close(done))
	if (!address || typeof address !== 'object') throw new Error('No se puede reservar un puerto en 127.0.0.1')
	return address.port
}

/**
 * Arranca la salida de `meeko build` de un proyecto con `meeko preview`, que respeta su adaptador, en
 * un puerto libre de `127.0.0.1`, y espera a que responda. Si el proceso termina o no responde a
 * tiempo, lanza un error con lo que ha escrito.
 *
 * @example
 * ```ts
 * import { startApp } from "@meekojs/meeko/testing";
 * const app = await startApp({ path: "/health" });
 * await app.stop();
 * ```
 */
export async function startApp(options: StartAppOptions = {}): Promise<TestApp> {
	const root = resolve(options.root ?? process.cwd())
	const timeout = options.timeout ?? START_TIMEOUT_MS
	const port = String(await freePort())
	const origin = `http://127.0.0.1:${port}`
	const url = new URL(options.path ?? '/', origin)
	const child = spawn(process.execPath, [fileURLToPath(new URL('../cli.js', import.meta.url)), 'preview', root], {
		cwd: root,
		env: { ...process.env, ...options.env, PORT: port, MEEKO_PORT: port, MEEKO_HOST: '127.0.0.1' },
		stdio: ['ignore', 'pipe', 'pipe'],
		detached: process.platform !== 'win32',
		windowsHide: true,
	})
	track(child)
	let logs = ''
	const record = (chunk: unknown): void => {
		logs = (logs + String(chunk)).slice(-LOG_LIMIT)
	}
	child.stdout.on('data', record)
	child.stderr.on('data', record)
	let ended: string | undefined
	child.once('error', (error) => {
		ended = error.message
	})
	// `close` comes after the last of the output, so the error below carries all of it.
	child.once('close', (code, signal) => {
		ended ??= signal ? `señal ${signal}` : `código ${code}`
	})
	let stopping: Promise<void> | undefined
	const stop = (): Promise<void> => (stopping ??= stopTree(child))

	const deadline = Date.now() + timeout
	let failure: string | undefined
	while (failure === undefined) {
		if (ended !== undefined) failure = `terminó sin responder (${ended})`
		else if (Date.now() >= deadline) failure = `no respondió en ${timeout} ms`
		else {
			const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) }).catch(() => undefined)
			await response?.body?.cancel()
			if (response && response.status < 500 && ended === undefined) return { origin, logs: () => logs, stop, [Symbol.asyncDispose]: stop }
			await sleep(POLL_MS)
		}
	}
	await stop()
	throw new Error(`La aplicación de ${root} ${failure} en ${url.href}.\n${logs || '(sin salida)'}`)
}
