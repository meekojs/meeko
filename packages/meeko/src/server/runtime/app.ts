import { AsyncLocalStorage } from 'node:async_hooks'

import type { PluginRegistration } from '../../app/definitions/define-plugin'
import type { RouteMiddleware } from '../../app/middleware/runtime'
import type { ErrorPageRecord, RouteRecord } from '../../app/runtime/router'
import type { DocumentConfig } from '../../shared/head'
import type { ServerErrorInfo, ServerErrorObserver } from '../errors'
import type { ServerMiddleware } from '../middleware/index'
import type { ServerRouteMiddleware } from '../middleware/runtime'
import type { SocketHub, SocketPubSub } from '../socket/runtime'
import type { AssetManifest, AssetReader } from './assets'
import type { RequestCookies } from './cookies'
import type { ContentSecurityPolicy } from './csp'
import type { ContextServices, ServerRuntime, ServerRuntimeDefinition, ServerServicesContext } from './definition'
import type { DevAllowedHosts } from './dev-hosts'
import type { ServerManifest } from './discovery'
import type { DocumentMarkup, DocumentOptions, PageHandlerOptions, PageModule, PageRoute, PrerenderedPage, PrerenderSource } from './framework-render'
import type { ErrorReporter } from './monitoring'
import type { ServerPlatform } from './platform'
import type { RequestContext } from './request-context'
import type { SessionManager } from './sessions'
import type { SessionDefaults } from './zero-config'

import { mergeDocumentConfigs, normalizeDocumentConfig } from '../../shared/head'
import { CLIENT_ERRORS_PATH, isAccessRefusal, MONITORING_META_NAME, VITALS_META_NAME } from '../../shared/monitoring'
import { POWERED_BY_HEADER, POWERED_BY_NAME } from '../../shared/powered-by'
import { errorResponse } from '../contract-runtime'
import { ApiError, normalizeServerError, observeServerError, reportServerError } from '../errors'
import { consumeFormFlash, formFlashPlugin, readFormFlash } from '../forms/index'
import { resolveMcpOAuth } from '../mcp/oauth-server'
import { composeServerMiddleware } from '../middleware/index'
import { createSocketHub, LocalSocketPubSub } from '../socket/runtime'
import { createTaskScheduler, runDueTasks, type TaskScheduler, tasksEnabled } from '../tasks/scheduler'
import { authEndpoint, isAuthEndpoint, registerServerAuth, resolveServerAuth } from './auth'
import { createClientErrorsEndpoint, isClientErrorsEndpoint } from './client-errors'
import { ResponseState } from './cookies'
import { contentSecurityPolicy, JSON_CONTENT_SECURITY_POLICY } from './csp'
import { createContextDispatcher, createLocalServerFetch, loadSocketChannels } from './discovery'
import { hasNullByte, isClusterWorker, publicOriginOf, requestPathname, setRequestEnvironment, trustProxyOf, warnOnce } from './env'
import { rebaseRequest } from './fetch-host'
import { createPageHandler } from './framework-render'
import { createModulePreload } from './module-preload'
import { errorReporterFromEnv } from './monitoring'
import { isClientVitalsEndpoint, performanceMonitorFromEnv } from './performance'
import { createDetachedPlatform } from './platform'
import { createRequestScope, registerProcessErrors } from './process-errors'
import { configuredPublicOrigins, mainPublicOrigin, requestPublicOrigin } from './public-origins'
import { publicRateLimitOptions } from './rate-limit'
import { buildRequestContext } from './request-context'
import { requestStore, withRequestStore } from './request-store'
import { createRouteStylesheets, stylesheetLinks } from './route-stylesheets'
import { allowDevHosts, type Authenticator, createDisabledSessions, sessionsDisabled, setAuthenticator } from './sessions'
import { createSessionDefaults, warnIgnoredSessionEnv } from './zero-config'

type ServerHeaders = Readonly<Record<string, string | Readonly<Record<string, string>>>>

/**
 * Archivos del build cliente que enlaza cada documento renderizado en el servidor.
 *
 * @example
 * ```ts
 * import type { ClientAssets } from "@meekojs/meeko/server";
 *
 * const client: ClientAssets = {
 *   entry: "/assets/entry-client-4f2a.js",
 *   css: ["/assets/main-91bc.css"],
 *   preload: ["/assets/runtime-0d3e.js"],
 * };
 * ```
 */
export interface ClientAssets {
	/** URL del módulo de entrada del cliente. */
	readonly entry: string
	/** Hojas de estilo enlazadas en `<head>`. */
	readonly css: readonly string[]
	/** Imports estáticos de la entrada, anunciados con `modulepreload`. */
	readonly preload: readonly string[]
	/**
	 * Imports estáticos de los módulos que la entrada carga con `import()` para hidratar una ruta: la
	 * página, sus layouts, el sidecar de una ruta `render: "client"` y la página de error. `files` es
	 * la tabla de URL, sin repetir, y `modules` da, por clave de módulo (`/app/pages/index.meeko`),
	 * los índices en `files` de su chunk y de su cierre de imports estáticos, sin los de
	 * {@link ClientAssets.preload}. El documento de cada ruta los anuncia con `modulepreload`, además
	 * de los de la entrada, para que el navegador los pida en paralelo en lugar de descubrirlos al
	 * ejecutar la entrada. Los imports dinámicos de un componente no se incluyen, salvo los de
	 * `defineLazyComponents`: cada uno tiene su clave y sólo lo anuncia el documento que lo pinta.
	 * `meeko build` lo escribe; sin él, sólo se precargan los de la entrada.
	 * @since 1.13.0
	 */
	readonly modulePreload?: {
		readonly files: readonly string[]
		readonly modules: Readonly<Record<string, readonly number[]>>
	}
	/**
	 * Hojas de esos módulos y de los componentes que usan, con el mismo formato que
	 * {@link ClientAssets.modulePreload} y sin las de {@link ClientAssets.css}. `imported` son los
	 * índices de las que tienen CSS importado por un `<script>`; las demás sólo repiten los `<style>`
	 * que el documento ya lleva. Si una ruta usa alguna de `imported`, su documento enlaza todas las
	 * suyas al final de `<head>`, tras los `<style>` y en el orden en que las carga el cliente.
	 * `meeko build` lo escribe; sin él, llegan con el JavaScript de la ruta.
	 * @since 2.18.0
	 */
	readonly stylesheets?: {
		readonly files: readonly string[]
		readonly modules: Readonly<Record<string, readonly number[]>>
		readonly imported: readonly number[]
	}
}

