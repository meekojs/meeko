import ts from '@typescript/typescript6'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'

import type { CompileDiagnostic } from '../compiler/parser/sfc'

import { discoverAutoImports } from '../autoimports/registry'
import { checkStandaloneSources } from '../check'
import { hasErrors, parseSfc } from '../compiler/parser/sfc'
import { onceByRoot } from '../compiler/project-root'
import { generateTypes } from '../types'
import { tscCommand } from '../typescript-cli'
import { writeFileAtomically } from './atomic-write'
import { componentExcluded, normalizeComponentExcludes } from './component-exclusions'
import { withoutDeclarationStamp } from './declaration-stamp'

/** Options of {@link buildModule}. */
export interface BuildModuleOptions {
	/** Globs, relative to `src/`, of the files that are not published. */
	readonly exclude?: readonly string[]
}

/** What {@link buildModule} did. */
export interface BuildModuleResult {
	/** Absolute path of `dist/`. */
	readonly output: string
	/** Files of `dist/` compiled from a `.ts`, without their declarations. */
	readonly modules: number
	readonly components: number
	/** Diagnostics of the components, with their paths in `src/`. With an error, the published components stay as they were. */
	readonly diagnostics: readonly CompileDiagnostic[]
}

/** Files that only have types: `types.d.ts`, `theme.d.css.ts`. */
const declaration = /\.d\.(?:[^./]+\.)?ts$/
/** The temporary file of {@link writeFileAtomically}, perhaps of another build. */
const temporary = /\.[\da-f-]{36}\.tmp$/

const slashes = (path: string): string => path.replaceAll('\\', '/')

/** The files below `directory`, by their path from it with `/`; none if it does not exist. */
async function filesIn(directory: string): Promise<string[]> {
	const entries = await readdir(directory, { recursive: true, withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
		if (error.code === 'ENOENT') return []
		throw error
	})
	const files: string[] = []
	for (const entry of entries) {
		const path = join(entry.parentPath, entry.name)
		if (entry.isFile() || (entry.isSymbolicLink() && (await stat(path).catch(() => undefined))?.isFile())) files.push(slashes(relative(directory, path)))
	}
	return files.sort()
}

/** Removes the empty folders below `directory`. */
async function removeEmptyFolders(directory: string): Promise<void> {
	const folders = (await readdir(directory, { recursive: true, withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => join(entry.parentPath, entry.name))
	// The deepest ones first, so a folder that only had empty ones is empty too.
	for (const folder of folders.sort((a, b) => b.length - a.length)) if (!(await readdir(folder)).length) await rmdir(folder)
}

/** Whether a string literal names a module: in an import, an export, an `import('…')`, its type or a relative augmentation. */
function namesModule(node: ts.StringLiteral): boolean {
	const { parent } = node
	if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) return parent.moduleSpecifier === node
	if (ts.isCallExpression(parent)) return parent.expression.kind === ts.SyntaxKind.ImportKeyword && parent.arguments[0] === node
	if (ts.isModuleDeclaration(parent)) return node.text.startsWith('.')
	return ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent)
}

/** Whether a string literal is the path of `new URL('./plugin.ts', import.meta.url)`, as a module gives its own files to Meeko. */
function namesOwnFile(node: ts.StringLiteral, file: ts.SourceFile): boolean {
	const { parent } = node
	return ts.isNewExpression(parent) && parent.expression.getText(file) === 'URL' && parent.arguments?.[0] === node && parent.arguments[1]?.getText(file) === 'import.meta.url'
}

interface LocalPath {
	readonly path: string
	readonly start: number
	readonly end: number
	/** In a `new URL()`, where it may also be a folder. */
	readonly own: boolean
}

/** The relative paths of a file: those of its imports, exports and import types, and those of its `new URL()`. */
function localPaths(text: string, filename: string): LocalPath[] {
	const file = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true)
	const paths: LocalPath[] = []
	const visit = (node: ts.Node): void => {
		if (ts.isStringLiteral(node) && node.text.startsWith('.')) {
			const own = namesOwnFile(node, file)
			if (own || namesModule(node)) paths.push({ path: node.text, start: node.getStart(file) + 1, end: node.end - 1, own })
		}
		ts.forEachChild(node, visit)
	}
	visit(file)
	return paths
}

