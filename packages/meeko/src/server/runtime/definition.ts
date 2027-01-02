import type { Access } from '../../shared/access'
import type { AuthUserResult, ExactAuthUser } from '../../shared/auth'
import type { ServerErrorObserver } from '../errors'
import type { McpOAuthServer } from '../mcp/oauth-server'
import type { RequestRoles } from '../runtime/access'
import type { RequestCookies } from '../runtime/cookies'
import type { PlatformName, ServerPlatform } from '../runtime/platform'
import type { ProcessErrorPolicy } from '../runtime/process-errors'
import type { PublicRateLimit } from '../runtime/rate-limit'
import type { RequestContext } from '../runtime/request-context'
import type { SessionManager } from '../runtime/sessions'
import type { Output, Schema } from '../schema'
import type { SocketDeliveryErrorContext, SocketPubSub } from '../socket/runtime'

import { isEnvSchema, validateServerEnv } from './env-schema'

/** The environment Meeko passes to the runtime: `process.env`, `Deno.env.toObject()` or the bindings. */
type RawEnv = Readonly<Record<string, string | undefined>>

/**
 * Lo que recibe la fábrica de `server/runtime.ts` al crear el runtime de la aplicación.
 *
 * @typeParam Env Tipo de las variables o bindings del entorno.
 * @example
 * ```ts
 * import { MemorySessionStore, SessionManager } from "@meekojs/meeko/server";
 * import type { ServerRuntimeContext } from "@meekojs/meeko/server";
 *
 * function sessionsFor({ production, prerendering }: ServerRuntimeContext): SessionManager {
 *   return new SessionManager({ store: new MemorySessionStore(), production: production && !prerendering });
 * }
 * export default defineServerRuntime((context) => ({ sessions: sessionsFor(context) }));
 * ```
 */
export interface ServerRuntimeContext<Env = Readonly<Record<string, string | undefined>>> {
	/** Variables de entorno (Node, Deno, Bun) o bindings (Workers). */
	readonly env: Env
	/** `true` en producción. */
	readonly production: boolean
	/** Runtime que ejecuta la aplicación. */
	readonly platform: PlatformName
	/** `true` mientras `meeko build` prerenderiza páginas; no se sirve tráfico de clientes. */
	readonly prerendering: boolean
	/**
	 * Ruta absoluta de la raíz del proyecto, para leer sus archivos desde el servidor sin depender de
	 * `import.meta.url`, que el build mueve a `.meeko/output/…`, ni de `process.cwd()`. En `meeko dev`
	 * es la raíz del proyecto; en las salidas de Node, Bun y Deno (también en `meeko start` y en el
	 * prerender), la carpeta tres niveles por encima de la salida, o `MEEKO_ROOT` si está definida
	 * (relativa al directorio de trabajo), para una salida que se despliega fuera del proyecto. En
	 * Cloudflare Workers, sin sistema de archivos, es `undefined`, como en un `createServerApp`
	 * propio que no la pasa.
	 *
	 * @since 1.8.0
	 * @example
	 * ```ts
	 * import { join } from "node:path";
	 *
	 * export default defineServerRuntime(({ root }) => ({
	 *   services: { docs: join(root ?? process.cwd(), "docs") },
	 * }));
	 * ```
	 */
	readonly root?: string | undefined
}

/**
 * Servicios de la aplicación: un objeto compartido o una función que los crea en cada petición.
 * Llegan a páginas, API, RPC y Socket como `RequestContext.services`. Desde `1.10`, la función
 * recibe también `cookies`, las mismas de `RequestContext.cookies`, para crear por petición un
 * cliente que lee y escribe sus propias cookies, como el de `@supabase/ssr`. En el handshake de
 * Socket son de sólo lectura.
 *
 * @typeParam Services Tipo de los servicios.
 * @typeParam Env Tipo de las variables o bindings del entorno.
 * @example
 * ```ts
 * import type { ServerServices } from "@meekojs/meeko/server";
 *
 * type Services = { readonly region: string; readonly startedAt: number };
 * const services: ServerServices<Services, { REGION?: string }> = (request, { platform }) => ({
 *   region: platform.env.REGION ?? "local",
 *   startedAt: Date.now(),
 * });
 * ```
 */
