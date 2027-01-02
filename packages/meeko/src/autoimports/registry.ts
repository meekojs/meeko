import ts from '@typescript/typescript6'
import { type Dirent, existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { realpath } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import type { MeekoConfig } from '../framework/config'

import { componentExcluded } from '../framework/component-exclusions'
import { componentDirectories, importDirectoryOptions, loadMeekoConfig, normalizeImportDirectory, readMeekoConfigSync, resolveConfigSources } from '../framework/config'
import { resolveMeekoModules } from '../framework/module-loader'

export type ImportScope = 'client' | 'server' | 'shared' | 'app'
export interface AutoImport {
	name: string
	imported: string
	file: string
	scope: ImportScope
	typeOnly: boolean
	component: boolean
	specifier?: string
	/** A value export that also names a type: a class, an enum or a value merged with a type. */
	alsoType?: boolean
	/**
	 * A value of an export list (`export { Prisma } from './client'`), which does not say whether the
	 * name is also a type or a namespace: its declaration is in another file.
	 */
	mayBeType?: boolean
	/**
	 * A type of an autoimported component (`AppCardProps`, `AppCardSnippets`…): `imported` is its
	 * generic name in the component's module (`ComponentProps`…). Also the props type of a built-in
	 * tag (`MeekoLinkProps`), from `@meekojs/meeko/framework`. It yields to any other autoimport with
	 * the same name, such as a type of `app/types`; the type of a built-in tag also yields to the
	 * types of a project component named like the tag.
	 */
	componentType?: boolean
	/** The component that has the new name of this `Carpeta/Index.meeko`, for its `MEEK135` warning (since 1.8). */
	conflictsWith?: ComponentConflict
	/**
	 * Only for code that may run in the browser: components and modules of `app/`, but not the
	 * sources of `server/`, `*.server.ts` or the route files, even though the scope is `app`.
	 */
	browserCode?: boolean
}

const directories = [
	'app/components',
	'app/composables',
	'app/utils',
	'app/stores',
	'app/types',
	'shared/types',
	'shared/schemas',
	'shared/utils',
	'shared/constants',
	'shared/enums',
	'server/utils',
] as const

/**
 * `directory`, the folder of the file relative to its source root (`app/services`), gives the scope
 * of a file without suffix: the folders of `imports` take the scope of `app/`, `shared/` or `server/`
 * whatever the folders above the project are called.
 */
function scopeOf(file: string, directory?: string): ImportScope {
	if (/\.shared\.[cm]?tsx?$/.test(file)) return 'shared'
	if (/\.server\.[cm]?tsx?$/.test(file)) return 'server'
	if (/\.client\.[cm]?tsx?$/.test(file)) return 'client'
	const base = directory?.split('/')[0]
	if (base === 'server' || base === 'app' || base === 'shared') return base
	if (file.includes(`${sep}server${sep}`)) return 'server'
	// App modules render on both sides during SSR, but are not available to shared/ sources.
	if (file.includes(`${sep}app${sep}`)) return 'app'
	return 'shared'
}

/**
 * A component or a module that can export autoimports: not a test, nor a declaration. That includes
 * the `X.d.meeko.ts` that `meeko types` writes next to each component, whose generic `ComponentProps`
 * would collide with those of the other components; the component's own types come from its `.meeko`.
 */
function autoImportSource(name: string): boolean {
	return /\.(?:meeko|[cm]?ts)$/.test(name) && !/\.(?:test|spec|d)\.[cm]?ts$/.test(name) && !name.endsWith('.d.meeko.ts')
}

/** By name: Node lists a directory sorted, and Bun in the order of the disk. The digest of the generated types covers the order. */
const byName = (a: Dirent, b: Dirent): number => (a.name < b.name ? -1 : 1)

async function filesIn(path: string): Promise<string[]> {
	const entries = await readdir(path, { withFileTypes: true }).catch((error: unknown) => {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
		throw error
	})
	const files: string[] = []
	for (const entry of entries.sort(byName)) {
		const filename = join(path, entry.name)
		if (entry.isDirectory()) files.push(...(await filesIn(filename)))
		else if (autoImportSource(entry.name)) files.push(filename)
	}
	return files
}

function filesInSync(path: string): string[] {
	let entries
	try {
		entries = readdirSync(path, { withFileTypes: true })
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
		throw error
	}
	const files: string[] = []
	for (const entry of entries.sort(byName)) {
		const filename = join(path, entry.name)
		if (entry.isDirectory()) files.push(...filesInSync(filename))
		else if (autoImportSource(entry.name)) files.push(filename)
	}
	return files
}

/**
 * Props types of Meeko's own template tags, autoimported like the types of the project's components
 * (`AppCardProps`): with the scope of `app/` and from the public `@meekojs/meeko/framework`. A new
 * built-in tag adds its props type here and in the editor's table (`language-server/builtin-tags.ts`).
 */
export const builtinTagTypes: readonly string[] = ['MeekoLinkProps', 'MeekoOutletProps', 'MeekoAwaitProps', 'MeekoBoundaryProps', 'MeekoTeleportProps']

/** Types of `@meekojs/meeko/framework` autoimported everywhere, like `href`: `RouteId`, `StaticRouteId`, `LayoutProps` and `FormAction`. */
const frameworkTypes: readonly string[] = ['RouteId', 'StaticRouteId', 'LayoutProps', 'FormAction']

/** Types of `@meekojs/meeko` autoimported everywhere. */
const coreTypes: readonly string[] = ['ElementAttributes']

/** What `.meeko/generated/clients.client.ts` and `clients.server.ts` export. */
export const generatedClientNames: readonly string[] = ['api', 'rpc', 'socket', 'useSocket', 'useApi', 'useRpcQuery', 'useRpcMutation', 'useApiMutation']

function builtins(root: string): AutoImport[] {
	const entries: AutoImport[] = [
		...['signal', 'computed', 'effect', 'batch', 'untrack', 'onCleanup', 'onMounted', 'provide', 'inject', 'createContext', 'provideErrorHandler', 'useId', 'createId'].map((name): AutoImport => ({ name, imported: name, file: '@meekojs/meeko', specifier: '@meekojs/meeko', scope: 'shared', typeOnly: false, component: false })),
		// Since 1.7: `createRoot`, which its siblings of `@meekojs/meeko` already were.
		{ name: 'createRoot', imported: 'createRoot', file: '@meekojs/meeko', specifier: '@meekojs/meeko', scope: 'shared', typeOnly: false, component: false },
		// Since 2.0: a derived signal that `model` can write.
		{ name: 'writableComputed', imported: 'writableComputed', file: '@meekojs/meeko', specifier: '@meekojs/meeko', scope: 'shared', typeOnly: false, component: false },
		// Since 1.7: `useNavigation`, like `useRoute`; on the server it is a fixed state with `pending` false.
		{ name: 'useNavigation', imported: 'useNavigation', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'shared', typeOnly: false, component: false },
		...['useState', 'href', 'useRoute', 'definePage', 'defineGroup', 'defineRouteMiddleware', 'definePlugin'].map((name): AutoImport => ({ name, imported: name, file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'shared', typeOnly: false, component: false })),
		// Form and storage run in app component setup on both SSR and hydration; no server/ or shared/ autoimport.
		...['useForm', 'useField', 'useFieldArray', 'useStorage', 'useHead', 'useSeoMeta', 'useTheme', 'useLayout', 'useAuth'].map((name): AutoImport => ({ name, imported: name, file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'app', typeOnly: false, component: false, browserCode: true })),
		// Since 2.16: the URL of a route through the link resolvers, for a link that a component paints.
		{ name: 'useLinkHref', imported: 'useLinkHref', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'app', typeOnly: false, component: false, browserCode: true },
		// Since 2.11: a relative date that refreshes itself.
		{ name: 'useRelativeTime', imported: 'useRelativeTime', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'app', typeOnly: false, component: false, browserCode: true },
		// Since 2.1: the loading boundary around the component; the neutral one in SSR.
		{ name: 'useBoundary', imported: 'useBoundary', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'app', typeOnly: false, component: false, browserCode: true },
		// Since 2.19: components chosen by key, whose code only travels when they are rendered.
		{ name: 'defineLazyComponents', imported: 'defineLazyComponents', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'app', typeOnly: false, component: false, browserCode: true },
		// Since 1.10: programmatic navigation and search params as state, for browser code of app/.
		...['navigate', 'useSearchParam'].map((name): AutoImport => ({ name, imported: name, file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'app', typeOnly: false, component: false, browserCode: true })),
		// Since 2.2: asks before leaving a page with unsaved changes; in SSR it does nothing.
		{ name: 'useLeaveGuard', imported: 'useLeaveGuard', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'app', typeOnly: false, component: false, browserCode: true },
		...['Form', 'FormField', 'FormSubmission', 'FieldArray', 'FieldRow'].map((name): AutoImport => ({ name, imported: name, file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'app', typeOnly: true, component: false, browserCode: true })),
		{ name: 'ResolvedComponent', imported: 'ResolvedComponent', file: '@meekojs/meeko', specifier: '@meekojs/meeko', scope: 'app', typeOnly: true, component: false, browserCode: true },
		// The definitions of server/ (contract discovery reads the call by name, not by its import).
		...['defineApiRoute', 'defineRpc', 'defineServerMiddleware', 'defineSocketChannel', 'defineServerRuntime', 'defineMcpServer', 'defineMcpTool', 'defineMcpResource', 'defineMcpPrompt', 'defineTask', 'defineOutboundRedirect'].map((name): AutoImport => ({ name, imported: name, file: '@meekojs/meeko/server', specifier: '@meekojs/meeko/server', scope: 'server', typeOnly: false, component: false })),
		// Since 1.7, for `<script server>` (also inside the route options), `*.route.ts` sidecars and server/.
		{ name: 'defer', imported: 'defer', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'server', typeOnly: false, component: false },
		// Since 1.15, the user of the request in <script server>, server route middleware and server/.
		// Since 2.1, also its permissions.
		...['getAuth', 'requireUser', 'hasPermission', 'requirePermission'].map((name): AutoImport => ({ name, imported: name, file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'server', typeOnly: false, component: false })),
		// Since 1.18: `withId` for the `{ id, ...changes }` input of a contract and `defineInvalidation` for the key groups of `shared/`; both are plain definitions, so they run wherever the contract does.
		...['withId', 'defineInvalidation'].map((name): AutoImport => ({ name, imported: name, file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'shared', typeOnly: false, component: false })),
		// Since 2.1: the roles and permissions of shared/, which the browser may import too.
		{ name: 'defineAccess', imported: 'defineAccess', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'shared', typeOnly: false, component: false },
		// Since 1.6, for app/middleware/*.server.ts: route middleware that only runs on the server.
		{ name: 'defineServerRouteMiddleware', imported: 'defineServerRouteMiddleware', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'server', typeOnly: false, component: false },
		{ name: 'ApiError', imported: 'ApiError', file: '@meekojs/meeko/server', specifier: '@meekojs/meeko/server', scope: 'server', typeOnly: false, component: false, alsoType: true },
		// What a component or a composable does with a failed request; server code throws ApiError instead.
		{ name: 'ClientError', imported: 'ClientError', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'app', typeOnly: false, component: false, alsoType: true, browserCode: true },
		{ name: 'isClientError', imported: 'isClientError', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'app', typeOnly: false, component: false, browserCode: true },
		// Since 1.10: invalidates data keys from browser code, such as a socket message.
		{ name: 'invalidate', imported: 'invalidate', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'app', typeOnly: false, component: false, browserCode: true },
		...coreTypes.map((name): AutoImport => ({ name, imported: name, file: '@meekojs/meeko', specifier: '@meekojs/meeko', scope: 'shared', typeOnly: true, component: false })),
		...frameworkTypes.map((name): AutoImport => ({ name, imported: name, file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'shared', typeOnly: true, component: false })),
		...builtinTagTypes.map((name): AutoImport => ({ name, imported: name, file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'app', typeOnly: true, component: false, componentType: true })),
	]
	for (const scope of ['client', 'server'] as const) {
		const file = join(root, '.meeko', 'generated', `clients.${scope}.ts`)
		if (!existsSync(file)) continue
		for (const name of generatedClientNames) entries.push({ name, imported: name, file, scope, typeOnly: false, component: false })
	}
	const generatedComponents = join(root, '.meeko', 'generated', 'components.ts')
	if (existsSync(generatedComponents)) entries.push({ name: 'resolveComponent', imported: 'resolveComponent', file: generatedComponents, scope: 'app', typeOnly: false, component: false, browserCode: true })
	if (!entries.some((entry) => entry.name === 'useSocket')) {
		// Without generated clients, `useSocket` is the framework's `useSocketClient`.
		entries.push({ name: 'useSocket', imported: 'useSocketClient', file: '@meekojs/meeko/framework', specifier: '@meekojs/meeko/framework', scope: 'shared', typeOnly: false, component: false })
	}
	return entries
}

/**
 * Framework autoimports added after 1.0 that a project may already export under the same name:
 * the project's own export wins, instead of making the name ambiguous. `useApiMutation` comes from
 * the generated clients; the definitions of `server/` added in 2.0, from `@meekojs/meeko/server`, and
 * the others, from `@meekojs/meeko/framework`.
 */
const yieldingBuiltins: ReadonlySet<string> = new Set([
	'useRoute',
	'useForm',
	'useField',
	'useFieldArray',
	'useStorage',
	'useApiMutation',
	'useHead',
	'useSeoMeta',
	'useTheme',
	'useId',
	'createId',
	'useLayout',
	'defineGroup',
	'defineServerRouteMiddleware',
	'createRoot',
	'writableComputed',
	'useNavigation',
	'useLinkHref',
	'navigate',
	'useSearchParam',
	'useLeaveGuard',
	'useBoundary',
	'defineLazyComponents',
	'defer',
	'ClientError',
	'isClientError',
	'invalidate',
	'withId',
	'defineInvalidation',
	'useAuth',
	'useRelativeTime',
	'getAuth',
	'requireUser',
	'hasPermission',
	'requirePermission',
	'defineAccess',
	'Form',
	'FormField',
	'FormSubmission',
	'FieldArray',
	'FieldRow',
	'defineMcpServer',
	'defineMcpTool',
	'defineMcpResource',
	'defineMcpPrompt',
	'defineTask',
	'defineOutboundRedirect',
	...coreTypes,
	...frameworkTypes,
])

/** `api`, `rpc`, `socket`… of `.meeko/generated/clients.client.ts` or `clients.server.ts`. */
export function isGeneratedClient(file: string): boolean {
	return /[\\/]\.meeko[\\/]generated[\\/]clients\.(?:client|server)\.ts$/.test(file)
}

function isYieldingBuiltin(entry: AutoImport): boolean {
	return yieldingBuiltins.has(entry.name) && (entry.specifier === '@meekojs/meeko/framework' || entry.specifier === '@meekojs/meeko' || entry.specifier === '@meekojs/meeko/server' || isGeneratedClient(entry.file))
}

/**
 * The types that the module of each autoimported component exports, by the suffix of their name:
 * `<AppCard>` gives `AppCardProps` (since 1.8, without the callbacks of `defineEmits`, which are in
 * `ComponentProps<"AppCard">`), `AppCardEmits`, `AppCardSnippets`, `AppCardModels` and `AppCardExposed`.
 * Each one lists the names it may have, the current one first: a package published before 1.8 ships
 * a declaration without `__MeekoPropsOnly` or `ComponentEmits`, and only `ComponentProps` gives its
 * props, as it did then. Its `<Name>Emits`, a name it never had, does not exist.
 */
const componentTypes: ReadonlyArray<readonly [suffix: string, names: readonly string[]]> = [
	['Props', ['__MeekoPropsOnly', 'ComponentProps']],
	['Emits', ['ComponentEmits']],
	['Snippets', ['ComponentSnippets']],
	['Models', ['ComponentModels']],
	['Exposed', ['ComponentExposed']],
]

/** What every declaration exported before 1.8: all that can be assumed of an `export *`, which is not read. */
const typesBefore18 = ['ComponentProps', 'ComponentSnippets', 'ComponentModels', 'ComponentExposed']

/**
 * The exports of the `.d.meeko.ts` next to a component, the one TypeScript reads for it: that of an
 * installed or linked package, which `generateTypes` does not regenerate. `undefined` without one: a
 * source of the project, whose module the current compiler generates with every name.
 */
function adjacentDeclarationExports(file: string): ReadonlySet<string> | undefined {
	const path = file.replace(/\.meeko$/, '.d.meeko.ts')
	let source: string
	try {
		source = readFileSync(path, 'utf8')
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
		throw error
	}
	const exported = new Set<string>()
	for (const statement of ts.createSourceFile(path, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS).statements) {
		if (ts.isExportDeclaration(statement)) {
			const clause = statement.exportClause
			if (!clause) for (const name of typesBefore18) exported.add(name)
			else if (ts.isNamedExports(clause)) for (const element of clause.elements) exported.add(element.name.text)
		} else if ((ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)) && ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
			exported.add(statement.name.text)
		}
	}
	return exported
}

