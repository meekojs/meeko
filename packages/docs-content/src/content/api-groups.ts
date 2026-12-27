import { packageFolder, readRepositoryFile, sourceCache } from './repository'

/** A group of the API reference: the `.meeko` syntax or a public subpath of `@meekojs/meeko`. */
export interface ApiGroup {
	/** Anchor in the index and part of the slugs that disambiguate a name: `server`, `meeko`. */
	readonly id: string
	/** Short label of the sidebar. */
	readonly label: string
	/** Heading of the index: the module specifier, or the name of the syntax group. */
	readonly title: string
	/** Subpath of `package.json#exports`, such as `./server`; `null` for the syntax group. */
	readonly subpath: string | null
	/** `@meekojs/meeko/server`; `null` for the syntax group. */
	readonly specifier: string | null
	/** Source entry of the subpath from the repository root, such as `packages/meeko/src/framework-server.ts`. */
	readonly entry: string | null
	readonly description: string
}

/** URL of the index of the reference. */
export const referenceHref = '/docs/reference'

/** URL of the index of every export, by module: the exhaustive reference generated from the sources. */
export const exportsHref = '/docs/reference/exports'

const packageName = '@meekojs/meeko'

/** What the reference and the manifest of the package (`packages/meeko/catalog.json`) say about a public subpath. */
export interface KnownSubpath {
	readonly label: string
	/** One line: the description of the group of the reference and the summary of the piece of the manifest. */
	readonly description: string
	/** `tool` when an application does not import it at run time: build, editor, lint, test and development tools. */
	readonly audience?: 'tool'
	/** The guide of the public MCP server that covers it, when one does: `auth`, `tooling`. */
	readonly guide?: string
}

/**
 * Label and description of the known subpaths, in reading order. A subpath that the package adds
 * later still gets a group, after these, with a generic description, and fails the check of the manifest
 * (`bun run skill:check`) until it has an entry here. `./internal` and `./builtins/*`, which only compiled
 * components import, have none: neither the reference nor the manifest lists them.
 */
export const knownSubpaths: Readonly<Record<string, KnownSubpath>> = {
	'.': {
		label: 'Núcleo',
		description: 'El motor de componentes: señales, efectos, ciclo de vida, contexto, observador de errores, serialización y los tipos de componentes, snippets y DevTools.',
		guide: 'reactivity',
	},
	'./framework': {
		label: 'Framework',
		description: 'La aplicación: configuración, módulos y plugins, rutas y páginas, navegación, head del documento, estado, formularios y almacenamiento, y los clientes de API, RPC y Socket.',
		guide: 'framework-routing',
	},
	'./server': {
		label: 'Servidor',
		description: 'El servidor de la aplicación: runtime, middleware, contexto de la petición, sesiones y sus almacenes, endpoints de API y RPC, canales Socket, OpenAPI y llamadas locales.',
		guide: 'framework-server',
	},
	'./node': { label: 'Node.js', description: 'Adaptador de Node.js: listener y servidor HTTP, lectura de assets y WebSocket.', guide: 'framework-server' },
	'./password': { label: 'Contraseñas', description: 'Hash y verificación de contraseñas con scrypt, sin dependencias.', guide: 'auth' },
	'./auth': {
		label: 'Autenticación',
		description: 'Cuentas de usuario portables: tokens de un solo uso, TOTP, códigos de recuperación, guarda de inicio de sesión, OAuth 2 / OpenID Connect y la parte del servidor de WebAuthn.',
		guide: 'auth',
	},
	'./auth/client': { label: 'Autenticación en el navegador', description: 'Passkeys en el navegador: registro e inicio de sesión con WebAuthn y las señales del gestor de passkeys.', guide: 'auth' },
	'./postgres': { label: 'PostgreSQL', description: 'Migraciones SQL de PostgreSQL con cualquier cliente: en orden, con suma de comprobación, bloqueo consultivo y una transacción por archivo.', guide: 'framework-server' },
	'./postgres/testing': { label: 'Pruebas con PostgreSQL', description: 'Esquemas temporales de PostgreSQL para pruebas, sólo en bases de desarrollo.', audience: 'tool', guide: 'tooling' },
	'./analytics': { label: 'Analítica', description: 'Vistas, eventos y respuestas de «¿Te ha sido útil?» sin cookies ni identificadores: la parte del navegador.' },
	'./analytics/server': { label: 'Analítica en el servidor', description: 'Recepción, tablas de PostgreSQL, retención y resumen de la analítica sin cookies.' },
	'./bun': { label: 'Bun', description: 'Adaptador de Bun: servidor con WebSocket y lectura de assets.', guide: 'framework-server' },
	'./deno': { label: 'Deno', description: 'Adaptador de Deno: servidor y lectura de assets.', guide: 'framework-server' },
	'./cloudflare': {
		label: 'Cloudflare',
		description: 'Adaptador de Cloudflare Workers: el worker, las salas Socket en Durable Objects, los assets, el prerender y las sesiones en D1.',
		guide: 'framework-server',
	},
	'./build': {
		label: 'Build',
		description: 'Herramientas de build para Node: descubrimiento de rutas, configuración, prerender y builds de adaptadores. Lee el sistema de archivos y carga TypeScript.',
		audience: 'tool',
	},
	'./vite': { label: 'Vite', description: 'El plugin de Vite: compila los imports `.meeko` en cliente y SSR y añade HMR y CSS en desarrollo.', audience: 'tool', guide: 'tooling' },
	'./prettier': { label: 'Prettier', description: 'El plugin de Prettier para `.meeko`: script, `<script server>`, plantilla y estilo.', audience: 'tool' },
	'./devtools-ui': { label: 'DevTools', description: 'El panel de DevTools que se monta dentro de la página.', audience: 'tool' },
	'./compiler': {
		label: 'Compilador',
		description: 'El compilador de `.meeko` a TypeScript: transforma un componente en código, con sus diagnósticos y mapas de código fuente. Es la base de Vite, `meeko check` y el editor.',
		audience: 'tool',
	},
	'./parse': {
		label: 'Análisis',
		description: 'El análisis sintáctico de `.meeko` que comparten las herramientas de lenguaje: bloques del archivo, plantilla e interpolaciones, sin ejecutar la configuración del proyecto.',
		audience: 'tool',
	},
	'./i18n': {
		label: 'Internacionalización',
		description: 'Traducciones de la aplicación: `useI18n`, `createI18n` y la ruta con idioma (`localeOf`, `localizedPath`).',
	},
	'./i18n/module': { label: 'Módulo de internacionalización', description: 'El módulo de Framework que carga los catálogos JSON, el idioma por defecto y las direcciones del texto desde la clave `i18n` de `meeko.config.ts`.' },
	'./push': {
		label: 'Notificaciones push',
		description: 'Web Push desde el servidor con Web Crypto y `fetch`: claves, esquema de la suscripción y envío cifrado, sin dependencias.',
		guide: 'framework-server#Push notifications and PWA',
	},
	'./push/client': { label: 'Notificaciones push en el navegador', description: 'Suscripción a Web Push en el navegador: si es compatible (iOS pide instalar la web), el permiso y el estado de la suscripción.', guide: 'framework-server#Push notifications and PWA' },
	'./eslint': {
		label: 'ESLint',
		description: 'El análisis de `.meeko` que usa `@meekojs/eslint-plugin`: parser, nombres de componentes propios y macros del compilador.',
		audience: 'tool',
	},
	'./devtools': {
		label: 'Protocolo de DevTools',
		description: 'El contrato de tipos entre el runtime y la extensión de navegador Meeko DevTools: el hook de la página y sus mensajes.',
		audience: 'tool',
	},
	'./vscode': {
		label: 'VS Code',
		description: 'La API de la extensión de VS Code: regiones de un componente, servidor de lenguaje y puente con el servidor de desarrollo.',
		audience: 'tool',
	},
	'./grammar': { label: 'Gramática', description: 'La gramática TextMate de `.meeko`, para resaltar el código en editores y documentación.', audience: 'tool' },
	'./test-loader': {
		label: 'Cargador de pruebas',
		description: 'El cargador para `node:test` que resuelve imports sin extensión, de directorio y los alias del proyecto, y añade sus autoimports: `node --import @meekojs/meeko/test-loader --test`.',
		audience: 'tool',
		guide: 'tooling',
	},
	'./testing': {
		label: 'Pruebas en el navegador',
		description: 'Arranca la salida construida del proyecto y prueba sus flujos en un navegador con `node:test` y `playwright-core`: `startApp`, `launchBrowser` y `withPage`.',
		audience: 'tool',
		guide: 'tooling',
	},
}

