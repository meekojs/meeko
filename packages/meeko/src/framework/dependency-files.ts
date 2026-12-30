import type { Plugin } from 'vite'

import { createHash } from 'node:crypto'
import { closeSync, existsSync, openSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs'
import { copyFile, mkdir } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import { basename, dirname, extname, isAbsolute, join, posix, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import type { SourceMapping } from '../compiler/mapping'

import { sourceMapForCompiled } from '../compiler/sourcemap'
import { owningPackage, readManifest } from './module-loader'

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

interface Package {
	readonly name: string
	readonly directory: string
}

/** A reference that waits for the output, which says whether its module kept it. */
interface PendingReference {
	/** The literal of the module, which stays when the file is not copied. */
	readonly literal: string
	/** Its query and fragment. */
	readonly suffix: string
	readonly file: string
	readonly module: string
	readonly owner: Package
}

/** The path of the copy in the output, or why there is none. */
type Copy = { readonly fileName: string } | { readonly reason: string }

type Parse = (source: string, options: { lang: 'js' | 'ts'; sourceType: 'commonjs' | 'module' }) => unknown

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

/** What a script needs from its own folder: modules that are not of the runtime, or its location to find other files. */
function neighbours(program: unknown): string[] {
	const found = new Set<string>()
	const module = (specifier: unknown, dynamic: string): void => {
		const value = literalValue(specifier) ?? dynamic
		if (!isBuiltin(value)) found.add(value)
	}
	for (const node of astNodes(program)) {
		if (node.type === 'CallExpression') {
			const callee = isNode(node.callee) && node.callee.type === 'MemberExpression' ? node.callee.object : node.callee
			if (isIdentifier(callee, 'require')) module((node.arguments as unknown[])[0], 'require()')
		} else if (node.type === 'MetaProperty' && isIdentifier(node.meta, 'import')) found.add('import.meta')
		else if (isIdentifier(node, '__dirname') || isIdentifier(node, '__filename')) found.add(String(node.name))
		else if (isNode(node.source)) module(node.source, 'import()')
	}
	return [...found].sort()
}

/** Whether `path` is `directory` or is inside it. */
export function within(directory: string, path: string): boolean {
	const inside = relative(directory, path)
	return inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside)
}

/** The package that has `module`: the folder under `node_modules`, whatever manifests it nests, or the nearest one with a name. */
function packageOf(module: string): Package | undefined {
	const installed = /^(.*[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+))[\\/]/.exec(module)
	return installed ? { name: installed[2]!, directory: installed[1]! } : owningPackage(dirname(module))
}

/** The `type` that Node reads for a file of the package in `packageDirectory`: the nearest manifest, with a name or without. */
function packageType(file: string, packageDirectory: string): unknown {
	for (let directory = dirname(file); within(packageDirectory, directory); directory = dirname(directory)) {
		const manifest = readManifest(directory)
		if (manifest) return manifest.type
	}
	return undefined
}

/** A hash of the content, read in parts: a dependency may bring a model of hundreds of megabytes. */
function contentHash(file: string): string {
	const hash = createHash('sha256')
	const buffer = Buffer.allocUnsafe(1 << 20)
	const descriptor = openSync(file, 'r')
	try {
		for (let size = readSync(descriptor, buffer); size > 0; size = readSync(descriptor, buffer)) hash.update(buffer.subarray(0, size))
	} finally {
		closeSync(descriptor)
	}
	return hash.digest('hex').slice(0, 8)
}

/** Decides the copy of `file`. Only a file that works alone has one: a package may check that it exists and otherwise do without it. */
function copyOf(file: string, owner: Package, parse: Parse): Copy {
	if (!statSync(file).isFile()) return { reason: 'no es un archivo' }
	// Real paths: a link inside the package may point to a file of the project.
	const directory = realpathSync(owner.directory)
	const source = realpathSync(file)
	if (
		!within(directory, source) ||
		relative(directory, source)
			.split(sep)
			.some((part) => part.startsWith('.'))
	)
		return { reason: 'está oculto o fuera del paquete' }
	let extension = extname(file)
	const [, declared, lang] = /^\.([cm]?)([jt]s)$/.exec(extension) ?? []
	if (lang === 'js' || lang === 'ts') {
		const type = packageType(source, directory)
		const code = readFileSync(source, 'utf8')
		let format = declared || (type === 'module' ? 'm' : 'c')
		const program = (): unknown => parse(code, { lang, sourceType: format === 'm' ? 'module' : 'commonjs' })
		let needed: string[]
		try {
			needed = neighbours(program())
		} catch (error) {
			// Like Node: without a `type`, a file that is not CommonJS is a module.
			if (declared || type !== undefined) throw error
			format = 'm'
			needed = neighbours(program())
		}
		if (needed.length) return { reason: `usa ${needed.join(', ')} y no funcionaría solo` }
		// The copy leaves the manifest that said its format.
		extension = `.${format}${lang}`
	}
	const safe = (part: string): string => part.replace(/[^\w.-]/g, '_')
	return { fileName: `assets/${safe(basename(file, extname(file)))}-${contentHash(source)}${safe(extension)}` }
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

/** Options of {@link dependencyFiles}. */
interface DependencyFilesOptions {
	/** `false` for a runtime without files: nothing is copied. */
	readonly fileSystem?: boolean
	/** `false` for a build that another one replaces: its warnings would repeat those of the one that is deployed. */
	readonly report?: boolean
}

/**
 * Copies to a server output the files that its bundled dependencies read beside their own module with
 * `new URL('./file', import.meta.url)`, and points each reference to the copy: bundling moves the
 * module to a chunk, where that file is not.
 *
 * A reference only changes if the copy will work; any other stays as the package wrote it, with a
 * warning, because the package may check the file and do without it. Files come only from the package
 * of the module that names them; the project's own modules find theirs from the `root` of the server
 * runtime.
 *
 * Rolldown's `experimental.resolveNewUrlToAsset` does not know packages and Vite removes the assets of
 * a server build. Here Rolldown only gets a mark of each reference, which tells the ones that survive
 * tree shaking and their chunk; just their files are read, and copied after the bundle.
 */
export function dependencyFiles(projectRoot: string, { fileSystem = true, report = true }: DependencyFilesOptions = {}): Plugin {
	const root = realpathSync(projectRoot)
	const references = new Map<string, PendingReference>()
	/** The files that the output uses, by their path in it. */
	const copies = new Map<string, string>()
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
				const owner = packageOf(module)
				if (!owner || within(owner.directory, root)) return null
				let program: unknown
				try {
					program = this.parse(code)
				} catch {
					return null
				}
				const replacements = []
				for (const { value: literal, start, end } of urlReferences(program)) {
					let file: string
					let suffix: string
					try {
						const url = new URL(literal, pathToFileURL(module))
						suffix = url.search + url.hash
						url.search = url.hash = ''
						file = fileURLToPath(url)
					} catch {
						// Not the path of a file.
						continue
					}
					// The module itself and its folders are a location, not something to read; and what is not
					// there is missing with node_modules too.
					if (within(file, module) || !existsSync(file)) continue
					const referenceId = this.emitFile({ type: 'asset', name: 'reference', source: `${owner.name}\n${relative(owner.directory, module)}\n${literal}` })
					references.set(referenceKey(id, referenceId), { literal, suffix, file, module, owner })
					replacements.push({ start, end, text: `import.meta.ROLLDOWN_FILE_URL_${referenceId}` })
				}
				if (!replacements.length) return null
				const replaced = replaceSpans(code, replacements)
				return { code: replaced.code, map: this.environment.config.build.sourcemap ? JSON.stringify(sourceMapForCompiled(replaced.code, code, id, replaced.mappings)) : null }
			},
		},
		resolveFileUrl: {
			// Before Vite, which answers with the public URL of the asset.
			order: 'pre',
			handler({ chunkId, moduleId, referenceId }) {
				const reference = references.get(referenceKey(moduleId, referenceId))
				if (!reference) return null
				const { literal, suffix, file, module, owner } = reference
				let copy: Copy
				try {
					copy = fileSystem ? copyOf(file, owner, (source, options) => this.parse(source, options)) : { reason: 'este adaptador no tiene sistema de archivos' }
				} catch {
					copy = { reason: 'no se puede leer' }
				}
				if ('fileName' in copy) {
					copies.set(copy.fileName, file)
					return JSON.stringify(posix.relative(posix.dirname(chunkId), copy.fileName) + suffix)
				}
				const warning = `${owner.name} usa new URL(${JSON.stringify(literal)}, import.meta.url) en ${relative(owner.directory, module).split(sep).join('/')}, pero ese archivo no se copia a la salida del servidor: ${copy.reason}.`
				if (report && !warnings.has(warning)) this.warn(warning)
				warnings.add(warning)
				return JSON.stringify(literal)
			},
		},
		async writeBundle({ dir }) {
			await Promise.all(
				[...copies].map(async ([fileName, file]) => {
					const target = join(dir!, fileName)
					await mkdir(dirname(target), { recursive: true })
					await copyFile(file, target)
				}),
			)
		},
	}
}
