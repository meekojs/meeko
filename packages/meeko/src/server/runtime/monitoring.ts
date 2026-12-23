import type { ErrorDescription } from '../../shared/monitoring'
import type { ServerErrorInfo, ServerErrorObserver } from '../errors'
import type { PerformanceMetric, PerformanceReport } from './performance-histogram'

import { describeError, MAX_ERROR_MESSAGE_LENGTH, MAX_ERROR_NAME_LENGTH, MAX_ERROR_STACK_LENGTH, truncate } from '../../shared/monitoring'
import { envString, warnOnce } from './env'
import { performanceBucket } from './performance-histogram'

/** Variables that turn monitoring on: both or neither. */
export const MONITORING_URL_ENV = 'MEEKO_MONITORING_URL'
export const MONITORING_KEY_ENV = 'MEEKO_MONITORING_KEY'
export const MONITORING_RELEASE_ENV = 'MEEKO_MONITORING_RELEASE'

const DEFAULT_FLUSH_DELAY_MS = 2000
const DEFAULT_TIMEOUT_MS = 5000
const DEFAULT_MAX_PENDING = 50
/** How long measures are added up before they travel; below the 30 seconds a Worker stays alive. */
const MEASURE_DELAY_MS = 20_000
/** Distinct routes and metrics a batch holds; the next one sends it at once. */
const MAX_MEASURED = 200
const MAX_PATH_LENGTH = 500
const FINGERPRINT_FRAMES = 5

/**
 * Un error agrupado por su huella dentro de un lote: las repeticiones suman `count` en vez de
 * enviarse otra vez.
 * @since 1.16.0
 * @example
 * ```ts
 * import type { ErrorReport } from "@meekojs/meeko/server";
 *
 * const isBrowserError = (report: ErrorReport) => report.kind === "client";
 * ```
 */
export interface ErrorReport {
	/**
	 * `"request"`: un fallo de una petición; `"client"`: uno del navegador; los demás, del proceso
	 * (véase `ServerErrorInfo`).
	 */
	readonly kind: 'request' | 'client' | ServerErrorInfo['kind']
	/** Nombre del error (`TypeError`) o el tipo del valor lanzado si no es un `Error`. */
	readonly name: string
	/** Mensaje, recortado a 1000 caracteres, sin la query ni el fragmento de sus URL ni direcciones de correo. Puede contener otros datos de la aplicación. */
	readonly message: string
	/** Pila, recortada a 8000 caracteres y limpiada como el mensaje, si la hay. */
	readonly stack?: string
	/** Huella estable entre despliegues: el nombre y los primeros marcos de la pila, sin líneas ni hashes. */
	readonly fingerprint: string
	/** ID de la última petición en la que ocurrió. */
	readonly requestId: string
	/** Ruta de la página, sin query ni fragmento, de un error del navegador. */
	readonly path?: string
	/** Veces que ocurrió en este lote. */
	readonly count: number
	/** Primera vez en este lote, en ISO 8601. */
	readonly firstSeen: string
	/** Última vez en este lote, en ISO 8601. */
	readonly lastSeen: string
}

/**
 * Cuerpo JSON que recibe el endpoint de monitorización en `POST`, con `Authorization: Bearer <key>`.
 * @since 1.16.0
 * @example
 * ```ts
 * import type { ErrorReportBatch } from "@meekojs/meeko/server";
 *
 * export async function receive(request: Request) {
 *   const batch = (await request.json()) as ErrorReportBatch;
 *   console.info(batch.app, batch.reports.length, batch.dropped);
 *   return new Response(null, { status: 202 });
 * }
 * ```
 */
