// Serves with several processes that share a port, whatever starts them: `node:cluster` in the Node
// output and `child_process.fork` with SO_REUSEPORT in the Bun and Deno ones. The primary process
// never loads the application: it starts one worker first and then the rest, writes their warnings
// once, keeps the pages of `cache.memory` they share, picks the one that runs `server/tasks`, replaces the ones that crash and closes them
// all on SIGINT or SIGTERM. Runtime-neutral: it reads the `process` global that Node, Bun and Deno
// provide, and its caller passes how to start a worker.

import { clusterTasksEnv, setWarningSink, warnOnce } from './env'
import { setSharedPages, SharedPagesClient, SharedPagesStore } from './page-memory'

/** Marks the workers started here, as opposed to those of another cluster (PM2 in cluster mode). */
const workerEnv = 'MEEKO_CLUSTER_WORKER'
/** The port the first worker listens on, for the next ones: `0` gives each process another one. */
const portEnv = 'MEEKO_CLUSTER_PORT'
/** Wait before replacing a crashed worker; it doubles with each crash in a row. */
const restartDelayMs = 100
/** Longest wait before replacing a crashed worker. */
const maxRestartDelayMs = 30_000
/** A worker that serves this long resets the count of crashes in a row. */
const stableAfterMs = 30_000
/** The 10 s grace of `serveNode` for open responses, plus room to close the application. */
const defaultShutdownTimeout = 15_000

type WorkerMessage = { readonly meeko: 'ready'; readonly url: string } | { readonly meeko: 'warning'; readonly key: string; readonly message: string }
type PrimaryMessage = { readonly meeko: 'shutdown' }

/** The running application of one process. */
export interface ProcessServer {
	/** Local URL it listens on. */
	readonly url: string
	/** Closes it in order; another call returns the same close. */
	close(): Promise<void>
}

/** The running workers, in the primary process. */
export interface ProcessCluster extends ProcessServer {
	/** Number of processes that answer requests. */
	readonly workers: number
}

export interface ProcessClusterOptions {
	readonly workers?: number | 'auto' | undefined
	readonly onListening?: ((url: string, workers: number) => void) | undefined
	readonly shutdownTimeout?: number | undefined
}

/**
 * What the primary uses of a worker: a `ChildProcess` fits. Spelled out so that the declaration of this module, which
 * the components of a package reach through `@meekojs/meeko/internal`, needs no `@types/node`.
 */
export interface WorkerProcess {
	readonly pid?: number | undefined
	readonly connected: boolean
	kill(signal?: 'SIGKILL' | 'SIGTERM'): boolean
	send(message: unknown): boolean
	on(event: 'error', listener: (error: Error) => void): unknown
	on(event: 'message', listener: (message: unknown) => void): unknown
	on(event: 'exit', listener: (code: number | null, signal: string | null) => void): unknown
}

/** Starts a worker: this same program, with `env` added to its environment and an IPC channel. */
export type ForkWorker = (env: Readonly<Record<string, string>>) => WorkerProcess

/** Whether this process is a worker started by {@link servePrimary}. */
export function isWorkerProcess(): boolean {
	return process.env[workerEnv] === '1' && typeof process.send === 'function'
}

/** The processes of `workers`; `parallelism` is what `"auto"` means. */
export function workerCount(workers: number | 'auto' | undefined, parallelism: number): number {
	if (workers === undefined) return 1
	if (workers === 'auto') return parallelism
	if (!Number.isSafeInteger(workers) || workers < 1) throw new RangeError(`Invalid workers: ${String(workers)}`)
	return workers
}

function isWorkerMessage(message: unknown): message is WorkerMessage {
	if (!message || typeof message !== 'object') return false
	const { meeko, url, key, message: text } = message as Record<string, unknown>
	return (meeko === 'ready' && typeof url === 'string') || (meeko === 'warning' && typeof key === 'string' && typeof text === 'string')
}

/**
 * A worker: serves, tells the primary, and closes when the primary or a signal asks it to, or when
 * the primary is gone. `disconnect` closes the IPC channel, which keeps the process alive.
 */