/** The syntax of a `.meeko` file that the compiler recognizes without an import. */
export const syntaxGroup: ApiGroup = {
	id: 'meeko-syntax',
	label: 'Sintaxis .meeko',
	title: 'Sintaxis de .meeko',
	subpath: null,
	specifier: null,
	entry: null,
	description: 'Lo que el compilador reconoce en un archivo `.meeko` sin importarlo: los bloques del componente, las macros del script, las etiquetas propias y las directivas de la plantilla.',
}

/**
 * The groups of the reference: the syntax of `.meeko`, then every public subpath of
 * `package.json#exports` except `./internal` and `./builtins/*`, which only compiled components
 * import (the types of the built-in tags are documented through `./framework`).
 */
export function apiGroups(): readonly ApiGroup[] {
	return sourceCache('api:groups', readApiGroups)
}

function readApiGroups(): readonly ApiGroup[] {
	const manifest = JSON.parse(readRepositoryFile(`${packageFolder}/package.json`)) as {
		exports: Readonly<Record<string, { readonly default?: string }>>
	}
	const subpaths = Object.entries(manifest.exports).filter(([subpath, target]) => subpath !== './internal' && subpath !== './builtins/*' && typeof target.default === 'string')
	const order = Object.keys(knownSubpaths)
	const rank = (subpath: string): number => (order.includes(subpath) ? order.indexOf(subpath) : order.length)
	subpaths.sort(([left], [right]) => rank(left) - rank(right))
	return [
		syntaxGroup,
		...subpaths.map(([subpath, target]): ApiGroup => {
			const name = subpath === '.' ? 'meeko' : subpath.slice(2)
			const meta = knownSubpaths[subpath]
			return {
				id: name,
				label: meta?.label ?? name,
				title: subpath === '.' ? packageName : `${packageName}/${name}`,
				subpath,
				specifier: subpath === '.' ? packageName : `${packageName}/${name}`,
				// `./dist/framework-server.js` is built from `src/framework-server.ts`.
				entry: `${packageFolder}/${target.default!.replace(/^\.\/dist\//, 'src/').replace(/\.js$/, '.ts')}`,
				description: meta?.description ?? `Los exports de \`${packageName}/${name}\`.`,
			}
		}),
	]
}

/** URL of a group in the index of every export. */
export function groupHref(group: ApiGroup): string {
	return `${exportsHref}#${group.id}`
}