/**
 * How readily an entry steps aside for another autoimport with the same name: `0` never; `1` a type
 * of a project component or a framework autoimport added after 1.0, before any other export; `2`
 * the props type of a built-in tag, also before the types of a project component that takes the
 * tag's name (`app/components/MeekoLink.meeko` gives its own `MeekoLinkProps`, MEEK106).
 */
function yieldRank(entry: AutoImport): number {
	if (entry.componentType === true && entry.specifier === '@meekojs/meeko/framework') return 2
	return entry.componentType === true || isYieldingBuiltin(entry) ? 1 : 0
}

function withoutYieldedEntries(result: AutoImport[]): AutoImport[] {
	const byName = autoImportsByName(result)
	return result.filter((entry) => {
		const rank = yieldRank(entry)
		return rank === 0 || !byName.get(entry.name)!.some((other) => yieldRank(other) < rank)
	})
}

type SameName = [AutoImport, ...AutoImport[]]
const namesOfRegistries = new WeakMap<readonly AutoImport[], ReadonlyMap<string, SameName>>()

/** The entries of a registry by name, in its order. Computed once: each file of a project looks up its names in the same registry. */
export function autoImportsByName(registry: readonly AutoImport[]): ReadonlyMap<string, Readonly<SameName>> {
	const known = namesOfRegistries.get(registry)
	if (known) return known
	const names = new Map<string, SameName>()
	for (const entry of registry) {
		const same = names.get(entry.name)
		if (same) same.push(entry)
		else names.set(entry.name, [entry])
	}
	namesOfRegistries.set(registry, names)
	return names
}