export async function serveWorker<Server extends ProcessServer>(serve: () => Promise<Server>, disconnect: () => void): Promise<Server> {
	/** Sends to the primary; `false` without a channel to it. */
	const send = (message: object): boolean => {
		if (process.connected) process.send!(message)
		return process.connected
	}
	setWarningSink((key, message) => {
		if (!send({ meeko: 'warning', key, message } satisfies WorkerMessage)) console.warn(message)
	})
	const pages = new SharedPagesClient(send)
	setSharedPages(pages)
	let server: Server | undefined
	let stopRequested = false
	let stopping: Promise<void> | undefined
	// A request that arrives while the application starts is applied once it listens.
	const stop = (): void => {
		stopRequested = true
		stopping ??= server
			?.close()
			// The adapters report their own failures while closing.
			.catch(() => {})
			.finally(() => {
				if (process.connected) disconnect()
			})
	}
	process.on('message', (message: unknown) => {
		if ((message as Partial<PrimaryMessage> | undefined)?.meeko === 'shutdown') stop()
		else pages.receive(message)
	})
	// Ctrl+C reaches every process of the group. serveNode listens for one signal only: a second one
	// must not kill a worker in the middle of its close, which the primary times out instead.
	process.on('SIGINT', stop)
	process.on('SIGTERM', stop)
	// A primary killed without a signal leaves no orphan on the port; node:cluster exits by itself.
	process.on('disconnect', stop)
	try {
		server = await serve()
	} catch (error) {
		// The IPC channel keeps the process alive: without it the failure ends it.
		process.off('SIGINT', stop)
		process.off('SIGTERM', stop)
		if (process.connected) disconnect()
		throw error
	}
	if (stopRequested) stop()
	else send({ meeko: 'ready', url: server.url } satisfies WorkerMessage)
	return server
}

/**
 * Serves with {@link ProcessClusterOptions.workers} processes that listen on the same port with
 * SO_REUSEPORT, as the Bun and Deno outputs do: the kernel shares the connections out. Only Linux
 * balances them, so elsewhere it serves in this process and says so. `serve` receives the port of
 * the first worker, if it is not the first, and whether to share it.
 */
export async function serveReusePortWorkers<Server extends ProcessServer>(serve: (listen: { readonly port?: number; readonly reusePort: boolean }) => Promise<Server>, options: ProcessClusterOptions & { readonly fork: ForkWorker }): Promise<Server | ProcessCluster> {
	if (isWorkerProcess()) {
		const port = process.env[portEnv]
		// Not for the processes that the application starts.
		delete process.env[workerEnv]
		delete process.env[portEnv]
		return serveWorker(
			() => serve({ ...(port ? { port: Number(port) } : {}), reusePort: true }),
			() => {
				process.disconnect()
				// Whatever the application leaves open must not outlive its close.
				process.exit()
			},
		)
	}
	const workers = workerCount(options.workers, globalThis.navigator?.hardwareConcurrency ?? 1)
	const shutdownTimeout = shutdownTimeoutOf(options.shutdownTimeout)
	const shared = workers > 1 && process.platform === 'linux'
	if (workers > 1 && !shared) warnOnce('workers:reuse-port', '[meeko] server.workers necesita que el sistema reparta las conexiones de un puerto compartido (SO_REUSEPORT), que en las salidas de bun y deno sólo funciona en Linux: se sirve con un proceso.')
	if (shared) return servePrimary(options.fork, workers, shutdownTimeout, options.onListening)
	const server = await serve({ reusePort: false })
	options.onListening?.(server.url, 1)
	return server
}

/** Checks `shutdownTimeout` and gives its default. */
export function shutdownTimeoutOf(value: number | undefined): number {
	const timeout = value ?? defaultShutdownTimeout
	if (!Number.isFinite(timeout) || timeout < 0 || timeout > 2_147_483_647) throw new RangeError(`Invalid shutdownTimeout: ${timeout}`)
	return timeout
}

