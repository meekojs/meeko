import type { DevtoolsPanelPosition } from '../devtools-ui/index'
import type { ContentSecurityPolicy } from '../server/runtime/csp'
import type { DevAllowedHosts } from '../server/runtime/dev-hosts'
import type { DocumentConfig } from '../shared/head'
import type { AttributeValuesMode } from '../shared/html-attribute-values'
import type { ThemeConfig } from '../shared/theme'
import type { ClassProvider, MeekoModuleEntry } from './define-meeko-module'
import type { PwaConfig } from './pwa/options'

/**
 * Archivo de cabeceras que escribe el adaptador `static` en su salida: `"_headers"` es el formato
 * de Netlify y Cloudflare Pages (`/_headers`); `"nginx"`, un archivo de directivas `add_header`
 * en `/_meeko/headers.conf` para incluir con `include` en cada `location`.
 *
 * @since 1.3.0
 * @example
 * ```ts
 * import type { StaticHeaderFile } from "@meekojs/meeko/framework";
 *
 * const files: StaticHeaderFile[] = process.env.NETLIFY ? ["_headers"] : ["nginx"];
 * ```
 * @see https://meekojs.com/docs/framework#sitio-estático
 */
export type StaticHeaderFile = '_headers' | 'nginx'

/**
 * Cabeceras de las respuestas de un adaptador con servidor (`server.headers`). Una clave con nombre
 * de cabecera se aplica a todas las respuestas; una clave que empieza por `/` es un patrón de ruta
 * (`pathname`, sin query) cuyas cabeceras se aplican sólo a las URL que coinciden, después de las
 * globales y en el orden escrito. En el patrón, `*` sustituye a cualquier secuencia de caracteres,
 * `/` incluida: `"/docs/*"` coincide con `/docs/api`, pero no con `/docs`. Una cabecera que la
 * respuesta ya trae (de un handler, un middleware o Meeko) no se sustituye.
 *
 * @since 1.7.0
 * @example
 * ```ts
 * import type { ServerHeaders } from "@meekojs/meeko/framework";
 *
 * const headers: ServerHeaders = {
 *   "X-Content-Type-Options": "nosniff",
 *   "Referrer-Policy": "strict-origin-when-cross-origin",
 *   "/admin/*": { "X-Robots-Tag": "noindex" },
 * };
 * ```
 * @see https://meekojs.com/docs/framework#csp-y-cabeceras-en-los-adaptadores-con-servidor
 */
export type ServerHeaders = Readonly<Record<string, string | Readonly<Record<string, string>>>>

/**
 * Cabeceras de respuesta de los adaptadores con servidor (`node`, `bun`, `deno` y `cloudflare`).
 * Se fijan en el build y se aplican en producción (`meeko start` y las salidas de cada
 * adaptador), no en `meeko dev`.
 *
 * @since 1.7.0
 * @example
 * ```ts
 * import type { ServerResponseConfig } from "@meekojs/meeko/framework";
 *
 * const response: ServerResponseConfig = {
 *   contentSecurityPolicy: { "default-src": ["'self'"], "object-src": ["'none'"], "base-uri": ["'none'"] },
 *   headers: { "X-Content-Type-Options": "nosniff" },
 * };
 * ```
 * @see https://meekojs.com/docs/framework#csp-y-cabeceras-en-los-adaptadores-con-servidor
 */
