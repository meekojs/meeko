import ts from '@typescript/typescript6'
import { existsSync, statSync } from 'node:fs'
import { basename, dirname, relative, resolve } from 'node:path'

import type { MeekoProject } from './project'

import { sourceRange } from './locations'
import { pathKey } from './project'

/** Un archivo del proyecto como lo analiza TypeScript, con las posiciones de su texto real. */
export interface ProgramFile {
	/** El `.meeko` o el módulo que ve el usuario. */
	readonly filename: string
	/** Su texto, con los cambios sin guardar. */
	readonly source: string
	readonly file: ts.SourceFile
	/** Si TypeScript puede responder sobre él; un `.js` sólo se analiza por separado. */
	readonly inProgram: boolean
	/** Tramo del texto real, o `undefined` si es código que Meeko genera. */
	toSource(start: number, end: number): readonly [number, number] | undefined
}

/**
 * Los componentes y módulos del proyecto cuyo texto cumple `matches`. Los módulos que cumplen `typed`
 * se añaden al programa aunque ningún componente los alcance; los demás sólo se analizan por
 * separado. Un componente que no se pudo analizar no aparece, ni uno a medio escribir: su modelo es
 * el del texto completado, con otras posiciones.
 */
export function programFiles(project: MeekoProject, matches: (source: string, filename: string) => boolean, typed: (source: string) => boolean = (source) => matches(source, '')): ProgramFile[] {
	project.includeModules((source) => typed(source))
	const program = project.service.getProgram()
	const found: ProgramFile[] = []
	for (const { filename, source } of project.componentSources()) {
		const component = matches(source, filename) ? project.component(filename) : undefined
		for (const virtual of component?.source === source ? [component, ...(component.server ? [component.server] : [])] : []) {
			const file = program?.getSourceFile(virtual.virtualFilename)
			if (file) found.push({ filename, source, file, inProgram: true, toSource: (start, end) => sourceRange(virtual, start, end - start) })
		}
	}
	for (const filename of project.moduleFiles()) {
		const source = project.sourceText(filename)
		if (source === undefined || !matches(source, filename)) continue
		const file = program?.getSourceFile(filename.replaceAll('\\', '/'))
		const offset = file ? project.autoImportOffset(filename) : 0
		found.push({
			filename,
			source,
			file: file ?? ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true),
			inProgram: file !== undefined,
			toSource: (start, end) => (start >= offset ? [start - offset, end - offset] : undefined),
		})
	}
	return found
}

/** Cómo escribe un import el archivo al que apunta. */
export interface ResolvedSpecifier {
	readonly file: string
	/** Ruta absoluta escrita, sin la consulta (`?raw`). */
	readonly written: string
	/** Prefijo del alias y la carpeta a la que apunta, si no es una ruta relativa. */
	readonly alias?: { readonly prefix: string; readonly directory: string }
	/** `?raw` y similares. */
	readonly query: string
}

const moduleExtensions = ['.ts', '.mts', '.tsx', '.js', '.mjs', '.jsx']
const isFile = (path: string): boolean => existsSync(path) && statSync(path).isFile()

/** El archivo que existe para una ruta escrita sin extensión, con `.js` por `.ts` o de una carpeta. */
function writtenFile(path: string): string | undefined {
	const source = /\.[cm]?jsx?$/.test(path) ? [path.replace(/js(x?)$/, 'ts$1')] : []
	return [path, ...source, ...moduleExtensions.map((extension) => `${path}${extension}`), ...moduleExtensions.map((extension) => resolve(path, `index${extension}`))].find(isFile)
}

/** Resuelve un especificador relativo o de alias; `undefined` para un paquete o un archivo que no existe. */
export function resolveSpecifier(project: MeekoProject, importer: string, specifier: string): ResolvedSpecifier | undefined {
	const [, path, query] = /^([^?]*)(.*)$/s.exec(specifier) as unknown as [string, string, string]
	if (/^\.{1,2}(?:\/|$)/.test(path)) {
		const written = resolve(dirname(importer), path)
		const file = writtenFile(written)
		return file === undefined ? undefined : { file, written, query }
	}
	const options = project.compilerOptions as ts.CompilerOptions & { pathsBasePath?: string }
	// As in TypeScript, the pattern with the longest prefix wins.
	const patterns = Object.entries(options.paths ?? {})
		.filter(([pattern]) => pattern.endsWith('*') && path.startsWith(pattern.slice(0, -1)))
		.sort(([left], [right]) => right.length - left.length)
	const prefix = patterns[0]?.[0].slice(0, -1)
	if (prefix === undefined) return undefined
	for (const target of patterns[0]![1]) {
		if (!target.endsWith('*')) continue
		const directory = resolve(options.baseUrl ?? options.pathsBasePath ?? project.root, target.slice(0, -1))
		const written = resolve(directory, path.slice(prefix.length))
		const file = writtenFile(written)
		if (file !== undefined) return { file, written, query, alias: { prefix, directory } }
	}
	return undefined
}