export type ServerServices<Services, Env = unknown> = Services | ((request: Request, context: ServerServicesContext<Env>) => Services | Promise<Services>)

/**
 * Lo que recibe la función `services` de `server/runtime.ts` en cada petición, además de la petición.
 *
 * @typeParam Env Tipo de las variables o bindings del entorno.
 * @since 1.10.0
 * @example
 * ```ts
 * import type { ServerServicesContext } from "@meekojs/meeko/server";
 *
 * const services = (request: Request, { cookies }: ServerServicesContext) => ({
 *   locale: cookies.get("locale") ?? "es",
 * });
 * ```
 */
export interface ServerServicesContext<Env = unknown> {
	/** Runtime que atiende la petición. */
	readonly platform: ServerPlatform<Env>
	/**
	 * Cookies de la petición, las mismas de `RequestContext.cookies` (desde `1.10`): lo que se
	 * escribe llega a la respuesta. De sólo lectura en el handshake de Socket.
	 */
	readonly cookies: RequestCookies
}

/**
 * `auth` de `server/runtime.ts` (desde `1.15`): qué sabe el navegador del usuario y cómo se cierra su
 * sesión. Todo es opcional.
 *
 * - `user` decide qué llega al navegador. Sin ella, `useAuth().user` es siempre `null` y sólo
 *   `loggedIn` sale del servidor: los datos de la sesión pueden tener secretos. Con ella, `loggedIn`
 *   es `user !== null`.
 * - `access` y `roles` (desde `2.1`) dan permisos a cada usuario según sus roles.
 * - `logout` cierra la sesión de un proveedor propio en `POST /_meeko/session/logout`; `logoutScopes`
 *   declara si también sabe cerrar las demás sesiones del usuario.
 * - `loginPath` es la página adonde `requireUser()` envía una petición sin sesión.
 *
 * @typeParam Services Tipo de los servicios.
 * @typeParam Env Tipo de las variables o bindings del entorno.
 * @typeParam User Lo que devuelve `user`; `defineServerRuntime` lo infiere y rechaza los campos que `MeekoUser` no declara.
 * @since 1.15.0
 * @example
 * ```ts
 * // server/runtime.ts
 * import { defineServerRuntime } from "@meekojs/meeko/server";
 *
 * export default defineServerRuntime(() => ({
 *   auth: {
 *     // Sólo el nombre y el rol: nunca el hash de la contraseña ni la sesión completa.
 *     user: ({ session }) => (session.current ? { name: session.current.data.user, role: session.current.data.role } : null),
 *     loginPath: "/entrar",
 *   },
 * }));
 * ```
 * @see https://meekojs.com/docs/framework-auth-composable
 */