export interface ServerResponseConfig {
	/**
	 * Política `Content-Security-Policy`, por directiva. Meeko le añade, según la respuesta: los
	 * hashes del build en una página prerenderizada; un nonce por petición en una página SSR; los
	 * hashes de su HTML en una página SSR con `cache`, y `default-src 'none'; frame-ancestors 'none'`
	 * sustituye a la política en el JSON de API, RPC y navegación. Nunca añade un nonce ni un hash a
	 * una directiva con `'unsafe-inline'`. Desde `2.4`, con `secureDefaults`, cada directiva sustituye a la
	 * de la política base y `false` la quita.
	 * @since 1.7.0
	 */
	readonly contentSecurityPolicy?: ContentSecurityPolicy | false
	/**
	 * Otras cabeceras, globales o por patrón de ruta (véase {@link ServerHeaders}).
	 * `Content-Security-Policy` no se admite aquí: use `contentSecurityPolicy`.
	 * @since 1.7.0
	 */
	readonly headers?: ServerHeaders
	/**
	 * Cabeceras de seguridad por defecto, aunque la configuración no las escriba:
	 *
	 * - `Content-Security-Policy`: `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none';
	 *   base-uri 'none'; frame-ancestors 'none'; form-action 'self'`, más el nonce o los hashes que Meeko
	 *   añade a cada página. `style-src` admite `'unsafe-inline'` por los atributos `style` de los
	 *   componentes, e `img-src` admite `data:` por el icono vacío que Meeko escribe en una página sin icono propio.
	 * - `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` y
	 *   `Cross-Origin-Opener-Policy: same-origin`.
	 * - `Permissions-Policy`: sin cámara, micrófono, geolocalización, pagos ni USB.
	 * - `Strict-Transport-Security: max-age=31536000`, sin `includeSubDomains`, sólo si `site` es un
	 *   origen `https:` que no es local: el navegador la guarda para el host, con cualquier puerto.
	 *
	 * Cada directiva de `contentSecurityPolicy` sustituye a la de la base y añade las que falten;
	 * `contentSecurityPolicy: false` quita la política. Una cabecera de `headers` con el mismo nombre
	 * (global o por patrón) gana a la de la base: `Cross-Origin-Opener-Policy: "unsafe-none"` para una
	 * ventana emergente que necesita `window.opener`, como algunos inicios de sesión OAuth, o
	 * `Strict-Transport-Security: "max-age=0"` para retirar HSTS. Como todas estas cabeceras, se aplica
	 * en producción, no en `meeko dev`. Un script, un estilo, una imagen o una fuente de otro origen
	 * (una analítica, un CDN) o en una URL `blob:` necesita su directiva, como
	 * `"img-src": ["'self'", "https://images.example"]`; una directiva propia sustituye a la de la base.
	 *
	 * @since 2.4.0
	 * @example
	 * ```ts
	 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
	 *
	 * export default defineMeekoConfig({
	 *   server: {
	 *     adapter: "node",
	 *     secureDefaults: true,
	 *     contentSecurityPolicy: { "img-src": ["'self'", "https://images.example"] },
	 *   },
	 * });
	 * ```
	 */
	readonly secureDefaults?: boolean
	/**
	 * `Cache-Control` de los archivos de `public/` de la aplicación, por patrón de ruta pública. Cada
	 * clave es un patrón sobre la ruta URL (empieza por `/`, sin query y decodificada) donde `*`
	 * sustituye a cualquier secuencia dentro de un segmento y `**` a cualquiera, `/` incluida
	 * (`"/fonts/**"`, `"/*.png"`); el valor es la cabecera literal (`"public, max-age=31536000"`) o
	 * `false` para dejar el comportamiento por defecto (revalidar). Gana el primer patrón que coincide
	 * en el orden escrito. No afecta a `/assets/` con hash, a los archivos de módulos ni a las
	 * páginas. Se fija en el build y se aplica en `meeko start` y en los adaptadores `node`, `bun`,
	 * `deno` y `cloudflare`; `meeko dev` no la aplica y el adaptador `static` no la admite.
	 *
	 * Una ruta que se actualiza con la aplicación no debería llevar `immutable` ni una caducidad
	 * larga: el navegador serviría la copia vieja hasta que caduque.
	 *
	 * @since 1.14.0
	 * @example
	 * ```ts
	 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
	 *
	 * export default defineMeekoConfig({
	 *   server: {
	 *     adapter: "node",
	 *     publicCache: { "/fonts/**": "public, max-age=31536000, immutable", "/*.png": "public, max-age=86400" },
	 *   },
	 * });
	 * ```
	 */
	readonly publicCache?: Readonly<Record<string, string | false>>
}

/** Dirección en la que escuchan los adaptadores `node` y, desde `2.14`, `bun` y `deno`. */
interface ServerListenConfig {
	/** Interfaz en la que escucha el servidor construido y `meeko dev`. Por defecto, `127.0.0.1`; `MEEKO_HOST` la sustituye. */
	readonly host?: string
	/** Puerto del servidor. Por defecto, `4173`; `MEEKO_PORT` o `PORT` lo sustituyen. */
	readonly port?: number
}

/**
 * Destino de ejecución de `meeko build`, una unión discriminada por `adapter`. Cada adaptador
 * escribe en `.meeko/output/<adapter>/`; `--adapter` de la CLI tiene prioridad.
 *
 * @example
 * ```ts
 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
 *
 * export default defineMeekoConfig({
 *   server: { adapter: "cloudflare", name: "mi-app", wrangler: { vars: { MEEKO_PUBLIC_ORIGIN: "https://mi-app.example" } } },
 * });
 * ```
 * @see https://meekojs.com/docs/framework#build-despliegue-y-verificación
 */
