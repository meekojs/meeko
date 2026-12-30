import ts from '@typescript/typescript6'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import { basename, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

import type { RouteRecord } from '../app/runtime/router'
import type { MeekoConfig } from '../modules/define-meeko-config'
import type { ContentSecurityPolicy } from '../server/runtime/csp'
import type { ServerManifest } from '../server/runtime/discovery'
import type { ResolvedClassProvider } from './class-providers'
import type { ResolvedModules } from './module-loader'
import type { RouteMiddlewareDiscovery } from './route-middleware-discovery'

import { createRouteManifest } from '../app/runtime/router'
import { isMeekoModule } from '../modules/define-meeko-module'
import { validatePwaConfig } from '../modules/pwa/options'
import { discoverServerManifest } from '../server/api/manifest-discovery'
import { contentSecurityPolicy } from '../server/runtime/csp'
import { normalizeDevAllowedHost } from '../server/runtime/dev-hosts'
import { normalizeDocumentConfig, siteOrigin } from '../shared/head'
import { isAttributeValuesMode } from '../shared/html-attribute-values'
import { resolveThemeConfig } from '../shared/theme'
import { mergeClassProviders, normalizeClassProviders } from './class-providers'
import { resolveDevtoolsConfig } from './dev-devtools'
import { portlessConfigError } from './dev-portless'
import { validateHeaderValues } from './header-values'
import { resolvedDocument, resolveMeekoModules } from './module-loader'
import { composeFrameworkRoutes } from './modules'
import { validatePublicCache } from './public-cache'
import { discoverRouteMiddleware } from './route-middleware-discovery'
import { discoverLayouts } from './routes-discovery'

export type { MeekoConfig } from '../modules/define-meeko-config'

/**
 * Una fuente de páginas y autoimports del proyecto: la aplicación, un layer de `layers` (o
 * `extends`) o, con `kind: "module"`, un layer que aportan los módulos: el que añade un módulo con
 * `meeko.addLayer` o una carpeta con `app/pages` listada en `modules`. La devuelve
 * {@link resolveConfigSources}.
 *
 * @example
 * ```ts
 * import { resolveConfigSources } from "@meekojs/meeko/build";
 *
 * for (const source of await resolveConfigSources(process.cwd())) {
 *   console.log(source.kind, source.name, source.root); // "app" "app" "/ruta/al/proyecto"
 * }
 * ```
 */
export interface ConfigSource {
	/** Nombre en los diagnósticos: `"app"` o el nombre de la carpeta del layer o módulo. */
	readonly name: string
	/** Carpeta absoluta de la fuente, que contiene `app/pages`. */
	readonly root: string
	/** Tipo de fuente: `"layer"` para `layers` y `extends`, `"module"` para las que aportan los módulos. */
	readonly kind: 'app' | 'layer' | 'module'
}

/** Options of `imports` that add autoimport folders, and the source folder each one lives in. */
const importDirectoryRoots = { appDirs: 'app', sharedDirs: 'shared', serverDirs: 'server' } as const

/** An option of `imports` that adds autoimport folders. */
export type ImportDirectoryOption = keyof typeof importDirectoryRoots

/** The options of `imports` that add autoimport folders, in the order of the scopes they reach. */
export const importDirectoryOptions: readonly ImportDirectoryOption[] = ['appDirs', 'sharedDirs', 'serverDirs']

/**
 * The folder of an `imports.appDirs`, `sharedDirs` or `serverDirs` entry with `/` separators and no
 * trailing slash (`"app/services"`), or `undefined` if it is not a relative path below the folder of
 * its option (`app/`, `shared/` or `server/`) without `.` or `..` segments.
 */
export function normalizeImportDirectory(option: ImportDirectoryOption, raw: string): string | undefined {
	const directory = raw.replaceAll('\\', '/').replace(/\/+$/, '')
	const parts = directory.split('/')
	if (parts[0] !== importDirectoryRoots[option] || parts.length < 2 || parts.some((part) => !part || part === '.' || part === '..')) return undefined
	return directory
}

/** Normalize a configured component directory without allowing it to escape a source root. */
export function normalizeComponentDirectory(raw: string): string | undefined {
	if (typeof raw !== 'string' || !raw || isAbsolute(raw) || /^[A-Za-z]:/.test(raw) || raw.startsWith('\\\\') || raw.startsWith('//')) return undefined
	const directory = raw.replaceAll('\\', '/').replace(/\/+$/, '')
	const parts = directory.split('/')
	return parts.some((part) => !part || part === '.' || part === '..' || part.includes(':')) ? undefined : directory
}

/** Validate component directories from both executed and statically read configuration. */
export function componentDirectories(config: MeekoConfig['components']): readonly { path: string; prefix: string; pathPrefix: boolean }[] {
	if (config !== undefined && (!isPlainObject(config) || (config.dirs !== undefined && !Array.isArray(config.dirs)))) {
		throw new TypeError('components.dirs debe ser un array de directorios')
	}
	if (config?.pathPrefix !== undefined && typeof config.pathPrefix !== 'boolean') throw new TypeError('components.pathPrefix debe ser un booleano')
	const pathPrefix = config?.pathPrefix ?? true
	return [
		{ path: 'app/components', prefix: '', pathPrefix },
		...(config?.dirs ?? []).map((entry, index) => {
			if (!isPlainObject(entry) || typeof entry.path !== 'string' || normalizeComponentDirectory(entry.path) === undefined) {
				throw new TypeError(`components.dirs[${index}].path debe ser una ruta relativa segura`)
			}
			const prefix = entry.prefix ?? ''
			if (typeof prefix !== 'string' || (prefix !== '' && !/^[A-Z][A-Za-z0-9]*$/.test(prefix))) {
				throw new TypeError(`components.dirs[${index}].prefix debe ser un nombre PascalCase o una cadena vacía`)
			}
			return { path: normalizeComponentDirectory(entry.path)!, prefix, pathPrefix }
		}),
	]
}

function inside(root: string, target: string): boolean {
	const path = relative(root, target)
	return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
}

async function configFile(root: string): Promise<string | undefined> {
	const files = ['meeko.config.ts', 'meeko.config.mts', 'meeko.config.js', 'meeko.config.mjs']
	const found: string[] = []
	for (const name of files) {
		const file = resolve(root, name)
		try {
			if ((await stat(file)).isFile()) found.push(file)
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
		}
	}
	if (found.length > 1) throw new Error(`Hay varios archivos de configuración de Meeko: ${found.join(', ')}`)
	return found[0]
}

/**
 * Carga la configuración opcional del proyecto (`meeko.config.ts`, `.mts`, `.js` o `.mjs`) con el
 * soporte de TypeScript de Node 24 y valida sus campos. Sin archivo devuelve `{}`. Desde `1.7`, una
 * clave que ni Meeko ni un módulo leen (`sitmap: true`) da un aviso en la salida de errores, con la
 * clave conocida más parecida, al cargar los módulos (`meeko dev`, `meeko build`, `meeko check`),
 * cuando se conocen sus `meta.configKey`; desde `1.8`, la clave de un módulo instalado que falta en
 * `modules` es el aviso `MEEK127`. Los mensajes de validación están en español desde `1.7`.
 *
 * @param projectRoot Carpeta del proyecto.
 * @returns La configuración exportada por defecto.
 * @throws {Error} Si hay varios archivos de configuración o el archivo no se puede cargar.
 * @throws {TypeError} Si el export no es un objeto o un campo no es válido.
 * @example
 * ```ts
 * import { loadMeekoConfig } from "@meekojs/meeko/build";
 *
 * const config = await loadMeekoConfig(process.cwd());
 * const adapter = config.server?.adapter ?? "node";
 * ```
 */
export async function loadMeekoConfig(projectRoot: string): Promise<MeekoConfig> {
	const root = resolve(projectRoot)
	const file = await configFile(root)
	if (!file) return {}
	const url = pathToFileURL(file)
	// The content, not the mtime, names the module: two writes within one mtime tick would
	// otherwise load the first version again from the import cache.
	url.searchParams.set(
		'v',
		createHash('sha256')
			.update(await readFile(file))
			.digest('hex')
			.slice(0, 16),
	)
	let loaded: unknown
	try {
		loaded = ((await import(url.href)) as { default?: unknown }).default
	} catch (error) {
		throw new Error(`No se puede cargar ${file}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
	}
	if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) throw new TypeError(`${file} debe exportar por defecto un objeto de configuración de Meeko`)
	const config = loaded as MeekoConfig
	componentDirectories(config.components)
	const imports = config.imports as unknown
	if (imports !== undefined && !isPlainObject(imports)) throw new TypeError(`${file}: imports debe ser un objeto`)
	for (const [key, entries] of [
		['layers', config.layers],
		['extends', config.extends],
		...importDirectoryOptions.map((option) => [`imports.${option}`, config.imports?.[option]] as const),
	] as const) {
		if (entries !== undefined && (!Array.isArray(entries) || entries.some((entry) => typeof entry !== 'string' || !entry))) {
			throw new TypeError(`${file}: ${key} debe ser un array de rutas no vacías`)
		}
	}
	for (const option of importDirectoryOptions) {
		config.imports?.[option]?.forEach((entry, index) => {
			if (normalizeImportDirectory(option, entry) === undefined) {
				throw new TypeError(`${file}: imports.${option}[${index}] debe ser una ruta relativa dentro de ${importDirectoryRoots[option]}/: ${entry}`)
			}
		})
	}
	validateAliasOption(config.alias, file, root)
	validateTypeScriptOption((config as { typescript?: unknown }).typescript, file)
	const modules = config.modules as unknown
	if (modules !== undefined) {
		const reference = (value: unknown): boolean => (typeof value === 'string' && value !== '') || isMeekoModule(value)
		const options = (value: unknown): boolean => value === undefined || (typeof value === 'object' && value !== null && !Array.isArray(value))
		if (!Array.isArray(modules) || modules.some((entry: unknown) => !(reference(entry) || (Array.isArray(entry) && entry.length >= 1 && entry.length <= 2 && reference(entry[0]) && options(entry[1]))))) {
			throw new TypeError(`${file}: modules debe ser un array de módulos creados con defineMeekoModule, nombres de paquete o rutas, o [módulo, opciones]`)
		}
	}
	const document = config.document as Record<string, unknown> | undefined
	if (config.viewTransitions !== undefined && typeof config.viewTransitions !== 'boolean') throw new TypeError(`${file}: viewTransitions debe ser un booleano`)
	if (config.poweredBy !== undefined && typeof config.poweredBy !== 'boolean') throw new TypeError(`${file}: poweredBy debe ser un booleano`)
	const check = config.check as Record<string, unknown> | undefined
	if (check !== undefined) {
		if (!check || typeof check !== 'object' || Array.isArray(check)) throw new TypeError(`${file}: check debe ser un objeto`)
		if (check.attributeValues !== undefined && !isAttributeValuesMode(check.attributeValues)) throw new TypeError(`${file}: check.attributeValues debe ser "error", "warn" o "strict"`)
	}
	if (document !== undefined) {
		if (!document || typeof document !== 'object' || Array.isArray(document)) throw new TypeError(`${file}: document debe ser un objeto`)
		if (document.lang !== undefined && typeof document.lang !== 'string') throw new TypeError(`${file}: document.lang debe ser una cadena`)
		if (document.head !== undefined && (!document.head || typeof document.head !== 'object' || Array.isArray(document.head))) {
			throw new TypeError(`${file}: document.head debe ser un objeto`)
		}
	}
	const css = config.css as Record<string, unknown> | undefined
	if (css !== undefined) {
		if (!css || typeof css !== 'object' || Array.isArray(css)) throw new TypeError(`${file}: css debe ser un objeto`)
		if (css.scopeAttribute !== undefined && css.scopeAttribute !== 'all' && css.scopeAttribute !== 'matched') {
			throw new TypeError(`${file}: css.scopeAttribute debe ser "all" o "matched"`)
		}
		normalizeClassProviders(css.classProviders, `${file}: css.classProviders`)
	}
	const dev = config.dev as Record<string, unknown> | undefined
	if (dev !== undefined) {
		if (!dev || typeof dev !== 'object' || Array.isArray(dev)) throw new TypeError(`${file}: dev debe ser un objeto`)
		if (dev.serverLogs !== undefined && typeof dev.serverLogs !== 'boolean') throw new TypeError(`${file}: dev.serverLogs debe ser un booleano`)
		const portlessError = portlessConfigError(dev.portless, `${file}: dev.portless`)
		if (portlessError) throw new TypeError(portlessError)
		if (dev.allowedHosts !== undefined && dev.allowedHosts !== true) {
			if (!Array.isArray(dev.allowedHosts)) throw new TypeError(`${file}: dev.allowedHosts debe ser true o una lista de hosts`)
			for (const [index, entry] of (dev.allowedHosts as unknown[]).entries()) {
				const result = normalizeDevAllowedHost(entry)
				if ('error' in result) throw new TypeError(`${file}: dev.allowedHosts[${index}] ${result.error}`)
			}
		}
	}
	resolveDevtoolsConfig(config.devtools, `${file}: devtools`)
	// `document.theme` is what the build bakes from `theme`; the configuration has one place for it.
	if (document !== undefined && document.theme !== undefined) throw new TypeError(`${file}: document.theme no es una opción de meeko.config.ts; use theme en el nivel superior`)
	try {
		resolveThemeConfig(config.theme, `${file}: theme`)
	} catch (error) {
		// Before 1.4, `theme` could hold the options of a module with `configKey: "theme"`.
		if (error instanceof TypeError && error.message.includes(': campo desconocido ')) {
			throw new TypeError(`${error.message}. Desde 1.4, theme es la opción del tema claro/oscuro de Meeko; si son las opciones de un módulo con meta.configKey "theme", dé a ese módulo otra configKey y mueva allí sus opciones (véase docs/migration-1.4.md)`, { cause: error })
		}
		throw error
	}
	// The build bakes `document` as JSON: a function titleTemplate fails here, not in production.
	normalizeDocumentConfig(config.document, `${file}: document`)
	if (config.site !== undefined) siteOrigin(config.site, `${file}: site`)
	validateSiteFiles(config, file)
	validatePwaConfig(config.pwa, file)
	const server = config.server as Record<string, unknown> | undefined
	if (server !== undefined) {
		if (!server || typeof server !== 'object' || !['node', 'cloudflare', 'deno', 'bun', 'static'].includes(server.adapter as string)) {
			throw new TypeError(`${file}: server.adapter debe ser "node", "cloudflare", "deno", "bun" o "static"`)
		}
		if (server.workers !== undefined) validateServerWorkers(server.adapter as string, server.workers, file)
		if (server.shutdownTimeout !== undefined) validateShutdownTimeout(server.adapter as string, server.shutdownTimeout, file)
		if (server.idleTimeout !== undefined) validateIdleTimeout(server.adapter as string, server.idleTimeout, file)
		if (server.maxRequestBodySize !== undefined) validateMaxRequestBodySize(server.adapter as string, server.maxRequestBodySize, file)
		if (server.secureDefaults !== undefined) {
			if (server.adapter === 'static') throw new TypeError(`${file}: server.secureDefaults sólo se aplica a los adaptadores con servidor; el adaptador static escribe las cabeceras de server.contentSecurityPolicy y server.headers`)
			if (typeof server.secureDefaults !== 'boolean') throw new TypeError(`${file}: server.secureDefaults debe ser un booleano`)
		}
		if (server.adapter === 'static') validateStaticServer(server, file)
		else {
			validatePolicy(server, file)
			validateServerHeaders(server, file, true)
			validatePublicCache(server, file)
		}
		if (server.host !== undefined && (typeof server.host !== 'string' || !server.host)) throw new TypeError(`${file}: server.host debe ser una cadena no vacía`)
		if (server.port !== undefined && (!Number.isInteger(server.port) || (server.port as number) < 0 || (server.port as number) > 65535)) {
			throw new TypeError(`${file}: server.port debe ser un entero entre 0 y 65535`)
		}
		if (server.adapter === 'cloudflare') {
			if (server.name !== undefined && (typeof server.name !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(server.name))) {
				throw new TypeError(`${file}: server.name debe ser un nombre de Worker (minúsculas, dígitos y guiones)`)
			}
			if (server.socketClassName !== undefined && (typeof server.socketClassName !== 'string' || !/^[A-Za-z_$][\w$]*$/.test(server.socketClassName))) {
				throw new TypeError(`${file}: server.socketClassName debe ser un nombre de clase de JavaScript`)
			}
			if (server.compatibilityDate !== undefined && (typeof server.compatibilityDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(server.compatibilityDate))) {
				throw new TypeError(`${file}: server.compatibilityDate debe tener el formato YYYY-MM-DD`)
			}
			if (server.wrangler !== undefined && (!server.wrangler || typeof server.wrangler !== 'object' || Array.isArray(server.wrangler))) {
				throw new TypeError(`${file}: server.wrangler debe ser un objeto con campos de wrangler.jsonc`)
			}
		}
	}
	executedConfigs.add(config)
	// The unknown keys are reported when the modules run (`resolveMeekoModules`), also without
	// modules: a key may be the configKey of an installed module missing from `modules` (MEEK127).
	return config
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** A prefix of `alias`: ends in `/`, without spaces, `*` or `\`, and does not start with `.` or `/`. */
const aliasPrefix = /^[^\s*?\\./][^\s*?\\]*\/$/

/** Checks `alias`: prefixes that end in `/`, each with a folder inside the project or `false`. */
function validateAliasOption(value: unknown, file: string, root: string): void {
	if (value === undefined) return
	if (!isPlainObject(value)) throw new TypeError(`${file}: alias debe ser un objeto de prefijos de ruta y carpetas del proyecto, como { "lib/": "app/lib/" }`)
	for (const [prefix, target] of Object.entries(value)) {
		if (!aliasPrefix.test(prefix) || prefix.includes('//')) {
			throw new TypeError(`${file}: alias ${JSON.stringify(prefix)} debe ser un prefijo que termine en / (como "@/", "~/" o "lib/"), sin espacios, * ni \\, y que no empiece por . ni /`)
		}
		if (target === false) continue
		if (typeof target !== 'string' || !target.trim()) {
			throw new TypeError(`${file}: alias ${JSON.stringify(prefix)} debe nombrar una carpeta del proyecto (una ruta relativa a su raíz) o ser false`)
		}
		if (isAbsolute(target) || !inside(root, resolve(root, target))) {
			throw new TypeError(`${file}: alias ${JSON.stringify(prefix)} debe ser una ruta relativa dentro del proyecto (su carpeta o la de un layer): ${target}`)
		}
	}
}

/** The compiler options an application may change in the generated tsconfigs, by value type. */
export const typeScriptCompilerOptionKinds = {
	target: 'string',
	lib: 'strings',
	exactOptionalPropertyTypes: 'boolean',
	noUncheckedIndexedAccess: 'boolean',
	noImplicitOverride: 'boolean',
	noImplicitReturns: 'boolean',
	noFallthroughCasesInSwitch: 'boolean',
	noPropertyAccessFromIndexSignature: 'boolean',
	noUnusedLocals: 'boolean',
	noUnusedParameters: 'boolean',
	useUnknownInCatchVariables: 'boolean',
} as const

const isTextList = (value: unknown): boolean => Array.isArray(value) && value.length > 0 && value.every((entry) => typeof entry === 'string' && entry.trim() !== '')

/** Checks `typescript`: `types`, and `compilerOptions` with the options Meeko lets an application change. */
function validateTypeScriptOption(value: unknown, file: string): void {
	if (value === undefined) return
	if (!isPlainObject(value)) throw new TypeError(`${file}: typescript debe ser un objeto, como { compilerOptions: { target: "ES2023" } }`)
	onlyFields(value, ['types', 'compilerOptions'], `${file}: typescript`)
	if (value.types !== undefined && !isTextList(value.types)) throw new TypeError(`${file}: typescript.types debe ser un array no vacío de textos, como ["bun"]`)
	const options = value.compilerOptions
	if (options === undefined) return
	if (!isPlainObject(options)) throw new TypeError(`${file}: typescript.compilerOptions debe ser un objeto`)
	const allowed = Object.keys(typeScriptCompilerOptionKinds)
	for (const [name, option] of Object.entries(options)) {
		const kind = (typeScriptCompilerOptionKinds as Record<string, string>)[name]
		if (kind === undefined) throw new TypeError(`${file}: typescript.compilerOptions.${name} no se puede cambiar: Meeko lo necesita para compilar la aplicación. Se admiten ${allowed.join(', ')}`)
		const valid = kind === 'boolean' ? typeof option === 'boolean' : kind === 'string' ? typeof option === 'string' && option.trim() !== '' : isTextList(option)
		if (!valid) throw new TypeError(`${file}: typescript.compilerOptions.${name} debe ser ${kind === 'boolean' ? 'true o false' : kind === 'string' ? 'un texto no vacío' : 'un array no vacío de textos'}`)
	}
}

/** `alias` of a configuration read without running it: an object literal of strings and `false`, or `undefined`. */
function staticAliasOption(config: ts.ObjectLiteralExpression): Record<string, string | false> | undefined {
	const value = property(config, 'alias')
	const literal = value && literalValue(value)?.value
	if (!isPlainObject(literal)) return undefined
	const result: Record<string, string | false> = {}
	for (const [prefix, target] of Object.entries(literal)) {
		if (!aliasPrefix.test(prefix) || (target !== false && (typeof target !== 'string' || !target.trim()))) return undefined
		result[prefix] = target as string | false
	}
	return result
}

function stringList(value: unknown, label: string, check?: (entry: string) => boolean): void {
	if (value === undefined) return
	if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string' || !entry || (check !== undefined && !check(entry)))) {
		throw new TypeError(`${label} debe ser un array de cadenas no vacías${check ? ' que empiecen por /' : ''}`)
	}
}

function onlyFields(value: Record<string, unknown>, fields: readonly string[], label: string): void {
	for (const name of Object.keys(value)) if (!fields.includes(name)) throw new TypeError(`${label}: campo desconocido ${name}`)
}

/** Checks `sitemap` and `robots`. */
function validateSiteFiles(config: MeekoConfig, file: string): void {
	const path = (entry: string): boolean => entry.startsWith('/') && !/[\s#?]/.test(entry)
	const sitemap = config.sitemap as unknown
	if (sitemap !== undefined && typeof sitemap !== 'boolean') {
		if (!isPlainObject(sitemap)) throw new TypeError(`${file}: sitemap debe ser un booleano o un objeto`)
		onlyFields(sitemap, ['exclude'], `${file}: sitemap`)
		stringList(sitemap.exclude, `${file}: sitemap.exclude`, path)
	}
	const robots = config.robots as unknown
	if (robots !== undefined && typeof robots !== 'boolean') {
		if (!isPlainObject(robots)) throw new TypeError(`${file}: robots debe ser un booleano o un objeto`)
		onlyFields(robots, ['allow', 'disallow'], `${file}: robots`)
		stringList(robots.allow, `${file}: robots.allow`, path)
		stringList(robots.disallow, `${file}: robots.disallow`, path)
	}
}

/** Header names of RFC 9110 (a token), and values without line breaks or controls. */

/** Checks `server.contentSecurityPolicy` with the same checks as the header itself, with the file in the message. */
function validatePolicy(server: Record<string, unknown>, file: string): void {
	const policy = server.contentSecurityPolicy
	if (policy === undefined) return
	// `false` drops the policy of `secureDefaults`, which the static adapter does not have.
	if (policy === false && server.adapter !== 'static') {
		if (server.secureDefaults !== true) throw new TypeError(`${file}: server.contentSecurityPolicy: false sólo tiene sentido con server.secureDefaults; sin ella, basta con no escribir la política`)
		return
	}
	if (!isPlainObject(policy)) throw new TypeError(`${file}: server.contentSecurityPolicy debe ser un objeto de directivas`)
	try {
		contentSecurityPolicy(policy as ContentSecurityPolicy)
	} catch (error) {
		throw new TypeError(`${file}: server.${(error as Error).message}`, { cause: error })
	}
}

/** Checks an object of header names and values, `label` naming it in the messages. */
/**
 * Checks `server.headers`: header values and, with `patterns` (the adapters with a server), path
 * patterns that start with `/` and hold their own header values.
 */
function validateServerHeaders(server: Record<string, unknown>, file: string, patterns: boolean): void {
	const headers = server.headers
	if (headers === undefined) return
	if (!isPlainObject(headers)) throw new TypeError(`${file}: server.headers debe ser un objeto de valores de cabecera`)
	const global: Record<string, unknown> = {}
	for (const [name, value] of Object.entries(headers)) {
		if (!name.startsWith('/')) {
			global[name] = value
			continue
		}
		if (!patterns) throw new TypeError(`${file}: server.headers ${JSON.stringify(name)}: el adaptador static aplica sus cabeceras a todas las rutas; los patrones de ruta necesitan un adaptador con servidor`)
		if (/[\s?#]/.test(name)) throw new TypeError(`${file}: server.headers ${JSON.stringify(name)} debe ser un patrón de ruta sin espacios, ? ni #`)
		if (!isPlainObject(value)) throw new TypeError(`${file}: server.headers ${JSON.stringify(name)} debe ser un objeto de valores de cabecera`)
		validateHeaderValues(value, `server.headers[${JSON.stringify(name)}]`, file)
	}
	validateHeaderValues(global, 'server.headers', file)
}

/** Why an adapter has no `server.workers`. */
const workersElsewhere: Readonly<Record<string, string>> = {
	cloudflare: 'Cloudflare reparte las peticiones entre sus aislados por su cuenta',
	static: 'el adaptador static no tiene servidor',
}

/** Checks `server.workers`: a positive integer or "auto", and only with an adapter that starts its own server. */
function validateServerWorkers(adapter: string, workers: unknown, file: string): void {
	const elsewhere = workersElsewhere[adapter]
	if (elsewhere) throw new TypeError(`${file}: server.workers sólo se aplica a los adaptadores node, bun y deno: ${elsewhere}`)
	if (workers !== 'auto' && (!Number.isSafeInteger(workers) || (workers as number) < 1)) throw new TypeError(`${file}: server.workers debe ser un entero positivo o "auto"`)
}

/** Checks `server.shutdownTimeout`: milliseconds that `setTimeout` accepts, and only with the node, bun and deno adapters. */
function validateShutdownTimeout(adapter: string, timeout: unknown, file: string): void {
	if (adapter !== 'node' && adapter !== 'bun' && adapter !== 'deno') throw new TypeError(`${file}: server.shutdownTimeout sólo se aplica a los adaptadores node, bun y deno`)
	if (!Number.isSafeInteger(timeout) || (timeout as number) < 0 || (timeout as number) > 2_147_483_647) throw new TypeError(`${file}: server.shutdownTimeout debe ser un entero de milisegundos entre 0 y 2147483647`)
}

/** Checks `server.idleTimeout`: seconds that `Bun.serve` accepts, and only with the bun adapter. */
function validateIdleTimeout(adapter: string, timeout: unknown, file: string): void {
	if (adapter !== 'bun') throw new TypeError(`${file}: server.idleTimeout sólo se aplica al adaptador bun`)
	if (!Number.isSafeInteger(timeout) || (timeout as number) < 0 || (timeout as number) > 255) throw new TypeError(`${file}: server.idleTimeout debe ser un entero de segundos entre 0 y 255`)
}

/** Checks `server.maxRequestBodySize`: a whole number of bytes, and only with the bun adapter. */
function validateMaxRequestBodySize(adapter: string, bytes: unknown, file: string): void {
	if (adapter !== 'bun') throw new TypeError(`${file}: server.maxRequestBodySize sólo se aplica al adaptador bun; node y deno no limitan el cuerpo`)
	if (!Number.isSafeInteger(bytes) || (bytes as number) < 1) throw new TypeError(`${file}: server.maxRequestBodySize debe ser un entero positivo de bytes`)
}

/** Checks the options of `server: { adapter: "static" }`. */
function validateStaticServer(server: Record<string, unknown>, file: string): void {
	if (server.publicCache !== undefined) throw new TypeError(`${file}: server.publicCache necesita un adaptador con servidor; el adaptador static no escribe cabeceras de caché por archivo (configúralas en el hosting)`)
	onlyFields(server, ['adapter', 'contentSecurityPolicy', 'headers', 'headerFiles', 'inlineScripts'], `${file}: server (static)`)
	validatePolicy(server, file)
	validateServerHeaders(server, file, false)
	if (server.inlineScripts !== undefined && typeof server.inlineScripts !== 'boolean') throw new TypeError(`${file}: server.inlineScripts debe ser un booleano`)
	const files = server.headerFiles
	if (files !== undefined && (!Array.isArray(files) || files.some((entry) => entry !== '_headers' && entry !== 'nginx'))) {
		throw new TypeError(`${file}: server.headerFiles debe ser un array con "_headers" y "nginx"`)
	}
}

/** Configurations that `loadMeekoConfig` executed: only their modules may run. */
const executedConfigs = new WeakSet<object>()

/** `server.host` and `server.port` of the adapters whose output listens by itself; `meeko dev` uses them too. */
export function configuredListen(config: MeekoConfig): { readonly host?: string; readonly port?: number } {
	const server = config.server
	return server?.adapter === 'node' || server?.adapter === 'bun' || server?.adapter === 'deno' ? server : {}
}

/** Whether `loadMeekoConfig` executed `config`, so its modules may run (not a static reading). */
export function isExecutedConfig(config: MeekoConfig): boolean {
	return executedConfigs.has(config)
}

/**
 * Lee `layers`, `extends`, `modules` e `imports` (`appDirs`, `sharedDirs` y `serverDirs`) de la
 * configuración sin ejecutarla, analizando el archivo; es lo que usa el editor en un workspace no
 * confiable. `layers`, `extends` y las listas de `imports` deben ser arrays literales de cadenas
 * (`appDirs` y `sharedDirs` se leen desde 1.3.0); de `modules` sólo se leen las cadenas literales,
 * porque un módulo importado no se conoce sin ejecutar la configuración. Desde 1.5.0 lee también
 * `alias` cuando es un objeto literal de cadenas y `false`; si no lo es, lo omite (sin error) y el
 * editor usa los aliases por defecto. Los demás campos no se leen.
 *
 * @param projectRoot Carpeta del proyecto.
 * @returns Los campos estáticos encontrados, o `{}`.
 * @throws {TypeError} Si uno de esos campos no es un array literal de cadenas.
 * @example
 * ```ts
 * import { readMeekoConfigSync } from "@meekojs/meeko/build";
 *
 * const { layers = [], imports } = readMeekoConfigSync(process.cwd());
 * const serverDirs = imports?.serverDirs ?? [];
 * ```
 */
export function readMeekoConfigSync(projectRoot: string): MeekoConfig {
	const file = configFileOf(projectRoot)
	if (!file) return {}
	const config = staticConfigObject(file)
	if (!config) return {}
	const strings = (node: ts.ObjectLiteralExpression, name: string): readonly string[] | undefined => {
		const value = property(node, name)
		if (!value) return undefined
		if (!ts.isArrayLiteralExpression(value) || value.elements.some((entry) => !ts.isStringLiteral(entry))) {
			throw new TypeError(`${file}: ${name} debe ser un array estático de cadenas para que el editor lo lea`)
		}
		return value.elements.map((entry) => (entry as ts.StringLiteral).text)
	}
	const imports = property(config, 'imports')
	const components = property(config, 'components')
	let componentDirs: MeekoConfig['components']
	if (components !== undefined) {
		if (!ts.isObjectLiteralExpression(components)) throw new TypeError(`${file}: components debe ser un objeto literal para que el editor lo lea`)
		const pathPrefix = property(components, 'pathPrefix')
		if (pathPrefix !== undefined && pathPrefix.kind !== ts.SyntaxKind.TrueKeyword && pathPrefix.kind !== ts.SyntaxKind.FalseKeyword) {
			throw new TypeError(`${file}: components.pathPrefix debe ser un booleano literal para que el editor lo lea`)
		}
		const dirs = property(components, 'dirs')
		if (dirs !== undefined) {
			if (!ts.isArrayLiteralExpression(dirs)) throw new TypeError(`${file}: components.dirs debe ser un array literal para que el editor lo lea`)
			componentDirs = {
				...(pathPrefix ? { pathPrefix: pathPrefix.kind === ts.SyntaxKind.TrueKeyword } : {}),
				dirs: dirs.elements.map((element, index) => {
					if (!ts.isObjectLiteralExpression(element)) throw new TypeError(`${file}: components.dirs[${index}] debe ser un objeto literal`)
					const path = property(element, 'path')
					const prefix = property(element, 'prefix')
					if (!path || !ts.isStringLiteralLike(path) || (prefix && !ts.isStringLiteralLike(prefix))) {
						throw new TypeError(`${file}: components.dirs[${index}] requiere path y prefix literales`)
					}
					return { path: path.text, ...(prefix ? { prefix: prefix.text } : {}) }
				}),
			}
			componentDirectories(componentDirs)
		} else componentDirs = pathPrefix ? { pathPrefix: pathPrefix.kind === ts.SyntaxKind.TrueKeyword } : {}
	}
	const importDirs: { -readonly [Option in ImportDirectoryOption]?: readonly string[] } = {}
	for (const option of importDirectoryOptions) {
		const entries = imports && ts.isObjectLiteralExpression(imports) ? strings(imports, option) : undefined
		if (entries) importDirs[option] = entries
	}
	const layers = strings(config, 'layers')
	const extensions = strings(config, 'extends')
	const moduleList = property(config, 'modules')
	// Imported modules and [module, options] entries need the configuration to run; only strings are known.
	const modules = moduleList && ts.isArrayLiteralExpression(moduleList) ? moduleList.elements.filter(ts.isStringLiteral).map((entry) => entry.text) : undefined
	// Only a literal object is known; otherwise the editor uses the default aliases.
	const alias = staticAliasOption(config)
	// `check.attributeValues`: the mode of MEEK122, a string literal.
	const checkOption = property(config, 'check')
	const attributeValues = checkOption && ts.isObjectLiteralExpression(checkOption) ? property(checkOption, 'attributeValues') : undefined
	const attributeMode = attributeValues && ts.isStringLiteralLike(attributeValues) && isAttributeValuesMode(attributeValues.text) ? attributeValues.text : undefined
	return {
		...(attributeMode ? { check: { attributeValues: attributeMode } } : {}),
		...(alias ? { alias } : {}),
		...(layers ? { layers } : {}),
		...(extensions ? { extends: extensions } : {}),
		...(modules ? { modules } : {}),
		...(Object.keys(importDirs).length ? { imports: importDirs } : {}),
		...(componentDirs ? { components: componentDirs } : {}),
	}
}

/** `meeko.config.*` of a project, if there is one. */
function configFileOf(projectRoot: string): string | undefined {
	return ['meeko.config.ts', 'meeko.config.mts', 'meeko.config.js', 'meeko.config.mjs'].map((name) => resolve(projectRoot, name)).find(existsSync)
}

/** The object literal that a configuration file exports, read without running it. */
function staticConfigObject(file: string): ts.ObjectLiteralExpression | undefined {
	const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
	const exported = source.statements.find(ts.isExportAssignment)
	const expression = exported?.expression
	const config = expression && ts.isCallExpression(expression) ? expression.arguments[0] : expression
	return config && ts.isObjectLiteralExpression(config) ? config : undefined
}

/** `server.adapter` of the configuration, read without running it: `undefined` when it is not a literal string. */
export function readServerAdapter(projectRoot: string): string | undefined {
	const file = configFileOf(resolve(projectRoot))
	const config = file ? staticConfigObject(file) : undefined
	const server = config && property(config, 'server')
	const adapter = server && ts.isObjectLiteralExpression(server) ? property(server, 'adapter') : undefined
	return adapter && ts.isStringLiteralLike(adapter) ? adapter.text : undefined
}

/** The value of the property `name` of an object literal, when it is a plain assignment. */
function property(node: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
	const item = node.properties.find((entry) => ts.isPropertyAssignment(entry) && ((ts.isIdentifier(entry.name) && entry.name.text === name) || (ts.isStringLiteral(entry.name) && entry.name.text === name)))
	return item && ts.isPropertyAssignment(item) ? item.initializer : undefined
}

/** The value of a literal (`true`, `"dark"`, `["light", "dark"]`, `{ … }`), or `undefined` for an expression. */
function literalValue(node: ts.Expression): { readonly value: unknown } | undefined {
	if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return literalValue(node.expression)
	if (node.kind === ts.SyntaxKind.TrueKeyword) return { value: true }
	if (node.kind === ts.SyntaxKind.FalseKeyword) return { value: false }
	if (ts.isStringLiteralLike(node)) return { value: node.text }
	if (ts.isNumericLiteral(node)) return { value: Number(node.text) }
	if (ts.isArrayLiteralExpression(node)) {
		const values: unknown[] = []
		for (const element of node.elements) {
			const item = ts.isSpreadElement(element) ? undefined : literalValue(element)
			if (!item) return undefined
			values.push(item.value)
		}
		return { value: values }
	}
	if (ts.isObjectLiteralExpression(node)) {
		const value: Record<string, unknown> = {}
		for (const entry of node.properties) {
			if (!ts.isPropertyAssignment(entry) || !(ts.isIdentifier(entry.name) || ts.isStringLiteral(entry.name))) return undefined
			const item = literalValue(entry.initializer)
			if (!item) return undefined
			value[entry.name.text] = item.value
		}
		return { value }
	}
	return undefined
}

/** A field of `meeko.config.*` read without running it. */
export type StaticConfigField = { readonly kind: 'absent' } | { readonly kind: 'literal'; readonly value: unknown } | { readonly kind: 'dynamic' }

/**
 * The field at `path` of `meeko.config.*` (`["server", "secureDefaults"]`), without running the
 * configuration: `absent` when no file, no exported object or no such property declares it,
 * `literal` with its value when it is a literal, and `dynamic` when only running the configuration
 * tells (an expression, a spread, an exported variable).
 */
export function readStaticConfigFieldSync(projectRoot: string, path: readonly string[]): StaticConfigField {
	const file = configFileOf(projectRoot)
	if (!file) return { kind: 'absent' }
	const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
	const exported = source.statements.find(ts.isExportAssignment)
	if (!exported) return { kind: 'absent' }
	// `export default defineMeekoConfig({...})` or `export default {...}`.
	let node: ts.Expression | undefined = ts.isCallExpression(exported.expression) ? exported.expression.arguments[0] : exported.expression
	if (!node) return { kind: 'dynamic' }
	for (const name of path) {
		while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) node = node.expression
		if (!ts.isObjectLiteralExpression(node)) return { kind: 'dynamic' }
		const value: ts.Expression | undefined = property(node, name)
		if (!value) return node.properties.some((entry) => !ts.isPropertyAssignment(entry)) ? { kind: 'dynamic' } : { kind: 'absent' }
		node = value
	}
	const literal = literalValue(node)
	return literal ? { kind: 'literal', value: literal.value } : { kind: 'dynamic' }
}

/**
 * `theme` of `meeko.config.*` as the editor reads it, without running the configuration: its value
 * when it is a literal (`true`, `{ themes: ["light", "dark", "sepia"] }`), `undefined` otherwise
 * (no configuration, no `theme`, or a value that only running it tells).
 */
export function readThemeOptionSync(projectRoot: string): unknown {
	const file = configFileOf(projectRoot)
	const config = file ? staticConfigObject(file) : undefined
	const value = config && property(config, 'theme')
	return value ? literalValue(value)?.value : undefined
}

/**
 * `css.classProviders` of `meeko.config.*`, read without running it, as the editor needs it in an
 * untrusted workspace: the providers when it is an array literal of object literals, `[]` otherwise
 * (no configuration, an expression only running it tells, or an invalid declaration, which the
 * executed configuration reports).
 */
export function readClassProvidersSync(projectRoot: string): ResolvedClassProvider[] {
	const file = configFileOf(projectRoot)
	const config = file ? staticConfigObject(file) : undefined
	const css = config && property(config, 'css')
	const value = css && ts.isObjectLiteralExpression(css) ? property(css, 'classProviders') : undefined
	const literal = value && literalValue(value)
	if (!literal) return []
	try {
		return normalizeClassProviders(literal.value, 'css.classProviders')
	} catch {
		return []
	}
}

/**
 * The external class providers of a project: those its modules declare with `addClassProvider`,
 * then those of `css.classProviders`, joined by name. It runs the configuration and its modules.
 */
export async function configuredClassProviders(projectRoot: string): Promise<ResolvedClassProvider[]> {
	const { config, modules } = await loadConfiguredModules(projectRoot)
	return mergeClassProviders(modules.classProviders, normalizeClassProviders(config.css?.classProviders, 'css.classProviders'))
}

/**
 * Resuelve las fuentes del proyecto en orden (aplicación, `extends`, `layers`, las carpetas de
 * layer listadas en `modules` y los layers que añaden los módulos con `meeko.addLayer`) y rechaza,
 * antes de descubrir rutas, las que salen del proyecto, no existen, no tienen `app/pages`, se
 * repiten o tienen un nombre no válido. Los módulos sólo se ejecutan con una configuración que cargó
 * {@link loadMeekoConfig} (o sin `config`); con la de {@link readMeekoConfigSync}, no.
 *
 * @param projectRoot Carpeta del proyecto.
 * @param config Configuración ya cargada; si falta, se carga con {@link loadMeekoConfig}.
 * @returns Las fuentes, empezando por la aplicación.
 * @throws {Error} Si una fuente no es válida.
 * @example
 * ```ts
 * import { resolveConfigSources } from "@meekojs/meeko/build";
 *
 * const layers = (await resolveConfigSources(process.cwd())).filter((source) => source.kind !== "app");
 * ```
 */
export async function resolveConfigSources(projectRoot: string, config?: MeekoConfig): Promise<readonly ConfigSource[]> {
	config ??= await loadMeekoConfig(projectRoot)
	const root = resolve(projectRoot)
	const actualRoot = await realpath(root)
	const result: ConfigSource[] = [{ name: 'app', root, kind: 'app' }]
	const names = new Set(['app'])
	const roots = new Set([actualRoot.toLowerCase()])
	const moduleLayers = executedConfigs.has(config) ? (await resolveMeekoModules(root, config)).layers : []
	for (const [kind, entries, linked] of [
		['layer', config.extends, false],
		['layer', config.layers, false],
		['module', moduleLayers, true],
	] as const) {
		for (const entry of entries ?? []) {
			const target = resolve(root, entry)
			// A layer that a module adds may be in the real folder of a linked package, outside the project.
			if (!linked && !inside(root, target)) throw new Error(`${kind} ${entry} sale de la raíz del proyecto ${root}`)
			let actualTarget: string
			try {
				actualTarget = await realpath(target)
			} catch {
				throw new Error(`${kind} ${entry} no existe: ${target}`)
			}
			// A module's layer may live in a linked package (pnpm) whose real path is outside the project.
			if (!linked && !inside(actualRoot, actualTarget)) throw new Error(`${kind} ${entry} sale de la raíz del proyecto ${root}`)
			if (roots.has(actualTarget.toLowerCase())) throw new Error(`Raíz de fuentes de Meeko repetida: ${target}`)
			let name = basename(target, extname(target))
			if (linked) {
				// A module chooses its layer folder, not the project: derive a valid name that is not taken.
				const base =
					name
						.toLowerCase()
						.replace(/[^a-z0-9-]+/g, '-')
						.replace(/^[^a-z]+/, '')
						.replace(/-+$/, '') || 'layer'
				name = base
				for (let index = 2; names.has(name); index++) name = `${base}-${index}`
			}
			if (!/^[a-z][a-z0-9-]*$/.test(name) || names.has(name)) throw new Error(`Nombre de fuente de Meeko no válido o repetido ${name}: ${target}`)
			try {
				if (!(await stat(resolve(target, 'app', 'pages'))).isDirectory()) throw new Error('not a directory')
			} catch {
				throw new Error(`${kind} ${entry} no tiene carpeta app/pages: ${target}`)
			}
			roots.add(actualTarget.toLowerCase())
			names.add(name)
			result.push({ name, root: target, kind })
		}
	}
	return result
}

/**
 * Descubre las rutas de la aplicación y de los layers de `meeko.config.ts` (también los que aportan
 * los módulos) en un solo manifiesto. Las páginas de los layers usan el shell del proyecto. Una
 * colisión de URL falla.
 *
 * @param projectRoot Carpeta del proyecto.
 * @returns El manifiesto de rutas ordenado.
 * @throws {Error} Si una fuente no es válida o dos rutas colisionan.
 * @example
 * ```ts
 * import { discoverConfiguredRoutes } from "@meekojs/meeko/build";
 *
 * const routes = await discoverConfiguredRoutes(process.cwd());
 * console.log(routes.map((route) => route.id));
 * ```
 */
export async function discoverConfiguredRoutes(projectRoot: string): Promise<readonly RouteRecord[]> {
	const config = await loadMeekoConfig(projectRoot)
	const sources = await resolveConfigSources(projectRoot, config)
	const layouts = await configuredModuleLayouts(projectRoot, config)
	const routes = await composeFrameworkRoutes({
		projectRoot,
		layers: sources.slice(1).map(({ name, root }) => ({ name, root })),
		...(Object.keys(layouts).length ? { layouts } : {}),
	})
	if (!executedConfigs.has(config)) return routes
	return extendModuleRoutes(routes, (await resolveMeekoModules(resolve(projectRoot), config)).routeExtenders)
}

/**
 * Applies the `extendRoutes` transforms of the modules in order; each result is validated as a
 * manifest (collisions, IDs) and sorted again, naming the module that produced it.
 */
export function extendModuleRoutes(routes: readonly RouteRecord[], extenders: ResolvedModules['routeExtenders']): readonly RouteRecord[] {
	let current = routes
	for (const { module, extend } of extenders) {
		const next = extend(current)
		if (!Array.isArray(next)) throw new TypeError(`Módulo de Meeko ${module}: extendRoutes debe devolver la lista de rutas`)
		try {
			current = createRouteManifest(next as readonly RouteRecord[])
		} catch (error) {
			throw new Error(`Módulo de Meeko ${module}: extendRoutes: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
		}
	}
	return current
}

/**
 * The route middleware of the project and of its layers (`layers`, `extends`, the folders of
 * `modules` and the layers the modules add), in execution order: the global ones of each layer in
 * the order of the sources, then those of the project. A named middleware of the project wins over
 * one of a layer and, among layers, the first source wins, as with named layouts.
 *
 * @since 1.15.0
 */
export async function discoverConfiguredRouteMiddleware(projectRoot: string, config?: MeekoConfig): Promise<RouteMiddlewareDiscovery> {
	config ??= await loadMeekoConfig(projectRoot)
	const sources = await resolveConfigSources(projectRoot, config)
	return discoverRouteMiddleware(projectRoot, { layers: sources.slice(1).map((source) => source.root) })
}

/**
 * The `server/api`, `server/rpc`, `server/socket` and `server/tasks` endpoints of the project and of
 * its layers (`layers`, `extends`, the folders of `modules` and the layers the modules add), as the
 * build, `meeko dev` and the generated clients register them. A collision between sources fails.
 *
 * @since 2.4.0
 */
export async function discoverConfiguredServerManifest(projectRoot: string, config?: MeekoConfig): Promise<ServerManifest> {
	config ??= await loadMeekoConfig(projectRoot)
	const sources = await resolveConfigSources(projectRoot, config)
	return discoverServerManifest(projectRoot, { layers: sources.slice(1).map((source) => source.root) })
}

/**
 * Every named layout a page may choose, by name: the project's, then those of each layer and then
 * those of the modules; the first source with a name wins.
 */
export async function discoverConfiguredLayouts(projectRoot: string): Promise<Readonly<Record<string, string>>> {
	const config = await loadMeekoConfig(projectRoot)
	const result: Record<string, string> = {}
	for (const source of await resolveConfigSources(projectRoot, config)) {
		for (const [name, file] of Object.entries(await discoverLayouts(source.root))) if (!Object.hasOwn(result, name)) result[name] = file
	}
	for (const [name, file] of Object.entries(await configuredModuleLayouts(projectRoot, config))) if (!Object.hasOwn(result, name)) result[name] = file
	return result
}

/** Named layouts that the modules of the configuration add with `meeko.addLayout`, by name. */
export async function configuredModuleLayouts(projectRoot: string, config?: MeekoConfig): Promise<Readonly<Record<string, string>>> {
	config ??= await loadMeekoConfig(projectRoot)
	if (!executedConfigs.has(config)) return {}
	const modules = await resolveMeekoModules(resolve(projectRoot), config)
	return Object.fromEntries(modules.layouts.map(({ name, file }) => [name, file]))
}

/** The executed configuration of a project and what its modules added. */
export async function loadConfiguredModules(projectRoot: string): Promise<{ readonly config: MeekoConfig; readonly modules: ResolvedModules }> {
	const config = await loadMeekoConfig(projectRoot)
	return { config, modules: await resolveMeekoModules(projectRoot, config) }
}

/**
 * The executed configuration with the modules applied: `document` holds the `<head>` entries of
 * the modules followed by those of `meeko.config.ts` (see `resolvedDocument`). The document
 * renderer reads `document` from here, not from `loadMeekoConfig`.
 */
export async function resolveMeekoConfig(projectRoot: string): Promise<MeekoConfig> {
	const { config, modules } = await loadConfiguredModules(projectRoot)
	const document = resolvedDocument(config, modules)
	return document === undefined ? config : { ...config, document }
}