/** The file of `src/` that a path without its extension, or with the one it has once published, stands for. */
function sourceOf(target: string): string | undefined {
	const base = target.replace(/\.js$/, '')
	const candidates = [target, `${base}.ts`, `${base}.d.ts`, ...['.ts', '.d.ts', '.js'].flatMap((extension) => [`${target}${extension}`, join(target, `index${extension}`)])]
	return candidates.find((candidate) => /\.[jt]s$/.test(candidate) && existsSync(candidate))
}

/**
 * The text of a file of the package with the paths that it has once published: `./theme` and `./theme.ts` are
 * `./theme.js` or `./theme/index.js`. Node and a strict NodeNext consumer need the extension.
 *
 * @param source The path in `src/` of the file it comes from.
 * @param rewrites Which paths may change; by default, all of them.
 */
function withPublishedPaths(text: string, source: string, rewrites: (path: string) => boolean = () => true): string {
	return localPaths(text, source.replace(/\.meeko$/, '.d.ts')).reduceRight((result, { path, start, end, own }) => {
		if (!rewrites(path) || path.endsWith('.d.ts') || (own && !path.endsWith('.ts'))) return result
		const target = sourceOf(resolve(dirname(source), path))
		if (!target) return result
		const published = slashes(relative(dirname(source), target)).replace(/(?:\.d)?\.ts$/, '.js')
		return result.slice(0, start) + (published.startsWith('.') ? published : `./${published}`) + result.slice(end)
	}, text)
}

/** A component with the paths of its scripts that end in `.ts` as they are once published. The rest resolve without changes. */
function publishedComponent(source: string, filename: string): string {
	const { script, server } = parseSfc(source, filename)
	return [script, server]
		.filter((section) => section !== undefined && !section.implicit)
		.sort((a, b) => b!.contentStart - a!.contentStart)
		.reduce((result, section) => {
			const { contentStart, contentEnd } = section!
			return result.slice(0, contentStart) + withPublishedPaths(result.slice(contentStart, contentEnd), filename, (path) => path.endsWith('.ts')) + result.slice(contentEnd)
		}, source)
}

