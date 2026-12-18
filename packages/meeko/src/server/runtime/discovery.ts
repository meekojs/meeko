import type { LocalReply } from '../../shared/clients'
import type { ApiRouteDefinition } from '../api/contracts'
import type { ServerErrorObserver } from '../errors'
import type { RpcDefinition } from '../rpc/contracts'
import type { Schema } from '../schema'
import type { ServerPlatform } from './platform'
import type { PublicRateLimit } from './rate-limit'
import type { RequestContext, ServerFetch } from './request-context'
import type { SessionManager } from './sessions'

import { dispatchApiRoute, dispatchApiRouteLocally } from '../api/runtime'
import { errorResponse, finish, setRateLimitRoute } from '../contract-runtime'
import { ApiError, reportServerError } from '../errors'
import { dispatchRpc, dispatchRpcLocally } from '../rpc/runtime'
import { requestPathname } from './env'
import { publicRateLimitOptions } from './rate-limit'
import { activeRequestOf, createRequestContext, deriveContext, idempotencyKeyOf, withRequestContext } from './request-context'

/**
 * Método HTTP de un endpoint de API, el sufijo de `server/api/<ruta>.<método>.ts`.
 *
 * @example
 * ```ts
 * import type { ApiMethod } from "@meekojs/meeko/server";
 *
 * const safe = (method: ApiMethod): boolean => method === "GET";
 * ```
 */
export type ApiMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
/**
 * Endpoint de API descubierto en `server/api`.
 *
 * @example
 * ```ts
 * import type { ApiEndpoint } from "@meekojs/meeko/server";
 *
 * const endpoint: ApiEndpoint = { kind: "api", file: "/server/api/users/[id].get.ts", pathname: "/api/users/[id]", method: "GET", clientKey: "users.byId" };
 * ```
 */
export interface ApiEndpoint {
	/** Tipo de entrada. */
	readonly kind: 'api'
	/** Clave del módulo del handler para el cargador. */
	readonly file: string
	/** Ruta HTTP con los segmentos dinámicos entre corchetes. */
	readonly pathname: string
	/** Método HTTP. */
	readonly method: ApiMethod
	/** Ruta del método en el cliente `api`, separada por puntos. */
	readonly clientKey: string
}
/**
 * Procedimiento RPC descubierto en `server/rpc`.
 *
 * @example
 * ```ts
 * import type { RpcEndpoint } from "@meekojs/meeko/server";
 *
 * const procedure: RpcEndpoint = { kind: "rpc", file: "/server/rpc/users/get.ts", pathname: "/_meeko/rpc/users/get", id: "users.get" };
 * ```
 */
export interface RpcEndpoint {
	/** Tipo de entrada. */
	readonly kind: 'rpc'
	/** Clave del módulo del handler para el cargador. */
	readonly file: string
	/** Ruta HTTP bajo `/_meeko/rpc`. */
	readonly pathname: string
	/** ID del procedimiento con puntos. */
	readonly id: string
}
/**
 * Canal Socket descubierto en `server/socket`.
 *
 * @example
 * ```ts
 * import type { SocketEndpoint } from "@meekojs/meeko/server";
 *
 * const chat: SocketEndpoint = { kind: "socket", file: "/server/socket/chat.ts", name: "chat", pathname: "/_meeko/socket/chat" };
 * ```
 */
export interface SocketEndpoint {
	/** Tipo de entrada. */
	readonly kind: 'socket'
	/** Clave del módulo del canal para el cargador. */
	readonly file: string
	/** Nombre del canal. */
	readonly name: string
	/** Ruta del upgrade WebSocket bajo `/_meeko/socket`. */
	readonly pathname: string
}
/**
 * Tarea periódica descubierta en `server/tasks`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { TaskEndpoint } from "@meekojs/meeko/server";
 *
 * const purge: TaskEndpoint = { kind: "task", file: "/server/tasks/purge.ts", name: "purge" };
 * ```
 */
