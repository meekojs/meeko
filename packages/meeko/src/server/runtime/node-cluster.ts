// Multi-process mode of the Node output (`server.workers`): the workers of process-cluster.ts,
// forked with node:cluster, which share the listening port.

import type { ChildProcess } from 'node:child_process'

import cluster from 'node:cluster'
import { availableParallelism } from 'node:os'

import type { NodeServer } from '../../node'

import { isWorkerProcess, servePrimary, serveWorker, shutdownTimeoutOf, workerCount } from './process-cluster'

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
 * Las tareas de `server/tasks` (desde `2.0`) se ejecutan en uno solo de los hijos.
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
	if (cluster.isWorker && isWorkerProcess()) return serveWorker(serve, () => cluster.worker!.disconnect())
	const workers = workerCount(options.workers, availableParallelism())
	const shutdownTimeout = shutdownTimeoutOf(options.shutdownTimeout)
	if (workers > 1 && !cluster.isWorker) return servePrimary(forkWorker, workers, shutdownTimeout, options.onListening)
	const server = await serve()
	options.onListening?.(server.url, 1)
	return server
}

function forkWorker(env: Readonly<Record<string, string>>): ChildProcess {
	const worker = cluster.fork(env)
	// The primary listens to the process itself; the worker repeats its errors.
	worker.on('error', () => {})
	return worker.process
}