const posix = (path: string): string => path.replaceAll('\\', '/')

/** El especificador de `target` desde `importer`, con la misma forma: alias, extensión e `index`. */
export function specifierFor(original: ResolvedSpecifier, importer: string, target: string): string {
	const { file, written, alias, query } = original
	let path = target
	if (written !== file) {
		if (/\.[cm]?jsx?$/.test(written)) path = target.replace(/ts(x?)$/, 'js$1')
		else {
			path = target.replace(/\.[cm]?[jt]sx?$/, '')
			if (file.startsWith(`${written}/`) || file.startsWith(`${written}\\`)) path = basename(path) === 'index' ? dirname(path) : path
		}
	}
	const aliased = alias && posix(relative(alias.directory, path))
	if (alias && aliased && !aliased.startsWith('../') && !/^[A-Za-z]:/.test(aliased)) return `${alias.prefix}${aliased}${query}`
	const direct = posix(relative(dirname(importer), path)) || '.'
	return `${direct.startsWith('.') ? direct : `./${direct}`}${query}`
}

/** Un especificador de módulo escrito en un archivo, también en `import()` y en un tipo. */
export interface WrittenSpecifier {
	readonly node: ts.StringLiteralLike
	readonly text: string
	readonly start: number
	readonly end: number
}

/** Los especificadores que escribió el usuario; los de los autoimports no están en su texto. */
export function writtenSpecifiers(entry: ProgramFile): WrittenSpecifier[] {
	const found: WrittenSpecifier[] = []
	const add = (literal: ts.Node | undefined): void => {
		if (!literal || !ts.isStringLiteralLike(literal)) return
		const range = entry.toSource(literal.getStart(entry.file) + 1, literal.getEnd() - 1)
		if (range) found.push({ node: literal, text: literal.text, start: range[0], end: range[1] })
	}
	const visit = (node: ts.Node): void => {
		if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier)
		else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0])
		else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) add(node.argument.literal)
		ts.forEachChild(node, visit)
	}
	visit(entry.file)
	return found
}

/** Cómo llega un nombre a su uso: por un import escrito, por un autoimport o como texto (una etiqueta, `resolveComponent("UserCard")`). */
export type UseOrigin = 'autoimport' | 'import' | 'text'

/** Un uso de un componente por su nombre. */
export interface ComponentUse {
	readonly filename: string
	readonly start: number
	/** El texto usado: el nombre de autoimport, el local de un import explícito o un tipo (`UserCardProps`). */
	readonly name: string
	/** `UserCard: ` en `{ UserCard }`, para que un renombrado conserve la propiedad. */
	readonly prefix: string
	readonly origin: UseOrigin
}

/** Tipos de `@meekojs/meeko` cuyo argumento es el nombre de un componente. */
const registryTypes: ReadonlySet<string> = new Set(['ComponentOf', 'ComponentProps', 'ResolvedComponent'])

/** `"UserCard"` de `resolveComponent("UserCard")`, `ComponentProps<"UserCard">` o un `ComponentName`. */
function registryName(checker: ts.TypeChecker | undefined, node: ts.StringLiteralLike): boolean {
	const parent = node.parent
	if (ts.isCallExpression(parent)) return parent.arguments[0] === node && ts.isIdentifier(parent.expression) && parent.expression.text === 'resolveComponent'
	if (ts.isLiteralTypeNode(parent)) return ts.isTypeReferenceNode(parent.parent) && ts.isIdentifier(parent.parent.typeName) && registryTypes.has(parent.parent.typeName.text)
	return checker?.getContextualType(node)?.aliasSymbol?.name === 'ComponentName'
}

/** El símbolo del valor que nombra un identificador: en `{ greet }` y en `export { greet }`, no el de la propiedad ni el del export. */
export function valueSymbol(checker: ts.TypeChecker, node: ts.Identifier): ts.Symbol | undefined {
	const { parent } = node
	if (ts.isShorthandPropertyAssignment(parent)) return checker.getShorthandAssignmentValueSymbol(parent)
	return ts.isExportSpecifier(parent) ? checker.getExportSpecifierLocalTargetSymbol(parent) : checker.getSymbolAtLocation(node)
}