export interface TaskEndpoint {
	/** Tipo de entrada. */
	readonly kind: 'task'
	/** Clave del módulo de la tarea para el cargador. */
	readonly file: string
	/** Nombre de la tarea: el de su archivo. */
	readonly name: string
}
/**
 * Endpoints del servidor: API, RPC y Socket. Los archivos son claves opacas que se pasan al cargador
 * de módulos del host. Lo produce `discoverServerManifest` de `@meekojs/meeko/build`.
 *
 * @example
 * ```ts
 * import type { ServerManifest } from "@meekojs/meeko/server";
 *
 * const manifest: ServerManifest = {
 *   api: [{ kind: "api", file: "/server/api/health.get.ts", pathname: "/api/health", method: "GET", clientKey: "health" }],
 *   rpc: [],
 *   socket: [],
 * };
 * ```
 */
export interface ServerManifest {
	/** Endpoints de API. */
	readonly api: readonly ApiEndpoint[]
	/** Procedimientos RPC. */
	readonly rpc: readonly RpcEndpoint[]
	/** Canales Socket. */
	readonly socket?: readonly SocketEndpoint[]
	/**
	 * Tareas periódicas; sólo existe si hay alguna.
	 * @since 2.0.0
	 */
	readonly tasks?: readonly TaskEndpoint[]
}
/**
 * Resuelve una clave del manifiesto a su módulo. Los bundlers lo proporcionan desde un mapa estático
 * de módulos; en Node puede ser `import()`.
 *
 * @example
 * ```ts
 * import { pathToFileURL } from "node:url";
 * import type { ServerModuleLoader } from "@meekojs/meeko/server";
 *
 * const load: ServerModuleLoader = (file) => import(pathToFileURL(file).href);
 * ```
 */
export type ServerModuleLoader = (file: string) => Promise<unknown>
type PatternPart = { kind: 'static' | 'param' | 'rest'; value: string }

export function parts(pathname: string): PatternPart[] {
	return pathname
		.split('/')
		.filter(Boolean)
		.map((part, index, all) => {
			if (/^\[\.\.\.[A-Za-z_$][\w$]*\]$/.test(part)) {
				if (index !== all.length - 1) throw new Error(`El segmento catch-all debe ser el último: ${pathname}`)
				return { kind: 'rest', value: part.slice(4, -1) }
			}
			if (/^\[[A-Za-z_$][\w$]*\]$/.test(part)) return { kind: 'param', value: part.slice(1, -1) }
			if (!/^[A-Za-z0-9_-]+$/.test(part)) throw new Error(`Segmento de ruta del servidor no válido: ${part}`)
			return { kind: 'static', value: part }
		})
}

export function collisionKey(pathname: string): string {
	return parts(pathname)
		.map((part) => (part.kind === 'static' ? part.value : part.kind === 'param' ? '[]' : '[...]'))
		.join('/')
}

/** `byId`: the client segment of the dynamic segment `[id]` or `[...id]`. */
export function clientSegment(param: string): string {
	return `by${param[0]!.toUpperCase()}${param.slice(1)}`
}

/**
 * The client name of a static segment: a URL allows `compras-meta` or `2fa`, a property of the
 * client is an identifier. Hyphens become camelCase (`comprasMeta`) and a leading digit gets `_`
 * (`_2fa`). Two segments with the same name are a collision (`assertClientSegments`).
 */
export function staticClientSegment(segment: string): string {
	const camel = segment.replace(/-+([A-Za-z0-9])/g, (_, next: string) => next.toUpperCase()).replaceAll('-', '')
	return /^[0-9]/.test(camel) ? `_${camel}` : camel
}

export function clientKey(pathname: string): string {
	return parts(pathname)
		.map((part) => (part.kind === 'static' ? staticClientSegment(part.value) : clientSegment(part.value)))
		.join('.')
}

/**
 * The generated client reads `byId` as the dynamic segment of `[id]` (`api.users({ id })`), so each
 * client segment must be either static or the segment of one route parameter, in every route.
 */
