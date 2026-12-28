import type { Plugin } from 'vite'

import { readFileSync, realpathSync, statSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import type { SourceMapping } from '../compiler/mapping'

import { sourceMapForCompiled } from '../compiler/sourcemap'
import { owningPackage } from './module-loader'

/** A node of the ESTree that Rolldown parses. */
interface AstNode {
	readonly type: string
	readonly start: number
	readonly end: number
	readonly [key: string]: unknown
}

/** The first argument of a `new URL('./file', import.meta.url)`. */
interface UrlReference {
	readonly value: string
	readonly start: number
	readonly end: number
}

/** What a rendered reference becomes. */
interface ReferencedFile {
	/** The literal of the module, which stays when the file is not copied. */
	readonly literal: string
	/** The content to copy; without it the reference does not change. */
	readonly source?: Uint8Array
	readonly warning?: string
}

function isNode(value: unknown): value is AstNode {
	return typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string'
}

/** Every node under `program`, in no particular order. */
function* astNodes(program: unknown): Generator<AstNode> {
	const pending: unknown[] = [program]
	while (pending.length) {
		const value = pending.pop()
		if (Array.isArray(value)) {
			for (const item of value) pending.push(item)
		} else if (isNode(value)) {
			yield value
			for (const child of Object.values(value)) if (typeof child === 'object') pending.push(child)
		}
	}
}

/** The value of a string literal or of a template without interpolation. */
function literalValue(node: unknown): string | undefined {
	if (!isNode(node)) return undefined
	if (node.type === 'Literal') return typeof node.value === 'string' ? node.value : undefined
	if (node.type !== 'TemplateLiteral' || (node.expressions as unknown[]).length) return undefined
	return (node.quasis as { value: { cooked?: string } }[])[0]?.value.cooked
}

function isIdentifier(node: unknown, name: string): boolean {
	return isNode(node) && node.type === 'Identifier' && node.name === name
}

function isImportMetaUrl(node: unknown): boolean {
	return isNode(node) && node.type === 'MemberExpression' && !node.computed && isNode(node.object) && node.object.type === 'MetaProperty' && isIdentifier(node.property, 'url')
}

function urlReferences(program: unknown): UrlReference[] {
	const references: UrlReference[] = []
	for (const node of astNodes(program)) {
		if (node.type !== 'NewExpression' || !isIdentifier(node.callee, 'URL')) continue
		const [target, base] = node.arguments as unknown[]
		const value = literalValue(target)
		if (value !== undefined && isImportMetaUrl(base)) references.push({ value, start: (target as AstNode).start, end: (target as AstNode).end })
	}
	return references.sort((a, b) => a.start - b.start)
}

/** The modules that a JavaScript file needs beside it, without those of the runtime. */
function neededModules(program: unknown): string[] {
	const specifiers = new Set<string>()
	for (const node of astNodes(program)) {
		const specifier = node.type === 'CallExpression' && isIdentifier(node.callee, 'require') ? literalValue((node.arguments as unknown[])[0]) : literalValue(node.source)
		if (specifier !== undefined && !isBuiltin(specifier)) specifiers.add(specifier)
	}
	return [...specifiers].sort()
}

/** Whether `path` is `directory` or is inside it. */
function within(directory: string, path: string): boolean {
	const inside = relative(directory, path)
	return inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside)
}

type Parse = (source: string, options: { lang: 'js' | 'jsx' | 'ts' | 'tsx' }) => unknown

/** The modules that the file `file` imports, if it is JavaScript or TypeScript. */
function importsOf(file: string, source: Uint8Array, parse: Parse): string[] {
	const extension = /\.[cm]?([jt]sx?)$/.exec(file)?.[1]
	if (!extension) return []
	try {
		return neededModules(parse(Buffer.from(source).toString('utf8'), { lang: extension as 'js' | 'jsx' | 'ts' | 'tsx' }))
	} catch {
		// Not a module that the build can read: a file like any other.
		return []
	}
}

/** What becomes of a reference to `file`, or `undefined` to leave it alone without a word. */
function referencedFile({ owner, module, literal, file, fileSystem }: { readonly owner: { readonly name: string; readonly directory: string }; readonly module: string; readonly literal: string; readonly file: string; readonly fileSystem: boolean }, parse: Parse): ReferencedFile | undefined {
	const stats = statSync(file, { throwIfNoEntry: false })
	// A file that is not there is missing with node_modules too: the package may expect it.
	if (!stats) return undefined
	const reference = `${owner.name} usa new URL(${JSON.stringify(literal)}, import.meta.url)`
	if (stats.isDirectory()) {
		// `new URL('.', import.meta.url)` is the module's own folder, not something to read whole.
		return within(file, module) ? undefined : { literal, warning: `${reference}, que es una carpeta: no se copia a la salida del servidor.` }
	}
	if (!stats.isFile()) return undefined
	if (!fileSystem) return { literal, warning: `${reference}, pero este adaptador no tiene sistema de archivos: leerlo falla al ejecutarse.` }
	// Real paths: a link inside the package may point to a file of the project.
	const inPackage = relative(realpathSync(owner.directory), realpathSync(file))
	if (isAbsolute(inPackage) || inPackage.split(sep).some((part) => part.startsWith('.'))) {
		return { literal, warning: `${reference}, un archivo oculto o de fuera del paquete: no se copia a la salida del servidor.` }
	}
	const source = readFileSync(file)
	const imports = importsOf(file, source, parse)
	return { literal, source, ...(imports.length ? { warning: `${reference}, que se copia a la salida del servidor sin los módulos que importa (${imports.join(', ')}): ejecutarlo, por ejemplo en un Worker, falla.` } : {}) }
}

