import type { IncomingHttpHeaders, IncomingMessage, Server, ServerResponse } from 'node:http'

import { randomUUID } from 'node:crypto'
import { open, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import type { ServerApp } from './server/runtime/app'
import type { AssetManifest, AssetReader } from './server/runtime/assets'
import type { NodeWebSocketServer } from './server/runtime/node-websocket'
import type { ServerPlatform } from './server/runtime/platform'

import { errorResponse } from './server/contract-runtime'
import { ApiError, observeServerError } from './server/errors'
import { assetResponse, etagMatches, findAsset } from './server/runtime/assets'
import { publicOriginOf, requestTargetUrl, setSocketAddress, trustProxyOf } from './server/runtime/env'
import { hasRepeatedHost, nodePublicOrigin, receivedOrigin } from './server/runtime/node-upgrade'
import { attachNodeWebSocketServer } from './server/runtime/node-websocket'
import { PageMemory } from './server/runtime/page-memory'
import { handleProcessErrors } from './server/runtime/process-errors'
import { adapterOrigins } from './server/runtime/public-origins'

export { serveNodeCluster } from './server/runtime/node-cluster'
export type { NodeCluster, NodeClusterOptions } from './server/runtime/node-cluster'
export { attachNodeWebSocketServer } from './server/runtime/node-websocket'
export type { NodeWebSocketOptions, NodeWebSocketServer } from './server/runtime/node-websocket'
export { createNodeSocketUpgradeHandler } from './server/runtime/node-upgrade'
export type { NodeAcceptedSocket, NodeSocketUpgradeOptions } from './server/runtime/node-upgrade'

/**
 * Opciones de {@link toNodeListener}.
 *
 * @example
 * ```ts
 * import type { NodeListenerOptions } from "@meekojs/meeko/node";
 *
 * const options: NodeListenerOptions = {
 *   publicOrigin: "https://example.com",
 *   onError: (error, requestId) => console.error("[node]", requestId, error),
 * };
 * ```
 */
export interface NodeListenerOptions {
	/** Recibe los fallos no capturados del handler o del stream de respuesta con un ID de correlación. */
	onError?: (error: unknown, requestId: string) => void
	/**
	 * Origen público con el que se construyen las URL de las peticiones en lugar de la cabecera
	 * `Host`, por ejemplo `https://example.com` tras un proxy TLS. Desde `2.19`, también una función
	 * que da el de cada petición: debe comprobar el host, y con `undefined` se responde `421`. Con
	 * ella, una petición con varias cabeceras `Host` recibe `400`.
	 */
	publicOrigin?: string | ((incoming: IncomingMessage) => string | undefined)
}

/** Node's headers as `Request` takes them: it already joins the repeated ones, except `set-cookie`. */
function requestHeaders(headers: IncomingHttpHeaders): Record<string, string> {
	const cookies = headers['set-cookie']
	return (cookies ? { ...headers, 'set-cookie': cookies.join(', ') } : headers) as Record<string, string>
}

function nodeResponseHeaders(headers: Headers): Record<string, string | string[]> {
	const result: Record<string, string | string[]> = {}
	headers.forEach((value, name) => {
		result[name] = value
	})
	const cookies = headers.getSetCookie()
	if (cookies.length) result['set-cookie'] = cookies
	return result
}

async function sendError(outgoing: ServerResponse, method: string | undefined, error: unknown, requestId: string): Promise<void> {
	const response = errorResponse(error, requestId)
	outgoing.writeHead(response.status, nodeResponseHeaders(response.headers))
	outgoing.end(method === 'HEAD' ? undefined : await response.text())
}

/**
 * Adapta un handler Fetch portable al callback del servidor HTTP de Node 24. Envía por separado
 * varias cabeceras `Set-Cookie`, cancela el cuerpo si el cliente se desconecta y trata un
 * request-target que empieza por `//` como ruta del origen propio.
 *
 * @param handler Handler Fetch, como `app.fetch`.
 * @param options Origen público y observador de errores.
 * @returns El listener para `http.createServer`.
 * @throws {TypeError} Si `publicOrigin` no es una URL HTTP(S).
 * @example
 * ```ts
 * import { createServer } from "node:http";
 * import { toNodeListener } from "@meekojs/meeko/node";
 *
 * const server = createServer(toNodeListener((request) => app.fetch(request), { publicOrigin: "https://example.com" }));
 * server.listen(3000);
 * ```
 */
export function toNodeListener(handler: (request: Request) => Promise<Response> | Response, options: NodeListenerOptions = {}): (request: IncomingMessage, response: ServerResponse) => void {
	const configured = options.publicOrigin
	const publicOrigin = typeof configured === 'string' && configured ? publicOriginOf(configured) : undefined
	return (incoming, outgoing) => {
		let responseRequestId: string | undefined
		void (async () => {
			// The signal is created on first read: undici registers a listener and a
			// FinalizationRegistry entry per signal, which costs CPU and memory on every request.
			let aborted = false
			let controller: AbortController | undefined
			let onAbort: (() => void) | undefined
			const abort = () => {
				if (aborted) return
				aborted = true
				controller?.abort()
				onAbort?.()
			}
			incoming.once('aborted', abort)
			outgoing.once('close', abort)
			try {
				if (typeof configured === 'function' && hasRepeatedHost(incoming)) {
					await sendError(outgoing, incoming.method, new ApiError('INVALID_URL', 400), randomUUID())
					return
				}
				const origin = typeof configured === 'function' ? configured(incoming) : (publicOrigin ?? receivedOrigin(incoming, 'localhost'))
				if (origin === undefined) {
					// Any visitor can send another host: not an error to report.
					await sendError(outgoing, incoming.method, new ApiError('UNKNOWN_HOST', 421), randomUUID())
					return
				}
				let url: URL
				try {
					url = requestTargetUrl(incoming.url || '/', origin)
					if (publicOrigin && url.origin !== publicOrigin) throw new TypeError('Absolute request target outside publicOrigin')
				} catch {
					throw new ApiError('INVALID_URL', 400)
				}
				const method = incoming.method ?? 'GET'
				const hasBody = method !== 'GET' && method !== 'HEAD'
				const request = setSocketAddress(
					new Request(url, {
						method,
						headers: requestHeaders(incoming.headers),
						...(hasBody ? { body: Readable.toWeb(incoming) as ReadableStream<Uint8Array>, duplex: 'half' as const } : {}),
					}),
					incoming.socket.remoteAddress,
				)
				Object.defineProperty(request, 'signal', {
					configurable: true,
					get: () => {
						if (!controller) {
							controller = new AbortController()
							if (aborted) controller.abort()
						}
						return controller.signal
					},
				})
				const result = await handler(request)
				const candidateRequestId = result.headers.get('x-request-id')
				if (candidateRequestId && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidateRequestId)) {
					responseRequestId = candidateRequestId
				}
				// An unsent body may hold a file handle or a running producer.
				const discard = async (): Promise<void> => {
					await result.body?.cancel().catch(() => {})
				}
				if (aborted || outgoing.destroyed) {
					await discard()
					return
				}
				try {
					outgoing.writeHead(result.status, nodeResponseHeaders(result.headers))
				} catch (error) {
					await discard()
					throw error
				}
				if (method === 'HEAD' || !result.body) {
					await discard()
					outgoing.end()
					return
				}
				const reader = result.body.getReader()
				// A client that leaves while the producer is idle must still stop it.
				const cancelOnAbort = (): void => {
					void reader.cancel().catch(() => {})
				}
				onAbort = cancelOnAbort
				try {
					while (true) {
						if (aborted || outgoing.destroyed) {
							await reader.cancel()
							return
						}
						const chunk = await reader.read()
						if (chunk.done) break
						if (aborted || outgoing.destroyed) {
							await reader.cancel()
							return
						}
						// A client that reads slowly sets the pace: the next chunk waits until this one leaves the process.
						if (!outgoing.write(chunk.value) && !aborted && !outgoing.destroyed) await drained(outgoing)
					}
				} finally {
					onAbort = undefined
					reader.releaseLock()
				}
				if (!aborted && !outgoing.destroyed) outgoing.end()
			} finally {
				incoming.off('aborted', abort)
				outgoing.off('close', abort)
			}
		})().catch(async (error: unknown) => {
			const requestId = responseRequestId ?? randomUUID()
			observeServerError(error, requestId, options.onError)
			if (outgoing.destroyed) return
			const reportSecondary = (failure: unknown): void => {
				if (!Object.is(failure, error)) observeServerError(failure, requestId, options.onError)
			}
			const destroySafely = (cause: unknown): void => {
				try {
					outgoing.destroy(cause instanceof Error ? cause : undefined)
				} catch (destroyError) {
					if (!Object.is(destroyError, error) && !Object.is(destroyError, cause)) {
						observeServerError(destroyError, requestId, options.onError)
					}
				}
			}
			if (outgoing.headersSent) {
				destroySafely(error)
				return
			}
			try {
				await sendError(outgoing, incoming.method, error, requestId)
			} catch (failure) {
				reportSecondary(failure)
				destroySafely(failure)
			}
		})
	}
}