export interface ServerAuthOptions<Services = unknown, Env = unknown, User extends AuthUserResult = AuthUserResult> {
	/**
	 * Proyección pública del usuario de la petición: un objeto JSON plano con lo que el navegador
	 * puede ver (su tipo es `AuthUser`, que la aplicación declara con `MeekoUser`), o `null`
	 * sin sesión. Recibe el contexto completo, con `session`, `services` y `cookies`, así que sirve
	 * también con un proveedor propio (`sessions: false`). Sólo se llama cuando la petición está
	 * autenticada (`isAuthenticated`, o una sesión de Meeko); con `sessions: false` y sin
	 * `isAuthenticated`, siempre. Se ejecuta una vez por petición, también en `meeko dev`.
	 *
	 * Con `defineServerRuntime`, el tipo rechaza cualquier campo que `MeekoUser` no declare, también
	 * en un valor que no es un literal (una variable, `session.current.data`, una fila de la base de
	 * datos): construya el objeto campo a campo. Sin declarar `MeekoUser`, rechaza todos los campos.
	 * En ejecución, el servidor rechaza la sesión misma y avisa de campos con nombre de secreto.
	 */
	readonly user?: (context: RequestContext<Services, Env>) => (User & ExactAuthUser<User>) | Promise<User & ExactAuthUser<User>>
	/**
	 * Roles y permisos de la aplicación (desde `2.1`), lo que devuelve `defineAccess`. Con él funcionan
	 * `auth: { can }` en API, RPC y Socket, `requirePermission()`, `hasPermission()` y
	 * `useAuth().can()`. Necesita {@link ServerAuthOptions.roles}.
	 * @since 2.1.0
	 */
	readonly access?: Access
	/**
	 * Roles del usuario de la petición (desde `2.1`): un nombre, varios (sus permisos se suman) o
	 * `null`. Sólo se llama con una petición autenticada, una vez por petición; un visitante sin
	 * sesión nunca tiene permisos. Un rol que `access` no declara no concede nada y deja un aviso.
	 * Leerlo de `session.current.data` es lo más rápido, pero un cambio de rol no llega a las sesiones
	 * abiertas hasta que se renuevan: para aplicarlo al momento, léalo de la base de datos o cierre
	 * las sesiones del usuario con `SessionManager.revokeSubject`. Al navegador llegan los nombres de
	 * sus permisos, no los roles.
	 * @since 2.1.0
	 */
	readonly roles?: (context: RequestContext<Services, Env>) => RequestRoles | Promise<RequestRoles>
	/**
	 * Cierra la sesión de un proveedor propio en `POST /_meeko/session/logout`, tras comprobar Origin
	 * (y el token CSRF, con sesiones de Meeko). Con `sessions: false` es obligatoria para que
	 * `logout()` funcione; con sesiones de Meeko se ejecuta antes de revocar la sesión, que se
	 * revoca aunque falle. Lo que escribe en `context.cookies` llega a la respuesta.
	 *
	 * Desde `1.15` recibe `options.scope`: `"current"` (la sesión de este navegador, lo de siempre),
	 * `"all"` (`logout({ everywhere: true })`: también la de los demás dispositivos) u `"others"`
	 * (`logoutOthers()`: todas menos la de este navegador, que debe seguir abierta). Un hook que sólo
	 * recibe `context` sigue valiendo para `"current"`. Con `sessions: false`, el servidor sólo le pasa
	 * `"others"` y `"all"` si los declara en {@link ServerAuthOptions.logoutScopes}; con sesiones de
	 * Meeko, Meeko revoca las sesiones del usuario por su cuenta y llama al hook con `"all"` siempre
	 * (cierra también al proveedor) y con `"others"` sólo si lo declara.
	 */
	readonly logout?: (context: RequestContext<Services, Env>, options: { readonly scope: 'current' | 'others' | 'all' }) => void | Promise<void>
	/**
	 * Ámbitos de cierre, además de `"current"`, que `logout` sabe aplicar (desde `1.15`): `"others"`
	 * para cerrar las demás sesiones del usuario en su proveedor conservando la de este navegador, y
	 * `"all"` para cerrarlas todas. Sin declararlos, con `sessions: false` el servidor rechaza
	 * `logout({ everywhere: true })` y `logoutOthers()` con `400 LOGOUT_SCOPE_UNSUPPORTED`, en lugar de
	 * cerrar sólo la sesión de este navegador sin avisar; con sesiones de Meeko, sólo decide si el hook
	 * se llama con `"others"`.
	 * @since 1.15.0
	 */
	readonly logoutScopes?: readonly ('others' | 'all')[]
	/** Página de inicio de sesión de `requireUser()`, una ruta de este sitio. Por defecto, `"/login"`. */
	readonly loginPath?: string
}

/**
 * Recursos de servidor de la aplicación, creados una vez por proceso o aislado: sesiones,
 * servicios, política de Socket, origen público, observador de errores y cierre.
 *
 * @typeParam Services Tipo de los servicios.
 * @typeParam Env Tipo de las variables o bindings del entorno.
 * @example
 * ```ts
 * import { MemorySessionStore, SessionManager } from "@meekojs/meeko/server";
 * import type { ServerRuntime } from "@meekojs/meeko/server";
 *
 * const runtime: ServerRuntime<{ readonly startedAt: number }> = {
 *   sessions: new SessionManager({ store: new MemorySessionStore(), production: false }),
 *   services: { startedAt: Date.now() },
 *   socket: { maxMessageBytes: 64 * 1024 },
 *   publicOrigin: "https://example.com",
 *   onError: (error, requestId) => console.error("request failed", requestId, error),
 * };
 * ```
 * @see https://meekojs.com/docs/framework#runtime-de-servidor
 */