/** The first path of a compiled file that is not in the package, if any: its author excluded it, or it is outside the `tsconfig`. */
function missingPath(text: string, file: string, output: string, published: ReadonlySet<string>): string | undefined {
	return localPaths(text, file).find(({ path, own }) => {
		const target = join(output, dirname(file), path.replace(/[?#].*$/, ''))
		const name = slashes(relative(output, target))
		// Outside dist/, such as '../package.json'.
		if (name.startsWith('..')) return false
		if ([name, name.replace(/\.js$/, '.d.ts'), name.replace(/\.([^./]+)$/, '.d.$1.ts')].some((candidate) => published.has(candidate))) return false
		return !(own && [...published].some((candidate) => !name || candidate.startsWith(`${name.replace(/\/$/, '')}/`)))
	})?.path
}

/** The comments that a tool reads: a license, or an annotation such as `@__PURE__` and `@vite-ignore`. */
const keptComment = /^\/\*!|^\/\/\/|[#@]__\w+__|@(?:jsx|license|preserve|vite-ignore)|webpack[A-Z]/

/**
 * The text with blanks in place of its comments, so that everything else keeps its line and its column. `meeko build`
 * looks for names of components in the code of a package: one that a comment names would go to every application.
 */
function withoutComments(text: string, source: string): string {
	const file = ts.createSourceFile(source, text, ts.ScriptTarget.Latest, true)
	let result = text
	const visit = (node: ts.Node): void => {
		if (ts.isJSDoc(node)) return
		const children = node.getChildren(file)
		if (children.length) return children.forEach(visit)
		// What a token has before it is only blanks and comments.
		for (const { pos, end } of [...(ts.getTrailingCommentRanges(text, node.pos) ?? []), ...(ts.getLeadingCommentRanges(text, node.pos) ?? [])]) {
			const comment = text.slice(pos, end)
			if (!keptComment.test(comment)) result = result.slice(0, pos) + comment.replace(/[^\r\n]/g, ' ') + result.slice(end)
		}
	}
	visit(file)
	return result
}

/** What a `tsconfig` may ask that is not for the package: a map without its file, or a record of what is already in a folder that is new in each build. */
const unwanted = ['--declarationMap', 'false', '--composite', 'false', '--incremental', 'false', '--tsBuildInfoFile', 'null']

/** Checks the types of the package and writes its declarations in `output`. */
async function emitDeclarations(root: string, config: string, output: string): Promise<void> {
	const { file, args } = tscCommand(['-p', config, '--declaration', '--emitDeclarationOnly', '--noEmit', 'false', '--noEmitOnError', '--isolatedModules', '--outDir', output, '--declarationDir', output, '--rootDir', join(root, 'src'), ...unwanted])
	const code = await new Promise<number | null>((done, fail) => spawn(file, args, { cwd: root, stdio: 'inherit', windowsHide: true }).once('error', fail).once('close', done))
	if (code !== 0) throw new Error('TypeScript encontró errores: no se ha cambiado dist/')
}

/** The options of the package that change the JavaScript of a file; the rest of its `tsconfig` is for the checks. */
function emitOptions(config: string): ts.CompilerOptions {
	const options = ts.getParsedCommandLineOfConfigFile(config, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} })?.options ?? {}
	const { emitDecoratorMetadata = false, experimentalDecorators = false, verbatimModuleSyntax = false, target = ts.ScriptTarget.ESNext } = options
	// Its default comes from the target of the package, not from the one of the JavaScript that is published.
	const { useDefineForClassFields = target >= ts.ScriptTarget.ES2022 } = options
	return { emitDecoratorMetadata, experimentalDecorators, verbatimModuleSyntax, useDefineForClassFields, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, sourceMap: true }
}

/**
 * Removes the folders of builds that were interrupted. The name of each one ends in the number of its process,
 * so two builds of the same package do not share it.
 */
async function removeInterruptedBuilds(root: string): Promise<void> {
	for (const name of await readdir(root)) {
		const id = /^\.dist-building-(\d+)$/.exec(name)?.[1]
		if (id && !isRunning(Number(id))) await rm(join(root, name), { recursive: true, force: true })
	}
}

function isRunning(id: number): boolean {
	try {
		process.kill(id, 0)
		return true
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === 'EPERM'
	}
}

/** The JavaScript of a `.ts` and its source map, which has the original text. */
function compileFile(text: string, source: string, output: string, compilerOptions: ts.CompilerOptions): { readonly code: string; readonly map: string } {
	const { outputText, sourceMapText } = ts.transpileModule(withPublishedPaths(withoutComments(text, source), source), {
		fileName: source,
		compilerOptions: compilerOptions,
	})
	const map = { ...(JSON.parse(sourceMapText!) as object), sources: [slashes(relative(dirname(output), source))], sourcesContent: [text] }
	return { code: outputText, map: JSON.stringify(map) }
}

/**
 * Construye un paquete con un módulo de Meeko: compila `src/` en `dist/`, con un archivo por cada fuente. Cada `.ts`
 * da su `.js`, su mapa y su `.d.ts`; cada `.meeko` se publica como está, con su `.d.meeko.ts` al lado; lo demás se copia.
 *
 * `dist/` es de esta orden: sólo escribe lo que cambia, un archivo entero cada vez, para que un `meeko dev` que lo
 * esté leyendo no encuentre nada a medias, y al terminar borra lo que ya no tiene fuente.
 */
export async function buildModule(directory: string, { exclude }: BuildModuleOptions = {}): Promise<BuildModuleResult> {
	const root = resolve(directory)
	const sourceRoot = join(root, 'src')
	const output = join(root, 'dist')
	const config = ['tsconfig.build.json', 'tsconfig.json'].map((name) => join(root, name)).find((file) => existsSync(file))
	if (!existsSync(sourceRoot)) throw new Error(`Falta la carpeta src/ del módulo: ${sourceRoot}`)
	if (!config) throw new Error(`Falta el tsconfig.json del módulo: ${join(root, 'tsconfig.json')}`)
	const excluded = { dir: sourceRoot, exclude: normalizeComponentExcludes(exclude) }
	// `meeko dev` leaves a `.d.meeko.ts` beside each component of a linked package; the build generates its own.
	const sources = (await filesIn(sourceRoot)).filter((file) => !file.endsWith('.d.meeko.ts') && !componentExcluded(join(sourceRoot, file), excluded))
	const unsupported = sources.find((file) => /\.(?:tsx|[mc]ts)$/.test(file) && !/\.d\.[mc]ts$/.test(file))
	if (unsupported) throw new Error(`src/${unsupported}: un módulo sólo compila archivos .ts. Cambia su extensión o déjalo sin publicar con --exclude`)
	const components = sources.filter((file) => file.endsWith('.meeko'))
	const compiled = sources.filter((file) => file.endsWith('.ts') && !declaration.test(file))
	const declared = sources.filter((file) => declaration.test(file) && !compiled.includes(file.replace(/\.d\.ts$/, '.ts')))
	const assets = sources.filter((file) => !file.endsWith('.ts') && !file.endsWith('.meeko'))
	const compilerOptions = emitOptions(config)

	// Beside dist/ and at its depth, so that a relative path means the same in both.
	const building = join(root, `.dist-building-${process.pid}`)
	const clean = (): Promise<void> => rm(building, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
	const stage = async (file: string, contents: string | Uint8Array): Promise<void> => {
		await mkdir(dirname(join(building, file)), { recursive: true })
		await writeFile(join(building, file), contents)
	}
	const published = new Set<string>()
	const publish = async (files: readonly string[]): Promise<void> => {
		for (const file of files) {
			published.add(file)
			await writeFileAtomically(join(output, file), await readFile(join(building, file)))
		}
	}
	await removeInterruptedBuilds(root)
	await clean()
	try {
		await emitDeclarations(root, config, building)
		// The `tsconfig` decides too: it may leave out the tests.
		const modules = compiled.filter((file) => existsSync(join(building, file.replace(/\.ts$/, '.d.ts'))))
		const outputs = modules.flatMap((file) => ['.d.ts', '.js.map', '.js'].map((extension) => file.replace(/\.ts$/, extension)))
		const names = new Set([...assets, ...declared, ...outputs, ...components])
		const stageCompiled = async (file: string, contents: string): Promise<void> => {
			const missing = missingPath(contents, file, output, names)
			if (missing) throw new Error(`dist/${file} usaría ${missing}, que no se publica: no está en src/, lo deja fuera --exclude o no entra en ${basename(config)}`)
			await stage(file, contents)
		}
		for (const file of modules) {
			const source = join(sourceRoot, file)
			const base = file.replace(/\.ts$/, '')
			const { code, map } = compileFile(await readFile(source, 'utf8'), source, join(output, file), compilerOptions)
			await stageCompiled(`${base}.js`, code)
			await stage(`${base}.js.map`, map)
			await stageCompiled(`${base}.d.ts`, withPublishedPaths(await readFile(join(building, `${base}.d.ts`), 'utf8'), source))
		}
		for (const file of assets) await stage(file, await readFile(join(sourceRoot, file)))
		for (const file of declared) await stageCompiled(file, withPublishedPaths(await readFile(join(sourceRoot, file), 'utf8'), join(sourceRoot, file)))
		// Before the components, which may import the package by its name: that is dist/.
		await publish([...assets, ...declared, ...outputs])

		const staged: { readonly source: string; readonly filename: string }[] = []
		for (const file of components) {
			const source = await readFile(join(sourceRoot, file), 'utf8')
			await stage(file, source)
			staged.push({ source, filename: join(building, file) })
		}
		const autoImports = onceByRoot(discoverAutoImports)
		const diagnostics = [...(await checkStandaloneSources(staged, { autoImports })).values()].flat().map((diagnostic) => ({ ...diagnostic, filename: diagnostic.filename.replace(building, () => sourceRoot) }))
		const result = { output, modules: modules.length, components: components.length, diagnostics }
		if (hasErrors(diagnostics)) return result
		const declarations = components.map((file) => file.replace(/\.meeko$/, '.d.meeko.ts'))
		for (const { source, filename } of staged) await generateTypes(source, filename, { adjacent: true, autoImports })
		for (const [index, file] of declarations.entries()) {
			const types = withoutDeclarationStamp(await readFile(join(building, file), 'utf8'))
			await stage(file, withPublishedPaths(types, join(sourceRoot, components[index]!)))
		}
		for (const [index, file] of components.entries()) await stage(file, publishedComponent(staged[index]!.source, join(sourceRoot, file)))
		// A component without its declaration does not compile in the application: the declaration goes first, and is the last one to go.
		await publish(declarations)
		await publish(components)
		const stale = (await filesIn(output)).filter((file) => !published.has(file) && !temporary.test(file))
		for (const file of [...stale.filter((name) => name.endsWith('.meeko')), ...stale.filter((name) => !name.endsWith('.meeko'))]) await rm(join(output, file), { force: true, maxRetries: 10, retryDelay: 100 })
		await removeEmptyFolders(output)
		return result
	} finally {
		await clean()
	}
}