export function assertClientSegments(api: readonly Pick<ApiEndpoint, 'file' | 'pathname'>[]): void {
	const seen = new Map<string, { file: string; segment: string; source: string }>()
	for (const endpoint of api) {
		const routeParts = parts(endpoint.pathname).slice(1)
		const params = routeParts.filter((part) => part.kind !== 'static').map((part) => part.value)
		let path = ''
		for (const part of routeParts) {
			const name = part.kind === 'static' ? staticClientSegment(part.value) : clientSegment(part.value)
			const describe = (value: string) => (value === '' ? `el segmento estático ${name}` : `el segmento [${value}]`)
			const matches = params.filter((param) => clientSegment(param) === name)
			if (part.kind === 'static' ? matches.length > 0 : matches.length > 1) {
				throw new Error(`Colisión de nombres del cliente de API: en ${endpoint.file}, ${describe(part.kind === 'static' ? '' : part.value)} y el segmento [${matches.find((param) => param !== part.value)}] resuelven los dos a ${name}`)
			}
			path = path ? `${path}.${name}` : name
			const segment = part.kind === 'static' ? '' : part.value
			const previous = seen.get(path)
			if (previous && previous.segment !== segment) {
				throw new Error(`Colisión de nombres del cliente de API: ${previous.file} (${describe(previous.segment)}) y ${endpoint.file} (${describe(segment)}) resuelven los dos a ${path}`)
			}
			// `compras-meta` y `comprasMeta` son dos URLs, pero un solo nombre del cliente.
			if (previous && previous.source !== part.value) {
				throw new Error(`Colisión de nombres del cliente de API: ${previous.file} (el segmento estático ${previous.source}) y ${endpoint.file} (el segmento estático ${part.value}) resuelven los dos a ${path}`)
			}
			if (!previous) seen.set(path, { file: endpoint.file, segment, source: part.value })
		}
	}
}

/** A callable cannot also be the parent object of another generated client member. */
export function assertCallablePaths(entries: readonly { readonly file: string; readonly path: string }[], label: string): void {
	const seen = new Map<string, string>()
	for (const entry of entries) {
		for (const [previousPath, previousFile] of seen) {
			if (entry.path !== previousPath && !entry.path.startsWith(`${previousPath}.`) && !previousPath.startsWith(`${entry.path}.`)) continue
			throw new Error(`${label}: ${previousFile} (${previousPath}) y ${entry.file} (${entry.path}) no pueden ser a la vez rutas invocables del cliente`)
		}
		seen.set(entry.path, entry.file)
	}
}

/**
 * Carga las definiciones de los canales Socket del manifiesto, que sólo existen en el servidor. El
 * resultado se pasa a `createSocketHub`.
 *
 * @param manifest Manifiesto con la lista `socket`.
 * @param load Cargador de módulos.
 * @returns Las definiciones por nombre de canal.
 * @throws {TypeError} Si falta el cargador.
 * @throws {Error} Si un módulo de canal no tiene export por defecto.
 * @example
 * ```ts
 * import { pathToFileURL } from "node:url";
 * import { createSocketHub, loadSocketChannels } from "@meekojs/meeko/server";
 *
 * const channels = await loadSocketChannels(manifest, (file) => import(pathToFileURL(file).href));
 * const hub = createSocketHub({ channels, sessions, services: {} });
 * ```
 */
export async function loadSocketChannels(manifest: Pick<ServerManifest, 'socket'>, load: ServerModuleLoader): Promise<Readonly<Record<string, unknown>>> {
	if (typeof load !== 'function') throw new TypeError('loadSocketChannels requires a module loader')
	const channels: Record<string, unknown> = Object.create(null)
	for (const endpoint of manifest.socket ?? []) {
		const module = await load(endpoint.file)
		if (!module || typeof module !== 'object' || !('default' in module)) throw new Error(`${endpoint.file}: el canal Socket requiere un export por defecto`)
		channels[endpoint.name] = (module as { default: unknown }).default
	}
	return channels
}

function decode(part: string): string | undefined {
	try {
		const value = decodeURIComponent(part)
		return value && value !== '.' && value !== '..' && !value.includes('/') && !value.includes('\\') ? value : undefined
	} catch {
		return undefined
	}
}

/** The decoded segments of a request path, or `undefined` when one of them cannot be a parameter. */
function pathSegments(pathname: string): string[] | undefined {
	const path = pathname.split('/').filter(Boolean).map(decode)
	return path.every((part) => part !== undefined) ? (path as string[]) : undefined
}