/** Keeps the diagnostic prefix stable for the editor while explaining the collision to a user. */
export function autoImportCollision(name: string, entries: readonly AutoImport[], scope?: string): Error {
	const origins = entries.map((entry) => entry.specifier ?? entry.file).join(', ')
	return new Error(`Autoimport ambiguo ${name}${scope ? ` en el ámbito ${scope}` : ''}: ${origins}. Hay dos definiciones con este nombre disponibles aquí. Renombra una o importa la que quieres usar con un alias.`)
}

function addAutoImport(result: AutoImport[], entry: AutoImport): void {
	const previous = result.find((candidate) => candidate.name === entry.name && candidate.imported === entry.imported && candidate.file === entry.file && candidate.scope === entry.scope && candidate.component === entry.component)
	if (!previous) {
		result.push(entry)
		return
	}
	// Function overloads and declaration merging describe one exported symbol.
	// Prefer the value-bearing form when a type and value share that symbol.
	if (previous.typeOnly !== entry.typeOnly || entry.alsoType) previous.alsoType = true
	if (previous.typeOnly && !entry.typeOnly) previous.typeOnly = false
}

/**
 * A directory a module adds: `components` names its `.meeko` files like `app/components`, after
 * `prefix`; `scope` is the scope of its files without a `.client`, `.server` or `.shared` suffix.
 */