/** `code` with `replacements` in place of its spans, and which parts of the result are still the original. */
function replaceSpans(code: string, replacements: readonly { readonly start: number; readonly end: number; readonly text: string }[]): { code: string; mappings: SourceMapping[] } {
	const mappings: SourceMapping[] = []
	let result = ''
	let position = 0
	for (const { start, end, text } of [...replacements, { start: code.length, end: code.length, text: '' }]) {
		mappings.push({ generatedStart: result.length, generatedEnd: result.length + start - position, originalStart: position, originalLength: start - position })
		result += code.slice(position, start) + text
		position = end
	}
	return { code: result, mappings }
}

/**
 * Copies to a server output the files that its bundled dependencies read beside their own module with
 * `new URL('./file', import.meta.url)`, and points each reference to the copy: bundling moves the
 * module to a chunk, where that file is not.
 *
 * Only references that survive tree shaking count. A file is copied when it belongs to the package of
 * the module that names it; the project's own modules, whose files are found from the `root` of the
 * server runtime, are left alone. What cannot be copied keeps its reference and, if it exists, warns.
 *
 * Rolldown's `experimental.resolveNewUrlToAsset` does not know packages, and Vite removes the assets
 * of a server build (`build.emitAssets`), because the client build has the images and fonts of the
 * application: these files take their name from Rolldown and are written after the bundle.
 *
 * @param projectRoot Folder of the project.
 * @param options `fileSystem: false` for a runtime without one, where the files are only reported.
 */
export function dependencyFiles(projectRoot: string, { fileSystem = true }: { readonly fileSystem?: boolean } = {}): Plugin {
	const root = realpathSync(projectRoot)
	/** By module and Rolldown reference: two modules may share the reference of equal files. */
	const references = new Map<string, ReferencedFile>()
	/** What to write, by its path in the output. */
	const copies = new Map<string, Uint8Array>()
	const warnings = new Set<string>()
	const referenceKey = (moduleId: string, referenceId: string): string => `${referenceId}\0${moduleId}`

	return {
		name: 'meeko:dependency-files',
		apply: 'build',
		buildStart() {
			references.clear()
			copies.clear()
			warnings.clear()
		},
		transform: {
			// After the plugins that compile TypeScript and `.meeko` files.
			order: 'post',
			handler(code, id) {
				const module = id.replace(/\?.*$/, '')
				// Most modules have no reference: they are not parsed again.
				if (!isAbsolute(module) || !code.includes('import.meta') || !/\bnew\s+URL\b/.test(code)) return null
				const owner = owningPackage(dirname(module))
				if (!owner || within(owner.directory, root)) return null
				let program: unknown
				try {
					program = this.parse(code)
				} catch {
					return null
				}
				const replacements = []
				for (const { value, start, end } of urlReferences(program)) {
					let file: string
					let suffix: string
					let referenced: ReferencedFile | undefined
					try {
						const url = new URL(value, pathToFileURL(module))
						suffix = url.search + url.hash
						url.search = url.hash = ''
						file = fileURLToPath(url)
						referenced = referencedFile({ owner, module, literal: value, file, fileSystem }, (source, options) => this.parse(source, options))
					} catch {
						// Not a path, or a file that cannot be read: the build does not depend on it.
						continue
					}
					if (!referenced) continue
					// A reference that stays has one too: only the output knows whether the module kept it.
					const referenceId = this.emitFile({ type: 'asset', name: basename(file), source: referenced.source ?? `${owner.name}\n${relative(owner.directory, module)}\n${value}` })
					references.set(referenceKey(id, referenceId), referenced)
					replacements.push({ start, end, text: `import.meta.ROLLDOWN_FILE_URL_${referenceId}${referenced.source && suffix ? ` + ${JSON.stringify(suffix)}` : ''}` })
				}
				if (!replacements.length) return null
				const replaced = replaceSpans(code, replacements)
				return { code: replaced.code, map: this.environment.config.build.sourcemap ? JSON.stringify(sourceMapForCompiled(replaced.code, code, id, replaced.mappings)) : null }
			},
		},
		resolveFileUrl: {
			// Before Vite, which answers with the public URL of the asset.
			order: 'pre',
			handler({ fileName, moduleId, referenceId, relativePath }) {
				const referenced = references.get(referenceKey(moduleId, referenceId))
				if (!referenced) return null
				if (referenced.warning && !warnings.has(referenced.warning)) {
					warnings.add(referenced.warning)
					this.warn(referenced.warning)
				}
				if (!referenced.source) return JSON.stringify(referenced.literal)
				copies.set(fileName, referenced.source)
				return JSON.stringify(relativePath.split('/').map(encodeURIComponent).join('/'))
			},
		},
		async writeBundle({ dir }) {
			await Promise.all(
				[...copies].map(async ([fileName, source]) => {
					const target = join(dir!, fileName)
					await mkdir(dirname(target), { recursive: true })
					await writeFile(target, source)
				}),
			)
		},
	}
}