export interface ServerRuntime<Services = unknown, Env = unknown, User extends AuthUserResult = AuthUserResult> {
	/**
	 * Gestor de sesiones. En producción necesita un store persistente. Desde `1.2` es opcional: sin
	 * él, Meeko usa memoria en desarrollo y, en producción, Redis con `MEEKO_REDIS_URL` (véase
	 * [Autenticación](https://meekojs.com/docs/framework#autenticación)).
	 *
	 * Desde `1.10`, `false` desactiva las sesiones de Meeko, para una aplicación que autentica con su
	 * propio proveedor (cookies propias, un token): producción arranca sin Redis, `context.session`
	 * lanza un error al usarlo, `auth: "required"` pregunta a {@link ServerRuntime.isAuthenticated}
	 * y `rateLimit` cuenta en la memoria de cada instancia. Las comprobaciones de `Origin` y Fetch
	 * Metadata de las mutaciones se mantienen, con {@link ServerRuntime.allowedOrigins}.
	 */
	readonly sessions?: SessionManager<unknown> | false
	/**
	 * Orígenes adicionales aceptados en las mutaciones de API y RPC y en los formularios nativos
	 * (desde `1.10`), como `https://admin.example.com`, cuando Meeko crea el gestor: sin `sessions`
	 * o con `sessions: false`. Con un `SessionManager` propio, declárelos en su `allowedOrigins`;
	 * tener ambos detiene el arranque.
	 */
	readonly allowedOrigins?: readonly string[]
	/**
	 * Límite por defecto de las rutas públicas (desde `2.4`): las mutaciones de API (`POST`, `PUT`,
	 * `PATCH`, `DELETE`) y los RPC con `auth: "public"`, `"optional"` o sin `auth` que no declaran su
	 * `rateLimit` cuentan por IP de cliente y ruta, como `rateLimit` sin `key`, y por encima
	 * responden `429 RATE_LIMITED` con `Retry-After`. La IP respeta `MEEKO_TRUST_PROXY`; sin ella,
	 * detrás de un proxy todos los clientes comparten la del proxy. `true` permite 60 peticiones por
	 * minuto; `{ limit, window }` fija otro límite. Una ruta se queda sin él con `rateLimit: false`.
	 * Por defecto, ninguno.
	 *
	 * @since 2.4.0
	 * @example
	 * ```ts
	 * export default defineServerRuntime(() => ({ publicRateLimit: { limit: 30, window: "1m" } }));
	 * ```
	 */
	readonly publicRateLimit?: PublicRateLimit
	/**
	 * Decide si la petición está autenticada para `auth: "required"` de API, RPC y Socket (desde
	 * `1.10`), en lugar de comprobar la sesión de Meeko. Recibe el contexto completo, con
	 * `services` y `cookies`, así que puede preguntar al proveedor de la aplicación. Devolver
	 * `false` responde `401 UNAUTHENTICATED`. Con `sessions: false` y sin él, `auth: "required"`
	 * falla con un error de configuración (`500`). Para el usuario en el handler, use `locals`.
	 */
	readonly isAuthenticated?: (context: RequestContext<Services, Env>) => boolean | Promise<boolean>
	/**
	 * Lo que `useAuth()`, `getAuth()` y `GET /_meeko/session` saben del usuario (desde `1.15`): la
	 * proyección pública que llega al navegador, el cierre de sesión de un proveedor propio y la
	 * página de inicio de sesión de `requireUser()`. Sin ella, sólo `loggedIn` llega al navegador.
	 * @since 1.15.0
	 */
	readonly auth?: ServerAuthOptions<Services, Env, User>
	/**
	 * Servidor OAuth 2.1 de los clientes MCP, el que devuelve {@link mcpOAuthServer}: Meeko atiende sus
	 * endpoints bajo `/_meeko/oauth` y publica sus metadatos en `/.well-known`.
	 * @since 2.0.0
	 */
	readonly mcpOAuth?: McpOAuthServer
	/** Se expone como `RequestContext.services` a páginas, API, RPC y canales Socket. */
	readonly services?: ServerServices<Services, Env>
	/** Política de Socket. */
	readonly socket?: {
		/** Broker entre instancias, como `RedisSocketPubSub`. Por defecto, `LocalSocketPubSub`. */
		readonly pubsub?: SocketPubSub
		/** Entregas fallidas a peers locales. Por defecto, `onError` con un ID de petición nuevo. */
		readonly onDeliveryError?: (error: unknown, context: SocketDeliveryErrorContext) => void
		/** Orígenes adicionales aceptados en el handshake. */
		readonly allowedOrigins?: readonly string[]
		/** Tamaño máximo de un mensaje entrante y saliente. Por defecto, 64 KiB. */
		readonly maxMessageBytes?: number
		/** Bytes salientes pendientes por peer antes de cerrarlo. */
		readonly maxBufferBytes?: number
		/** Entregas del broker que un peer puede tener en espera antes de cerrarse con `1013`. Por defecto, 256. */
		readonly maxPendingDeliveries?: number
		/** Milisegundos durante los que una entrega reutiliza la última lectura de sesión del peer. Por defecto, 1000. */
		readonly sessionRefreshMs?: number
	}
	/**
	 * Origen público de la aplicación, como `https://example.com` tras un proxy TLS. Las
	 * comprobaciones de `Origin` de HTTP y de Socket se comparan con él.
	 */
	readonly publicOrigin?: string
	/**
	 * Orígenes públicos de una aplicación que se sirve en varios a la vez, como un subdominio por
	 * cliente. `https://*.ejemplo.app` admite cualquier subdominio de un nivel, sin el dominio, que se
	 * declara aparte; uno en punycode (`xn--…`) se declara completo. `MEEKO_PUBLIC_ORIGINS`, con los
	 * mismos valores separados por comas, la sustituye.
	 *
	 * Una petición a otro host, puerto o esquema responde `421 UNKNOWN_HOST` antes de los middleware,
	 * los archivos y las rutas. En las demás, `context.url.origin` es el del host de la petición, y las
	 * comprobaciones de `Origin` sólo aceptan ese: un subdominio no puede escribir en otro. El host es
	 * el de `Host`; si la lista no incluye su nombre, con cualquier puerto, y `MEEKO_TRUST_PROXY` es un número o `true`, el de
	 * `X-Forwarded-Host`. Con cualquier `MEEKO_TRUST_PROXY`, el esquema es el de `X-Forwarded-Proto`.
	 * El proxy debe fijar esas cabeceras o quitarlas.
	 *
	 * Con ella, `publicOrigin` (o `MEEKO_PUBLIC_ORIGIN`) es sólo el origen principal, para lo que no
	 * nace de una petición, como las tareas, y debe estar en la lista.
	 *
	 * @since 2.19.0
	 * @example
	 * ```ts
	 * // server/runtime.ts
	 * export default defineServerRuntime(() => ({ publicOrigins: ["https://ejemplo.app", "https://*.ejemplo.app"] }));
	 * ```
	 */
	readonly publicOrigins?: readonly string[]
	/**
	 * Recibe los fallos internos con su ID de petición; nunca se envían a los clientes. Desde `1.3`,
	 * también los fallos del proceso (promesas rechazadas sin manejar y excepciones no capturadas),
	 * con un tercer argumento que los identifica.
	 */
	readonly onError?: ServerErrorObserver
	/**
	 * Qué hacer con las promesas rechazadas sin manejar y las excepciones no capturadas del proceso.
	 * Por defecto, un rechazo se informa a `onError` y el servidor sigue atendiendo, y una excepción
	 * se informa y cierra el servidor de forma ordenada con código 1. `false` deja los dos casos al
	 * runtime. Se aplica en `meeko dev`, en las salidas de `meeko build` y en `serveNode` y
	 * `serveDeno` con `handleSignals`.
	 * @since 1.3.0
	 */
	readonly processErrors?: ProcessErrorPolicy | false
	/** Libera los recursos del runtime después de cerrar sus sesiones. */
	readonly close?: () => void | Promise<void>
}

