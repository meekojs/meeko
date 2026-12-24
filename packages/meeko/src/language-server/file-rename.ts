import type { TextDocumentEdit, TextEdit } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { dirname, relative } from 'node:path'

import type { ProgramFile } from './component-uses'
import type { FeatureContext } from './features'
import type { MeekoProject } from './project'

import { componentNames, componentUses, programFiles, resolveSpecifier, specifierFor, writtenSpecifiers } from './component-uses'
import { toRange } from './locations'
import { pathKey } from './project'

/** Un archivo o una carpeta que cambia de ruta. */
export interface FileMove {
	readonly from: string
	readonly to: string
}

/** Un cambio en el texto de un archivo. */
export interface TextChange {
	readonly start: number
	readonly end: number
	readonly text: string
}

/** Lo que cambia en el proyecto al mover unos archivos. */
export interface FileMoveChanges {
	/** Cambios de cada archivo, por su ruta anterior al movimiento. */
	readonly changes: ReadonlyMap<string, readonly TextChange[]>
	/** Nombres de autoimport que cambian, también los de los tipos de cada componente. */
	readonly names: ReadonlyMap<string, string>
	/** Archivos donde un nombre nuevo ya significa otra cosa. */
	readonly collisions: readonly { readonly filename: string; readonly name: string }[]
	/** Los nombres que ya no da ningún archivo: el nuevo es de otro componente, que tiene preferencia, o de ninguno. */
	readonly lost: readonly string[]
	/** Por qué no se pueden conocer los nombres nuevos: dos componentes iguales o uno no válido. */
	readonly failure?: string
}

/** La ruta de un archivo después de los movimientos; la misma si no le afectan. */
function relocator(moves: readonly FileMove[]): (path: string) => string {
	const entries = moves.map(({ from, to }) => ({ key: pathKey(from), from, to }))
	return (path) => {
		const key = pathKey(path)
		for (const { key: moved, from, to } of entries) {
			if (key === moved) return to
			if (key.startsWith(`${moved}/`)) return `${to}${path.slice(from.length)}`
		}
		return path
	}
}

/** Los nombres de autoimport que cambian: los da la ruta de cada componente. */
function renamedComponents(project: MeekoProject, relocate: (path: string) => string): { names: Map<string, string>; files: Map<string, string>; lost: string[]; failure?: string } {
	const names = new Map<string, string>()
	/** The current file of each old name. */
	const files = new Map<string, string>()
	const lost: string[] = []
	const moved = new Map(project.componentSources().flatMap(({ filename }) => (relocate(filename) === filename ? [] : [[filename, relocate(filename)] as const])))
	if (!moved.size) return { names, files, lost }
	let after: Map<string, string>
	try {
		after = new Map(project.componentsAfter(moved).map(({ file, name }) => [pathKey(file), name]))
	} catch (error) {
		return { names, files, lost, failure: error instanceof Error ? error.message : String(error) }
	}
	for (const entry of project.autoImports()) {
		const to = relocate(entry.file)
		const next = entry.component ? after.get(pathKey(to)) : undefined
		if (entry.component && next === undefined && to !== entry.file) lost.push(entry.name)
		if (next === undefined || next === entry.name) continue
		for (const [name, file] of componentNames(project, entry.file)) {
			names.set(name, `${next}${name.slice(entry.name.length)}`)
			files.set(name, file)
		}
	}
	return { names, files, lost }
}

/** Si un identificador es el nombre de una propiedad y no el de un valor o un tipo del archivo. */
function propertyName(node: ts.Identifier): boolean {
	const { parent } = node
	if (ts.isPropertyAccessExpression(parent)) return parent.name === node
	if (ts.isQualifiedName(parent)) return parent.right === node
	return (ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent) || ts.isMethodSignature(parent)) && parent.name === node
}

