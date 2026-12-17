/**
 * Icono del manifest de una aplicación web instalable.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { WebManifestIcon } from "@meekojs/meeko/framework";
 *
 * const icons: WebManifestIcon[] = [
 *   { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
 *   { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
 *   { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
 * ];
 * ```
 */
export interface WebManifestIcon {
	/** URL de la imagen, como `"/icon-512.png"`, un archivo de `public/`. */
	readonly src: string
	/** Tamaños en píxeles, como `"512x512"`; `"any"` para un SVG. */
	readonly sizes?: string
	/** Tipo MIME, como `"image/png"`. */
	readonly type?: string
	/** `"maskable"` para el icono que Android recorta: deja libre el 10 % de cada borde. */
	readonly purpose?: string
}

/**
 * Manifest de una aplicación web instalable, con los nombres del estándar (Web App Manifest).
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { WebManifest } from "@meekojs/meeko/framework";
 *
 * const manifest: WebManifest = {
 *   name: "Panel de pedidos",
 *   short_name: "Pedidos",
 *   start_url: "/panel",
 *   theme_color: "#111827",
 *   background_color: "#ffffff",
 *   icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }],
 * };
 * ```
 */
export interface WebManifest {
	/** Nombre de la aplicación. */
	readonly name: string
	/** Nombre corto, para debajo del icono: unos 12 caracteres. */
	readonly short_name?: string
	/** Qué hace la aplicación. */
	readonly description?: string
	/** Identidad de la aplicación: si cambia, es otra aplicación para el navegador. Por defecto, `"/"`. */
	readonly id?: string
	/** Página que se abre desde el icono. Por defecto, `"/"`. */
	readonly start_url?: string
	/** Páginas que se ven dentro de la aplicación. Por defecto, `"/"`. */
	readonly scope?: string
	/** Aspecto de la ventana. Por defecto, `"standalone"`, sin la barra del navegador. */
	readonly display?: 'browser' | 'fullscreen' | 'minimal-ui' | 'standalone'
	/** Orientación de la pantalla, como `"portrait"`. */
	readonly orientation?: string
	/** Color de la barra de la ventana; también se escribe en `<meta name="theme-color">`. */
	readonly theme_color?: string
	/** Fondo mientras la aplicación arranca. */
	readonly background_color?: string
	/** Idioma de los textos del manifest, como `"es"`. */
	readonly lang?: string
	/** Dirección de los textos del manifest. */
	readonly dir?: 'auto' | 'ltr' | 'rtl'
	/** Iconos. Para instalarse en Chrome hacen falta uno de 192 px y otro de 512 px. */
	readonly icons?: readonly WebManifestIcon[]
	/** Categorías, como `["business"]`. */
	readonly categories?: readonly string[]
	/** Accesos directos del menú del icono. */
	readonly shortcuts?: readonly {
		/** Nombre del acceso. */
		readonly name: string
		/** Página que abre. */
		readonly url: string
		/** Nombre corto. */
		readonly short_name?: string
		/** Qué hace. */
		readonly description?: string
		/** Iconos del acceso. */
		readonly icons?: readonly WebManifestIcon[]
	}[]
	/** Capturas para el diálogo de instalación. */
	readonly screenshots?: readonly (WebManifestIcon & {
		/** `"wide"` para escritorio y `"narrow"` para móvil. */
		readonly form_factor?: 'narrow' | 'wide'
		/** Descripción accesible de la captura. */
		readonly label?: string
	})[]
}

/**
 * Qué guarda `pwa.precache` para que la aplicación abra sin conexión.
 *
 * @since 2.4.0
 * @example
 * ```ts
 * import type { PwaPrecache } from "@meekojs/meeko/framework";
 *
 * const precache: PwaPrecache = { include: ["/assets/**", "/fonts/*.woff2"], routes: ["/", "/registro"] };
 * ```
 */
export interface PwaPrecache {
	/**
	 * Archivos de la salida del build que se guardan, como patrones de ruta con `*` (un tramo) y
	 * `**` (varios): `"/assets/**"`, `"/fonts/*.woff2"`. Incluye los de `public/`. Por defecto,
	 * `["/assets/**"]`: los recursos con hash que genera el build.
	 */
	readonly include?: readonly string[]
	/**
	 * Páginas `client` o `prerender`, sin parámetros, que se guardan: `["/", "/registro"]`. Por
	 * defecto, la `start_url` del manifest o `"/"`. Las páginas con SSR no se pueden guardar.
	 */
	readonly routes?: readonly string[]
}

/**
 * Opciones de `pwa` en `meeko.config.ts`: la aplicación se puede instalar, recibir notificaciones y
 * enseñar una página propia sin conexión.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { PwaConfig } from "@meekojs/meeko/framework";
 *
 * const pwa: PwaConfig = {
 *   manifest: { name: "Panel de pedidos", icons: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }] },
 *   offline: "/sin-conexion.html",
 * };
 * ```
 */