interface ModuleDirectory {
	readonly scope?: ImportScope
}

function addFileImports(result: AutoImport[], root: string, directory: string, file: string, source?: string, module?: ModuleDirectory): void {
	const scope = module?.scope && !/\.(?:shared|server|client)\.[cm]?tsx?$/.test(file) ? module.scope : scopeOf(file, module ? undefined : directory)
	if (extname(file) === '.meeko') return
	const ast = ts.createSourceFile(file, source ?? '', ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	// Classes and enums are values that also name a type, also when a local export list exposes them.
	const localValueTypes = new Set<string>()
	for (const statement of ast.statements) {
		if ((ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) && statement.name) localValueTypes.add(statement.name.text)
	}
	for (const statement of ast.statements) {
		const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined
		// `export default function format()` exports `default`, not `format`: only named exports are autoimported.
		const exported = modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true && !modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)
		if (exported && (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement)) && statement.name) {
			const valueType = ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)
			addAutoImport(result, { name: statement.name.text, imported: statement.name.text, file, scope, typeOnly: ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement), component: false, ...(valueType ? { alsoType: true } : {}) })
		}
		if (exported && ts.isVariableStatement(statement)) {
			for (const declaration of statement.declarationList.declarations)
				if (ts.isIdentifier(declaration.name)) {
					addAutoImport(result, { name: declaration.name.text, imported: declaration.name.text, file, scope, typeOnly: false, component: false })
				}
		}
		if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
			for (const element of statement.exportClause.elements) {
				if (element.name.text === 'default') continue
				const typeOnly = statement.isTypeOnly || element.isTypeOnly
				const valueType = !typeOnly && !statement.moduleSpecifier && localValueTypes.has(element.propertyName?.text ?? element.name.text)
				addAutoImport(result, { name: element.name.text, imported: element.name.text, file, scope, typeOnly, component: false, ...(valueType ? { alsoType: true } : typeOnly ? {} : { mayBeType: true }) })
			}
		}
	}
}