export type MeekoServerConfig =
	| ({
			/** Servidor Node en `.meeko/output/node/`, el que sirve `meeko start`. */
			readonly adapter: 'node'
			/**
			 * Procesos de `meeko start` (y de `node .meeko/output/node/index.mjs`) que atienden las
			 * peticiones en el mismo puerto con `node:cluster`: un entero positivo o `"auto"`, uno por
			 * núcleo disponible. Por defecto, 1: un solo proceso, sin cluster. `MEEKO_WORKERS` lo
			 * sustituye al arrancar. El proceso primario no carga la aplicación: arranca los procesos,
			 * escribe una sola vez sus avisos, arranca otro cuando uno falla (con una espera creciente) y
			 * los cierra de forma ordenada con `SIGINT` o `SIGTERM`. El estado en memoria es de cada
			 * proceso: Socket necesita `socket.pubsub` (como `RedisSocketPubSub`) para llegar a los peers
			 * de todos, y `rateLimit`, un store de sesiones que cuente, como Redis. `cache.memory` de
			 * las páginas se comparte entre los procesos desde `2.0`. No afecta a `meeko dev`.
			 * @since 1.18.0
			 */
			readonly workers?: number | 'auto'
			/**
			 * Milisegundos que el servidor espera, tras `SIGINT` o `SIGTERM`, a que terminen las
			 * peticiones en curso antes de cerrar sus conexiones (y, con `workers` mayor que 1, antes de
			 * terminar con `SIGKILL` cada proceso). Un entero entre 0 y 2147483647. Por defecto,
			 * 10000; `MEEKO_SHUTDOWN_TIMEOUT` lo sustituye al arrancar. Súbelo si una petición larga,
			 * como la llamada a un modelo de IA, debe terminar durante un despliegue. El trabajo de
			 * `waitUntil` se espera siempre, sin este límite.
			 * @since 2.9.0
			 */
			readonly shutdownTimeout?: number
	  } & ServerListenConfig &
			ServerResponseConfig)
	| ({
			/** Worker de Cloudflare con su `wrangler.jsonc`, en `.meeko/output/cloudflare/`. */
			readonly adapter: 'cloudflare'
			/** Nombre del Worker en el `wrangler.jsonc` generado. Por defecto, el nombre del paquete. */
			readonly name?: string
			/** Clase Durable Object exportada para las salas de Socket. Por defecto, `MeekoSocketRoom`. */
			readonly socketClassName?: string
			/** Fecha de compatibilidad de Workers (`YYYY-MM-DD`). Por defecto, la fecha con la que se prueba Meeko. */
			readonly compatibilityDate?: string
			/**
			 * Campos adicionales de `wrangler.jsonc`, como `d1_databases`, `vars` o `routes`.
			 * `compatibility_flags` y `durable_objects.bindings` se combinan con los de Meeko. La clase de
			 * salas recibe la migración de Meeko sólo si no hay `migrations`; un historial existente debe
			 * crearla él mismo, y un mapa `exports` recibe su entrada. `main`, `assets`, `no_bundle` y
			 * `find_additional_modules` pertenecen a Meeko.
			 */
			readonly wrangler?: Readonly<Record<string, unknown>>
	  } & ServerResponseConfig)
	| ({
			/** Servidor Deno en `.meeko/output/deno/`. */
			readonly adapter: 'deno'
			/**
			 * Procesos que atienden las peticiones en el mismo puerto, como en el adaptador `node`: un
			 * entero positivo o `"auto"`, uno por núcleo disponible. Por defecto, 1; `MEEKO_WORKERS` lo
			 * sustituye al arrancar. Usa `Deno.serve({ reusePort })`, que sólo reparte las conexiones en
			 * Linux: en otro sistema se avisa y se sirve con un proceso. El proceso principal necesita
			 * `--allow-run` y arranca los demás con `deno run -A --unstable-net`, es decir, con todos los
			 * permisos aunque él tenga menos (y avisa si es así). `MEEKO_WORKER_PERMISSIONS`, con las
			 * opciones separadas por espacios (`--allow-net --allow-read=.`), sustituye a `-A`.
			 * @since 2.0.0
			 */
			readonly workers?: number | 'auto'
			/**
			 * Milisegundos que el servidor espera, tras `SIGINT` o `SIGTERM`, a que terminen las
			 * peticiones en curso. Al vencer, cierra la aplicación y termina el proceso, que corta las que
			 * queden: Deno no permite cortarlas de otro modo mientras se cierra. Los WebSocket de Socket no
			 * cuentan: se cierran al empezar, con el código 1001. Un entero entre 0 y 2147483647;
			 * `MEEKO_SHUTDOWN_TIMEOUT` lo sustituye al arrancar. Por defecto, sin límite, y no los 8000 de
			 * `bun`: la salida de Deno siempre ha esperado a que terminen, y un plazo cortaría descargas
			 * que hoy acaban. Configúralo si hay respuestas que no terminan solas, como las de
			 * `text/event-stream`, y por debajo del plazo de quien detiene el proceso (10 s en Docker). El
			 * trabajo de `waitUntil` se espera siempre, sin este límite; con `workers`, hasta 5 s después
			 * del plazo y nunca menos de 15 s en total.
			 * @since 2.18.0
			 */
			readonly shutdownTimeout?: number
	  } & ServerListenConfig &
			ServerResponseConfig)
	| ({
			/** Servidor Bun en `.meeko/output/bun/`. */
			readonly adapter: 'bun'
			/**
			 * Procesos que atienden las peticiones en el mismo puerto, como en el adaptador `node`: un
			 * entero positivo o `"auto"`, uno por núcleo disponible. Por defecto, 1; `MEEKO_WORKERS` lo
			 * sustituye al arrancar. Usa `Bun.serve({ reusePort })`, que sólo reparte las conexiones en
			 * Linux: en otro sistema se avisa y se sirve con un proceso.
			 * @since 2.0.0
			 */
			readonly workers?: number | 'auto'
			/**
			 * Segundos sin tráfico tras los que Bun cierra una conexión HTTP (`Bun.serve({ idleTimeout })`).
			 * Un entero entre 0 y 255; 0 lo desactiva. Por defecto, 120: el de Bun, 10 s, cortaba una
			 * descarga en pausa, una subida con una pausa larga o una ruta lenta en empezar a responder.
			 * No afecta a los WebSocket de Socket, que usan `idleTimeout` de `createBunServer`.
			 * @since 2.14.0
			 */
			readonly idleTimeout?: number
			/**
			 * Bytes del cuerpo más grande que Bun acepta (`Bun.serve({ maxRequestBodySize })`); a uno mayor
			 * responde `413` antes de llegar a la aplicación. Un entero positivo. Por defecto, 128 MiB;
			 * `MEEKO_MAX_REQUEST_BODY_SIZE` lo sustituye al arrancar. Súbelo para una ruta que lee
			 * `request.body` en stream, sin guardarlo entero en memoria. Vale para todas las rutas: las que
			 * declaran `body` o `form` conservan `bodyLimit`, que no pasa de 128 MiB, pero la que lee
			 * `request` por su cuenta, también con `text()` o `json()`, debe comprobar su propio máximo.
			 * @since 2.18.0
			 */
			readonly maxRequestBodySize?: number
			/**
			 * Milisegundos que el servidor espera, tras `SIGINT` o `SIGTERM`, a que terminen las
			 * peticiones en curso antes de cortar sus conexiones. Los WebSocket de Socket no cuentan: se
			 * cierran al empezar, con el código 1001. Un entero entre 0 y 2147483647. Por defecto, 8000,
			 * para que la aplicación llegue a cerrarse dentro de los 10 s que da Docker;
			 * `MEEKO_SHUTDOWN_TIMEOUT` lo sustituye al arrancar. Si lo subes, sube también el plazo de
			 * quien detiene el proceso. El trabajo de `waitUntil` se espera siempre, sin este límite; con
			 * `workers`, hasta 5 s después del plazo y nunca menos de 15 s en total.
			 * @since 2.14.0
			 */
			readonly shutdownTimeout?: number
	  } & ServerListenConfig &
			ServerResponseConfig)
	| {
			/**
			 * Sitio estático en `.meeko/output/static/`, sin servidor: los assets, `public/`, cada página
			 * prerenderizada como `<ruta>/index.html` con su payload `<ruta>/index.meeko.json` y
			 * `404.html` de la página de error de la app o de la predeterminada. Las páginas deben usar
			 * `render: "prerender"` o, desde `1.15`, `render: "client"`, cuyo shell (los layouts con el
			 * outlet vacío) se escribe en `<ID de la ruta>/index.html` y sirve todas sus URL. La
			 * aplicación no puede tener API, RPC, Socket ni middleware de servidor (`MEEK143` desde `1.15`).
			 * @since 1.3.0
			 */
			readonly adapter: 'static'
			/**
			 * Política `Content-Security-Policy` de todas las páginas, por directiva. El build añade a
			 * `script-src` el hash SHA-256 de cada `<script>` en línea que ejecutan las páginas, y falla si
			 * una página tiene JavaScript que un hash no puede permitir (atributos `on*` o URL
			 * `javascript:`). Se escribe en `headerFiles`.
			 * @since 1.3.0
			 */
			readonly contentSecurityPolicy?: ContentSecurityPolicy
			/**
			 * Otras cabeceras de todas las respuestas, como `Referrer-Policy` o `Permissions-Policy`. Se
			 * escriben en `headerFiles` después de la CSP.
			 * @since 1.3.0
			 */
			readonly headers?: Readonly<Record<string, string>>
			/**
			 * Archivos de cabeceras para el hosting: `"_headers"` (Netlify, Cloudflare Pages) y `"nginx"`
			 * (`_meeko/headers.conf`). Por defecto, ninguno: el hosting configura sus cabeceras. Desde
			 * `1.15`, con rutas dinámicas `render: "client"`, cada formato añade sus reglas de reescritura
			 * hacia el shell de la ruta: `_redirects` y `_meeko/fallback.conf`.
			 * @since 1.3.0
			 */
			readonly headerFiles?: readonly StaticHeaderFile[]
			/**
			 * `false` escribe las páginas sin ningún script en línea, para un sitio con `script-src
			 * 'self'` y sin hashes, como una extensión de Chrome (Manifest V3): el de `theme` y los de
			 * `document.head.script` van como archivos en `/assets/`, y la precarga de módulos, como
			 * `<link>`. El build falla si queda otro, como uno de `useHead`, o un atributo `on*`. No
			 * afecta a `meeko dev`. Por defecto, `true`.
			 * @since 2.18.0
			 */
			readonly inlineScripts?: boolean
	  }