/**
 * Todo lo que el servidor necesita para enrutar peticiones, fijado en el build. Los archivos son
 * claves de módulo relativas al proyecto, como `/app/pages/index.meeko`.
 *
 * @example
 * ```ts
 * import type { AppManifest } from "@meekojs/meeko/server";
 *
 * const manifest: AppManifest = {
 *   version: 1,
 *   routes: [{ id: "/", file: "/app/pages/index.meeko", layouts: ["/app/app.meeko"] }],
 *   errorPage: { file: "/app/error.meeko", layouts: ["/app/app.meeko"] },
 *   server: { api: [], rpc: [], socket: [] },
 *   routeMiddleware: [],
 *   serverMiddleware: ["/server/middleware/10-headers.ts"],
 *   client: { entry: "/assets/entry.js", css: [], preload: [] },
 * };
 * ```
 */
export interface AppManifest {
	/** Versión del formato. */
	readonly version: 1
	/** Manifiesto de rutas. */
	readonly routes: readonly RouteRecord[]
	/**
	 * `app/error.meeko` y sus layouts raíz; renderiza las URL sin ruta.
	 * @since 1.1.0
	 */
	readonly errorPage?: ErrorPageRecord | undefined
	/** Endpoints de API, procedimientos RPC y canales Socket. */
	readonly server: ServerManifest
	/**
	 * Módulos de `app/middleware` globales, en orden de ejecución. Desde `1.6`, los middleware con
	 * nombre no están aquí: cada ruta lista los suyos en {@link RouteRecord.middleware}.
	 */
	readonly routeMiddleware: readonly string[]
	/** Módulos de `server/middleware`, en orden de ejecución; los que añaden los módulos van primero. */
	readonly serverMiddleware: readonly string[]
	/**
	 * Handlers que añaden los módulos con `meeko.addServerHandler`: ruta exacta y módulo cuyo export
	 * por defecto es `(request) => Response | Promise<Response>`. Se ejecutan después del middleware.
	 * @since 1.2.0
	 */
	readonly serverHandlers?: readonly { readonly route: string; readonly file: string }[]
	/** Archivos del build cliente. */
	readonly client: ClientAssets
	/** Archivos públicos del build; en desarrollo los sirve Vite. */
	readonly assets?: AssetManifest
	/**
	 * `document` de `meeko.config.ts`, con el head que añaden los módulos, fijado en el build.
	 * @since 1.2.0
	 */
	readonly document?: DocumentConfig | undefined
	/**
	 * `server.contentSecurityPolicy` de `meeko.config.ts` en los adaptadores con servidor, fijado en
	 * el build. En producción, la aplicación pone la cabecera en cada respuesta: con los hashes del
	 * build, un nonce por petición o los hashes del HTML según la página, y
	 * `default-src 'none'; frame-ancestors 'none'` en el JSON de API, RPC y navegación.
	 * @since 1.7.0
	 */
	readonly contentSecurityPolicy?: ContentSecurityPolicy | undefined
	/**
	 * `server.headers` de `meeko.config.ts` en los adaptadores con servidor, fijado en el build: las
	 * cabeceras globales y por patrón de ruta que la aplicación añade a las respuestas que no las traen.
	 * @since 1.7.0
	 */
	readonly headers?: ServerHeaders | undefined
	/**
	 * Cabeceras de los archivos públicos que un módulo añade con `addPublicFile`, por el `pathname`
	 * exacto que tiene una petición de ese archivo, ya codificado como URL (`/font%20test.woff2`). Se
	 * aplican sobre las cabeceras globales de `headers` y bajo sus patrones de ruta, que sustituyen
	 * sólo las cabeceras que fijan, sin distinguir mayúsculas de minúsculas.
	 * @since 1.8.0
	 */
	readonly publicFileHeaders?: Readonly<Record<string, Readonly<Record<string, string>>>> | undefined
	/**
	 * `poweredBy` de `meeko.config.ts`, fijado en el build: añade `X-Powered-By: MeekoJS` a las
	 * respuestas que no traen esa cabecera, salvo a los archivos estáticos. Un manifiesto sin este campo no la añade.
	 * @since 2.1.0
	 */
	readonly poweredBy?: boolean | undefined
	/**
	 * Identificador del build, distinto en cada `meeko build`. Entra en el `ETag` de las páginas con
	 * `cache`, así que un despliegue nuevo invalida las copias del navegador. Sin él, cada proceso
	 * usa uno aleatorio.
	 * @since 1.7.0
	 */
	readonly buildId?: string | undefined
	/**
	 * Identificador del código del build, que lleva el payload de cada página: una pestaña abierta
	 * carga el documento si el servidor ya tiene otro. Sale del contenido (el código del cliente y del
	 * servidor, la configuración, `public/`, los paquetes que importa el servidor y el lockfile), así
	 * que construir dos veces lo mismo da el mismo. No cuenta lo que el servidor lee al funcionar, como
	 * archivos o variables de entorno. Sin él, el payload lleva `buildId`.
	 * @since 2.18.0
	 */
	readonly codeId?: string | undefined
	/**
	 * `server.inlineScripts` del adaptador `static`, fijado en el build: con `false`, las páginas no
	 * llevan ningún script en línea. Sin este campo, sí.
	 * @since 2.18.0
	 */
	readonly inlineScripts?: boolean | undefined
}

/**
 * Resuelve una clave del manifiesto a su módulo.
 *
 * @example
 * ```ts
 * import type { AppModuleLoader } from "@meekojs/meeko/server";
 *
 * const modules = import.meta.glob(["/app/**", "/server/**"]);
 * const load: AppModuleLoader = (key) => modules[key]?.() ?? Promise.reject(new Error(`Unknown module ${key}`));
 * ```
 */
export type AppModuleLoader = (key: string) => Promise<unknown>

/**
 * Opciones de {@link createServerApp}.
 *
 * @typeParam Env Tipo de las variables o bindings del entorno.
 * @example
 * ```ts
 * import { createServerApp } from "@meekojs/meeko/server";
 * import type { ServerAppOptions } from "@meekojs/meeko/server";
 * import { load, manifest, runtime } from "virtual:meeko-server-app";
 *
 * const options: ServerAppOptions = {
 *   manifest, load, runtime,
 *   production: true,
 *   platform: { name: "node", env: process.env, waitUntil: () => {} },
 *   publicOrigin: "https://example.com",
 * };
 * const app = await createServerApp(options);
 * ```
 */