function match(path: readonly string[], patternParts: readonly PatternPart[]): Record<string, string> | undefined {
	const params: Record<string, string> = Object.create(null)
	let index = 0
	for (const part of patternParts) {
		if (part.kind === 'rest') {
			if (index >= path.length) return undefined
			params[part.value] = path.slice(index).join('/')
			index = path.length
			break
		}
		const value = path[index++]
		if (value === undefined || (part.kind === 'static' && part.value !== value)) return undefined
		if (part.kind === 'param') params[part.value] = value
	}
	return index === path.length ? params : undefined
}

/** An API endpoint with its pattern split once, when the dispatcher is created. */
interface ApiRoute {
	readonly endpoint: ApiEndpoint
	readonly parts: readonly PatternPart[]
}

function rank(route: ApiRoute): number[] {
	return route.parts.map((part) => (part.kind === 'static' ? 3 : part.kind === 'param' ? 2 : 1))
}

function compareApi(a: ApiRoute, b: ApiRoute): number {
	const left = rank(a)
	const right = rank(b)
	for (let index = 0; index < Math.max(left.length, right.length); index++) {
		const score = (right[index] ?? 0) - (left[index] ?? 0)
		if (score) return score
	}
	return a.endpoint.pathname.localeCompare(b.endpoint.pathname)
}

/** The API endpoints with their patterns split, the most specific first. */
function apiRoutes(endpoints: readonly ApiEndpoint[]): ApiRoute[] {
	return endpoints.map((endpoint): ApiRoute => ({ endpoint, parts: parts(endpoint.pathname) })).sort(compareApi)
}

/** The name of an endpoint for its rate counter and its measures: its pattern, never the URL. */
const apiName = (endpoint: ApiEndpoint): string => `${endpoint.method} ${endpoint.pathname}`
const rpcName = (endpoint: RpcEndpoint): string => `rpc ${endpoint.id}`

/** Names the API or RPC endpoint that answers a request, or `undefined` when none does. */
export function createEndpointMatcher(manifest: Pick<ServerManifest, 'api' | 'rpc'>): (method: string, pathname: string) => string | undefined {
	const api = apiRoutes(manifest.api)
	return (method, pathname) => {
		const rpc = pathname.startsWith('/_meeko/rpc/') ? manifest.rpc.find((record) => record.pathname === pathname) : undefined
		if (rpc) return rpcName(rpc)
		const path = pathname.startsWith('/api/') ? pathSegments(pathname) : undefined
		const found = path && api.find(({ endpoint, parts: pattern }) => endpoint.method === method && match(path, pattern))
		return found && apiName(found.endpoint)
	}
}

/**
 * Opciones de {@link createServerDispatcher} y {@link createLocalServerFetch}.
 *
 * @typeParam S Tipo de los servicios.
 * @example
 * ```ts
 * import { pathToFileURL } from "node:url";
 * import type { ServerDispatcherOptions } from "@meekojs/meeko/server";
 *
 * const options: ServerDispatcherOptions<{ startedAt: number }> = {
 *   manifest,
 *   sessions,
 *   services: () => ({ startedAt: Date.now() }),
 *   load: (file) => import(pathToFileURL(file).href),
 *   onError: (error, requestId) => console.error(requestId, error),
 * };
 * ```
 */
export interface ServerDispatcherOptions<S = unknown> {
	/** Manifiesto con los endpoints. */
	manifest: ServerManifest
	/** Gestor de sesiones. */
	sessions: SessionManager
	/** Servicios compartidos o una función que los crea en cada petición. */
	services: S | ((request: Request) => S | Promise<S>)
	/** Resuelve cada clave del manifiesto; obligatorio para que el despachador nunca lea el disco. */
	load: ServerModuleLoader
	/** Runtime que se expone en `RequestContext.platform`. */
	platform?: ServerPlatform
	/** Observa los fallos internos sin exponer sus detalles a los clientes. */
	onError?: ServerErrorObserver
	/**
	 * Límite de las mutaciones de API y de los RPC sin `auth: "required"` ni `{ can }` que no declaran
	 * su `rateLimit` (desde `2.4`), como `publicRateLimit` de `server/runtime.ts`.
	 * @since 2.4.0
	 */
	publicRateLimit?: PublicRateLimit | undefined
}

function exportedDefinition(module: unknown): unknown {
	if (module && typeof module === 'object' && 'default' in module) return (module as { default: unknown }).default
	throw new ApiError('INVALID_HANDLER', 500)
}