/** The primary: starts the workers with `fork` and resolves when all of them listen. */
export function servePrimary(fork: ForkWorker, workers: number, shutdownTimeout: number, onListening: ProcessClusterOptions['onListening']): Promise<ProcessCluster> {
	const live = new Set<WorkerProcess>()
	const restarts = new Set<NodeJS.Timeout>()
	const warned = new Set<string>()
	const pages = new SharedPagesStore()
	/** The worker that runs `server/tasks`; the next one started takes over when it ends. */
	let tasksWorker: WorkerProcess | undefined
	let serving = 0
	let listening = false
	let url = ''
	let crashes = 0
	let forced = false
	let closing: Promise<void> | undefined
	let allExited = (): void => {}
	const kill = (): void => {
		forced = true
		for (const worker of live) worker.kill('SIGKILL')
	}
	// A second signal while closing stops waiting.
	const onSignal = (): void => {
		if (closing) kill()
		else void close()
	}
	const close = (): Promise<void> =>
		(closing ??= (async () => {
			for (const timer of restarts) clearTimeout(timer)
			restarts.clear()
			if (live.size) {
				const exited = new Promise<void>((resolve) => (allExited = resolve))
				for (const worker of live) {
					if (worker.connected) worker.send({ meeko: 'shutdown' } satisfies PrimaryMessage)
					else worker.kill('SIGTERM')
				}
				const deadline = setTimeout(kill, shutdownTimeout)
				await exited
				clearTimeout(deadline)
			}
			process.off('SIGINT', onSignal)
			process.off('SIGTERM', onSignal)
			if (forced) process.exitCode = 1
		})())
	process.on('SIGINT', onSignal)
	process.on('SIGTERM', onSignal)
	return new Promise<ProcessCluster>((resolve, reject) => {
		const start = (): void => {
			const worker = fork({ [workerEnv]: '1', [clusterTasksEnv]: tasksWorker ? '0' : '1', ...(url ? { [portEnv]: new URL(url).port || '80' } : {}) })
			tasksWorker ??= worker
			live.add(worker)
			let ready = false
			let stable: NodeJS.Timeout | undefined
			worker.on('error', (error) => {
				// Without a PID it never started and has no 'exit'. Otherwise a send to a worker that just
				// exited failed, and its 'exit' follows.
				if (worker.pid === undefined) ended(error.message, error.message)
			})
			worker.on('message', (message: unknown) => {
				const reply = pages.receive(message)
				if (reply) worker.send(reply)
				if (!isWorkerMessage(message)) return
				if (message.meeko === 'warning') {
					if (warned.has(message.key)) return
					warned.add(message.key)
					console.warn(message.message)
					return
				}
				ready = true
				serving++
				url ||= message.url
				stable = setTimeout(() => (crashes = 0), stableAfterMs)
				stable.unref()
				if (listening || closing) return
				// The first worker proves the application starts; the rest start together.
				if (serving === 1) for (let index = 1; index < workers; index++) start()
				if (serving === workers) {
					listening = true
					onListening?.(url, workers)
					resolve({ url, workers, close })
				}
			})
			/** `reason` is how it ended, in the words of the failed start and of the log. */
			const ended = (reason: string, logged: string): void => {
				live.delete(worker)
				if (tasksWorker === worker) tasksWorker = undefined
				clearTimeout(stable)
				if (ready) serving--
				if (closing) {
					if (!live.size) allExited()
					return
				}
				if (!listening) {
					process.exitCode = 1
					const error = new Error(`A worker of server.workers exited (${reason}) before the application listened; its error is above`)
					void close().then(() => reject(error))
					return
				}
				const delay = Math.min(maxRestartDelayMs, restartDelayMs * 2 ** crashes)
				crashes++
				console.error(`[meeko] El proceso ${worker.pid} terminó (${logged}); arranca otro en ${delay} ms.`)
				const timer = setTimeout(() => {
					restarts.delete(timer)
					start()
				}, delay)
				restarts.add(timer)
			}
			worker.on('exit', (code, signal) => ended(signal ?? `code ${code}`, signal ?? `código ${code}`))
		}
		start()
	})
}