/**
 * Nombre de un adaptador de build: `"node"`, `"cloudflare"`, `"deno"`, `"bun"` o, desde `1.3`,
 * `"static"`.
 *
 * @example
 * ```ts
 * import type { MeekoAdapterName } from "@meekojs/meeko/build";
 *
 * const adapter: MeekoAdapterName = process.env.MEEKO_ADAPTER === "bun" ? "bun" : "node";
 * ```
 */
export type MeekoAdapterName = MeekoServerConfig['adapter']

/**
 * Opciones de `sitemap` en `meeko.config.ts`.
 *
 * @since 1.3.0
 * @example
 * ```ts
 * import type { SitemapConfig } from "@meekojs/meeko/framework";
 *
 * const sitemap: SitemapConfig = { exclude: ["/admin", "/admin/*", "/borradores/*"] };
 * ```
 * @see https://meekojs.com/docs/framework#sitemapxml-y-robotstxt
 */
export interface SitemapConfig {
	/**
	 * Rutas (`pathname`) que no se listan. `*` sustituye a cualquier secuencia de caracteres, `/`
	 * incluida: `"/admin/*"` excluye todo lo que hay bajo `/admin/`, pero no `/admin`.
	 */
	readonly exclude?: readonly string[]
}

export type { SitemapEntriesContext, SitemapEntry } from '../shared/definitions/sitemap'

/**
 * Opciones de `robots` en `meeko.config.ts`: las reglas para `User-agent: *`.
 *
 * @since 1.3.0
 * @example
 * ```ts
 * import type { RobotsConfig } from "@meekojs/meeko/framework";
 *
 * const robots: RobotsConfig = { disallow: ["/admin/"] };
 * ```
 * @see https://meekojs.com/docs/framework#sitemapxml-y-robotstxt
 */
export interface RobotsConfig {
	/** Prefijos permitidos (`Allow:`). Por defecto, `["/"]` si no hay `disallow`. */
	readonly allow?: readonly string[]
	/** Prefijos prohibidos (`Disallow:`). */
	readonly disallow?: readonly string[]
}