/**
 * Export por defecto de `server/runtime.ts`: la fábrica que Meeko llama una vez por proceso o
 * aislado. Créela con {@link defineServerRuntime}.
 *
 * @typeParam Env Tipo de las variables o bindings del entorno.
 * @typeParam Services Tipo de los servicios.
 * @typeParam User Lo que devuelve `auth.user`; `defineServerRuntime` lo infiere.
 * @example
 * ```ts
 * import { MemorySessionStore, SessionManager } from "@meekojs/meeko/server";
 * import type { ServerRuntimeDefinition } from "@meekojs/meeko/server";
 *
 * const runtime: ServerRuntimeDefinition = ({ production }) => ({
 *   sessions: new SessionManager({ store: new MemorySessionStore(), production }),
 * });
 * export default runtime;
 * ```
 */
export type ServerRuntimeDefinition<Env = Readonly<Record<string, string | undefined>>, Services = unknown, User extends AuthUserResult = AuthUserResult> = (context: ServerRuntimeContext<Env>) => ServerRuntime<Services, Env, User> | Promise<ServerRuntime<Services, Env, User>>

/**
 * Tipo de los servicios que devuelve una definición de runtime: el `services` del objeto que crea la
 * fábrica o, si `services` es una función por petición, lo que ésta devuelve (sin la promesa). Sin
 * `services`, `unknown`. Meeko lo usa para inferir {@link AppServices} de `server/runtime.ts`.
 *
 * @typeParam Definition Tipo de la fábrica, como `typeof runtime` de `server/runtime.ts`.
 * @since 1.7.0
 * @example
 * ```ts
 * import type { ServerRuntimeServices } from "@meekojs/meeko/server";
 * import type runtime from "../../runtime.js";
 *
 * type Services = ServerRuntimeServices<typeof runtime>;
 * export function ready(services: Services): boolean {
 *   return services.db.connected;
 * }
 * ```
 * @see https://meekojs.com/docs/framework#tipos-de-los-servicios
 */
