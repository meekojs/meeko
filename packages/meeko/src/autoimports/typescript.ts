import ts from '@typescript/typescript6'
import { existsSync, realpathSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'

import type { AutoImport, ImportScope } from './registry'

import { aliasTsconfigPaths } from '../compiler/aliases'
import { aliasesForScope, resolveProjectAliasesSync } from '../framework/aliases'
import { readMeekoConfigSync } from '../framework/config'
import { componentRegistryDeclaration } from './components'
import { autoImportCollision, autoImportsByName, discoverAutoImports, generatedClientNames, outputSpecifier } from './registry'
import { allowedAutoImports, applyAutoImports, freeReferences } from './transform'

export type TypeScriptScope = Exclude<ImportScope, 'app'>

/**
 * Declaration with the server autoimports that the browser scope does not have, relative to
 * `.meeko/types`. No TypeScript project includes it: the program that `meeko check` makes for the
 * components loads it when it reaches server modules, through the exports of a `<script server>` or
 * `server/runtime.ts`, so their types resolve there as in the server project.
 */
export const serverOnlyAutoImports = 'autoimports/server-only.d.ts'

function within(root: string, filename: string): string | undefined {
	const path = relative(resolve(root), resolve(filename))
	return path === '..' || path.startsWith(`..${sep}`) || path.startsWith('/') ? undefined : path.replaceAll('\\', '/')
}

/**
 * `app` marks a plain module under `app/` (composables, utils, stores, components): it type-checks
 * in the browser scope but also runs in the SSR graph, like a `.meeko` component.
 */
function scopeWithin(sourceRoot: string, filename: string): ImportScope | undefined {
	const path = within(sourceRoot, filename)
	if (!path || !/\.[cm]?tsx?$/.test(path) || /\.(?:test|spec|d)\.[cm]?tsx?$/.test(path) || !/^(?:app|server|shared)\//.test(path)) return undefined
	if (/\.shared\.[cm]?tsx?$/.test(path)) return 'shared'
	if (/\.server\.[cm]?tsx?$/.test(path)) return 'server'
	if (/\.route\.[cm]?tsx?$/.test(path) && /(?:^|\/)app\/pages\//.test(path)) return 'server'
	if (/\.client\.[cm]?tsx?$/.test(path)) return 'client'
	if (path.startsWith('server/')) return 'server'
	if (path.startsWith('app/')) return 'app'
	if (path.startsWith('shared/')) return 'shared'
	return undefined
}

function sourceScope(root: string, filename: string, sourceRoots?: readonly string[]): ImportScope | undefined {
	const config = sourceRoots ? undefined : readMeekoConfigSync(root)
	const configured =
		sourceRoots ??
		[
			...(config?.extends ?? []),
			...(config?.layers ?? []),
		].map((entry) => resolve(root, entry))
	for (const sourceRoot of [...configured, root].sort((a, b) => b.length - a.length)) {
		const scope = scopeWithin(sourceRoot, filename)
		if (scope) return scope
	}
	// Vite reports the real path of a file: a layer that a package manager links into `node_modules`
	// (`node_modules/.pnpm/...`) is also compared by the real path of its root.
	for (const sourceRoot of configured) {
		let real: string
		try {
			real = realpathSync(sourceRoot)
		} catch {
			continue
		}
		if (real === resolve(sourceRoot)) continue
		const scope = scopeWithin(real, filename)
		if (scope) return scope
	}
	return undefined
}

/** Selects a source scope without executing config; Vite may pass resolved roots for dynamic config. */
export function typeScriptScope(root: string, filename: string, sourceRoots?: readonly string[]): TypeScriptScope | undefined {
	const scope = sourceScope(root, filename, sourceRoots)
	// Plain app/ modules are checked in the browser scope; see `transformTypeScriptAutoImports` for SSR.
	return scope === 'app' ? 'client' : scope
}

/**
 * Whether a module reached by the program of `project` is checked by another one: a module of
 * `server/` in a browser program, or a plain `app/` module in the server one. It is only there for
 * its types, with the autoimports of the other side, so its errors are left to its own project. A
 * `.client.ts` is not left out: server code should not reach it.
 */
export function checkedByAnotherProject(root: string, filename: string, project: TypeScriptScope, sourceRoots?: readonly string[]): boolean {
	const scope = typeScriptScope(root, filename, sourceRoots)
	return scope !== undefined && scope !== 'shared' && scope !== project && !/\.client\.[cm]?tsx?$/.test(filename)
}

function publicSpecifier(outputDirectory: string, entry: AutoImport): string {
	if (entry.specifier) return entry.specifier
	const path = relative(outputDirectory, entry.file).replaceAll('\\', '/')
	const prefixed = path.startsWith('.') ? path : `./${path}`
	return entry.component ? prefixed : outputSpecifier(prefixed)
}

function scopeEntries(registry: readonly AutoImport[], scope: TypeScriptScope): AutoImport[] {
	return registry.filter((entry) => entry.scope === 'shared' || (scope !== 'shared' && (entry.scope === scope || entry.scope === 'app') && !(entry.browserCode && scope === 'server')))
}

/** Public type-only re-exports cannot be namespace import aliases in TS 7. Keep their public contracts. */
const publicTypeParameters: Readonly<Record<string, Readonly<Record<string, { parameters: string; arguments: string }>>>> = {
	'@meekojs/meeko/framework': {
		Form: { parameters: 'Values, Result', arguments: 'Values, Result' },
		FormField: { parameters: 'Value', arguments: 'Value' },
		FormSubmission: { parameters: 'Result', arguments: 'Result' },
		FieldArray: { parameters: 'Item', arguments: 'Item' },
		FieldRow: { parameters: 'Item', arguments: 'Item' },
	},
	'@meekojs/meeko': {
		ElementAttributes: {
			parameters: 'Tag extends string = import("@meekojs/meeko").TagName',
			arguments: 'Tag',
		},
		ResolvedComponent: {
			parameters: 'Name extends import("@meekojs/meeko").ComponentName = import("@meekojs/meeko").ComponentName',
			arguments: 'Name',
		},
	},
}

function assertNoCollisions(entries: readonly AutoImport[], scope: TypeScriptScope): void {
	const symbols = new Map<string, AutoImport>()
	for (const entry of entries) {
		const previous = symbols.get(entry.name)
		if (previous) throw autoImportCollision(entry.name, [previous, entry], scope)
		symbols.set(entry.name, entry)
	}
}

interface TypeTarget {
	readonly file: string
	readonly imported: string
}

function projectCompilerOptions(root: string): ts.CompilerOptions {
	// A type that an autoimport folder re-exports through a path alias (`#shared/types/user`).
	const aliases = aliasTsconfigPaths(aliasesForScope(resolveProjectAliasesSync(root).aliases, 'all'), (target) => target.replaceAll('\\', '/'))
	const config = ts.findConfigFile(root, ts.sys.fileExists, 'tsconfig.json')
	if (!config)
		return {
			target: ts.ScriptTarget.Latest,
			module: ts.ModuleKind.ESNext,
			moduleResolution: ts.ModuleResolutionKind.Bundler,
			noEmit: true,
			skipLibCheck: true,
			paths: aliases,
		}
	const loaded = ts.readConfigFile(config, ts.sys.readFile)
	if (loaded.error) throw new Error(ts.flattenDiagnosticMessageText(loaded.error.messageText, '\n'))
	const options = ts.parseJsonConfigFileContent(loaded.config, ts.sys, dirname(config)).options
	return { ...options, paths: { ...aliases, ...options.paths }, noEmit: true }
}

/** A type export of a TypeScript module, whose declaration may live in another file. */
function resolvableType(entry: AutoImport): boolean {
	// The type of a component names its alias in the component's module (`AppCardProps` is its
	// `ComponentProps`), which TypeScript reads from the generated `.d.meeko.ts`.
	return entry.typeOnly && !entry.specifier && !entry.componentType
}

/** Where each autoimported type is declared, by the file and the name that export it. */
export type TypeTargets = ReadonlyMap<string, TypeTarget>

/** Finds the declaration of the types that `entries` export from `files`. */
function typeTargets(root: string, entries: readonly AutoImport[], files: readonly string[]): TypeTargets {
	const targets = new Map<string, TypeTarget>()
	if (files.length === 0) return targets
	const program = ts.createProgram({ rootNames: files, options: projectCompilerOptions(root) })
	const checker = program.getTypeChecker()
	const included = new Set(files)
	for (const entry of entries) {
		if (!resolvableType(entry) || !included.has(entry.file)) continue
		const file = program.getSourceFile(entry.file)
		const moduleSymbol = file && checker.getSymbolAtLocation(file)
		const exported = moduleSymbol && checker.getExportsOfModule(moduleSymbol).find((symbol) => symbol.name === entry.imported)
		if (!exported) continue
		const symbol = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported
		const declaration = symbol.declarations?.[0]
		if (!declaration) continue
		targets.set(`${entry.file}\0${entry.imported}`, {
			file: declaration.getSourceFile().fileName,
			imported: symbol.name,
		})
	}
	return targets
}

/** The files with the autoimported types of a registry. */
function typeFiles(entries: readonly AutoImport[]): string[] {
	return [...new Set(entries.filter(resolvableType).map((entry) => entry.file))]
}

/** {@link typeTargets} of the types that a module exports again from another one: the rest are declared where they are exported. */
export function exportedAgainTargets(root: string, registry: readonly AutoImport[]): TypeTargets {
	const files = typeFiles(registry).filter((file) => /\bexport\s+(?:type\s*)?\{/.test(ts.sys.readFile(file) ?? ''))
	return typeTargets(root, registry, files)
}

/** The scopes of `.meeko/types/autoimports`; `server-only` is {@link serverOnlyAutoImports}. */
type DeclarationScope = TypeScriptScope | 'server-only'

function declarationEntries(registry: readonly AutoImport[], scope: DeclarationScope): AutoImport[] {
	if (scope !== 'server-only') return scopeEntries(registry, scope)
	const browserNames = new Set(scopeEntries(registry, 'client').map((entry) => entry.name))
	return scopeEntries(registry, 'server').filter((entry) => !browserNames.has(entry.name))
}

/**
 * The text of the global declarations of a scope. `registryDeclaration` adds the `components.d.ts`
 * beside them, and `untyped`, the names without a module yet.
 */
function autoImportDeclaration(outputDirectory: string, scope: DeclarationScope, entries: AutoImport[], resolvedTypes: TypeTargets, registryDeclaration: boolean, untyped: readonly string[] = []): string {
	const typeModules = new Map<string, string>()
	const imports: string[] = []
	const namespaceFor = (targetSpecifier: string): string => {
		let namespace = typeModules.get(targetSpecifier)
		if (!namespace) {
			namespace = `__meeko_type_${typeModules.size}`
			typeModules.set(targetSpecifier, namespace)
			// A declaration-only namespace alias preserves the original symbol's
			// generic parameters, including private constraints and defaults.
			imports.push(`import * as ${namespace} from ${targetSpecifier};`)
		}
		return namespace
	}
	const declarationOf = (entry: AutoImport): string => {
		const specifier = JSON.stringify(publicSpecifier(outputDirectory, entry))
		if (entry.typeOnly) {
			const publicParameters = entry.specifier && publicTypeParameters[entry.specifier]?.[entry.imported]
			if (publicParameters) {
				return `  type ${entry.name}<${publicParameters.parameters}> = import(${specifier}).${entry.imported}<${publicParameters.arguments}>;`
			}
			const resolvedTarget = resolvedTypes.get(`${entry.file}\0${entry.imported}`)
			const target = resolvedTarget ?? entry
			const targetSpecifier = resolvedTarget ? JSON.stringify(publicSpecifier(outputDirectory, { ...entry, ...resolvedTarget })) : specifier
			return `  export import ${entry.name} = ${namespaceFor(targetSpecifier)}.${target.imported};`
		}
		// Classes, enums and values merged with a type keep every meaning: the value,
		// the type and, for enums and namespaces, member types such as `Scope.App`.
		if ((entry.alsoType || entry.mayBeType) && !entry.component) return `  export import ${entry.name} = ${namespaceFor(specifier)}.${entry.imported};`
		const value = entry.component ? `typeof import(${specifier})` : `typeof import(${specifier})[${JSON.stringify(entry.imported)}]`
		return `  const ${entry.name}: ${value};`
	}
	const declarations = entries.sort((a, b) => a.name.localeCompare(b.name)).map(declarationOf)
	const components = scope === 'client' || scope === 'server'
	if (components) {
		// These aliases are type-only and require no runtime global. The local `ComponentProps`
		// emitted by a `.meeko` module keeps precedence inside that module.
		const names = new Set(entries.map((entry) => entry.name))
		for (const [name, declaration] of [
			['ComponentRegistry', '  type ComponentRegistry = import("@meekojs/meeko").ComponentRegistry;'],
			['ComponentName', '  type ComponentName = import("@meekojs/meeko").ComponentName;'],
			['ComponentOf', '  type ComponentOf<Name extends import("@meekojs/meeko").ComponentName> = import("@meekojs/meeko").ComponentOf<Name>;'],
			['ComponentProps', '  type ComponentProps<Name extends import("@meekojs/meeko").ComponentName> = import("@meekojs/meeko").ComponentProps<Name>;'],
			['ComponentArgs', '  type ComponentArgs = import("@meekojs/meeko").ComponentArgs;'],
			['ResolvedComponent', '  type ResolvedComponent<Name extends import("@meekojs/meeko").ComponentName = import("@meekojs/meeko").ComponentName> = import("@meekojs/meeko").ResolvedComponent<Name>;'],
		] as const)
			if (!names.has(name)) declarations.push(declaration)
		for (const name of untyped) if (!names.has(name)) declarations.push(`  const ${name}: any;`)
	}
	return [
		'// Generated by Meeko. Scope-specific editor declarations.',
		...(components && registryDeclaration ? ['import type {} from "../components.js";'] : []),
		...imports,
		'export {};',
		'declare global {',
		...declarations,
		'}',
		'',
	].join('\n')
}

/** Produces global editor declarations for isolated app, server and shared TS projects, and {@link serverOnlyAutoImports}. */
export async function generateAutoImportTypes(projectRoot: string): Promise<{ client: string; server: string; shared: string }> {
	const root = resolve(projectRoot)
	const outputDirectory = join(root, '.meeko', 'types', 'autoimports')
	const registry = await discoverAutoImports(root)
	const targets = typeTargets(root, registry, typeFiles(registry))
	await mkdir(outputDirectory, { recursive: true })
	const outputs = {} as { client: string; server: string; shared: string; 'server-only': string }
	for (const scope of ['client', 'server', 'shared', 'server-only'] as const) {
		const entries = declarationEntries(registry, scope)
		// The names of `server-only` have already passed as part of `server`.
		if (scope !== 'server-only') assertNoCollisions(entries, scope)
		const path = join(outputDirectory, `${scope}.d.ts`)
		// `meeko check` loads this file for each individual `.meeko` graph, so bring in the
		// registry augmentation there as well as in the app/server project tsconfigs.
		const source = autoImportDeclaration(outputDirectory, scope, entries, targets, existsSync(join(root, '.meeko', 'types', 'components.d.ts')))
		let previous: string | undefined
		try {
			previous = await readFile(path, 'utf8')
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
		}
		if (previous !== source) await writeFile(path, source, 'utf8')
		outputs[scope] = path
	}
	return outputs
}

/**
 * The declarations of `.meeko/types` that depend on the autoimports and that the check of a component
 * loads, as {@link generateAutoImportTypes} and `generateComponentRegistryTypes` would write them, by
 * their path. For the editor of a project where nothing is written. Two autoimports with the same
 * name are an error of the project and not of each component: the first one is declared. What
 * Meeko has not generated yet, such as the clients of the API, exists without types.
 */
export function autoImportDeclarations(projectRoot: string, registry: readonly AutoImport[], targets: TypeTargets): Map<string, string> {
	const root = resolve(projectRoot)
	const types = join(root, '.meeko', 'types')
	const components = new Map(registry.filter((entry) => entry.component).map((entry) => [entry.name, entry.file]))
	const files = new Map([[join(types, 'components.d.ts'), componentRegistryDeclaration(root, components)]])
	const outputDirectory = join(types, 'autoimports')
	for (const scope of ['client', 'server', 'server-only'] as const) {
		const entries = new Map<string, AutoImport>()
		for (const entry of declarationEntries(registry, scope)) if (!entries.has(entry.name)) entries.set(entry.name, entry)
		files.set(join(outputDirectory, `${scope}.d.ts`), autoImportDeclaration(outputDirectory, scope, [...entries.values()], targets, true, [...generatedClientNames, 'resolveComponent']))
	}
	return files
}

/**
 * What a component exports, without its types: the declaration of every `.meeko` of a project that has
 * none generated, so that a module that imports one has no error. A generated declaration wins over it.
 */
export const untypedComponentDeclaration = [
	'declare module "*.meeko" {',
	...['ComponentProps', '__MeekoPropsOnly', 'ComponentEmits', 'ComponentExposed', 'ComponentModels', 'ComponentSnippets'].map((name) => `  export type ${name} = any;`),
	...['__meekoChannels', '__meekoTag', 'css', 'hasDataAwait', '__meekoChildren', '__meekoReactiveProps', 'renderWithState', 'renderToString', 'hydrate', 'hydrateScope'].map((name) => `  export const ${name}: any;`),
	'}',
	'',
].join('\n')

/**
 * The autoimports that the declarations on disk have and that a registry read without running the
 * configuration cannot know: those of the modules of the project, whose files are outside `known`,
 * the folders that such a registry reads. A file that is gone gives none.
 */
export function moduleAutoImports(projectRoot: string, known: readonly string[]): AutoImport[] {
	const outputDirectory = join(resolve(projectRoot), '.meeko', 'types', 'autoimports')
	const result: AutoImport[] = []
	for (const scope of ['client', 'server'] as const) {
		const text = ts.sys.readFile(join(outputDirectory, `${scope}.d.ts`)) ?? ''
		const namespaces = new Map([...text.matchAll(/^import \* as (\w+) from "([^"]+)";$/gm)].map((match) => [match[1]!, match[2]!]))
		const add = (name: string, specifier: string | undefined, imported: string, kind: Pick<AutoImport, 'component' | 'alsoType'>): void => {
			if (specifier === undefined || /^@meekojs\/meeko(?:\/|$)/.test(specifier)) return
			const entry = { name, imported, scope, typeOnly: false, ...kind }
			if (!specifier.startsWith('.')) result.push({ ...entry, file: specifier, specifier })
			else {
				const file = resolve(outputDirectory, specifier)
				const exists = [file, file.replace(/js$/, 'ts'), file.replace(/\.js$/, '.d.ts')].some((candidate) => existsSync(candidate))
				if (exists && !known.some((folder) => within(folder, file) !== undefined)) result.push({ ...entry, file })
			}
		}
		for (const [, name, specifier, imported] of text.matchAll(/^ {2}const ([\w$]+): typeof import\("([^"]+)"\)(?:\["([^"]+)"\])?;$/gm)) add(name!, specifier, imported ?? '*', { component: imported === undefined })
		// A type, or a value that also is one: both are declared the same way.
		for (const [, name, namespace, imported] of text.matchAll(/^ {2}export import ([\w$]+) = (\w+)\.([\w$]+);$/gm)) add(name!, namespaces.get(namespace!), imported!, { component: false, alsoType: true })
	}
	return result
}

/**
 * Vite can call this for app/shared/server TypeScript before its normal TS transform.
 * `scope` overrides the path-based scope, e.g. for a `render: "client"` sidecar
 * transformed for the browser bundle.
 *
 * `ssr` says which graph the module is loaded into. A plain module under `app/` (not
 * `.client.ts`, `.server.ts` or `.shared.ts`) runs on both sides like a `.meeko` component:
 * in the SSR graph its framework autoimports (`api`, `rpc`, `useSocket`…) resolve to the
 * server client, in the browser to the browser client. The names it may use are still the
 * browser ones, so a server-only autoimport fails in both graphs alike.
 */
export function transformTypeScriptAutoImports(source: string, filename: string, root: string, registry: readonly AutoImport[], sourceRoots?: readonly string[], scopeOverride?: TypeScriptScope, ssr = false): string | undefined {
	const detected = sourceScope(root, filename, sourceRoots)
	if (!detected) return undefined
	let scope: TypeScriptScope
	if (scopeOverride) scope = scopeOverride
	else if (detected === 'app') {
		if (ssr) {
			// Validates the names against the browser scope before resolving them for the server.
			applyAutoImports(source, filename, registry, 'client')
			scope = 'server'
		} else scope = 'client'
	} else scope = detected
	// A plain app/ module in the SSR graph keeps the names of the browser scope, such as ClientError.
	const transformed = applyAutoImports(source, filename, registry, scope, detected === 'app' && !scopeOverride ? 'app' : scope)
	return transformed === source ? undefined : transformed
}

export interface AutoImportSourceReader {
	(file: string): string | undefined
	/**
	 * The name exported twice that left a server module without its autoimports, so that an analysis
	 * that misses an import reports this cause and not the missing import.
	 */
	collision(file: string): Error | undefined
}

function serverCollision(root: string, filename: string, source: string, registry: readonly AutoImport[]): Error | undefined {
	const byName = autoImportsByName(registry)
	for (const { name } of freeReferences(source, filename)) {
		const allowed = allowedAutoImports(byName.get(name) ?? [], 'server')
		if (allowed.length < 2) continue
		const relativeEntries = allowed.map((entry) => ({ ...entry, file: relative(root, entry.file).replaceAll('\\', '/') }))
		return autoImportCollision(name, relativeEntries, 'server')
	}
	return undefined
}

/**
 * Reads project TypeScript with the imports that the Vite transform adds, so analysis that
 * walks real imports (public contract generation) sees where an autoimported name comes from.
 * Dependencies (a layer installed in `node_modules` is not one) and sources outside app/, server/ and shared/ are returned unchanged, and so is
 * a source whose autoimports cannot be resolved: Vite reports that error when it loads it.
 */
export function autoImportSourceReader(root: string, registry: readonly AutoImport[], sourceRoots: readonly string[]): AutoImportSourceReader {
	const cache = new Map<string, string | undefined>()
	const read = (file: string): string | undefined => {
		const key = resolve(file)
		if (cache.has(key)) return cache.get(key)
		const source = ts.sys.readFile(file)
		let text = source
		// A layer installed in `node_modules` is a source of the project, not a dependency.
		if (source !== undefined && (!/[\\/]node_modules[\\/]/.test(key) || sourceRoots.some((sourceRoot) => within(sourceRoot, key)))) {
			try {
				text = transformTypeScriptAutoImports(source, key, root, registry, sourceRoots) ?? source
			} catch {
				text = source
			}
		}
		cache.set(key, text)
		return text
	}
	return Object.assign(read, {
		collision(file: string): Error | undefined {
			const source = ts.sys.readFile(file)
			return source === undefined ? undefined : serverCollision(root, resolve(file), source, registry)
		},
	})
}

/** A compiler host whose source files come from `read`, e.g. an `autoImportSourceReader`. */
export function autoImportCompilerHost(options: ts.CompilerOptions, read: (file: string) => string | undefined): ts.CompilerHost {
	const host = ts.createCompilerHost(options, true)
	host.getSourceFile = (fileName, languageVersion, onError) => {
		const text = read(fileName)
		if (text === undefined) {
			onError?.(`File not found: ${fileName}`)
			return undefined
		}
		return ts.createSourceFile(fileName, text, languageVersion, true)
	}
	return host
}

/** Maps the unchanged source body after imports inserted at the start of a TS module. */
export function typeScriptAutoImportMap(
	source: string,
	transformed: string,
	filename: string,
): {
	version: 3
	sources: string[]
	sourcesContent: string[]
	names: string[]
	mappings: string
} {
	if (!transformed.endsWith(source)) throw new TypeError('Autoimport transform must preserve the original TypeScript body')
	const prefix = transformed.slice(0, -source.length)
	const insertedLines = (prefix.match(/\n/g) ?? []).length
	const sourceLines = source.split(/\r\n|\r|\n/).length
	return {
		version: 3,
		sources: [filename],
		sourcesContent: [source],
		names: [],
		mappings: `${';'.repeat(insertedLines)}AAAA${';AACA'.repeat(Math.max(0, sourceLines - 1))}`,
	}
}

/** Convenience entrypoint for CLI generators. */
export async function generateTypeScriptAutoImports(projectRoot: string): Promise<{ client: string; server: string; shared: string }> {
	return generateAutoImportTypes(projectRoot)
}