export interface ErrorReportBatch {
	/** Versión del formato; hoy siempre `1`. */
	readonly version: 1
	/** Nombre de la aplicación que envía el lote. */
	readonly app: string
	/** `"production"` o `"development"`, u otro que pase el host. */
	readonly environment: string
	/** Versión o commit desplegado (`MEEKO_MONITORING_RELEASE`), si se conoce. */
	readonly release?: string
	/** Plataforma del servidor (`node`, `bun`, `deno`, `cloudflare`). */
	readonly platform?: string
	/** Errores descartados en este lote porque ya había `maxPending` huellas distintas. */
	readonly dropped: number
	/** Los errores del lote, uno por huella. Vacío si el lote sólo lleva medidas. */
	readonly reports: readonly ErrorReport[]
	/**
	 * Latencia y Web Vitals por ruta, si `MEEKO_MONITORING_SAMPLE` las activa o se llamó a `measure`.
	 * @since 2.0.0
	 */
	readonly performance?: readonly PerformanceReport[]
}

/**
 * Opciones de {@link createErrorReporter}.
 * @since 1.16.0
 * @example
 * ```ts
 * import type { ErrorReporterOptions } from "@meekojs/meeko/server";
 *
 * const options: ErrorReporterOptions = { endpoint: "https://dashboard.example.com/api/ingest", key: process.env.MONITORING_KEY!, app: "shop", release: process.env.GIT_SHA };
 * ```
 */
export interface ErrorReporterOptions {
	/** URL que recibe los lotes, como `https://dashboard.example.com/api/ingest`. */
	readonly endpoint: string
	/** Clave del proyecto, enviada como `Authorization: Bearer <key>`. Nunca se escribe en la consola. */
	readonly key: string
	/** Nombre de la aplicación. */
	readonly app: string
	/** Por defecto, `"production"`. */
	readonly environment?: string
	/** Versión o commit desplegado. */
	readonly release?: string
	/** Plataforma del servidor (`node`, `bun`, `deno`, `cloudflare`). */
	readonly platform?: string
	/** Milisegundos que espera desde el primer error para enviar el lote. Por defecto, 2000. */
	readonly flushDelay?: number
	/** Milisegundos que puede durar un envío. Por defecto, 5000. */
	readonly timeout?: number
	/** Huellas distintas que guarda un lote antes de descartar errores nuevos. Por defecto, 50. */
	readonly maxPending?: number
	/** Mantiene viva la plataforma hasta el envío, como `waitUntil` en Workers. */
	readonly waitUntil?: (promise: Promise<unknown>) => void
	/** Para pruebas: sustituye a `globalThis.fetch`. */
	readonly fetch?: typeof fetch
	/** Para pruebas: sustituye a `Date.now`. */
	readonly now?: () => number
}

/**
 * Envía los errores del servidor a un endpoint de monitorización, agrupados y en lotes.
 * @since 1.16.0
 * @example
 * ```ts
 * import { createErrorReporter } from "@meekojs/meeko/server";
 *
 * const reporter = createErrorReporter({ endpoint: "https://dashboard.example.com/api/ingest", key: process.env.MONITORING_KEY!, app: "worker" });
 * try {
 *   await runJob();
 * } catch (error) {
 *   reporter.observe(error, crypto.randomUUID());
 * } finally {
 *   await reporter.close();
 * }
 * ```
 */
export interface ErrorReporter {
	/** Observador para `onError`: anota el error y programa el envío. No lanza nunca. */
	readonly observe: ServerErrorObserver
	/** Anota un error del navegador ya descrito, con la ruta de su página. No lanza nunca. */
	observeClient(error: ErrorDescription & { readonly path?: string | undefined }): void
	/**
	 * Suma una medida al histograma de su ruta, que se envía en el lote siguiente o a los 20 segundos.
	 * `route` es un patrón, nunca una URL. No lanza nunca.
	 * @since 2.0.0
	 */
	measure(metric: PerformanceMetric, route: string, value: number): void
	/** Envía ya lo pendiente. No rechaza: un envío fallido avisa una vez en la consola. */
	flush(): Promise<void>
	/** Envía lo pendiente y deja de aceptar errores. */
	close(): Promise<void>
}

interface PendingReport {
	kind: ErrorReport['kind']
	name: string
	message: string
	stack: string | undefined
	fingerprint: string
	requestId: string
	path: string | undefined
	count: number
	firstSeen: number
	lastSeen: number
}