export type ServerRuntimeServices<Definition> = Definition extends (...args: never[]) => infer Result ? (Awaited<Result> extends { readonly services?: infer Services } ? ServicesValue<Exclude<Services, undefined>> : unknown) : unknown

/** The services a `services` option gives: a per-request factory resolves to what it returns. */
type ServicesValue<Services> = Services extends (...args: never[]) => infer Value ? Awaited<Value> : Services

/**
 * Registro de los servicios de la aplicación. Está vacío: `meeko check`, `meeko dev` y el editor lo
 * amplían en `.meeko/types/services.d.ts` con `services`, el tipo que infieren del export por
 * defecto de `server/runtime.ts` (véase {@link ServerRuntimeServices}). Un host propio sin esas
 * declaraciones puede ampliarlo a mano. No valida en ejecución.
 *
 * @since 1.7.0
 * @example
 * ```ts
 * // server/types/services.d.ts, sólo en un host propio: Meeko genera esta declaración.
 * import type {} from "@meekojs/meeko/server";
 * import type { Database } from "../../utils/database.js";
 * declare module "@meekojs/meeko/server" {
 *   interface GeneratedServices { readonly services: { readonly db: Database } }
 * }
 * ```
 * @see https://meekojs.com/docs/framework#tipos-de-los-servicios
 */
// Empty on purpose: the generated declarations add `services` through module augmentation.
export interface GeneratedServices {}