/**
 * Opciones de `devtools` en `meeko.config.ts`. Un objeto activa DevTools: sin `panel`, el panel
 * se monta igual que con `devtools: true`.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * import type { MeekoDevtoolsConfig } from "@meekojs/meeko/framework";
 *
 * const devtools: MeekoDevtoolsConfig = { panel: true, position: "bottom-left" };
 * ```
 * @see https://meekojs.com/docs/devtools#panel-dentro-de-la-página
 */
export interface MeekoDevtoolsConfig {
	/** Monta el panel dentro de la página en `meeko dev`. Por defecto, `true`. */
	readonly panel?: boolean
	/** Esquina de la ventana en la que se fija el panel. Por defecto, `"bottom-right"`. */
	readonly position?: DevtoolsPanelPosition
}

/**
 * Configuración de proyecto de `meeko.config.ts`. Créela con {@link defineMeekoConfig}.
 *
 * @example
 * ```ts
 * import type { MeekoConfig } from "@meekojs/meeko/framework";
 *
 * const config: MeekoConfig = {
 *   layers: ["./layers/base"],
 *   modules: ["@acme/seo", ["./modules/hello", { greeting: "Hola" }]],
 *   imports: { serverDirs: ["server/services"] },
 *   server: { adapter: "node", port: 3000 },
 * };
 * ```
 * @see https://meekojs.com/docs/framework#layers
 */