/**
 * Todos los usos de unos componentes en el proyecto: sus etiquetas de apertura y de cierre, su
 * nombre en scripts y expresiones, los tipos que da su nombre y los imports explícitos con sus usos.
 *
 * @param targets Archivo de cada nombre de autoimport, también los de sus tipos.
 */
export function componentUses(project: MeekoProject, files: readonly ProgramFile[], targets: ReadonlyMap<string, string>): ComponentUse[] {
	const wanted = new Set([...targets.values()].map(pathKey))
	const checker = project.service.getProgram()?.getTypeChecker()
	const found = new Map<string, ComponentUse>()
	const add = (entry: ProgramFile, start: number, name: string, origin: UseOrigin = 'text', prefix = ''): void => {
		if (entry.source.startsWith(name, start)) found.set(`${entry.filename}:${start}`, { filename: entry.filename, start, name, prefix, origin })
	}
	for (const entry of files) {
		const { file } = entry
		/** The symbols of the names that the imports of this file declare for the components. */
		const locals = new Map<ts.Symbol, UseOrigin>()
		const localNames = new Set<string>()
		const addLocal = (name: ts.Identifier, origin: UseOrigin): void => {
			const symbol = entry.inProgram ? checker?.getSymbolAtLocation(name) : undefined
			if (!symbol) return
			locals.set(symbol, origin)
			localNames.add(name.text)
		}
		for (const statement of file.statements) {
			if (!ts.isImportDeclaration(statement) || !statement.importClause || !ts.isStringLiteral(statement.moduleSpecifier)) continue
			const { name, namedBindings } = statement.importClause
			const elements = namedBindings && ts.isNamedImports(namedBindings) ? [...namedBindings.elements] : []
			const namespace = namedBindings && ts.isNamespaceImport(namedBindings) ? namedBindings.name : undefined
			if (!entry.toSource(statement.getStart(file), statement.getEnd())) {
				for (const local of [namespace, ...elements.map((element) => element.name)]) if (local && targets.has(local.text)) addLocal(local, 'autoimport')
				continue
			}
			const target = statement.moduleSpecifier.text.includes('.meeko') ? resolveSpecifier(project, entry.filename, statement.moduleSpecifier.text) : undefined
			if (!target || !wanted.has(pathKey(target.file))) continue
			for (const local of [name, namespace, ...elements.filter((element) => element.propertyName?.text === 'default').map((element) => element.name)]) if (local) addLocal(local, 'import')
		}
		// One walk for every name: asking the service for the uses of each one searches the whole program.
		const visit = (node: ts.Node): void => {
			if (ts.isIdentifier(node) && localNames.has(node.text)) {
				const origin = locals.get(valueSymbol(checker!, node)!)
				const range = origin && entry.toSource(node.getStart(file), node.getEnd())
				// `{ UserCard }` keeps the name of the property.
				if (range) add(entry, range[0], node.text, origin, ts.isShorthandPropertyAssignment(node.parent) ? `${node.text}: ` : '')
			} else if (ts.isStringLiteralLike(node) && targets.has(node.text) && registryName(entry.inProgram ? checker : undefined, node)) {
				const range = entry.toSource(node.getStart(file) + 1, node.getEnd() - 1)
				if (range) add(entry, range[0], node.text)
			}
			ts.forEachChild(node, visit)
		}
		visit(file)
		// The template also writes the name where the program does not: closing tags and repeated texts of `is`.
		const component = entry.filename.endsWith('.meeko') ? project.component(entry.filename) : undefined
		const names = new Set<string>()
		for (const tag of component?.componentTags ?? []) {
			if (!tag.file || !wanted.has(pathKey(tag.file))) continue
			names.add(tag.name)
			add(entry, tag.start, tag.name)
			if (tag.closeStart !== undefined) add(entry, tag.closeStart, tag.name)
		}
		for (const literal of component?.componentLiterals ?? []) if (names.has(literal.name)) add(entry, literal.start, literal.name)
	}
	return [...found.values()]
}

/** Nombres de autoimport de un componente (`UserCard`, `UserCardProps`…) con su archivo. */
export function componentNames(project: MeekoProject, file: string): Map<string, string> {
	const key = pathKey(file)
	return new Map(project.autoImports().flatMap((entry) => ((entry.component || entry.componentType) && pathKey(entry.file) === key ? [[entry.name, entry.file] as const] : [])))
}