/** The specifier of a TypeScript source as it is imported: `.ts` as `.js`, `.mts` as `.mjs` and `.cts` as `.cjs`. */
export function outputSpecifier(path: string): string {
	return path.replace(/\.[cm]?ts$/, (extension) => (extension === '.mts' ? '.mjs' : extension === '.cts' ? '.cjs' : '.js'))
}

/** The component that holds the new name of a `Carpeta/Index.meeko`, for its `MEEK135` warning. */
export interface ComponentConflict {
	/** The new name that the `Index.meeko` cannot take. */
	readonly name: string
	/** The file that holds it. */
	readonly file: string
}

/** The canonical component catalog consumed by autoimports and generated runtime/types. */
export interface DiscoveredComponent {
	readonly name: string
	readonly file: string
	readonly source: string
	/**
	 * A `Button/Index.meeko` whose new name another file has, `Button.meeko`: it keeps `ButtonIndex`,
	 * its only name, with the `MEEK135` warning (since 1.8).
	 */
	readonly conflictsWith?: ComponentConflict
}

/** Una carpeta de componentes con las reglas que dan nombre a sus archivos. */
export interface ComponentDirectory {
	readonly dir: string
	readonly prefix: string
	readonly pathPrefix: boolean
	readonly source: string
	readonly sourceRoot?: string
	readonly priority: number
	readonly exclude?: readonly string[]
	readonly rename?: Readonly<Record<string, string>>
}