export interface MeekoConfig {
	/** Activa View Transitions nativas en la navegación cliente; desactivadas por defecto. Respeta movimiento reducido. */
	readonly viewTransitions?: boolean
	/** Component directories, relative to each source root. The default `app/components` is always included. */
	readonly components?: {
		/** Incluye las subcarpetas en el nombre del componente; `false` usa sólo el nombre del archivo. Por defecto, `true`. */
		readonly pathPrefix?: boolean
		readonly dirs?: readonly {
			/** Relative directory below the project or layer root. */
			readonly path: string
			/** PascalCase prefix for component names; defaults to an empty string. */
			readonly prefix?: string
		}[]
	}
	/**
	 * Layers: carpetas del proyecto con su propio `app/pages`, componentes, autoimports y
	 * `app/plugins`, aplicadas después de la aplicación en el orden escrito. Desde `2.4` también se
	 * registran sus `server/api`, `server/rpc`, `server/socket` y `server/tasks`. Las colisiones de
	 * URL, de ruta de API, de procedimiento, de canal o de tarea fallan.
	 * @since 1.2.0
	 */
	readonly layers?: readonly string[]
	/** Alias de `layers` que se mantiene: sus carpetas van antes que las de `layers`. */
	readonly extends?: readonly string[]
	/**
	 * Módulos creados con `defineMeekoModule`: el nombre de un paquete o la ruta de un módulo,
	 * aplicados en orden. Sus opciones van en la clave que declara su `meta.configKey`.
	 */
	readonly modules?: readonly MeekoModuleEntry[]
	/**
	 * Carpetas de autoimports además de las de por defecto, relativas a la raíz del proyecto y de
	 * cada layer. Cada carpeta toma el ámbito de la carpeta que la contiene, como las de por defecto.
	 */
	readonly imports?: {
		/**
		 * Carpetas dentro de `app/` cuyos exports se autoimportan con el ámbito de `app/`: en el
		 * navegador y en SSR (componentes, páginas y `.ts` de `app/`), no en `shared/` ni en `server/`.
		 * Sólo exports: los `.meeko` de estas carpetas no se registran como componentes.
		 * @since 1.3.0
		 * @example
		 * ```ts
		 * imports: { appDirs: ["app/services", "app/features/cart"] }
		 * ```
		 */
		readonly appDirs?: readonly string[]
		/**
		 * Carpetas dentro de `shared/` cuyos exports se autoimportan con el ámbito de `shared/`: en
		 * `app/`, en `server/` y en el propio `shared/`.
		 * @since 1.3.0
		 * @example
		 * ```ts
		 * imports: { sharedDirs: ["shared/validators"] }
		 * ```
		 */
		readonly sharedDirs?: readonly string[]
		/** Carpetas dentro de `server/` cuyos exports se autoimportan sólo en el código de servidor. */
		readonly serverDirs?: readonly string[]
	}
	/**
	 * Aliases de ruta propios, o cambios de los de Meeko. Cada clave es un prefijo que termina en `/`
	 * y cada valor, una carpeta del proyecto (relativa a su raíz; también la de un layer) o `false`
	 * para quitar el alias. Por defecto existen `~/` (la raíz del proyecto), `@/` (`app/`),
	 * `#shared/` (`shared/`), `#server/` (`server/`, sólo en el código de servidor) y, desde 1.18.0,
	 * `#app/` (`app/`, con el mismo ámbito que `@/`). `meeko init-framework` declara los tres `#` en
	 * `imports` de `package.json` para que `node --test` los resuelva; esa entrada no cuenta como un
	 * conflicto con el alias mientras apunte a la misma única carpeta. Un alias propio
	 * toma el ámbito de la carpeta a la que apunta, como los autoimports: dentro de `server/`, sólo
	 * en el servidor; dentro de `app/`, en `app/` y `server/` pero no en `shared/`; en otro lugar, en
	 * todo el proyecto. Se aplica en Vite (`meeko dev`, `meeko build` y todos los adaptadores), en los
	 * `tsconfig` generados y en el editor.
	 * @since 1.5.0
	 * @example
	 * ```ts
	 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
	 *
	 * export default defineMeekoConfig({
	 *   alias: { "ui/": "app/components/ui/", "#server/": false },
	 * });
	 * ```
	 * @see https://meekojs.com/docs/framework#aliases-de-ruta
	 */
	readonly alias?: Readonly<Record<string, string | false>>
	/**
	 * Opciones de TypeScript de los `tsconfig` que genera Meeko (`.meeko/tsconfig.app.json`,
	 * `server`, `shared` y, si existe `tests/`, `tests`), que usan `meeko check` y el editor. `compilerOptions` cambia el rigor y
	 * la versión del lenguaje de la aplicación; el resto (módulos, rutas, aliases y tipos) lo sigue
	 * decidiendo Meeko. Sirve sobre todo para adoptar Meeko en una base de código que ya existe:
	 * Meeko activa por defecto `exactOptionalPropertyTypes` y `noUncheckedIndexedAccess`, y apunta a
	 * `ES2022` y a la biblioteca `ES2024`. Admite `target`, `lib`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`,
	 * `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`,
	 * `noPropertyAccessFromIndexSignature`, `noUnusedLocals`, `noUnusedParameters` y
	 * `useUnknownInCatchVariables`; cualquier otra opción detiene `meeko check` con un error. `lib`
	 * sustituye la lista entera: inclúyase `DOM` para el código del navegador.
	 *
	 * `types` (desde `2.11`) elige los tipos globales del runtime, por defecto `["node"]`: con
	 * `["bun"]` y `@types/bun` instalado, `Bun.*` y `bun:test` tienen tipos en todos los proyectos.
	 * Sustituye la lista; los de `vite/client` están siempre.
	 * @since 1.10.0
	 * @example
	 * ```ts
	 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
	 *
	 * export default defineMeekoConfig({
	 *   typescript: {
	 *     compilerOptions: { target: "ES2023", lib: ["ES2023", "DOM"], exactOptionalPropertyTypes: false },
	 *   },
	 * });
	 * ```
	 */
	readonly typescript?: {
		readonly types?: readonly string[]
		readonly compilerOptions?: MeekoTypeScriptCompilerOptions
	}
	/**
	 * Comprobaciones de `meeko check`, `meeko build` y el editor. `attributeValues` es el modo de
	 * `MEEK122`: con `"error"` (por defecto desde `2.0`), un literal de texto que un atributo nativo
	 * con valores cerrados no admite (`"shwo"` en `popovertargetaction`) es un error; con `"warn"`,
	 * un aviso, y `"strict"` rechaza además un tipo amplio, como `string | null`, en vez de sus
	 * valores. `null` y `undefined` siguen omitiendo el atributo. Debe ser un literal: se lee sin ejecutar la
	 * configuración.
	 * @since 1.10.0
	 * @example
	 * ```ts
	 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
	 *
	 * export default defineMeekoConfig({
	 *   check: { attributeValues: "strict" },
	 * });
	 * ```
	 * @see https://meekojs.com/docs/component-attributes
	 */
	readonly check?: {
		readonly attributeValues?: AttributeValuesMode
	}
	/** Destino del servidor de producción. Por defecto, `{ adapter: "node" }`. */
	readonly server?: MeekoServerConfig
	/**
	 * Estilos de los componentes. `scopeAttribute` elige qué elementos reciben el atributo de
	 * `<style scoped>`: `"matched"` (por defecto desde `2.0`), sólo los que algún selector con ámbito puede seleccionar; `"all"`, todos los
	 * de la plantilla. Con `"matched"`, una
	 * clase o un atributo que el script añade con la API del DOM a un elemento sin `ref:` ni `on:`
	 * no recibe los estilos con ámbito si ese elemento quedó sin atributo.
	 *
	 * `classProviders` (desde `1.12`) declara las herramientas que generan clases y cuya extensión
	 * de editor las atiende (véase {@link ClassProvider}), cuando ningún módulo lo hace: un proyecto
	 * con Tailwind sin `@meekojs/ui`. Para que el editor la lea en un workspace no confiable, escríbala
	 * como un array literal.
	 */
	readonly css?: { readonly scopeAttribute?: 'all' | 'matched'; readonly classProviders?: readonly ClassProvider[] }
	/**
	 * Documento HTML de la aplicación: `lang` de `<html>` y etiquetas y atributos comunes de
	 * `<head>`, con la menor prioridad frente a `useHead` y al `head` de las páginas. Los módulos
	 * añaden sus entradas con `meeko.addHead`; las de este campo se aplican después. Se fija en el
	 * build y llega también al navegador, porque termina en el HTML.
	 * @since 1.2.0
	 */
	readonly document?: DocumentConfig
	/**
	 * Opciones de `meeko dev`; no afectan a `meeko build` ni a `meeko start`. `serverLogs: false`
	 * deja de reenviar a la consola del navegador lo que el código de servidor escribe con
	 * `console.log`, `info`, `warn`, `error` o `debug` mientras atiende una petición (activado por
	 * defecto). La terminal lo muestra igual en ambos casos. Desde `1.10`, `allowedHosts` abre
	 * `meeko dev` a otros hosts, como un proxy o un túnel.
	 * @since 1.3.0
	 * @example
	 * ```ts
	 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
	 *
	 * export default defineMeekoConfig({ dev: { serverLogs: false, allowedHosts: ["mi-pc.tailnet.ts.net"] } });
	 * ```
	 * @see https://meekojs.com/docs/reference/config-dev
	 */
	readonly dev?: {
		/** Reenvía los logs del servidor a la consola del navegador en `meeko dev`. Por defecto, `true`. */
		readonly serverLogs?: boolean
		/**
		 * Hosts desde los que se puede abrir `meeko dev`, además de `localhost`, `*.localhost` y las
		 * direcciones IP: un proxy, un túnel (`tailscale serve`, ngrok, cloudflared) o un nombre de la
		 * red local. Cada entrada es un nombre de host, un sufijo que empieza por `.` (`.ts.net` acepta
		 * sus subdominios) o un origen completo (`https://app.example.com:8443`); `true` acepta
		 * cualquier host. Alimenta `server.allowedHosts` de Vite y los orígenes que aceptan, en
		 * desarrollo, las comprobaciones de `Origin` de API, RPC, formularios, sesiones y Socket: un
		 * host acepta `https://<host>` y `http://<host>` en cualquier puerto; un origen completo, sólo
		 * ese origen; `true`, el `Origin` cuyo host es el de la propia petición, sea cual sea su
		 * esquema. La variable `MEEKO_ALLOWED_HOSTS` (separada por comas, o `true`) añade entradas. No
		 * cambia nada en `meeko build`, `meeko start` ni en producción; ahí se usan `allowedOrigins`
		 * de `SessionManager` y `MEEKO_PUBLIC_ORIGIN`. Por defecto, ninguno.
		 * @since 1.10.0
		 * @example
		 * ```ts
		 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
		 *
		 * export default defineMeekoConfig({
		 *   dev: { allowedHosts: ["mi-pc.tailnet.ts.net", ".ngrok-free.app", "https://dev.example.com:8443"] },
		 * });
		 * ```
		 * @see https://meekojs.com/docs/reference/config-dev#abrir-meeko-dev-desde-otro-dispositivo
		 */
		readonly allowedHosts?: DevAllowedHosts
		/**
		 * Publica `meeko dev` en una URL con nombre de [portless](https://portless.sh)
		 * (`https://<name>.localhost`) sin envolver el script con `portless`. `true` deriva el nombre
		 * del `name` del `package.json` (sin ámbito, saneado como etiqueta DNS); `{ name }` lo fija y
		 * admite subdominios (`ui.meeko`). `meeko dev` sigue en su puerto y registra la ruta con
		 * `portless alias <name> <puerto>`, que quita al cerrar; el proxy de portless debe estar en
		 * marcha. El host de portless se añade a `allowedHosts` y la URL se muestra al arrancar.
		 * `portless` no es dependencia de Meeko: se usa el del proyecto (`node_modules/.bin`) o el del
		 * PATH, y si falta o falla `meeko dev` avisa y sigue sin él. `PORTLESS=0` lo desactiva y, con
		 * `PORTLESS_URL` (ya dentro de `portless <name> meeko dev`), sólo se acepta su host. Por
		 * defecto, desactivado.
		 * @since 1.12.0
		 * @example
		 * ```ts
		 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
		 *
		 * export default defineMeekoConfig({ dev: { portless: { name: "ui.meeko" } } });
		 * ```
		 * @see https://meekojs.com/docs/reference/config-dev#url-con-nombre-con-portless
		 */
		readonly portless?: boolean | { readonly name: string }
	}
	/**
	 * Meeko DevTools en `meeko dev`: con `true` (o un objeto con `panel` distinto de `false`),
	 * `meeko dev` monta el panel dentro de la página sin código de la aplicación. Nunca llega a
	 * `meeko build`, `meeko start` ni a las páginas prerenderizadas. Por defecto, `false`: el
	 * panel no aparece salvo que se pida. La extensión de Chrome y el puente del editor funcionan
	 * con o sin esta opción.
	 * @since 1.8.0
	 * @example
	 * ```ts
	 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
	 *
	 * export default defineMeekoConfig({ devtools: { position: "bottom-left" } });
	 * ```
	 * @see https://meekojs.com/docs/devtools#panel-dentro-de-la-página
	 */
	readonly devtools?: boolean | MeekoDevtoolsConfig
	/**
	 * URL pública del sitio, de la que sólo cuenta el origen (`https://example.com`, sin ruta). La
	 * usan `sitemap.xml`, `robots.txt` y, con `document.seo`, `<link rel="canonical">` y `og:url`.
	 * Sin ella se usa `MEEKO_PUBLIC_ORIGIN` del entorno del build. Se fija en el build; no cambia
	 * las comprobaciones de `Origin`, que siguen leyendo `MEEKO_PUBLIC_ORIGIN` o `publicOrigin` de
	 * `server/runtime.ts` al ejecutarse.
	 * @since 1.3.0
	 */
	readonly site?: string
	/**
	 * Escribe `sitemap.xml` con las páginas prerenderizadas y las rutas sin parámetros, salvo las
	 * excluidas y las prerenderizadas con `<meta name="robots">` `noindex`. Necesita `site` o
	 * `MEEKO_PUBLIC_ORIGIN`. Desde `1.7`, también las URL de `sitemapEntries` de `definePage`, como
	 * las de las rutas dinámicas con SSR.
	 * @since 1.3.0
	 */
	readonly sitemap?: boolean | SitemapConfig
	/**
	 * Escribe `robots.txt` con las reglas de `User-agent: *` y, con `sitemap`, su URL absoluta. No
	 * puede convivir con un `public/robots.txt`.
	 * @since 1.3.0
	 */
	readonly robots?: boolean | RobotsConfig
	/**
	 * Aplicación web instalable: publica el manifest y un service worker mínimo que recibe las
	 * notificaciones de `@meekojs/meeko/push` y, con `offline`, enseña esa página sin conexión. El
	 * worker no guarda ninguna otra respuesta, así que nunca sirve datos de un usuario ni de la API.
	 * Se registra solo en producción; en `meeko dev`, al suscribirse con `usePushSubscription`.
	 * @since 2.0.0
	 * @example
	 * ```ts
	 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
	 *
	 * export default defineMeekoConfig({
	 *   pwa: {
	 *     manifest: {
	 *       name: "Panel de pedidos",
	 *       theme_color: "#111827",
	 *       icons: [
	 *         { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
	 *         { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
	 *       ],
	 *     },
	 *     offline: "/sin-conexion.html",
	 *   },
	 * });
	 * ```
	 */
	readonly pwa?: PwaConfig
	/**
	 * Tema claro/oscuro (y temas propios) sin parpadeo: la elección se guarda en una cookie, el
	 * servidor escribe el tema en `<html>` desde el primer byte y un script en línea de `<head>` lo
	 * aplica antes de pintar cuando el servidor no lo conoce (páginas prerenderizadas, adaptador
	 * `static`, modo `"system"` sin client hint). Activa `useTheme()`. `true` usa los valores por
	 * defecto; sin `theme`, nada cambia.
	 * @since 1.4.0
	 * @example
	 * ```ts
	 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
	 *
	 * export default defineMeekoConfig({ theme: { themes: ["light", "dark", "sepia"], default: "system" } });
	 * ```
	 * @see https://meekojs.com/docs/framework#tema-clarooscuro-sin-parpadeo
	 */
	readonly theme?: boolean | ThemeConfig
	/**
	 * Identifica la aplicación como hecha con MeekoJS, para herramientas como Wappalyzer: la cabecera
	 * `X-Powered-By: MeekoJS` en sus respuestas (no en los archivos estáticos) y `<meta name="generator" content="MeekoJS">` en cada
	 * documento. Nunca incluye la versión. Una cabecera o una etiqueta `generator` de la aplicación
	 * sustituye a la de Meeko. `false` quita las dos, sin cambiar nada más: otras características del
	 * HTML siguen delatando el framework. El adaptador `static` sólo escribe la cabecera en
	 * `server.headerFiles`. Por defecto, `true`.
	 * @since 2.1.0
	 * @example
	 * ```ts
	 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
	 *
	 * export default defineMeekoConfig({ poweredBy: false });
	 * ```
	 */
	readonly poweredBy?: boolean
}