/** FNV-1a 32-bit as hex: synchronous and the same in every runtime. */
function hash(value: string): string {
	let result = 0x811c9dc5
	for (let index = 0; index < value.length; index++) {
		result ^= value.charCodeAt(index)
		result = Math.imul(result, 0x01000193)
	}
	return (result >>> 0).toString(16).padStart(8, '0')
}

/**
 * A frame of the runtime, not of the application: Node and Bun internals (`(native:7:39)`, `(unknown)`), built-ins and
 * `Promise.all`. They change with the path to the error (before or after an `await`), so the same failure would split.
 */
const RUNTIME_FRAME = /\(node:|^at node:|\((?:native(?::\d+)*|unknown|<anonymous>|index \d+)\)$|\[native code\]/

/** The content hash of a built file name, which changes with every deploy: `page-a1B2c3D4.js` → `page.js`. */
const CONTENT_HASH = /[-.][\w-]{8,}(\.[cm]?js)/g

/**
 * A stack frame without what changes between deploys or requests: the line and column, the query,
 * the directories and the content hash of a built chunk (`entry-a1B2c3D4.js` → `entry.js`).
 */
function normalizeFrame(line: string): string | undefined {
	const frame = line.trim()
	if ((!frame.startsWith('at ') && !frame.includes('@')) || RUNTIME_FRAME.test(frame)) return undefined
	return frame
		.replace(/:\d+(?::\d+)?(?=\)?$)/, '')
		.replace(/\?[^\s)]*/g, '')
		.replace(/(?:[a-z]+:\/\/[^\s/]*)?(?:[^\s()]*[/\\])([^\s()/\\]+)/gi, '$1')
		.replace(CONTENT_HASH, '$1')
}

