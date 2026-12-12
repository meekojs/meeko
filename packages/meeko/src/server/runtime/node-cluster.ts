// Multi-process mode of the Node output (`server.workers`). The primary process forks workers with
// node:cluster, which share the listening port. It never loads the application: it starts the
// workers one first and then the rest, writes their warnings once, replaces the ones that crash
// and closes them all on SIGINT or SIGTERM.

import type { Worker } from 'node:cluster'

import cluster from 'node:cluster'
import { availableParallelism } from 'node:os'

import type { NodeServer } from '../../node'

import { setWarningSink } from './env'
import { setSharedPages, SharedPagesClient, SharedPagesStore } from './page-memory'

/** Marks the workers forked here, as opposed to those of another cluster (PM2 in cluster mode). */
const workerEnv = 'MEEKO_CLUSTER_WORKER'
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

/**
 * Opciones de {@link serveNodeCluster}.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * import type { NodeClusterOptions } from "@meekojs/meeko/node";
 *
 * const options: NodeClusterOptions = {
 *   workers: "auto",
 *   onListening: (url, workers) => console.log(`${url} (${workers} procesos)`),
 * };
 * ```
 */
export interface NodeClusterOptions {
	/**
	 * Procesos que atienden las peticiones: un entero positivo o `"auto"`, uno por núcleo disponible
	 * (`os.availableParallelism()`). Por defecto, 1: la aplicación se sirve en este proceso, sin
	 * `node:cluster`.
	 */
	readonly workers?: number | 'auto'
	/**
	 * Se llama una vez cuando la aplicación escucha, con su URL y el número de procesos: con varios,
	 * en el proceso primario y cuando todos escuchan. Nunca en los procesos hijos.
	 */
	readonly onListening?: (url: string, workers: number) => void
	/**
	 * Milisegundos que el proceso primario espera a que los hijos cierren tras `SIGINT` o `SIGTERM`
	 * antes de terminarlos con `SIGKILL`. Por defecto, 15 000: los 10 000 de gracia de `serveNode` y
	 * margen para cerrar la aplicación.
	 */
	readonly shutdownTimeout?: number
}

/**
 * Procesos en marcha que devuelve {@link serveNodeCluster} en el proceso primario.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * const running = await serveNodeCluster(serve, { workers: 4 });
 * if ("workers" in running) console.log(`${running.workers} procesos en ${running.url}`);
 * ```
 */
export interface NodeCluster {
	/** URL local en la que escuchan. */
	readonly url: string
	/** Número de procesos que atienden las peticiones. */
	readonly workers: number
	/** Cierra los procesos como `SIGTERM` y espera a que terminen. */
	close(): Promise<void>
}

/**
 * Sirve una aplicación con varios procesos de Node que comparten el puerto (`node:cluster`), como
 * hace `meeko start` con `server.workers`. En el proceso primario arranca un hijo y, cuando
 * escucha, los demás; cada hijo ejecuta `serve`. El primario no carga la aplicación:
 *
 * - escribe una sola vez cada aviso de `[meeko]` de los hijos (como el de `LocalSocketPubSub` o el
 *   de `rateLimit` en memoria), en lugar de uno por proceso;
 * - guarda desde `2.0` las copias de `cache.memory` de todos: una página que otro hijo ya renderizó
 *   con el mismo `cache.etag` no se vuelve a renderizar (hasta 1 MiB por página);
 * - si un hijo termina antes de que escuchen todos, cierra los demás y rechaza con código de salida
 *   1, como un arranque fallido con un proceso; si termina después, arranca otro tras una espera
 *   que se duplica con cada fallo seguido (de 100 ms a 30 s);
 * - ante `SIGINT` o `SIGTERM`, pide a cada hijo que cierre de forma ordenada, espera
 *   `shutdownTimeout` y termina con `SIGKILL` los que sigan; una segunda señal los termina ya.
 *
 * El resto del estado en memoria (sesiones de `MemorySessionStore`, `LocalSocketPubSub`, contadores
 * de `rateLimit` sin store) es de cada proceso. Con `workers: 1`, o
 * dentro de un cluster ajeno (PM2 en modo cluster), sirve en este proceso como `serve()`.
 *
 * @param serve Arranca la aplicación en un proceso, normalmente con `serveNode`.
 * @param options Número de procesos, aviso de arranque y espera del cierre.
 * @returns El servidor de `serve` en un hijo o con un proceso; los procesos en marcha en el primario.
 * @throws {RangeError} Si `workers` o `shutdownTimeout` no son válidos.
 * @throws {Error} Si un proceso termina antes de que la aplicación escuche.
 * @since 1.18.0
 * @example
 * ```ts
 * import { serveNode, serveNodeCluster } from "@meekojs/meeko/node";
 *
 * await serveNodeCluster(async () => serveNode(await createApp(), { port: 3000, handleSignals: true }), {
 *   workers: "auto",
 *   onListening: (url, workers) => console.log(`${url} (${workers} procesos)`),
 * });
 * ```
 */