/** Si un archivo ya usa `name` para un valor o un tipo. */
export function mentions(file: ts.SourceFile, name: string): boolean {
	const visit = (node: ts.Node): boolean => (ts.isIdentifier(node) && node.text === name && !propertyName(node)) || ts.forEachChild(node, visit) === true
	return visit(file)
}

/**
 * Los cambios que necesita el proyecto para que mover o renombrar unos archivos no rompa nada: los
 * imports relativos y de alias de los `.meeko`, los de `.ts` y `.js` que apuntan a un `.meeko` y las
 * etiquetas de los componentes que cambian de nombre. Los imports entre módulos los actualiza la
 * extensión de TypeScript del editor. Los archivos deben seguir en su ruta anterior.
 */
export function fileMoveChanges(project: MeekoProject, moves: readonly FileMove[]): FileMoveChanges {
	const relocate = relocator(moves)
	const { names, files: targets, lost, failure } = renamedComponents(project, relocate)
	const changes = new Map<string, TextChange[]>()
	const add = (filename: string, change: TextChange): void => {
		const list = changes.get(filename) ?? []
		if (!list.some((other) => other.start === change.start)) list.push(change)
		changes.set(filename, list)
	}
	const named = (source: string): boolean => [...names.keys()].some((name) => source.includes(name))
	const files = programFiles(project, (source, filename) => filename.endsWith('.meeko') || source.includes('.meeko') || named(source), named)
	for (const entry of files) {
		const importer = relocate(entry.filename)
		for (const specifier of writtenSpecifiers(entry)) {
			const resolved = resolveSpecifier(project, entry.filename, specifier.text)
			if (!resolved || (!entry.filename.endsWith('.meeko') && !resolved.file.endsWith('.meeko'))) continue
			const target = relocate(resolved.file)
			// An alias does not depend on where the importer is.
			if (target === resolved.file && (importer === entry.filename || resolved.alias)) continue
			// Both moved together: the path between them is the same, however it is written.
			if (!resolved.alias && relative(dirname(entry.filename), resolved.file) === relative(dirname(importer), target)) continue
			const text = specifierFor(resolved, importer, target)
			if (text !== specifier.text) add(entry.filename, { start: specifier.start, end: specifier.end, text })
		}
	}
	const collisions: { filename: string; name: string }[] = []
	if (names.size) {
		const byFile = new Map<string, ProgramFile[]>()
		for (const entry of files) byFile.set(entry.filename, [...(byFile.get(entry.filename) ?? []), entry])
		for (const use of componentUses(project, files, targets)) {
			// An explicit import with a name of its own keeps it.
			const name = names.get(use.name)
			if (name === undefined) continue
			add(use.filename, { start: use.start, end: use.start + use.name.length, text: `${use.prefix}${name}` })
			if (!names.has(name) && !collisions.some((item) => item.filename === use.filename && item.name === name) && byFile.get(use.filename)?.some(({ file }) => mentions(file, name))) collisions.push({ filename: use.filename, name })
		}
	}
	return { changes, names, collisions, lost, ...(failure === undefined ? {} : { failure }) }
}

/** Los cambios de un archivo como ediciones de LSP. */
export function textEdits(context: Pick<FeatureContext, 'locate'>, filename: string, changes: readonly TextChange[]): { uri: string; edits: TextEdit[] } | undefined {
	const target = context.locate(filename)
	return target && { uri: target.uri, edits: [...changes].sort((left, right) => left.start - right.start).map(({ start, end, text }) => ({ range: toRange(target.document, start, end), newText: text })) }
}

/** Los cambios de varios archivos como `documentChanges`, con la versión de los abiertos. */
export function documentEdits(context: Pick<FeatureContext, 'locate'>, changes: FileMoveChanges['changes']): TextDocumentEdit[] {
	return [...changes].flatMap(([filename, list]) => {
		const target = textEdits(context, filename, list)
		const version = context.locate(filename)?.document.version
		return target ? [{ textDocument: { uri: target.uri, version: version || null }, edits: target.edits }] : []
	})
}