export interface ServerAppOptions<Env = Readonly<Record<string, string | undefined>>> {
	/** Manifiesto fijado en el build. */
	readonly manifest: AppManifest
	/** Cargador de módulos por clave del manifiesto. */
	readonly load: AppModuleLoader
	/**
	 * Export por defecto de `server/runtime.ts`. Si falta, o no devuelve `sessions`, Meeko crea las
	 * sesiones: en memoria en desarrollo y, en producción, en Redis con `MEEKO_REDIS_URL`.
	 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- `Services` is invariant in `ServerRuntime` (it types the `RequestContext` its callbacks receive), so only `any` accepts the runtime of any services type
	readonly runtime?: ServerRuntimeDefinition<Env, any> | undefined
	/** Modo producción: exige un store de sesiones persistente y oculta los detalles de los errores. */
	readonly production: boolean
	/**
	 * Nombre de la aplicación (el `name` de `package.json`), para el prefijo Redis por defecto de las
	 * sesiones, `meeko:<nombre>:prod:`. La entrada que genera Meeko lo pasa.
	 * @since 1.2.0
	 */
	readonly appName?: string | undefined
	/**
	 * Importa el paquete `redis` del proyecto para las sesiones de producción con `MEEKO_REDIS_URL`
	 * cuando `server/runtime.ts` no declara `sessions`. La entrada que genera Meeko lo pasa en Node,
	 * Bun y Deno si el proyecto instala `redis`; Workers no lo tiene, porque no abre conexiones TCP.
	 * @since 1.2.0
	 */
	readonly loadRedis?: (() => Promise<unknown>) | undefined
	/** Plataforma que recibe la fábrica del runtime y que se usa cuando `fetch` no recibe otra. */
	readonly platform?: ServerPlatform<Env>
	/** Lector de los archivos públicos del build. */
	readonly assets?: AssetReader
	/** Páginas prerenderizadas; sus URL se sirven sin loader ni render. */
	readonly prerender?: PrerenderSource
	/** Añadidos del host a cada documento HTML. */
	readonly document?: DocumentOptions
	/** Sustituye a `ServerRuntime.publicOrigin`. */
	readonly publicOrigin?: string
	/**
	 * Hosts y orígenes adicionales cuyo `Origin` aceptan, sólo en desarrollo, las comprobaciones de
	 * API, RPC, formularios, `session.create` y Socket, además del origen de la aplicación y de
	 * `allowedOrigins`. `meeko dev` pasa aquí `dev.allowedHosts` y `MEEKO_ALLOWED_HOSTS`; con la
	 * opción presente, cada `Origin` rechazado avisa una vez en la consola con la opción que lo
	 * permite. Con `production: true` se ignora: nada se relaja en producción.
	 * @since 1.10.0
	 * @example
	 * ```ts
	 * const app = await createServerApp({ manifest, load, runtime, production: false, devAllowedHosts: ["mi-pc.tailnet.ts.net"] });
	 * ```
	 */
	readonly devAllowedHosts?: DevAllowedHosts
	/** Lo activa `meeko build` mientras prerenderiza páginas. */
	readonly prerendering?: boolean
	/**
	 * Raíz absoluta del proyecto, que recibe la fábrica del runtime como `ServerRuntimeContext.root`.
	 * Las entradas que genera Meeko la pasan en `meeko dev` y en las salidas de Node, Bun y Deno.
	 * @since 1.8.0
	 */
	readonly root?: string | undefined
	/** Broker de Socket si el runtime no declara ninguno, como el de Durable Objects en Cloudflare. */
	readonly defaultSocketPubSub?: SocketPubSub
	/**
	 * Plugins de aplicación del servidor (`*.server.ts` y universales), que se ejecutan una vez por
	 * petición de página antes del render. La entrada que genera Meeko pasa los de `app/plugins` y
	 * los módulos.
	 * @since 1.2.0
	 */
	readonly plugins?: readonly PluginRegistration[]
}

/**
 * Socket de una aplicación con canales: lo que necesita un adaptador para aceptar conexiones.
 *
 * @example
 * ```ts
 * if (app.socket) {
 *   const { hub, pathnamePrefix } = app.socket;
 *   await hub.broadcast("chat", "general", "message", { text: "Mantenimiento en 5 minutos" });
 *   console.log(`Socket en ${pathnamePrefix}/<canal>`);
 * }
 * ```
 */
export interface ServerAppSocket {
	/** Hub que valida y reparte los mensajes. */
	readonly hub: SocketHub
	/** Prefijo de las rutas de los canales, `/_meeko/socket`. */
	readonly pathnamePrefix: string
	/** Tamaño máximo de un mensaje entrante en bytes. */
	readonly maxMessageBytes?: number
	/** Broker del hub; no existe cuando usa su propio `LocalSocketPubSub`. */
	readonly pubsub?: SocketPubSub
	/** Nombre de la cookie de sesión, para hosts que sólo conservan esa cookie con la conexión. */
	readonly sessionCookieName?: string
}

/**
 * Aplicación portable: cada adaptador traduce sus peticiones a `fetch`. La crea
 * {@link createServerApp}.
 *
 * @example
 * ```ts
 * const response = await app.fetch(new Request("http://localhost/api/health"));
 * console.log(response.status);
 * await app.close();
 * ```
 * @see https://meekojs.com/docs/framework#runtime-de-servidor
 */
export interface ServerApp {
	/** Atiende una petición: middleware, assets, páginas, API y RPC. */
	fetch(request: Request, platform?: ServerPlatform): Promise<Response>
	/** Existe cuando la aplicación declara canales Socket. */
	readonly socket?: ServerAppSocket
	/** Manifiesto de la aplicación. */
	readonly manifest: AppManifest
	/** Origen público con el que se comprueba `Origin`; con `publicOrigins`, sólo el principal. */
	readonly publicOrigin?: string
	/**
	 * Orígenes públicos que admite la aplicación, de `MEEKO_PUBLIC_ORIGINS` o de
	 * `ServerRuntime.publicOrigins`. Con ellos, `fetch` resuelve el de cada petición, así que un host
	 * propio no debe cambiar antes el origen de su URL.
	 * @since 2.19.0
	 */
	readonly publicOrigins?: readonly string[]
	/**
	 * Envía un fallo del transporte al mismo observador que los fallos de las peticiones. Desde
	 * `1.3`, `info` identifica un fallo del proceso y llega al observador como tercer argumento.
	 */
	reportError(error: unknown, requestId: string, info?: ServerErrorInfo): void
	/**
	 * Detiene las tareas de `server/tasks` y espera las que estén en marcha y las de segundo plano
	 * registradas en la plataforma de la aplicación, como las de los callbacks de Socket; después
	 * cierra las sesiones y los recursos del runtime.
	 */
	close(): Promise<void>
}

/**
 * Renders a page without server middleware or prerendered output; used by prerendering. A render
 * that does not answer 200 rejects with the first error it reported instead of its error page.
 */
export const renderPage: unique symbol = Symbol.for('meeko.server-app.render-page') as never

/**
 * Renders app/error.meeko as the 404 document of a URL without a route, for any URL: the
 * `404.html` of a static build. A failed render rejects like {@link renderPage}.
 */
export const renderNotFound: unique symbol = Symbol.for('meeko.server-app.render-not-found') as never

/**
 * Renders the shell of the `render: "client"` route whose ID is the request's decoded pathname
 * (`/users/[id]`): its layouts around the empty outlet, for any URL of the route on a static host.
 * A failed render rejects like {@link renderPage}.
 */