/** What a folder or a file gives to the name of a component: `user-card` is `UserCard`. */
export function componentNamePart(segment: string): string {
	return segment.replace(/(^|[-_])(\w)/g, (_, _dash: string, letter: string) => letter.toUpperCase())
}

/**
 * The name of a component from its path under its directory. Since 1.8, `Button/Index.meeko` is
 * `Button`; `long` is its name with every segment, `ButtonIndex`, only for when another file is `Button`.
 * An `Index.meeko` at the root of the directory has no folder to take the name from: it stays `Index`.
 */
function componentName(file: string, directory: ComponentDirectory): { readonly name: string; readonly long?: string } {
	const relativeName = relative(directory.dir, file)
		.replace(/\.meeko$/, '')
		.replaceAll('\\', '/')
	const renamed = directory.rename?.[relativeName]
	if (renamed !== undefined) return { name: renamed }
	const parts = relativeName.split('/')
	const pascal = (list: readonly string[]): string => directory.prefix + list.map(componentNamePart).join('')
	const collapses = directory.pathPrefix && parts.length > 1 && /^[iI]ndex$/.test(parts.at(-1)!)
	const name = pascal(directory.pathPrefix ? (collapses ? parts.slice(0, -1) : parts) : [parts.at(-1)!])
	if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) throw new Error(`Nombre de componente no válido ${name}: ${file}`)
	return collapses ? { name, long: pascal(parts) } : { name }
}

function componentDirectoriesForSources(sources: readonly { root: string; name: string }[], config: MeekoConfig, modules: readonly { dir: string; prefix: string; exclude?: readonly string[]; rename?: Readonly<Record<string, string>> }[] = []): ComponentDirectory[] {
	const directories: ComponentDirectory[] = []
	for (const [priority, source] of sources.entries()) {
		for (const entry of componentDirectories(config.components)) directories.push({ dir: resolve(source.root, entry.path), prefix: entry.prefix, pathPrefix: entry.pathPrefix, source: source.name, sourceRoot: source.root, priority })
	}
	for (const [index, entry] of modules.entries()) directories.push({ dir: resolve(entry.dir), prefix: entry.prefix, pathPrefix: true, ...(entry.exclude ? { exclude: entry.exclude } : {}), ...(entry.rename ? { rename: entry.rename } : {}), source: `module:${index}`, priority: sources.length + index })
	return directories
}

