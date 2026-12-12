import { statSync } from 'node:fs'
import { dirname, join, resolve as resolvePath } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import type { PathAlias } from '../compiler/aliases'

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
function fallbackFile(specifier: string, parentURL: string | undefined): string | undefined {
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