export const renderClientShell: unique symbol = Symbol.for('meeko.server-app.render-client-shell') as never

/** Runs a task of `server/tasks` now, whatever its schedule, and rejects with its error; used by `meeko task`. */
export const runTask: unique symbol = Symbol.for('meeko.server-app.run-task') as never

export type InternalServerApp = ServerApp & {
	readonly [runTask]: (name: string) => Promise<void>
	readonly [runDueTasks]: (time: number, tick: number, platform: ServerPlatform) => Promise<void>
	readonly [renderPage]: (request: Request) => Promise<Response>
	readonly [renderNotFound]: (request: Request) => Promise<Response>
	readonly [renderClientShell]: (request: Request) => Promise<Response>
}

function markup(value: DocumentMarkup | undefined, context: { readonly request: Request; readonly nonce: string | undefined }): string {
	return typeof value === 'function' ? value(context) : (value ?? '')
}

function defaultObserver(production: boolean): ServerErrorObserver {
	return (error, requestId) => {
		console.error(`[meeko] request error ${requestId} (${error instanceof Error ? error.name : 'UnknownError'})`)
		if (!production) console.error(error)
	}
}

/** The runtime with its sessions always present: the app's own, or Meeko's defaults. */
type ResolvedRuntime<Env> = Omit<ServerRuntime<unknown, Env>, 'sessions'> & { readonly sessions: SessionManager<unknown> }

/** Releases what the runtime factory created and fails startup with `error`. */
async function closeRuntime(runtime: { readonly close?: (() => void | Promise<void>) | undefined }, error: Error): Promise<never> {
	try {
		await runtime.close?.()
	} catch (cleanupError) {
		throw new AggregateError([error, cleanupError], 'Meeko runtime validation and cleanup failed', { cause: cleanupError })
	}
	throw error
}

async function createRuntime<Env>(options: ServerAppOptions<Env>, platform: ServerPlatform<Env>): Promise<ResolvedRuntime<Env>> {
	const prerendering = options.prerendering === true
	if (options.runtime !== undefined && typeof options.runtime !== 'function') throw new TypeError('server/runtime.ts must default-export defineServerRuntime(...)')
	const runtime: ServerRuntime<unknown, Env> = options.runtime === undefined ? {} : await options.runtime({ env: platform.env, production: options.production, platform: platform.name, prerendering, ...(options.root === undefined ? {} : { root: options.root }) })
	if (!runtime || typeof runtime !== 'object') throw new TypeError('server/runtime.ts must return an object, such as { services } or { sessions: SessionManager }')
	const sessions = runtime.sessions as Partial<SessionManager> | false | undefined
	const allowedOrigins = runtime.allowedOrigins
	if (allowedOrigins !== undefined && (!Array.isArray(allowedOrigins) || !allowedOrigins.every((origin) => typeof origin === 'string'))) {
		await closeRuntime(runtime, new TypeError('server/runtime.ts: allowedOrigins must be an array of origins'))
	}
	if (runtime.isAuthenticated !== undefined && typeof runtime.isAuthenticated !== 'function') {
		await closeRuntime(runtime, new TypeError('server/runtime.ts: isAuthenticated must be a function'))
	}
	try {
		publicRateLimitOptions(runtime.publicRateLimit)
	} catch (error) {
		await closeRuntime(runtime, new TypeError(`server/runtime.ts: ${(error as Error).message}`))
	}
	if (sessions === false) {
		// The application authenticates on its own: no store, so production starts without Redis.
		warnIgnoredSessionEnv(platform.env)
		return { ...runtime, sessions: createDisabledSessions(allowedOrigins ?? [], options.production && !prerendering) }
	}
	if (sessions !== undefined) {
		if (!sessions || typeof sessions.load !== 'function' || typeof sessions.assertMutationAllowed !== 'function') {
			throw new TypeError('server/runtime.ts must return { sessions: SessionManager } or omit sessions (sessions: false disables them)')
		}
		if (allowedOrigins !== undefined) await closeRuntime(runtime, new TypeError('server/runtime.ts returns its own SessionManager: declare allowedOrigins in it, not next to it'))
		warnIgnoredSessionEnv(platform.env)
		return runtime as ResolvedRuntime<Env>
	}
	// Without sessions from the app: memory in development, Redis from MEEKO_REDIS_URL in production.
	let defaults: SessionDefaults
	try {
		defaults = await createSessionDefaults({
			env: platform.env,
			production: options.production,
			prerendering,
			platform: platform.name,
			appName: options.appName,
			loadRedis: options.loadRedis,
			...(allowedOrigins === undefined ? {} : { allowedOrigins }),
		})
	} catch (error) {
		// The factory may already hold resources, such as a database pool.
		try {
			await runtime.close?.()
		} catch (cleanupError) {
			throw new AggregateError([error, cleanupError], 'Meeko session defaults and runtime cleanup failed', { cause: cleanupError })
		}
		throw error
	}
	const ownClose = runtime.close
	return {
		...runtime,
		sessions: defaults.sessions,
		...(ownClose || defaults.close
			? {
					close: async () => {
						const failures: unknown[] = []
						try {
							await ownClose?.()
						} catch (error) {
							failures.push(error)
						}
						try {
							await defaults.close?.()
						} catch (error) {
							failures.push(error)
						}
						if (failures.length === 1) throw failures[0]
						if (failures.length > 1) throw new AggregateError(failures, 'Meeko runtime cleanup failed')
					},
				}
			: {}),
	}
}

/** A `server.headers` path pattern as a regular expression: `*` is any sequence, `/` included. */
function headerPattern(pattern: string): RegExp {
	return new RegExp(
		`^${pattern
			.split('*')
			.map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
			.join('.*')}$`,
	)
}

/**
 * The path the router serves for `pathname`: without empty segments, so neither `//` nor a trailing
 * `/`, and with each segment decoded, as `matchRoute` reads it. `undefined` when a segment does not
 * decode, so no route answers it.
 */
function routedPathname(pathname: string): string | undefined {
	try {
		return `/${pathname.split('/').filter(Boolean).map(decodeURIComponent).join('/')}`
	} catch {
		return undefined
	}
}

/** Whether a response body is JSON: API, RPC, errors and the navigation payloads. */
function jsonResponse(pathname: string, response: Response): boolean {
	if (pathname.startsWith('/api/') || pathname.startsWith('/_meeko/rpc/')) return true
	const type = response.headers.get('content-type')?.toLowerCase() ?? ''
	return type.startsWith('application/json') || type.startsWith('application/meeko+') || /^application\/[^;]*\+json/.test(type)
}

/**
 * The last step of every response of the application: the headers of `server.headers` and of the
 * public file it serves that it does not carry, the CSP when the page handler did not set one (`default-src 'none'` for JSON,
 * the configured policy for the rest), and no shared cache for a response that sets a cookie.
 */