export async function serveNodeCluster(serve: () => Promise<NodeServer>, options: NodeClusterOptions = {}): Promise<NodeServer | NodeCluster> {
	if (cluster.isWorker && process.env[workerEnv] === '1') return serveWorker(serve)
	const workers = workerCount(options.workers)
	const shutdownTimeout = options.shutdownTimeout ?? defaultShutdownTimeout
	if (!Number.isFinite(shutdownTimeout) || shutdownTimeout < 0 || shutdownTimeout > 2_147_483_647) {
		throw new RangeError(`Invalid shutdownTimeout: ${shutdownTimeout}`)
	}
	if (workers === 1 || cluster.isWorker) {
		const server = await serve()
		options.onListening?.(server.url, 1)
		return server
	}
	return servePrimary(workers, shutdownTimeout, options.onListening)
}

function workerCount(workers: number | 'auto' | undefined): number {
	if (workers === undefined) return 1
	if (workers === 'auto') return availableParallelism()
	if (!Number.isSafeInteger(workers) || workers < 1) throw new RangeError(`Invalid workers: ${String(workers)}`)
	return workers
}

function isWorkerMessage(message: unknown): message is WorkerMessage {
	if (!message || typeof message !== 'object') return false
	const { meeko, url, key, message: text } = message as Record<string, unknown>
	return (meeko === 'ready' && typeof url === 'string') || (meeko === 'warning' && typeof key === 'string' && typeof text === 'string')
}

/** A child: serves, tells the primary, and closes when the primary or a signal asks it to. */
async function serveWorker(serve: () => Promise<NodeServer>): Promise<NodeServer> {
	const worker = cluster.worker!
	setWarningSink((key, message) => {
		if (worker.isConnected()) worker.send({ meeko: 'warning', key, message } satisfies WorkerMessage)
		else console.warn(message)
	})
	const pages = new SharedPagesClient((message) => {
		if (worker.isConnected()) worker.send(message)
		return worker.isConnected()
	})
	setSharedPages(pages)
	let server: NodeServer | undefined
	let stopRequested = false
	let stopping: Promise<void> | undefined
	// A request that arrives while the application starts is applied once it listens.
	const stop = (): void => {
		stopRequested = true
		stopping ??= server
			?.close()
			// serveNode reports its own failures while closing.
			.catch(() => {})
			.finally(() => {
				if (worker.isConnected()) worker.disconnect()
			})
	}
	worker.on('message', (message: unknown) => {
		if ((message as Partial<PrimaryMessage> | undefined)?.meeko === 'shutdown') stop()
		else pages.receive(message)
	})
	// Ctrl+C reaches every process of the group. serveNode listens for one signal only: a second one
	// must not kill a worker in the middle of its close, which the primary times out instead.
	process.on('SIGINT', stop)
	process.on('SIGTERM', stop)
	try {
		server = await serve()
	} catch (error) {
		// The IPC channel keeps the process alive: without it the failure ends it.
		process.off('SIGINT', stop)
		process.off('SIGTERM', stop)
		worker.disconnect()
		throw error
	}
	if (stopRequested) stop()
	else worker.send({ meeko: 'ready', url: server.url } satisfies WorkerMessage)
	return server
}

function servePrimary(workers: number, shutdownTimeout: number, onListening: NodeClusterOptions['onListening']): Promise<NodeCluster> {
	const live = new Set<Worker>()
	const restarts = new Set<NodeJS.Timeout>()
	const warned = new Set<string>()
	const pages = new SharedPagesStore()
	let serving = 0
	let listening = false
	let url = ''
	let crashes = 0
	let forced = false
	let closing: Promise<void> | undefined
	let allExited = (): void => {}
	const kill = (): void => {
		forced = true
		for (const worker of live) worker.process.kill('SIGKILL')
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
					if (worker.isConnected()) worker.send({ meeko: 'shutdown' } satisfies PrimaryMessage)
					else worker.process.kill('SIGTERM')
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
	return new Promise<NodeCluster>((resolve, reject) => {
		const fork = (): void => {
			const worker = cluster.fork({ [workerEnv]: '1' })
			live.add(worker)
			let ready = false
			let stable: NodeJS.Timeout | undefined
			// A send to a worker that just exited fails here; its 'exit' event follows.
			worker.on('error', () => {})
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
				if (serving === 1) for (let index = 1; index < workers; index++) fork()
				if (serving === workers) {
					listening = true
					onListening?.(url, workers)
					resolve({ url, workers, close })
				}
			})
			worker.on('exit', (code, signal) => {
				live.delete(worker)
				clearTimeout(stable)
				if (ready) serving--
				if (closing) {
					if (!live.size) allExited()
					return
				}
				if (!listening) {
					process.exitCode = 1
					const error = new Error(`A worker of server.workers exited (${signal ?? `code ${code}`}) before the application listened; its error is above`)
					void close().then(() => reject(error))
					return
				}
				const delay = Math.min(maxRestartDelayMs, restartDelayMs * 2 ** crashes)
				crashes++
				console.error(`[meeko] El proceso ${worker.process.pid} terminó (${signal ?? `código ${code}`}); arranca otro en ${delay} ms.`)
				const timer = setTimeout(() => {
					restarts.delete(timer)
					fork()
				}, delay)
				restarts.add(timer)
			})
		}
		fork()
	})
}