function catalog(files: readonly { directory: ComponentDirectory; file: string; identity: string }[]): readonly DiscoveredComponent[] {
	const chosen = new Map<string, { directory: ComponentDirectory; file: string }>()
	for (const { directory, file, identity } of files) {
		const previous = chosen.get(identity)
		// The first source wins; within it the deepest configured directory owns an overlapping file.
		if (!previous || directory.priority < previous.directory.priority || (directory.priority === previous.directory.priority && directory.dir.length > previous.directory.dir.length)) {
			chosen.set(identity, { directory, file })
		}
	}
	const names = new Map<string, { component: DiscoveredComponent; priority: number }>()
	const add = (component: DiscoveredComponent, priority: number): void => {
		const previous = names.get(component.name)
		if (previous) {
			if (previous.priority === priority && previous.component.file !== component.file) throw new Error(`Nombre de componente duplicado ${component.name}: ${previous.component.file}, ${component.file}`)
			if (previous.priority < priority) return
		}
		names.set(component.name, { component, priority })
	}
	// The names a file has by itself first: `Button.meeko` keeps `<Button>` whatever source it is in,
	// so that `<Button>` never changes file because a `Button/Index.meeko` exists.
	const collapsed: Array<{ directory: ComponentDirectory; file: string; name: string; long: string }> = []
	for (const { directory, file } of chosen.values()) {
		const { name, long } = componentName(file, directory)
		if (long === undefined) add({ name, file, source: directory.source }, directory.priority)
		else collapsed.push({ directory, file, name, long })
	}
	const own = new Map([...names].map(([name, { component }]) => [name, component.file]))
	for (const { directory, file, name, long } of collapsed) {
		const holder = own.get(name)
		// MEEK135: another file has the name of its folder, so it is called by its whole path.
		add(holder === undefined ? { name, file, source: directory.source } : { name: long, file, source: directory.source, conflictsWith: { name, file: holder } }, directory.priority)
	}
	return [...names.values()].map(({ component }) => component).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

function physicalIdentity(path: string): string {
	return process.platform === 'win32' ? path.toLowerCase() : path
}

async function collectComponents(directories: readonly ComponentDirectory[]): Promise<readonly DiscoveredComponent[]> {
	const files: { directory: ComponentDirectory; file: string; identity: string }[] = []
	for (const directory of directories) {
		if (directory.sourceRoot && existsSync(directory.dir)) {
			const path = relative(await realpath(directory.sourceRoot), await realpath(directory.dir))
			if (path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)) throw new Error(`Directorio de componentes fuera de su fuente: ${directory.dir}`)
		}
		for (const file of await filesIn(directory.dir)) if (file.endsWith('.meeko') && !componentExcluded(file, directory)) files.push({ directory, file, identity: physicalIdentity(await realpath(file)) })
	}
	return catalog(files)
}

/**
 * Los componentes de unas carpetas. Con `moved` (ruta actual → ruta nueva de cada archivo), los que
 * habría después de mover esos archivos, sin tocarlos: el editor sabe así cómo se llamará cada uno.
 */
export function collectComponentsSync(directories: readonly ComponentDirectory[], moved: ReadonlyMap<string, string> = new Map()): readonly DiscoveredComponent[] {
	const files: { directory: ComponentDirectory; file: string; identity: string }[] = []
	for (const directory of directories) {
		if (directory.sourceRoot && existsSync(directory.dir)) {
			const path = relative(realpathSync(directory.sourceRoot), realpathSync(directory.dir))
			if (path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)) throw new Error(`Directorio de componentes fuera de su fuente: ${directory.dir}`)
		}
		const add = (file: string, identity: string): void => {
			if (file.endsWith('.meeko') && !componentExcluded(file, directory)) files.push({ directory, file, identity: physicalIdentity(identity) })
		}
		for (const file of filesInSync(directory.dir)) if (!moved.has(file)) add(file, realpathSync(file))
		for (const file of moved.values()) if (file.startsWith(`${directory.dir}${sep}`)) add(file, file)
	}
	return catalog(files)
}

/** The component folders of a project, its layers and its modules. */
export async function discoverComponentDirectories(root: string): Promise<readonly ComponentDirectory[]> {
	const config = await loadMeekoConfig(root)
	const sources = await resolveConfigSources(root, config)
	const modules = await resolveMeekoModules(root, config)
	return componentDirectoriesForSources(sources, config, modules.componentsDirs)
}

/** Static counterpart for an untrusted editor workspace; does not execute modules. */
export function discoverComponentDirectoriesSync(root: string): readonly ComponentDirectory[] {
	const config = readMeekoConfigSync(root)
	return componentDirectoriesForSources(staticComponentSources(root, config), config)
}

/** Discover configured, layered and module-provided `.meeko` components. */
export async function discoverComponents(root: string): Promise<readonly DiscoveredComponent[]> {
	return collectComponents(await discoverComponentDirectories(root))
}

/** Static counterpart for an untrusted editor workspace; does not execute modules. */
export function discoverComponentsSync(root: string): readonly DiscoveredComponent[] {
	return collectComponentsSync(discoverComponentDirectoriesSync(root))
}

function staticComponentSources(root: string, config: MeekoConfig): readonly { root: string; name: string }[] {
	const sources = [{ root: resolve(root), name: 'app' }]
	for (const entry of [...(config.extends ?? []), ...(config.layers ?? [])]) {
		const sourceRoot = resolve(root, entry)
		const path = relative(root, sourceRoot)
		if (path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)) throw new Error(`Una fuente de componentes configurada sale de la raíz del proyecto: ${entry}`)
		sources.push({ root: sourceRoot, name: entry })
	}
	return sources
}