/**
 * Declara la configuración de `meeko.config.ts` con sus tipos. En tiempo de ejecución devuelve el
 * mismo objeto; conserva los literales (`const T`) para que `server.adapter` siga discriminado.
 *
 * @param config Configuración del proyecto.
 * @returns La misma configuración.
 * @example
 * ```ts
 * // meeko.config.ts
 * import { defineMeekoConfig } from "@meekojs/meeko/framework";
 *
 * export default defineMeekoConfig({
 *   layers: ["./layers/base"],
 *   modules: ["@acme/seo"],
 *   imports: {
 *     appDirs: ["app/services"],
 *     sharedDirs: ["shared/validators"],
 *     serverDirs: ["server/services", "server/repositories"],
 *   },
 * });
 * ```
 * @see https://meekojs.com/docs/framework#layers
 */
export function defineMeekoConfig<const T extends MeekoConfig>(config: T & MeekoConfig): T {
	return config
}

/**
 * Opciones de TypeScript que una aplicación puede cambiar en los `tsconfig` generados; véase
 * `typescript` en {@link MeekoConfig}.
 * @since 1.10.0
 * @example
 * ```ts
 * import type { MeekoTypeScriptCompilerOptions } from "@meekojs/meeko/framework";
 *
 * // Una base de código escrita sin noUncheckedIndexedAccess: se endurece por partes.
 * const compilerOptions: MeekoTypeScriptCompilerOptions = { target: "ES2023", noUncheckedIndexedAccess: false };
 * ```
 */