/**
 * Servicios de la aplicación: los de {@link GeneratedServices} (inferidos de `server/runtime.ts`) o
 * `unknown` sin ellos. Es el tipo de `RequestContext.services` cuando no se indica otro, así que
 * `context.services` queda tipado sin conversiones en páginas, `usePage()`, API, RPC, Socket y el
 * middleware de ruta de servidor.
 *
 * @since 1.7.0
 * @example
 * ```ts
 * import type { AppServices } from "@meekojs/meeko/server";
 *
 * export async function countUsers(services: AppServices): Promise<number> {
 *   return services.db.users.count();
 * }
 * ```
 * @see https://meekojs.com/docs/framework#tipos-de-los-servicios
 */
export type AppServices = GeneratedServices extends { readonly services: infer Services } ? Services : unknown

/**
 * `services` of a request context: the written type, or {@link AppServices} for `unknown`, the
 * default of every `services` type parameter. `any` stays `any`.
 */
export type ContextServices<TServices> = 0 extends 1 & TServices ? TServices : unknown extends TServices ? AppServices : TServices

/**
 * Opciones de {@link defineServerRuntime} que se declaran antes de la fábrica.
 *
 * @typeParam EnvSchema Standard Schema de las variables de entorno.
 * @since 1.18.0
 * @example
 * ```ts
 * import * as v from "valibot";
 * import type { ServerRuntimeOptions } from "@meekojs/meeko/server";
 *
 * const env = v.object({ DATABASE_URL: v.pipe(v.string(), v.url()) });
 * const options: ServerRuntimeOptions<typeof env> = { env };
 * ```
 */
export interface ServerRuntimeOptions<EnvSchema extends Schema = Schema> {
	/**
	 * Standard Schema (Valibot, Zod…) de las variables de entorno que la aplicación necesita. Meeko lo
	 * valida una vez al arrancar, antes de llamar a la fábrica y de servir la primera petición, en
	 * `meeko dev`, en `meeko start` y en cada salida de `meeko build`: si una variable falta o no
	 * cumple su formato, el arranque se detiene con un error que nombra cada variable y el mensaje
	 * del esquema, nunca su valor (un mensaje que lo contiene se sustituye por uno genérico). La
	 * fábrica recibe en `env` la salida del esquema, tipada; `platform.env` de cada petición sigue
	 * siendo el entorno sin validar.
	 *
	 * Mientras `meeko build` prerenderiza, la máquina del build no suele tener los secretos de
	 * producción: si el entorno no cumple el esquema, se avisa una vez con los nombres y la fábrica
	 * recibe el entorno sin validar. Compruebe `prerendering` antes de usar una variable que el
	 * prerender no necesita.
	 */
	readonly env: EnvSchema
}

/**
 * Declara en `server/runtime.ts` las sesiones, los servicios y la política de Socket de la
 * aplicación. Meeko llama a la fábrica una vez por proceso con `{ env, production, platform,
 * prerendering }`; con `prerendering` no se sirve tráfico y basta un store en memoria.
 *
 * Desde `1.15`, comprueba también `auth.user`: su tipo de retorno no admite campos que `MeekoUser` no
 * declare, ni en una variable ni en `session.current.data` (véase {@link ExactAuthUser}).
 *
 * Desde `1.18`, acepta antes de la fábrica `{ env }`, un Standard Schema de las variables de entorno
 * que se valida al arrancar; la fábrica recibe su salida (véase {@link ServerRuntimeOptions.env}).
 *
 * El orden de `services` y `auth` no importa: Meeko infiere los servicios aparte (véase
 * {@link AppServices}), y los callbacks del runtime, como `auth.user`, también los reciben tipados.
 *
 * Para tipar los bindings, anota el parámetro de la fábrica con {@link ServerRuntimeContext}, como en
 * el segundo ejemplo. No escribas `defineServerRuntime<Env>(…)`: TypeScript no infiere los demás tipos
 * cuando se pasa uno a mano, así que `context.services` queda como `unknown` y `auth.user` deja de
 * comprobarse contra `MeekoUser`.
 *
 * @param factory Fábrica, síncrona o asíncrona, del runtime.
 * @returns La misma fábrica.
 * @throws {TypeError} Si `factory` no es una función.
 * @example
 * ```ts
 * // server/runtime.ts
 * import { SessionManager } from "@meekojs/meeko/server";
 * import { createDatabase } from "../../framework-server/utils/database.js";
 *
 * export default defineServerRuntime(async ({ env, production, prerendering }) => {
 *   const db = await createDatabase(env.DATABASE_URL);
 *   return {
 *     sessions: new SessionManager({ store: db.sessionStore(), production: production && !prerendering }),
 *     services: (request, { platform }) => ({ db, region: platform.env.REGION }),
 *     publicOrigin: env.MEEKO_PUBLIC_ORIGIN,
 *     close: () => db.close(),
 *   };
 * });
 * ```
 * @example
 * ```ts
 * // server/runtime.ts en Cloudflare Workers
 * import type { D1DatabaseLike } from "@meekojs/meeko/cloudflare";
 * import type { ServerRuntimeContext } from "@meekojs/meeko/server";
 *
 * interface Env { readonly DB?: D1DatabaseLike }
 *
 * // En las rutas, context.services es { db: D1DatabaseLike | undefined }.
 * export default defineServerRuntime(({ env }: ServerRuntimeContext<Env>) => ({ services: { db: env.DB } }));
 * ```
 * @see https://meekojs.com/docs/framework#runtime-de-servidor
 */