/** Resolves when `outgoing` accepts more data, or when it closes. */
function drained(outgoing: ServerResponse): Promise<void> {
	return new Promise((resolve) => {
		const done = (): void => {
			outgoing.off('drain', done)
			outgoing.off('close', done)
			resolve()
		}
		outgoing.once('drain', done)
		outgoing.once('close', done)
	})
}

/**
 * Opciones de {@link createNodeAssetReader}.
 *
 * @example
 * ```ts
 * import type { NodeAssetReaderOptions } from "@meekojs/meeko/node";
 *
 * const options: NodeAssetReaderOptions = { root: ".meeko/output/node/client", assets: manifest.assets ?? {} };
 * ```
 */
export interface NodeAssetReaderOptions {
	/** Carpeta que contiene los archivos listados en `assets`. */
	readonly root: string
	/** Manifiesto de los archivos públicos. */
	readonly assets: AssetManifest
	/**
	 * Bytes de archivos pequeños (hasta 64 KiB cada uno) que el proceso guarda en memoria tras
	 * leerlos, los usados más recientemente. Por defecto, 8 MiB; `0` los lee del disco en cada petición.
	 *
	 * @since 2.0.0
	 */
	readonly maxMemoryBytes?: number
}

/**
 * Largest file kept in memory, the size of one chunk of a file stream. Opening, reading and closing
 * one this small costs more than the rest of its response.
 */