function responseHeaders(policy: ContentSecurityPolicy | undefined, configured: ServerHeaders | undefined, files: AppManifest['publicFileHeaders']): (pathname: string, response: Response) => Response {
	const global: [string, string][] = []
	const patterns: { readonly test: RegExp; readonly headers: readonly [string, string][] }[] = []
	for (const [name, value] of Object.entries(configured ?? {})) {
		if (typeof value === 'string') global.push([name, value])
		else patterns.push({ test: headerPattern(name), headers: Object.entries(value) })
	}
	// Not a pattern: the name of a file only ever reaches its own path, whatever characters it has.
	const fileHeaders = new Map(Object.entries(files ?? {}))
	const basePolicy = policy ? contentSecurityPolicy(policy) : undefined
	return (pathname, response) => {
		// An upgrade (101) or another informational answer cannot be rebuilt.
		if (response.status < 200) return response
		// Later entries win: the global headers first, the public file, then each pattern in written order.
		const extra = new Map<string, string>(global.map(([name, value]) => [name.toLowerCase(), value]))
		for (const [name, value] of Object.entries(fileHeaders.get(pathname) ?? {})) extra.set(name.toLowerCase(), value)
		// The router ignores empty segments and decodes the rest: `//admin/panel` and `/%61dmin/panel`
		// serve `/admin/panel`, so a pattern applies when it matches the written path or the routed one.
		const routed = patterns.length ? routedPathname(pathname) : undefined
		for (const pattern of patterns) {
			if (pattern.test.test(pathname) || (routed !== undefined && pattern.test.test(routed))) for (const [name, value] of pattern.headers) extra.set(name.toLowerCase(), value)
		}
		// A 304 updates the stored response's headers: a policy without the hashes of that document would replace its own.
		const csp = basePolicy && response.status !== 304 && !response.headers.has('content-security-policy') ? (jsonResponse(pathname, response) ? JSON_CONTENT_SECURITY_POLICY : basePolicy) : undefined
		// `public` and `s-maxage` both let a shared cache store the response, also when `headers` adds them.
		const cacheControl = response.headers.get('cache-control') ?? extra.get('cache-control') ?? ''
		const sharedCookie = response.headers.has('set-cookie') && /(?:^|,)\s*(?:public\b|s-maxage\s*=)/i.test(cacheControl)
		const missing = [...extra].filter(([name]) => !response.headers.has(name))
		if (!missing.length && !csp && !sharedCookie) return response
		const headers = new Headers(response.headers)
		for (const [name, value] of missing) headers.set(name, value)
		if (csp) headers.set('content-security-policy', csp)
		// A shared cache would store the cookie with the page and hand it to everyone.
		if (sharedCookie) {
			headers.set('cache-control', 'private, no-store')
			headers.delete('etag')
		}
		return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
	}
}

/**
 * Adds the header of `poweredBy` to a response without one. It writes on the response itself, since
 * rebuilding each one would cost every request; only one with immutable headers (`Response.redirect`,
 * `fetch`) is copied.
 */
function withPoweredBy(response: Response): Response {
	if (response.status < 200 || response.headers.has(POWERED_BY_HEADER)) return response
	try {
		response.headers.set(POWERED_BY_HEADER, POWERED_BY_NAME)
		return response
	} catch {
		const headers = new Headers(response.headers)
		headers.set(POWERED_BY_HEADER, POWERED_BY_NAME)
		return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
	}
}

async function loadDefault<T>(load: AppModuleLoader, key: string, label: string): Promise<T> {
	const module = (await load(key)) as { default?: unknown } | undefined
	if (typeof module?.default !== 'function') throw new Error(`${key}: ${label} requires a default function export`)
	return module.default as T
}

/**
 * Crea la aplicación portable a partir del manifiesto fijado en el build y un cargador de módulos.
 * Llama una vez a la fábrica de `server/runtime.ts`. Si no hay runtime o no declara `sessions`, crea
 * las sesiones: en memoria en desarrollo y, desde `1.2`, en Redis con `MEEKO_REDIS_URL` en
 * producción, con `MEEKO_SESSION_TTL` y `MEEKO_SESSION_SAMESITE`. La entrada que genera
 * `meeko build` la usa; un host propio la sirve con un adaptador como `serveNode`.
 *
 * @param options Manifiesto, cargador, runtime y plataforma.
 * @returns La aplicación.
 * @throws {TypeError} Si el manifiesto es de otra versión, falta el cargador, el runtime devuelve unas
 * `sessions` que no son un `SessionManager`, una variable `MEEKO_SESSION_*`, `MEEKO_TRUST_PROXY` o
 * `MEEKO_PUBLIC_ORIGINS` del entorno de la plataforma no es válida, o `publicOrigin` no está entre los
 * `publicOrigins`.
 * @throws {Error} En producción sin un store persistente: ni `sessions` en `server/runtime.ts` ni
 * `MEEKO_REDIS_URL`, o sin el paquete `redis` o sin conexión con su servidor.
 * @example
 * ```ts
 * import { createServerApp } from "@meekojs/meeko/server";
 * import { serveNode } from "@meekojs/meeko/node";
 * import { load, manifest, runtime } from "virtual:meeko-server-app";
 *
 * const app = await createServerApp({ manifest, load, runtime, production: true });
 * const server = await serveNode(app, { port: 3000, handleSignals: true });
 * ```
 * @see https://meekojs.com/docs/framework#runtime-de-servidor
 */