export function defineServerRuntime<Env = RawEnv, Services = unknown, User extends AuthUserResult = AuthUserResult>(factory: ServerRuntimeDefinition<Env, Services, User>): ServerRuntimeDefinition<Env, Services>
/**
 * Desde `1.18`, declara el runtime de servidor con un Standard Schema de las variables de entorno: Meeko lo valida
 * al arrancar, antes de llamar a la fábrica y de servir, y la fábrica recibe en `env` su salida.
 * Si una variable falta o no cumple el esquema, el arranque se detiene con un error que la nombra
 * sin mostrar su valor.
 *
 * @param options `env`, el Standard Schema de las variables (véase {@link ServerRuntimeOptions.env}).
 * @param factory Fábrica, síncrona o asíncrona, del runtime; recibe en `env` la salida del esquema.
 * @returns Una definición que valida el entorno y llama a la fábrica.
 * @throws {TypeError} Si `env` no es un Standard Schema o `factory` no es una función.
 * @example
 * ```ts
 * // server/runtime.ts
 * import * as v from "valibot";
 *
 * const env = v.object({
 *   DATABASE_URL: v.pipe(v.string(), v.url()),
 *   // 32 bytes en base64.
 *   ENCRYPTION_KEY: v.pipe(v.string(), v.length(44)),
 * });
 *
 * export default defineServerRuntime({ env }, ({ env }) => ({
 *   services: { databaseUrl: env.DATABASE_URL, encryptionKey: env.ENCRYPTION_KEY },
 * }));
 * ```
 * @see https://meekojs.com/docs/framework#runtime-de-servidor
 */
export function defineServerRuntime<EnvSchema extends Schema, Services = unknown, User extends AuthUserResult = AuthUserResult>(options: ServerRuntimeOptions<EnvSchema>, factory: (context: ServerRuntimeContext<Output<EnvSchema>>) => ServerRuntime<Services, RawEnv, User> | Promise<ServerRuntime<Services, RawEnv, User>>): ServerRuntimeDefinition<RawEnv, Services>
export function defineServerRuntime(first: unknown, second?: unknown): unknown {
	const [options, factory] = second === undefined ? [undefined, first] : [first as Partial<ServerRuntimeOptions> | undefined, second]
	if (typeof factory !== 'function') throw new TypeError('defineServerRuntime requires a factory function')
	if (options === undefined) return factory
	const schema = options?.env
	if (!isEnvSchema(schema)) throw new TypeError('defineServerRuntime: env must be a Standard Schema of the environment variables, such as v.object({ DATABASE_URL: v.string() })')
	const create = factory as ServerRuntimeDefinition<unknown>
	const validated: ServerRuntimeDefinition<RawEnv> = async (context) => create({ ...context, env: await validateServerEnv(schema, context.env, context.prerendering) })
	return validated
}