/** An absolute URL inside a message or a stack, with the `:line:column` a stack frame adds. */
const URL_IN_TEXT = /\b[a-z][\w+.-]*:\/\/[^\s()<>"'`]+/gi
const EMAIL_IN_TEXT = /[\w.+-]+@[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}/gi

/**
 * Leaves out of a reported text what most often carries tokens or personal data: the query and the
 * fragment of every URL (a stack frame keeps its `:line:column`) and email addresses. The rest of the
 * message is sent as it is: an application should not put secrets in its errors.
 */
export function scrubReportedText(text: string): string {
	return text
		.replace(URL_IN_TEXT, (url) => {
			const position = /(?::\d+){1,2}$/.exec(url)?.[0] ?? ''
			const address = url.slice(0, url.length - position.length)
			const cut = address.search(/[?#]/)
			return (cut === -1 ? address : address.slice(0, cut)) + position
		})
		.replace(EMAIL_IN_TEXT, '[email]')
}

/** Groups the same failure across requests and deploys: its name and first frames, or its message. */
export function errorFingerprint(name: string, message: string, stack: string | undefined): string {
	const frames = (stack ?? '')
		.split('\n')
		.map(normalizeFrame)
		.filter((frame): frame is string => frame !== undefined)
		.slice(0, FINGERPRINT_FRAMES)
	// Without frames, the message with its variable parts (content hashes of the built files, quoted
	// values and numbers) blanked out: a chunk that does not load is one error across deploys.
	const basis = frames.length
		? frames.join('\n')
		: message
				.replace(CONTENT_HASH, '$1')
				.replace(/(["'`]).*?\1/g, '?')
				.replace(/\d+/g, '0')
	return hash(`${name}\n${basis}`)
}

function checkedEndpoint(value: string): string {
	let url: URL
	try {
		url = new URL(value)
	} catch {
		throw new TypeError(`${MONITORING_URL_ENV} must be an absolute URL`)
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new TypeError(`${MONITORING_URL_ENV} must use HTTP or HTTPS`)
	return url.href
}

function positive(value: number | undefined, fallback: number, label: string): number {
	if (value === undefined) return fallback
	if (!Number.isFinite(value) || value <= 0) throw new RangeError(`createErrorReporter: ${label} must be a positive number`)
	return value
}

/**
 * Crea un reporter que agrupa los errores por huella y los envía en lotes a `endpoint`. Meeko lo
 * crea solo con `MEEKO_MONITORING_URL` y `MEEKO_MONITORING_KEY`; esta función sirve para un host
 * propio o para enviar los errores desde el `onError` de `server/runtime.ts`.
 *
 * @throws {TypeError} Si `endpoint` no es una URL HTTP(S) o falta `key` o `app`.
 * @since 1.16.0
 * @example
 * ```ts
 * import { createErrorReporter } from "@meekojs/meeko/server";
 *
 * const reporter = createErrorReporter({ endpoint: "https://dashboard.example.com/api/ingest", key: process.env.MONITORING_KEY!, app: "shop" });
 * export default defineServerRuntime(() => ({ onError: reporter.observe, close: reporter.close }));
 * ```
 */
export function createErrorReporter(options: ErrorReporterOptions): ErrorReporter {
	const endpoint = checkedEndpoint(options.endpoint)
	if (typeof options.key !== 'string' || options.key === '') throw new TypeError('createErrorReporter requires a key')
	if (typeof options.app !== 'string' || options.app === '') throw new TypeError('createErrorReporter requires an app name')
	const flushDelay = positive(options.flushDelay, DEFAULT_FLUSH_DELAY_MS, 'flushDelay')
	const timeout = positive(options.timeout, DEFAULT_TIMEOUT_MS, 'timeout')
	const maxPending = positive(options.maxPending, DEFAULT_MAX_PENDING, 'maxPending')
	const now = options.now ?? Date.now
	const send = options.fetch ?? globalThis.fetch.bind(globalThis)
	const pending = new Map<string, PendingReport>()
	const measured = new Map<string, { readonly metric: PerformanceMetric; readonly route: string; readonly buckets: Map<number, number> }>()
	let dropped = 0
	let closed = false
	let timer: ReturnType<typeof setTimeout> | undefined
	let timerDelay = 0
	let scheduled: { readonly resolve: () => void } | undefined

	const batch = (): ErrorReportBatch => {
		const reports = [...pending.values()].map(({ stack, path, firstSeen, lastSeen, ...report }): ErrorReport => ({
			...report,
			...(stack === undefined ? {} : { stack }),
			...(path === undefined ? {} : { path }),
			firstSeen: new Date(firstSeen).toISOString(),
			lastSeen: new Date(lastSeen).toISOString(),
		}))
		const performance = [...measured.values()].map(({ buckets, ...report }): PerformanceReport => ({ ...report, buckets: [...buckets].sort(([a], [b]) => a - b) }))
		const body: ErrorReportBatch = {
			version: 1,
			app: options.app,
			environment: options.environment ?? 'production',
			...(options.release === undefined ? {} : { release: options.release }),
			...(options.platform === undefined ? {} : { platform: options.platform }),
			dropped,
			reports,
			...(performance.length ? { performance } : {}),
		}
		pending.clear()
		measured.clear()
		dropped = 0
		return body
	}

	const flush = async (): Promise<void> => {
		if (timer !== undefined) clearTimeout(timer)
		timer = undefined
		const waiting = scheduled
		scheduled = undefined
		try {
			if (!pending.size && !measured.size && !dropped) return
			const response = await send(endpoint, {
				method: 'POST',
				headers: { 'content-type': 'application/json', authorization: `Bearer ${options.key}` },
				body: JSON.stringify(batch()),
				signal: AbortSignal.timeout(timeout),
			})
			await response.body?.cancel()
			if (!response.ok) warnOnce('monitoring:status', `[meeko] El endpoint de monitorización respondió ${response.status}; se descartó un lote.`)
		} catch (error) {
			warnOnce('monitoring:send', `[meeko] No se pudo enviar un lote al endpoint de monitorización (${error instanceof Error ? error.name : typeof error}).`)
		} finally {
			waiting?.resolve()
		}
	}

	/** Sends the batch in `delay` milliseconds, or before when a shorter wait is already running. */
	const schedule = (delay: number): void => {
		if (timer !== undefined && timerDelay <= delay) return
		// An error does not wait for the measures: it takes them along.
		if (timer !== undefined) clearTimeout(timer)
		const previous = scheduled
		const done = new Promise<void>((resolve) => {
			scheduled = {
				resolve: () => {
					previous?.resolve()
					resolve()
				},
			}
		})
		timerDelay = delay
		timer = setTimeout(() => void flush(), delay)
		// Pending errors never keep a Node or Bun process alive; close() sends them.
		;(timer as { unref?: () => void }).unref?.()
		options.waitUntil?.(done)
	}

	const record = (kind: ErrorReport['kind'], error: ErrorDescription, requestId: string, path?: string): void => {
		try {
			if (closed) return
			const name = error.name
			const message = scrubReportedText(error.message)
			const stack = error.stack === undefined ? undefined : scrubReportedText(error.stack)
			const fingerprint = errorFingerprint(name, message, stack)
			const at = now()
			const known = pending.get(fingerprint)
			if (known) {
				known.count++
				known.lastSeen = at
				known.requestId = requestId
				known.path = path
			} else if (pending.size >= maxPending) {
				dropped++
			} else {
				pending.set(fingerprint, { kind, name, message, stack, fingerprint, requestId, path, count: 1, firstSeen: at, lastSeen: at })
			}
			schedule(flushDelay)
		} catch {
			/* Reporting can never break the request or the process listener that observed the error. */
		}
	}

	return {
		observe: (error, requestId, info) => record(info?.kind ?? 'request', describeError(error), requestId),
		observeClient: ({ path, ...error }) => {
			// The same limits as a server error, whoever described it.
			const description = { name: truncate(String(error.name), MAX_ERROR_NAME_LENGTH), message: truncate(String(error.message), MAX_ERROR_MESSAGE_LENGTH), stack: typeof error.stack === 'string' ? truncate(error.stack, MAX_ERROR_STACK_LENGTH) : undefined }
			record('client', description, crypto.randomUUID(), typeof path === 'string' ? truncate(path.split(/[?#]/, 1)[0]!, MAX_PATH_LENGTH) : undefined)
		},
		measure(metric, route, value) {
			if (closed || !Number.isFinite(value)) return
			const key = `${metric} ${route}`
			const known = measured.get(key) ?? { metric, route: truncate(route, MAX_PATH_LENGTH), buckets: new Map<number, number>() }
			const bucket = performanceBucket(value)
			known.buckets.set(bucket, (known.buckets.get(bucket) ?? 0) + 1)
			measured.set(key, known)
			if (measured.size >= MAX_MEASURED) void flush()
			else schedule(MEASURE_DELAY_MS)
		},
		flush,
		async close() {
			closed = true
			await flush()
		},
	}
}

/**
 * The reporter of `MEEKO_MONITORING_URL` and `MEEKO_MONITORING_KEY`, or `undefined` without them.
 * @throws {TypeError} When only one of them is set, or the URL is not HTTP(S).
 */
export function errorReporterFromEnv(env: unknown, defaults: { readonly app: string | undefined; readonly production: boolean; readonly platform: string; readonly waitUntil: (promise: Promise<unknown>) => void }): ErrorReporter | undefined {
	const endpoint = envString(env, MONITORING_URL_ENV)
	const key = envString(env, MONITORING_KEY_ENV)
	if (endpoint === undefined && key === undefined) return undefined
	if (endpoint === undefined || key === undefined) throw new TypeError(`Set both ${MONITORING_URL_ENV} and ${MONITORING_KEY_ENV} to report errors, or neither`)
	const release = envString(env, MONITORING_RELEASE_ENV)
	return createErrorReporter({
		endpoint,
		key,
		app: defaults.app ?? 'meeko-app',
		environment: defaults.production ? 'production' : 'development',
		platform: defaults.platform,
		waitUntil: defaults.waitUntil,
		...(release === undefined ? {} : { release }),
	})
}