export async function createServerApp<Env = Readonly<Record<string, string | undefined>>>(options: ServerAppOptions<Env>): Promise<ServerApp> {
	const manifest = options.manifest
	if (!manifest || manifest.version !== 1) throw new TypeError('Unsupported Meeko application manifest; rebuild the application')
	if (typeof options.load !== 'function') throw new TypeError('createServerApp requires a module loader')
	const load = options.load
	const hostPlatform: ServerPlatform<Env> = options.platform ?? createDetachedPlatform({} as Env)
	// Background work started outside a request, such as in Socket callbacks,
	// is tracked so close() waits for it and failures reach the error observer.
	const background = new Set<Promise<unknown>>()
	let reportBackground: (error: unknown) => void = (error) => observeServerError(error, crypto.randomUUID(), defaultObserver(options.production))
	const basePlatform: ServerPlatform<Env> = {
		name: hostPlatform.name,
		env: hostPlatform.env,
		waitUntil(promise) {
			const tracked: Promise<unknown> = Promise.resolve(promise)
				.catch((error: unknown) => reportBackground(error))
				.finally(() => background.delete(tracked))
			background.add(tracked)
			hostPlatform.waitUntil(tracked)
		},
	}
	// A mistyped MEEKO_TRUST_PROXY stops startup instead of failing every rate-limited request.
	trustProxyOf(basePlatform.env)
	const runtime = await createRuntime(options, basePlatform)
	const sessions = runtime.sessions
	// `auth: "required"` of API, RPC and Socket asks the application when it declares how.
	if (runtime.isAuthenticated) setAuthenticator(sessions, runtime.isAuthenticated as Authenticator)
	// The session cookie of Meeko, which `context.cookies` cannot write; none with `sessions: false`.
	const sessionCookieName = !sessionsDisabled(sessions) && typeof sessions.cookieName === 'string' ? sessions.cookieName : undefined
	// Development only: the manager itself also refuses it in production.
	if (!options.production && options.devAllowedHosts !== undefined) sessions[allowDevHosts](options.devAllowedHosts)
	let reporter: ErrorReporter | undefined
	let tasks: TaskScheduler | undefined
	let closing: Promise<void> | undefined
	const close = (): Promise<void> => {
		closing ??= (async () => {
			const failures: unknown[] = []
			// First: a running task still uses the services, and may leave background work.
			await tasks?.close()
			// A scheduled batch waits in the background work: sending it now spares close() its delay.
			await reporter?.flush()
			while (background.size) await Promise.allSettled([...background])
			await reporter?.close()
			try {
				await sessions.close()
			} catch (error) {
				failures.push(error)
			}
			try {
				await runtime.close?.()
			} catch (error) {
				failures.push(error)
			}
			if (failures.length === 1) throw failures[0]
			if (failures.length > 1) throw new AggregateError(failures, 'Meeko runtime cleanup failed')
		})()
		return closing
	}
	try {
		// `auth` of server/runtime.ts: what useAuth() and its endpoints know of the user. A build renders
		// without a request that has a user, so its pages ask the browser to read the session.
		registerServerAuth(sessions, resolveServerAuth(runtime.auth, options.prerendering === true))
		const mcpOAuth = resolveMcpOAuth(runtime.mcpOAuth)
		const configuredOrigin = options.publicOrigin ?? runtime.publicOrigin
		// The build renders its pages for no host in particular.
		const publicOrigins = options.prerendering ? undefined : configuredPublicOrigins(basePlatform.env, runtime.publicOrigins)
		let publicOrigin = configuredOrigin ? publicOriginOf(configuredOrigin) : undefined
		if (publicOrigins && publicOrigin) publicOrigin = mainPublicOrigin(publicOrigins, publicOrigin)
		const hostObserver: ServerErrorObserver = runtime.onError ?? defaultObserver(options.production)
		// A prerendered page fails the build with its full error, so the default
		// observer's private one-line report is left out while one is rendered.
		const prerenderFailures = new AsyncLocalStorage<unknown[]>()
		// An application called while another one serves a request never takes the platform of that one.
		const currentPlatform = (): ServerPlatform => {
			const { platform } = requestStore()
			return platform?.app === basePlatform ? platform.value : basePlatform
		}
		// MEEKO_MONITORING_URL and MEEKO_MONITORING_KEY send every failure to a monitoring endpoint too.
		// A build prerenders with the developer watching: its failures stop it instead.
		reporter = options.prerendering ? undefined : errorReporterFromEnv(basePlatform.env, { app: options.appName, production: options.production, platform: basePlatform.name, waitUntil: (promise) => currentPlatform().waitUntil(promise) })
		// The browser's errors reach the reporter through the application, which holds the key.
		const clientErrors = reporter ? createClientErrorsEndpoint(reporter, basePlatform.env) : undefined
		// MEEKO_MONITORING_SAMPLE adds the latency of each route and the Web Vitals of its pages.
		const performanceMonitor = options.prerendering ? undefined : performanceMonitorFromEnv(basePlatform.env, reporter, manifest)
		const observeFailure = (error: unknown, requestId: string, info: ServerErrorInfo | undefined, monitored: boolean): void => {
			const failures = prerenderFailures.getStore()
			failures?.push(error)
			if (!failures || runtime.onError) {
				if (info) hostObserver(error, requestId, info)
				else hostObserver(error, requestId)
			}
			if (!failures && monitored) reporter?.observe(error, requestId, info)
		}
		const reportError: ServerErrorObserver = (error, requestId, info) => observeFailure(error, requestId, info, true)
		// A host reports the Sockets it refuses, an answer that nobody has to fix: only `onError` receives it.
		const reportHostError: ServerErrorObserver = (error, requestId, info) => observeFailure(error, requestId, info, info !== undefined || !isAccessRefusal(normalizeServerError(error).status))
		reportBackground = (error) => observeServerError(error, crypto.randomUUID(), reportError)
		const servicesFor = async (request: Request, platform: ServerPlatform, cookies: RequestCookies): Promise<unknown> => {
			const services = runtime.services
			return typeof services === 'function' ? await (services as (request: Request, context: ServerServicesContext) => unknown)(request, { platform, cookies }) : (services ?? {})
		}
		/** Cookies are `Secure` by default in production, and in development over HTTPS. */
		const responseStateFor = (request: Request, readOnly = false): ResponseState => new ResponseState(request, { secure: options.production || new URL(request.url).protocol === 'https:', sessionCookieName, readOnly })
		const createContext = async (request: Request): Promise<RequestContext> => {
			const platform = currentPlatform()
			const session = await sessions.load(request)
			// One state for the services factory and the context: what one writes, the other reads.
			const response = responseStateFor(request)
			return buildRequestContext(request, await servicesFor(request, platform, response.cookies), session, platform, { response })
		}
		const dispatch = createContextDispatcher({ manifest: manifest.server, sessions, load, onError: reportError, publicRateLimit: runtime.publicRateLimit })
		const endpoints = async (request: Request): Promise<Response> => {
			// The context's ID once it exists; a new one only for a failure before it.
			let requestId: string | undefined
			try {
				const context = await createContext(request)
				requestId = context.requestId
				return await dispatch(context)
			} catch (error) {
				requestId ??= crypto.randomUUID()
				reportServerError(error, requestId, reportError, request.signal)
				return errorResponse(error, requestId)
			}
		}
		// The page handler adds the stylesheets of each route and the `modulepreload` links of each document, with its nonce.
		// With monitoring, the page says where the browser sends its errors.
		const monitoringTags = (clientErrors ? `<meta name="${MONITORING_META_NAME}" content="${CLIENT_ERRORS_PATH}">` : '') + (performanceMonitor ? `<meta name="${VITALS_META_NAME}" content="${performanceMonitor.sample}">` : '')
		const clientHead = stylesheetLinks(manifest.client.css) + monitoringTags
		// The host's document configuration refines the one baked into the build.
		const documentConfig = mergeDocumentConfigs(normalizeDocumentConfig(manifest.document, 'manifest.document'), options.document?.config)
		const document: DocumentOptions = {
			head: (context) => clientHead + markup(options.document?.head, context),
			...(options.document?.bodyEnd === undefined ? {} : { bodyEnd: options.document.bodyEnd }),
			...(options.document?.nonce === undefined ? {} : { nonce: options.document.nonce }),
			...(documentConfig === undefined ? {} : { config: documentConfig }),
		}
		const pageOptions: PageHandlerOptions = {
			routes: manifest.routes,
			...(manifest.errorPage ? { errorPage: manifest.errorPage } : {}),
			loadPage: async (key) => {
				const module = (await load(key)) as PageModule | undefined
				if (!module || typeof module.renderWithState !== 'function') throw new Error(`Invalid page module: ${key}`)
				return module
			},
			loadRoute: async (key) => {
				const module = (await load(key)) as Record<string, unknown> | undefined
				if (!module || typeof module !== 'object') throw new Error(`Invalid route module: ${key}`)
				return (module.route ?? module.default ?? module) as PageRoute
			},
			loadMiddleware: () => Promise.all(manifest.routeMiddleware.map((key) => loadDefault<RouteMiddleware>(load, key, 'route middleware'))),
			loadNamedMiddleware: (key) => loadDefault<RouteMiddleware>(load, key, 'route middleware'),
			loadServerMiddleware: (key) => loadDefault<ServerRouteMiddleware>(load, key, 'server route middleware'),
			createContext,
			serverFetch: createLocalServerFetch({ manifest: manifest.server, sessions, load, onError: reportError, publicRateLimit: runtime.publicRateLimit }),
			onError: reportError,
			clientEntry: manifest.client.entry,
			modulePreload: createModulePreload(manifest.client, manifest.inlineScripts !== false),
			routeStylesheets: createRouteStylesheets(manifest.client),
			document,
			// A `<MeekoTeleport>` without its target fails the render in development.
			production: options.production,
			// The built-in plugin first: it publishes the outcome of a native form for `useForm`.
			plugins: [formFlashPlugin, ...(options.plugins ?? [])],
			// The ETag of a cached page changes with every deploy; without a build, with every process.
			...(manifest.buildId === undefined ? {} : { buildId: manifest.buildId }),
			...(manifest.codeId === undefined ? {} : { codeId: manifest.codeId }),
			...(sessionCookieName === undefined ? {} : { sessionCookieName }),
		}
		// The CSP applies in production: the scripts and styles that Vite injects in development have
		// neither a nonce nor a hash. The build renders its prerendered pages without it, so the stored
		// HTML never carries the nonce of one response.
		const policy = options.production ? manifest.contentSecurityPolicy : undefined
		const servedPages: PageHandlerOptions = {
			...pageOptions,
			...(options.prerender ? { prerendered: withMonitoringTags(options.prerender, monitoringTags) } : {}),
			...(policy ? { contentSecurityPolicy: policy } : {}),
		}
		const respond = responseHeaders(policy, manifest.headers, manifest.publicFileHeaders)
		const pages = createPageHandler(servedPages)
		const renderOnly = createPageHandler(pageOptions)
		const notFoundOnly = createPageHandler({ ...pageOptions, notFoundOnly: true })
		const clientShell = createPageHandler({ ...pageOptions, clientShell: true })
		const serverMiddleware: ServerMiddleware[] = manifest.serverMiddleware.map((key) => async (request, next) => (await loadDefault<ServerMiddleware>(load, key, 'server middleware'))(request, next))
		const serverHandlers = new Map((manifest.serverHandlers ?? []).map(({ route, file }) => [route, file]))
		const route = async (request: Request): Promise<Response> => {
			const pathname = requestPathname(request)
			const handler = serverHandlers.get(pathname)
			if (handler !== undefined) {
				const response = await (await loadDefault<(request: Request) => Response | Promise<Response>>(load, handler, 'server handler'))(request)
				if (!(response instanceof Response)) throw new TypeError(`${handler}: a server handler must return a Response`)
				return response
			}
			if (pathname.startsWith('/api/') || pathname.startsWith('/_meeko/rpc/')) return endpoints(request)
			if (clientErrors && isClientErrorsEndpoint(pathname)) return clientErrors(request)
			if (performanceMonitor && isClientVitalsEndpoint(pathname)) return performanceMonitor.vitals(request)
			// The endpoints of useAuth() under `/_meeko/session`, behind the server middleware like an API route.
			if (isAuthEndpoint(pathname)) return authEndpoint(request, { sessions, createContext, onError: reportError })
			// The page a native form returned to renders its outcome and deletes the single-use cookie; a
			// cookie for another page is left alone. The served handler skips the stored prerender, the
			// 304 and cache.memory for it (hasFormFlash) and keeps Meeko's CSP, with this response's nonce.
			if (readFormFlash(request)) return consumeFormFlash(request, await pages(request))
			return pages(request)
		}
		const decorated = composeServerMiddleware(serverMiddleware, (request) => (mcpOAuth ? mcpOAuth(request, { sessions, createContext, onError: reportError }, route) : route(request)))
		let socket: ServerAppSocket | undefined
		if (manifest.server.socket?.length) {
			const channels = await loadSocketChannels(manifest.server, load)
			const pubsub = runtime.socket?.pubsub ?? options.defaultSocketPubSub
			// Like rateLimit's memory counter: replicas cannot be counted, so production without a
			// declared broker warns once. An explicit LocalSocketPubSub is the single-instance choice.
			if (!pubsub && options.production && options.prerendering !== true) {
				warnOnce('socket:local-pubsub', '[meeko] Los canales de Socket usan LocalSocketPubSub, el broker en memoria de cada instancia: con varias réplicas o procesos, un broadcast sólo llega a los peers de la instancia que lo publica. Declare socket.pubsub en server/runtime.ts con RedisSocketPubSub, o con new LocalSocketPubSub() si sirve una sola instancia.')
			}
			// An explicit local broker is fine for one process, but `server.workers` forks several.
			if (pubsub instanceof LocalSocketPubSub && isClusterWorker()) {
				warnOnce('socket:local-pubsub-workers', '[meeko] server.workers lanza varios procesos y socket.pubsub es un LocalSocketPubSub, el broker en memoria de cada proceso: un broadcast sólo llega a los peers del proceso que lo publica. Use RedisSocketPubSub, o server.workers: 1.')
			}
			const hub = createSocketHub({
				channels,
				sessions,
				platform: basePlatform,
				// The handshake reads cookies; it has no response to write them to.
				services: (request: Request) => servicesFor(request, currentPlatform(), responseStateFor(request, true).cookies),
				...(runtime.socket?.allowedOrigins ? { allowedOrigins: runtime.socket.allowedOrigins } : {}),
				...(runtime.socket?.maxMessageBytes === undefined ? {} : { maxMessageBytes: runtime.socket.maxMessageBytes }),
				...(runtime.socket?.maxBufferBytes === undefined ? {} : { maxBufferBytes: runtime.socket.maxBufferBytes }),
				...(runtime.socket?.maxPendingDeliveries === undefined ? {} : { maxPendingDeliveries: runtime.socket.maxPendingDeliveries }),
				...(runtime.socket?.sessionRefreshMs === undefined ? {} : { sessionRefreshMs: runtime.socket.sessionRefreshMs }),
				...(pubsub ? { pubsub } : {}),
				// Delivery failures belong to this instance, never to the broadcaster.
				onDeliveryError: runtime.socket?.onDeliveryError ?? ((error) => observeServerError(error, crypto.randomUUID(), reportError)),
			})
			socket = {
				hub,
				pathnamePrefix: '/_meeko/socket',
				...(runtime.socket?.maxMessageBytes === undefined ? {} : { maxMessageBytes: runtime.socket.maxMessageBytes }),
				...(pubsub ? { pubsub } : {}),
				...(sessionCookieName === undefined ? {} : { sessionCookieName }),
			}
		}
		// href(id) in API, RPC and server middleware uses this application's manifest, and the
		// generated server `socket` broadcasts through this application's hub.
		const socketHub = socket?.hub
		// The scope lets a process failure of this request's asynchronous work name it.
		const inApplication = <T>(platform: ServerPlatform, work: () => Promise<T>): Promise<T> => withRequestStore({ scope: createRequestScope(), platform: { app: basePlatform, value: platform }, routes: manifest.routes, ...(socketHub ? { hub: socketHub } : {}) }, work)
		const run = (platform: ServerPlatform, handler: () => Promise<Response>): Promise<Response> =>
			inApplication(platform, async () => {
				try {
					return await handler()
				} catch (error) {
					const requestId = crypto.randomUUID()
					observeServerError(error, requestId, reportError)
					return errorResponse(error, requestId)
				}
			})
		const scheduler = createTaskScheduler({
			tasks: manifest.server.tasks ?? [],
			load,
			execute: (name, definition, signal, platform = basePlatform) =>
				inApplication(platform, async () => {
					// The services factory expects a request; this one has no headers, so nobody is signed in.
					// It never goes through the router: a task is not reachable over HTTP.
					const request = new Request(new URL(`/_meeko/tasks/${name}`, publicOrigin ?? 'http://localhost'))
					const services = (await servicesFor(request, platform, responseStateFor(request, true).cookies)) as ContextServices<unknown>
					await definition.run({ name, services, platform, signal })
				}),
			onError: (error, name) => {
				const requestId = crypto.randomUUID()
				console.error(`[meeko] task ${name} failed ${requestId}`)
				observeServerError(error, requestId, reportError)
			},
		})
		tasks = scheduler
		const renderForBuild = async (handler: (request: Request) => Promise<Response>, request: Request, expected: number): Promise<Response> => {
			const failures: unknown[] = []
			const response = await prerenderFailures.run(failures, () => run(basePlatform, () => handler(rebaseRequest(request, publicOrigin))))
			if (response.status === expected || failures.length === 0) return response
			// The developer runs the build: the page's own error explains the failed render.
			await response.body?.cancel()
			throw failures[0]
		}
		const app: InternalServerApp = {
			fetch(request, platform = basePlatform) {
				// A static file says nothing about the framework, so it does not pay for the header.
				let poweredBy = manifest.poweredBy === true
				return run(platform, async () => {
					// Before anything of the application reads the URL. Not reported: any visitor can send it.
					if (hasNullByte(request.url)) return errorResponse(new ApiError('INVALID_URL', 400), crypto.randomUUID())
					// With several public origins, each request keeps its own; a host that nobody declared gets
					// no further. Not reported either: 421 says that this server does not answer for it.
					const origin = publicOrigins ? requestPublicOrigin(publicOrigins, request, platform) : publicOrigin
					if (publicOrigins && origin === undefined) return errorResponse(new ApiError('UNKNOWN_HOST', 421), crypto.randomUUID())
					// clientAddress(request) in server middleware applies this platform's MEEKO_TRUST_PROXY.
					const normalized = setRequestEnvironment(rebaseRequest(request, origin), platform.env)
					if (options.assets) {
						const asset = await options.assets.get(requestPathname(normalized), normalized)
						if (asset) {
							poweredBy = false
							return asset
						}
					}
					return performanceMonitor ? performanceMonitor.measure(normalized, () => decorated(normalized)) : decorated(normalized)
				}).then((response) => {
					const answer = respond(requestPathname(request), response)
					return poweredBy ? withPoweredBy(answer) : answer
				})
			},
			[renderPage]: (request) => renderForBuild(renderOnly, request, 200),
			[renderNotFound]: (request) => renderForBuild(notFoundOnly, request, 404),
			[renderClientShell]: (request) => renderForBuild(clientShell, request, 200),
			[runTask]: (name) => scheduler.run(name),
			[runDueTasks]: (time, tick, platform) => scheduler.runDue(time, tick, platform),
			manifest,
			...(socket ? { socket } : {}),
			...(publicOrigin ? { publicOrigin } : {}),
			...(publicOrigins ? { publicOrigins: publicOrigins.entries } : {}),
			reportError: (error, requestId, info) => observeServerError(error, requestId, reportHostError, info),
			close,
		}
		// The policy of `processErrors` and the application's own observer, for the hosts that apply it.
		registerProcessErrors(app, runtime.processErrors, runtime.onError, reporter?.observe)
		if (manifest.server.tasks?.length && options.prerendering !== true && tasksEnabled(basePlatform.name, basePlatform.env)) await scheduler.start()
		return app
	} catch (error) {
		try {
			await close()
		} catch (cleanupError) {
			throw new AggregateError([error, cleanupError], 'Meeko application startup and cleanup failed', { cause: cleanupError })
		}
		throw error
	}
}

/**
 * The build stores prerendered HTML without the monitoring tags (it has no key and must not): the
 * server that serves it adds them once per page, at the head offset, with the `ETag` of the result.
 */
function withMonitoringTags(source: PrerenderSource, tags: string): PrerenderSource {
	if (tags === '') return source
	const served = new Map<string, { readonly from: PrerenderedPage; readonly page: PrerenderedPage }>()
	return {
		async get(pathname) {
			const page = await source.get(pathname)
			if (!page || !Number.isSafeInteger(page.headOffset) || page.headOffset < 0 || page.headOffset > page.html.length) return page
			const known = served.get(pathname)
			if (known && known.from.html === page.html && known.from.etag === page.etag) return known.page
			const html = page.html.slice(0, page.headOffset) + tags + page.html.slice(page.headOffset)
			const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html)))
			const etag = `"${btoa(String.fromCharCode(...digest))
				.replaceAll('+', '-')
				.replaceAll('/', '_')
				.replaceAll('=', '')
				.slice(0, 27)}"`
			const result: PrerenderedPage = { ...page, html, etag }
			served.set(pathname, { from: page, page: result })
			return result
		},
	}
}