/** `405 METHOD_NOT_ALLOWED` with the methods the path accepts in `Allow`. */
function methodNotAllowed(requestId: string, allowed: readonly string[]): Response {
	const response = errorResponse(new ApiError('METHOD_NOT_ALLOWED', 405), requestId)
	response.headers.set('allow', [...new Set(allowed)].join(', '))
	return response
}

/** Dispatches API and RPC through the same request context and security pipeline. */
export function createContextDispatcher<S>(options: Pick<ServerDispatcherOptions<S>, 'manifest' | 'sessions' | 'load' | 'onError' | 'publicRateLimit'>): (context: RequestContext<S>) => Promise<Response> {
	const dispatch = createDispatch(options)
	return (context) => dispatch(context, false) as Promise<Response>
}

/**
 * The dispatcher of {@link createContextDispatcher}; with `local`, a successful JSON answer is a
 * {@link LocalReply} instead of a `Response`.
 */
function createDispatch<S>(options: Pick<ServerDispatcherOptions<S>, 'manifest' | 'sessions' | 'load' | 'onError' | 'publicRateLimit'>): (context: RequestContext<S>, local: boolean) => Promise<Response | LocalReply> {
	if (typeof options.load !== 'function') throw new TypeError('Server dispatch requires a module loader')
	const publicLimit = publicRateLimitOptions(options.publicRateLimit)
	const api = apiRoutes(options.manifest.api)
	const load = options.load
	// Each endpoint runs with its context bound, for getRequestContext(); a local call from SSR keeps
	// the outer page's server fetch.
	return (context, local) => withRequestContext(context, activeRequestOf()?.serverFetch, () => dispatchBound(context, local))
	async function dispatchBound(context: RequestContext<S>, local: boolean): Promise<Response | LocalReply> {
		const request = context.request
		try {
			const pathname = requestPathname(request)
			if (pathname.startsWith('/_meeko/rpc/')) {
				const endpoint = options.manifest.rpc.find((record) => record.pathname === pathname)
				if (!endpoint) throw new ApiError('NOT_FOUND', 404)
				if (request.method !== 'POST') return finish(methodNotAllowed(context.requestId, ['POST']), context)
				const definition = exportedDefinition(await load(endpoint.file)) as RpcDefinition<Schema | undefined, Schema | undefined, S>
				// Only a rate limit, the route's own or the public one, reads the route of its counter.
				if (definition?.rateLimit || publicLimit) setRateLimitRoute(context, rpcName(endpoint), publicLimit)
				return local ? dispatchRpcLocally(definition, context, options.sessions, options.onError) : dispatchRpc(definition, context, options.sessions, options.onError)
			}
			const allowed: ApiMethod[] = []
			const path = pathSegments(pathname)
			for (const { endpoint, parts: pattern } of api) {
				const params = path && match(path, pattern)
				if (!params) continue
				if (request.method !== endpoint.method) {
					allowed.push(endpoint.method)
					continue
				}
				const definition = exportedDefinition(await load(endpoint.file)) as ApiRouteDefinition<Schema | undefined, Schema | undefined, Schema | undefined, Schema | undefined, S>
				if (definition?.rateLimit || publicLimit) setRateLimitRoute(context, `api ${apiName(endpoint)}`, publicLimit)
				return local ? dispatchApiRouteLocally(definition, context, options.sessions, params, options.onError) : dispatchApiRoute(definition, context, options.sessions, params, options.onError)
			}
			if (allowed.length) return finish(methodNotAllowed(context.requestId, allowed), context)
			throw new ApiError('NOT_FOUND', 404)
		} catch (error) {
			reportServerError(error, context.requestId, options.onError, context.request.signal)
			// Cookies a services factory wrote, such as a refreshed token, still reach the client.
			return finish(errorResponse(error, context.requestId), context)
		}
	}
}