const maxMemoryAssetBytes = 64 * 1024
const defaultAssetMemoryBytes = 8 * 1024 * 1024

/**
 * Sirve desde el disco sólo los archivos del build listados en el manifiesto, en streaming y con
 * `ETag`, `HEAD` y `304`. Cualquier otra ruta devuelve `null` y nunca se lee. Desde `2.0`, los
 * archivos de hasta 64 KiB se sirven desde memoria tras la primera lectura: son los del build, así
 * que sustituirlos exige reiniciar el proceso, como ya exigía su manifiesto.
 *
 * @param options Carpeta, manifiesto de archivos y límite de memoria.
 * @returns El lector de archivos.
 * @throws {RangeError} Si `maxMemoryBytes` no es un entero mayor o igual que cero.
 * @example
 * ```ts
 * import { fileURLToPath } from "node:url";
 * import { createServerApp } from "@meekojs/meeko/server";
 * import { createNodeAssetReader } from "@meekojs/meeko/node";
 *
 * const root = fileURLToPath(new URL("./client/", import.meta.url));
 * const app = await createServerApp({
 *   manifest, load, runtime, production: true,
 *   assets: createNodeAssetReader({ root, assets: manifest.assets ?? {} }),
 * });
 * ```
 */
export function createNodeAssetReader(options: NodeAssetReaderOptions): AssetReader {
	const maxBytes = options.maxMemoryBytes ?? defaultAssetMemoryBytes
	if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError(`Invalid maxMemoryBytes: ${maxBytes}`)
	const memory = new PageMemory<Buffer<ArrayBuffer>>({ maxEntries: Number.POSITIVE_INFINITY, maxBytes })
	return {
		async get(pathname, request) {
			const record = findAsset(options.assets, pathname, request)
			if (!record) return null
			if (request.method === 'HEAD' || etagMatches(request.headers.get('if-none-match'), record.etag)) {
				return assetResponse(record, request, () => null)
			}
			const stored = memory.get(pathname, record.etag)
			if (stored) return assetResponse(record, request, () => stored.body)
			// Keys come from the build manifest, never from the request.
			const file = join(options.root, ...pathname.split('/').filter(Boolean).map(decodeURIComponent))
			if (record.size <= Math.min(maxMemoryAssetBytes, maxBytes)) {
				const body = await readFile(file)
				// A file replaced since the build is answered as read, never kept.
				if (body.byteLength === record.size) memory.set(pathname, { etag: record.etag, body, bytes: body.byteLength, headers: [], writes: [] })
				return assetResponse(record, request, () => body)
			}
			const handle = await open(file, 'r')
			return assetResponse(record, request, () => Readable.toWeb(handle.createReadStream()) as ReadableStream<Uint8Array>)
		},
	}
}