export interface MeekoTypeScriptCompilerOptions {
	/** Versión de JavaScript del código comprobado. Por defecto, `"ES2022"`. */
	readonly target?: string
	/** Bibliotecas de tipos; sustituye la lista entera. Por defecto, `["ES2024", "DOM"]`. */
	readonly lib?: readonly string[]
	/** Por defecto, `true`. */
	readonly exactOptionalPropertyTypes?: boolean
	/** Por defecto, `true`. */
	readonly noUncheckedIndexedAccess?: boolean
	/** Exige `override` al redefinir un método de la clase base. Sin valor, el de TypeScript (`false`). */
	readonly noImplicitOverride?: boolean
	/** Error si un camino de una función no devuelve valor. Sin valor, el de TypeScript (`false`). */
	readonly noImplicitReturns?: boolean
	/** Error si un `case` no vacío pasa al siguiente. Sin valor, el de TypeScript (`false`). */
	readonly noFallthroughCasesInSwitch?: boolean
	/** Obliga a leer con corchetes las claves de una firma de índice. Sin valor, el de TypeScript (`false`). */
	readonly noPropertyAccessFromIndexSignature?: boolean
	/** Error por una variable local sin usar. Sin valor, el de TypeScript (`false`). */
	readonly noUnusedLocals?: boolean
	/** Error por un parámetro sin usar. Sin valor, el de TypeScript (`false`). */
	readonly noUnusedParameters?: boolean
	/** El error de un `catch` es `unknown` en vez de `any`. Sin valor, el de `strict` (`true`). */
	readonly useUnknownInCatchVariables?: boolean
}