export interface PwaConfig {
	/** Manifest que se publica en `/manifest.webmanifest` y se enlaza en todas las páginas. */
	readonly manifest?: WebManifest
	/**
	 * Página que se enseña al navegar sin conexión: un archivo de `public/` (`"/sin-conexion.html"`)
	 * o una ruta pública sin parámetros. Es lo único que el worker guarda, sin cookies. Lleva los
	 * estilos dentro: sus otros archivos no se guardan.
	 */
	readonly offline?: string
	/**
	 * Guarda la aplicación entera para usarla sin conexión: `true` guarda los recursos con hash del
	 * build y la página de inicio; un objeto elige los archivos y las páginas. El worker sirve esos
	 * archivos de su copia y, al navegar, prueba primero la red y, si falla, la copia (y después
	 * `offline`). La versión sale del contenido de los archivos y de la lista de páginas: al activarse
	 * una nueva, el worker borra la anterior. Las páginas se guardan tal como estaban al instalar el
	 * worker, y se renuevan cuando cambia algún archivo guardado. No se aplica en `meeko dev`.
	 *
	 * @since 2.4.0
	 */
	readonly precache?: boolean | PwaPrecache
	/**
	 * Service worker de `/sw.js`. Por defecto, `true`: recibe las notificaciones y sirve `offline`.
	 * `false` no publica ninguno. `"uninstall"` publica uno que borra lo que guardó y se quita solo:
	 * ponlo, y déjalo unas semanas, antes de retirar `pwa`, porque un navegador que ya lo tiene lo
	 * conserva aunque el archivo desaparezca.
	 */
	readonly serviceWorker?: boolean | 'uninstall'
}

const localPath = /^\/(?![/\\])[^\s?#\\]*$/
const localUrl = /^\/(?![/\\])[^\s\\]*$/

function fail(file: string, problem: string): never {
	throw new TypeError(`${file}: pwa${problem}`)
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Checks `pwa`, naming `file` in the messages. */
export function validatePwaConfig(pwa: unknown, file: string): void {
	if (pwa === undefined) return
	if (!isObject(pwa)) fail(file, ' debe ser un objeto')
	for (const key of Object.keys(pwa)) if (!['manifest', 'offline', 'precache', 'serviceWorker'].includes(key)) fail(file, `: campo desconocido ${key}`)
	const { manifest, offline, precache, serviceWorker } = pwa
	if (serviceWorker !== undefined && typeof serviceWorker !== 'boolean' && serviceWorker !== 'uninstall') fail(file, '.serviceWorker debe ser true, false o "uninstall"')
	if (offline !== undefined) {
		if (typeof offline !== 'string' || !localPath.test(offline)) fail(file, '.offline debe ser una ruta del sitio que empiece por /, sin ? ni #')
		if (serviceWorker === false || serviceWorker === 'uninstall') fail(file, '.offline necesita el service worker: quita serviceWorker o quita offline')
	}
	if (precache !== undefined && precache !== false) {
		if (serviceWorker === false || serviceWorker === 'uninstall') fail(file, '.precache necesita el service worker: quita serviceWorker o quita precache')
		if (precache !== true) {
			if (!isObject(precache)) fail(file, '.precache debe ser un booleano o un objeto { include, routes }')
			for (const key of Object.keys(precache)) if (!['include', 'routes'].includes(key)) fail(file, `.precache: campo desconocido ${key}`)
			if (precache.include !== undefined && (!Array.isArray(precache.include) || precache.include.some((pattern) => typeof pattern !== 'string' || !localPath.test(pattern)))) fail(file, '.precache.include debe ser un array de rutas que empiecen por /, como "/assets/**"')
			if (precache.routes !== undefined && (!Array.isArray(precache.routes) || precache.routes.some((route) => typeof route !== 'string' || !localPath.test(route)))) fail(file, '.precache.routes debe ser un array de rutas del sitio que empiecen por /, sin ? ni #')
		}
	}
	if (manifest === undefined) return
	if (!isObject(manifest)) fail(file, '.manifest debe ser un objeto')
	if (typeof manifest.name !== 'string' || !manifest.name.trim()) fail(file, '.manifest.name debe ser el nombre de la aplicación')
	for (const key of ['start_url', 'scope'] as const) {
		const value = manifest[key]
		if (value !== undefined && (typeof value !== 'string' || !localUrl.test(value))) fail(file, `.manifest.${key} debe ser una ruta del sitio que empiece por /`)
	}
	const { icons } = manifest
	if (icons !== undefined && (!Array.isArray(icons) || icons.some((icon) => !isObject(icon) || typeof icon.src !== 'string' || !icon.src))) fail(file, '.manifest.icons debe ser un array de { src, sizes, type }')
}