/**
 * Opciones de {@link serveNode}.
 *
 * @example
 * ```ts
 * import type { ServeNodeOptions } from "@meekojs/meeko/node";
 *
 * const options: ServeNodeOptions = {
 *   host: process.env.MEEKO_HOST ?? "127.0.0.1",
 *   port: Number(process.env.MEEKO_PORT ?? 4173),
 *   publicOrigin: process.env.MEEKO_PUBLIC_ORIGIN,
 *   handleSignals: true,
 *   shutdownTimeout: 5_000,
 * };
 * ```
 */
export interface ServeNodeOptions {
	/** Interfaz en la que escucha. Por defecto, `127.0.0.1`; use `0.0.0.0` para aceptar tráfico remoto. */
	readonly host?: string
	/** Puerto; 4173 por defecto y `0` elige uno libre. */
	readonly port?: number
	/** Sustituye al `publicOrigin` de la aplicación en las comprobaciones de Origin de HTTP y Socket. */
	readonly publicOrigin?: string
	/** Plataforma que recibe cada petición. Por defecto, Node con `process.env`. */
	readonly platform?: ServerPlatform
	/** Observador de errores; por defecto, el de la aplicación. */
	readonly onError?: (error: unknown, requestId: string) => void
	/**
	 * Cierra de forma ordenada ante `SIGINT` y `SIGTERM`. Desde `1.3`, también aplica la política
	 * `processErrors` de `server/runtime.ts` a las promesas rechazadas sin manejar y a las
	 * excepciones no capturadas del proceso (véase `handleProcessErrors`).
	 */
	readonly handleSignals?: boolean
	/**
	 * Milisegundos que las respuestas abiertas, como un stream, pueden seguir tras `close()` antes de
	 * cortar sus conexiones. Por defecto, 10 000.
	 */
	readonly shutdownTimeout?: number
}

/**
 * Servidor Node en marcha que devuelve {@link serveNode}.
 *
 * @example
 * ```ts
 * const node = await serveNode(app, { port: 0 });
 * console.log(`Escuchando en ${node.url}`);
 * await node.close();
 * ```
 */
export interface NodeServer {
	/** Servidor HTTP de Node. */
	readonly server: Server
	/** URL local en la que escucha. */
	readonly url: string
	/** Cierra los peers de Socket con `1001` y HTTP, espera las tareas en segundo plano y cierra la aplicación. */
	close(): Promise<void>
}

/** Tracks background work so a graceful shutdown can wait for it. */
function createNodePlatform(onError?: (error: unknown) => void): ServerPlatform<NodeJS.ProcessEnv> & { settle(): Promise<void> } {
	const pending = new Set<Promise<unknown>>()
	return {
		name: 'node',
		env: process.env,
		waitUntil(promise) {
			const tracked: Promise<unknown> = Promise.resolve(promise)
				.catch((error: unknown) => onError?.(error))
				.finally(() => pending.delete(tracked))
			pending.add(tracked)
		},
		async settle() {
			while (pending.size) await Promise.allSettled([...pending])
		},
	}
}

function urlHost(host: string): string {
	const visible = host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host
	return visible.includes(':') ? `[${visible}]` : visible
}

/**
 * Sirve una aplicación de Meeko con el servidor HTTP de Node, incluidos sus canales Socket (con
 * `ws`). Si el servidor arranca pero falla la conexión de Socket, libera el puerto y cierra la
 * aplicación antes de propagar el error.
 *
 * @param app Aplicación de `createServerApp`.
 * @param options Dirección, origen público, señales y cierre.
 * @returns El servidor en marcha.
 * @throws {TypeError} Si `MEEKO_TRUST_PROXY` del entorno de la plataforma no es válida o la aplicación
 * tiene `publicOrigins` y `publicOrigin` no está entre ellos.
 * @example
 * ```ts
 * import { createServerApp } from "@meekojs/meeko/server";
 * import { serveNode } from "@meekojs/meeko/node";
 *
 * const app = await createServerApp({ manifest, load, runtime, production: true });
 * const server = await serveNode(app, { host: "0.0.0.0", port: 3000, publicOrigin: "https://example.com", handleSignals: true });
 * console.log(server.url);
 * ```
 * @see https://meekojs.com/docs/framework#build-despliegue-y-verificación
 */