/**
 * Crea un handler HTTP que atiende `/api/...` y `/_meeko/rpc/...` para un host propio: carga la
 * sesión, crea el contexto y despacha con las mismas guardas, validaciones y normalización de
 * errores que la aplicación. Responde `404` o `405` (con `Allow`) cuando no hay endpoint.
 *
 * @param options Manifiesto, sesiones, servicios y cargador.
 * @returns Un handler `(request) => Promise<Response>` que nunca rechaza.
 * @throws {TypeError} Si falta el cargador.
 * @example
 * ```ts
 * import { pathToFileURL } from "node:url";
 * import { createServerDispatcher } from "@meekojs/meeko/server";
 *
 * const dispatch = createServerDispatcher({ manifest, sessions, services: {}, load: (file) => import(pathToFileURL(file).href) });
 * const response = await dispatch(new Request("http://localhost/api/users"));
 * ```
 */
export function createServerDispatcher<S>(options: ServerDispatcherOptions<S>): (request: Request) => Promise<Response> {
	const dispatch = createContextDispatcher(options)
	return async (request) => {
		let requestId: string = crypto.randomUUID()
		try {
			const session = await options.sessions.load(request)
			const services = typeof options.services === 'function' ? await (options.services as (request: Request) => S | Promise<S>)(request) : options.services
			const context = createRequestContext(request, services, session, options.platform)
			requestId = context.requestId
			return dispatch(context)
		} catch (error) {
			reportServerError(error, requestId, options.onError, request.signal)
			return errorResponse(error, requestId)
		}
	}
}

/**
 * Crea el despacho local que usan los clientes de servidor durante SSR: atiende las llamadas a API
 * y RPC por el mismo pipeline sin salir del proceso y reutiliza la sesión, los servicios, el
 * estado y el `requestId` de la petición original. Rechaza con `403` las peticiones de otro
 * origen o con otras credenciales.
 *
 * @param options Manifiesto, sesiones y cargador.
 * @returns La {@link ServerFetch} local.
 * @throws {TypeError} Si falta el cargador.
 * @example
 * ```ts
 * import { pathToFileURL } from "node:url";
 * import { createLocalServerFetch } from "@meekojs/meeko/server";
 *
 * const serverFetch = createLocalServerFetch({ manifest, sessions, load: (file) => import(pathToFileURL(file).href) });
 * // Mismo origen y mismas credenciales que la petición original.
 * const request = new Request(new URL("/api/users", context.request.url), { headers: context.request.headers });
 * const response = await serverFetch(request, context);
 * ```
 */
export function createLocalServerFetch<S>(options: Pick<ServerDispatcherOptions<S>, 'manifest' | 'sessions' | 'load' | 'onError' | 'publicRateLimit'>): ServerFetch {
	const dispatch = createDispatch(options)
	const send = (request: Request, active: RequestContext, local: boolean): Promise<Response | LocalReply> => {
		const source = active.request
		if (new URL(request.url).origin !== new URL(source.url).origin) {
			return Promise.resolve(errorResponse(new ApiError('INVALID_ORIGIN', 403), active.requestId))
		}
		for (const name of ['cookie', 'authorization']) {
			if (request.headers.get(name) !== source.headers.get(name)) {
				return Promise.resolve(errorResponse(new ApiError('INVALID_CREDENTIALS', 403), active.requestId))
			}
		}
		// The key belongs to the request it came with, not to the one that dispatches this call.
		// The derived context shares the cookies and response headers of the original request.
		const context = deriveContext(active, { request, signal: request.signal, idempotencyKey: idempotencyKeyOf(request) }) as RequestContext<S>
		return dispatch(context, local)
	}
	const serverFetch: ServerFetch = async (request, active) => send(request, active, false) as Promise<Response>
	localDispatchers.set(serverFetch, (request, active) => send(request, active, true))
	return serverFetch
}

/** Same-process dispatch of a server fetch made by {@link createLocalServerFetch}, keyed by that fetch. */
const localDispatchers = new WeakMap<ServerFetch, (request: Request, context: RequestContext) => Promise<Response | LocalReply>>()

/**
 * The dispatch of a {@link createLocalServerFetch} fetch that answers a successful JSON call with a
 * {@link LocalReply}, or `undefined` for any other server fetch. Internal: the SSR clients use it.
 */
export function localDispatchOf(serverFetch: ServerFetch): ((request: Request, context: RequestContext) => Promise<Response | LocalReply>) | undefined {
	return localDispatchers.get(serverFetch)
}