function addComponentImports(result: AutoImport[], components: readonly DiscoveredComponent[]): void {
	for (const { name, file, conflictsWith } of components) {
		addAutoImport(result, { name, imported: '*', file, scope: 'app', typeOnly: false, component: true, ...(conflictsWith ? { conflictsWith } : {}) })
		const declared = adjacentDeclarationExports(file)
		for (const [suffix, candidates] of componentTypes) {
			const imported = candidates.find((candidate) => declared?.has(candidate) ?? true)
			if (imported) addAutoImport(result, { name: `${name}${suffix}`, imported, file, scope: 'app', typeOnly: true, component: false, componentType: true })
		}
	}
}

/**
 * Construye el registro a partir de exports sintácticos, sin ejecutar módulos de la aplicación. La
 * configuración sí se ejecuta, con sus módulos: sus carpetas de componentes y autoimports y sus
 * entradas de `addAutoImports` forman parte del registro. `unsaved` da el texto de un módulo abierto
 * con cambios sin guardar.
 */
export async function discoverAutoImports(root: string, unsaved?: (file: string) => string | undefined): Promise<AutoImport[]> {
	const result: AutoImport[] = builtins(root)
	const config = await loadMeekoConfig(root)
	const sources = await resolveConfigSources(root, config)
	const modules = await resolveMeekoModules(root, config)
	addComponentImports(result, await collectComponents(componentDirectoriesForSources(sources, config, modules.componentsDirs)))
	for (const source of sources) {
		for (const directory of autoImportDirectories(config.imports)) {
			for (const file of await filesIn(join(source.root, directory))) {
				if (extname(file) !== '.meeko') addFileImports(result, source.root, directory, file, unsaved?.(file) ?? (await readFile(file, 'utf8')))
			}
		}
	}
	for (const { dir, scope } of modules.autoImportsDirs) {
		for (const file of await filesIn(dir)) {
			if (extname(file) !== '.meeko') addFileImports(result, dir, '', file, unsaved?.(file) ?? (await readFile(file, 'utf8')), { scope })
		}
	}
	for (const entry of modules.autoImports) {
		addAutoImport(result, {
			name: entry.as,
			imported: entry.name,
			file: entry.from,
			scope: entry.scope,
			typeOnly: entry.type,
			component: false,
			browserCode: entry.componentOnly,
			...(entry.specifier ? { specifier: entry.from } : {}),
		})
	}
	return withoutYieldedEntries(result)
}

/**
 * Same static registry used by the synchronous VS Code Language Service. It never executes the
 * configuration: `layers`, `extends` and the layer folders listed in `modules` take part, the
 * modules do not.
 */
export function discoverAutoImportsSync(root: string, unsaved?: (file: string) => string | undefined): AutoImport[] {
	const result = builtins(root)
	const config = readMeekoConfigSync(root)
	addComponentImports(result, collectComponentsSync(componentDirectoriesForSources(staticComponentSources(root, config), config)))
	const sourceRoots = [resolve(root)]
	for (const entry of [...(config.extends ?? []), ...(config.layers ?? [])]) {
		const sourceRoot = resolve(root, entry)
		const path = relative(root, sourceRoot)
		if (path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)) throw new Error(`Una fuente de autoimports configurada sale de la raíz del proyecto: ${entry}`)
		sourceRoots.push(sourceRoot)
	}
	for (const sourceRoot of sourceRoots) {
		for (const directory of autoImportDirectories(config.imports)) {
			for (const file of filesInSync(join(sourceRoot, directory))) {
				if (extname(file) !== '.meeko') addFileImports(result, sourceRoot, directory, file, unsaved?.(file) ?? readFileSync(file, 'utf8'))
			}
		}
	}
	return withoutYieldedEntries(result)
}

/**
 * The autoimport folders of each source root, relative to it with `/`: the default ones, then those
 * of `imports.appDirs`, `sharedDirs` and `serverDirs`. A configured folder that repeats a default
 * one, or lies inside another listed folder, is left out: that folder already reads its files.
 */
export function autoImportDirectories(imports: MeekoConfig['imports']): readonly string[] {
	const result: string[] = [...directories]
	for (const option of importDirectoryOptions) {
		for (const raw of imports?.[option] ?? []) {
			const directory = normalizeImportDirectory(option, raw)
			if (directory === undefined) {
				throw new Error(`imports.${option} de autoimports debe ser una ruta relativa dentro de ${option.replace(/Dirs$/, '')}/: ${raw}`)
			}
			result.push(directory)
		}
	}
	const unique = [...new Set(result)]
	return unique.filter((directory) => !unique.some((other) => other !== directory && directory.startsWith(`${other}/`)))
}