export async function serveNode(app: ServerApp, options: ServeNodeOptions = {}): Promise<NodeServer> {
	const host = options.host ?? '127.0.0.1'
	const port = options.port ?? 4173
	if (!Number.isSafeInteger(port) || port < 0 || port > 65535) throw new RangeError(`Invalid port: ${port}`)
	const shutdownTimeout = options.shutdownTimeout ?? 10_000
	if (!Number.isFinite(shutdownTimeout) || shutdownTimeout < 0 || shutdownTimeout > 2_147_483_647) {
		throw new RangeError(`Invalid shutdownTimeout: ${shutdownTimeout}`)
	}
	const report = options.onError ?? ((error: unknown, requestId: string) => app.reportError(error, requestId))
	const nodePlatform = createNodePlatform((error) => report(error, randomUUID()))
	const platform = options.platform ?? nodePlatform
	// The environment of each request: a mistyped MEEKO_TRUST_PROXY stops startup, not every request.
	trustProxyOf(platform.env)
	const { origin, origins } = adapterOrigins(app, options.publicOrigin)
	// Resolved before the Request exists: changing its URL afterwards would copy it, signal included.
	const publicOrigin = origins ? nodePublicOrigin(origins, platform) : origin
	const server = createServer(
		toNodeListener((request) => app.fetch(request, platform), {
			onError: report,
			...(publicOrigin ? { publicOrigin } : {}),
		}),
	)
	let socketServer: NodeWebSocketServer | undefined
	let url: string
	try {
		await new Promise<void>((done, fail) => {
			server.once('error', fail)
			server.listen(port, host, () => {
				server.off('error', fail)
				done()
			})
		})
		const address = server.address()
		const actualPort = address && typeof address !== 'string' ? address.port : port
		url = `http://${urlHost(host)}:${actualPort}`
		if (app.socket) {
			socketServer = attachNodeWebSocketServer({
				server,
				hub: app.socket.hub,
				publicOrigin: publicOrigin ?? url,
				pathnamePrefix: app.socket.pathnamePrefix,
				...(app.socket.maxMessageBytes === undefined ? {} : { maxMessageBytes: app.socket.maxMessageBytes }),
				onError: (error) => report(error, randomUUID()),
			})
		}
	} catch (error) {
		// A partial start must not keep the port bound or the application open.
		if (server.listening) {
			server.closeAllConnections()
			await new Promise<void>((done) => server.close(() => done()))
		}
		try {
			await app.close()
		} catch (cleanupError) {
			report(cleanupError, randomUUID())
		}
		throw error
	}
	let closing: Promise<void> | undefined
	let releaseProcessErrors = (): void => {}
	const onSignal = (): void => {
		void close().catch(() => {})
	}
	const close = (): Promise<void> => {
		closing ??= (async () => {
			if (options.handleSignals) {
				process.off('SIGINT', onSignal)
				process.off('SIGTERM', onSignal)
			}
			const failures: unknown[] = []
			// Both at once: nothing new connects while the peers of Socket answer their close.
			const httpClosed = new Promise<void>((done, fail) => {
				// Open responses get a grace period; then their connections are cut.
				const deadline = setTimeout(() => server.closeAllConnections(), shutdownTimeout)
				server.close((error) => {
					clearTimeout(deadline)
					if (error) fail(error)
					else done()
				})
			})
			// Its step reports the failure, also when it comes before the peers have closed.
			httpClosed.catch(() => {})
			const steps: Array<() => Promise<unknown>> = [
				() => socketServer?.close() ?? Promise.resolve(),
				() => httpClosed,
				() => nodePlatform.settle(),
				() => app.close(),
			]
			for (const step of steps) {
				try {
					await step()
				} catch (error) {
					failures.push(error)
					report(error, randomUUID())
				}
			}
			// Failures while closing are still reported; the listeners leave with the server.
			releaseProcessErrors()
			if (failures.length) throw failures[0]
		})()
		return closing
	}
	if (options.handleSignals) {
		process.once('SIGINT', onSignal)
		process.once('SIGTERM', onSignal)
		// The server owns the process: its rejections and exceptions follow `processErrors`. The
		// shutdown deadline leaves room for the grace period of open responses.
		releaseProcessErrors = handleProcessErrors(app, {
			close,
			shutdownTimeout: Math.min(shutdownTimeout + 5_000, 2_147_483_647),
			...(options.onError ? { onError: options.onError } : {}),
		})
	}
	return { server, url, close }
}
