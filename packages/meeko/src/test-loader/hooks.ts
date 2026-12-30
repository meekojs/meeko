import { statSync } from 'node:fs'
import { dirname, join, resolve as resolvePath } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import type { AutoImport } from '../autoimports/registry'
import type { PathAlias } from '../compiler/aliases'

import { discoverAutoImportsSync } from '../autoimports/registry'
import { moduleAutoImports, transformTypeScriptAutoImports } from '../autoimports/typescript'
import { matchPathAlias } from '../compiler/aliases'
import { projectRoot } from '../compiler/project-root'
import { resolveProjectAliasesSync } from '../framework/aliases'

/** Extensions that a specifier without one may name, in the order Node and Vite try them. */
const sourceExtensions = ['.ts', '.mts', '.tsx', '.js', '.mjs'] as const

/** The TypeScript file that `./a.js` may stand for, as TypeScript writes imports of its own output. */
const emittedExtensions: ReadonlyMap<string, readonly string[]> = new Map([
	['.js', ['.ts', '.tsx']],
	['.mjs', ['.mts']],
])

/** What a hook resolves with: the same context and next hook that Node passes to `resolve`. */
interface ResolveContext {
	readonly parentURL?: string
}
interface ResolveResult {
	readonly url: string
	readonly format?: string | null
	readonly shortCircuit?: boolean
}
type NextResolve = (specifier: string, context?: ResolveContext) => ResolveResult | Promise<ResolveResult>

function isFile(path: string): boolean {
	try {
		return statSync(path).isFile()
	} catch {
		return false
	}
}

/** The first file that `base` names: as written, with an extension or as the `index` of a directory. */
function sourceFile(base: string): string | undefined {
	if (isFile(base)) return base
	for (const extension of sourceExtensions) if (isFile(`${base}${extension}`)) return `${base}${extension}`
	for (const extension of sourceExtensions) if (isFile(join(base, `index${extension}`))) return join(base, `index${extension}`)
	const written = /\.m?js$/.exec(base)?.[0]
	for (const extension of (written && emittedExtensions.get(written)) ?? []) if (isFile(`${base.slice(0, -written!.length)}${extension}`)) return `${base.slice(0, -written!.length)}${extension}`
	return undefined
}

const aliasesByRoot = new Map<string, readonly PathAlias[]>()

/** The path aliases of the project that holds `file`, read once without running its configuration. */
function aliasesOf(file: string): readonly PathAlias[] {
	const root = projectRoot(file)
	let aliases = aliasesByRoot.get(root)
	if (!aliases) aliasesByRoot.set(root, (aliases = resolveProjectAliasesSync(root).aliases))
	return aliases
}

const isRelative = (specifier: string): boolean => specifier === '.' || specifier === '..' || specifier.startsWith('./') || specifier.startsWith('../')

/** The file that a relative or an aliased `specifier` names from `parentURL`, if there is one. */
export function fallbackFile(specifier: string, parentURL: string | undefined): string | undefined {
	if (!parentURL?.startsWith('file:')) return undefined
	const parent = fileURLToPath(parentURL)
	if (isRelative(specifier)) return sourceFile(resolvePath(dirname(parent), specifier))
	if (/^(?:node:|data:|https?:|file:)/.test(specifier)) return undefined
	const match = matchPathAlias(aliasesOf(parent), specifier)
	for (const target of match?.alias.targets ?? []) {
		const file = sourceFile(join(target, match!.rest))
		if (file) return file
	}
	return undefined
}

/**
 * Hook `resolve` de `node:test` para un proyecto Meeko: lo que Node resuelve se queda como está; lo
 * que no (imports relativos sin extensión, directorios con `index.ts` y los alias del proyecto como
 * `#shared/*` o `~/`) se busca en el disco como lo hace el compilador.
 */
export async function resolve(specifier: string, context: ResolveContext, nextResolve: NextResolve): Promise<ResolveResult> {
	try {
		return await nextResolve(specifier, context)
	} catch (error) {
		const file = fallbackFile(specifier, context.parentURL)
		if (!file) throw error
		return nextResolve(pathToFileURL(file).href, context)
	}
}

/** What Node passes to a `load` hook and gets from it. */
interface LoadResult {
	readonly format?: string | null
	readonly source?: string | ArrayBuffer | ArrayBufferView | null
	readonly shortCircuit?: boolean
}
type NextLoad = (url: string, context?: object) => LoadResult | Promise<LoadResult>

const autoImportsByRoot = new Map<string, readonly AutoImport[]>()

/**
 * The autoimports of the project at `root`, read once without running its configuration; those of its
 * modules come from the declarations on disk. A component is left out: Node does not load `.meeko`.
 */
function autoImportsOf(root: string): readonly AutoImport[] {
	let entries = autoImportsByRoot.get(root)
	if (!entries) {
		const known = discoverAutoImportsSync(root)
		const names = new Set(known.map((entry) => entry.name))
		const modules = moduleAutoImports(root, []).filter((entry) => !names.has(entry.name))
		autoImportsByRoot.set(root, (entries = [...known, ...modules].filter((entry) => !entry.component && entry.name !== 'resolveComponent')))
	}
	return entries
}

/**
 * `source`, the code of the module `file`, with the autoimports of its project when it is a
 * TypeScript module of `app/`, `server/` or `shared/`; `undefined` when it gets none. They go on the
 * first line, so that errors keep theirs.
 */
export function withAutoImports(file: string, source: string): string | undefined {
	// A dependency has a root of its own, which is no project of the user; an installed layer has the project's.
	const root = projectRoot(file)
	if (!/\.[cm]?tsx?$/.test(file) || /[\\/]node_modules[\\/]/.test(root)) return undefined
	const transformed = transformTypeScriptAutoImports(source, file, root, autoImportsOf(root), undefined, undefined, true)
	if (transformed === undefined) return undefined
	const imports = transformed.slice(0, transformed.length - source.length)
	return `${imports.replaceAll('\n', ' ')}${source}`
}

/**
 * Hook `load` de `node:test` para un proyecto Meeko: añade a los módulos TypeScript de `app/`,
 * `server/` y `shared/` los autoimports que les da la aplicación en el servidor. Van en la primera
 * línea, así que los errores conservan la suya.
 */
export async function load(url: string, context: object, nextLoad: NextLoad): Promise<LoadResult> {
	const result = await nextLoad(url, context)
	if (!url.startsWith('file:') || !result.source || !result.format?.startsWith('module')) return result
	const source = typeof result.source === 'string' ? result.source : new TextDecoder().decode(result.source)
	const transformed = withAutoImports(fileURLToPath(url), source)
	return transformed === undefined ? result : { ...result, source: transformed }
}
