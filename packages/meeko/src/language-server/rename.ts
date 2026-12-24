import type { Location, Position, Range, TextEdit, WorkspaceEdit } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { existsSync } from 'node:fs'
import { basename, dirname, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { LSPErrorCodes, ResponseError } from 'vscode-languageserver/node'

import type { AutoImport } from '../autoimports/registry'
import type { SfcSection } from '../compiler/parser/sfc'
import type { UseOrigin } from './component-uses'
import type { FeatureContext } from './features'
import type { FileMove, FileMoveChanges } from './file-rename'

import { componentNamePart } from '../autoimports/registry'
import { parseSfc } from '../compiler/parser/sfc'
import { componentNames, componentUses, programFiles, resolveSpecifier } from './component-uses'
import { documentEdits, fileMoveChanges, mentions } from './file-rename'
import { t } from './l10n'
import { declaredOffset, declaredRange, locationOf, sourceRange, toRange } from './locations'
import { pathKey } from './project'
import { nodeAt } from './reactivity'

/** Lo que admite el cliente en un `WorkspaceEdit`. */
export interface RenameCapabilities {
	/** `documentChanges` con la operación `rename`: hace falta para renombrar un componente. */
	readonly renameFiles: boolean
}

/** El proyecto y cómo leer sus archivos. */
type RenameScope = Pick<FeatureContext, 'locate' | 'project'>

/** Una posición del programa de TypeScript, venga de un `.meeko` o de un módulo. */
export interface ProgramPosition extends RenameScope {
	readonly fileName: string
	readonly offset: number
}

/** Lo que hay en una posición: un componente por su nombre de autoimport o un símbolo. */
type Target = { readonly kind: 'component'; readonly name: string; readonly file: string } | SymbolTarget

interface SymbolTarget {
	readonly kind: 'symbol'
	readonly symbol: ts.Symbol | undefined
	/** El símbolo al que lleva un import; el mismo si no es uno. */
	readonly origin: ts.Symbol | undefined
	/** Posiciones desde las que TypeScript encuentra todos sus usos. */
	readonly starts: readonly ProgramPosition[]
	/** El autoimport por el que llega al archivo. */
	readonly entry?: AutoImport | undefined
}

/** Renombra a la vez la declaración y cada import, sin escribir `import { a as b }`. */
const renamePreferences: ts.UserPreferences = { quotePreference: 'double', providePrefixAndSuffixTextForRename: false }
const aliasPreferences: ts.UserPreferences = { quotePreference: 'double', providePrefixAndSuffixTextForRename: true }

function failure(message: string): never {
	throw new ResponseError(LSPErrorCodes.RequestFailed, message)
}

const hasWord = (text: string, word: string): boolean => new RegExp(`(?<![\\w$])${word.replaceAll('$', '\\$')}(?![\\w$])`).test(text)

/** El identificador que toca una posición, también justo detrás de su última letra. */
function identifierAt(position: ProgramPosition): ts.Identifier | undefined {
	const file = position.project.service.getProgram()?.getSourceFile(position.fileName)
	if (!file) return undefined
	for (const offset of [position.offset, position.offset - 1]) {
		const node = nodeAt(file, offset)
		if (node && ts.isIdentifier(node)) return node
	}
	return undefined
}

/** El símbolo de un identificador; en `{ greet }`, el del valor y no el de la propiedad. */
function symbolOf(checker: ts.TypeChecker, node: ts.Identifier): ts.Symbol | undefined {
	return ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node)
}

/** Si un tramo del programa no está en el texto del archivo: lo escribe Meeko, como un autoimport. */
function generated(scope: RenameScope, fileName: string, { start, length }: ts.TextSpan): boolean {
	const virtual = scope.project.virtualEntry(fileName)
	return virtual ? !sourceRange(virtual, start, length) : start < scope.project.autoImportOffset(fileName)
}

/**
 * El otro lado de un dato de página: el componente lo declara aparte del `export` de su
 * `<script server>`, así que un cambio en uno tiene que buscar también el otro.
 */
function pageDataCounterpart(position: ProgramPosition, symbol: ts.Symbol | undefined): ProgramPosition | undefined {
	const component = position.project.virtualEntry(position.fileName)
	const owner = component && position.project.component(component.filename)
	if (!owner?.server || !owner.serverExports?.length) return undefined
	for (const declaration of symbol?.declarations ?? []) {
		const name = ts.getNameOfDeclaration(declaration)
		if (!name || name.getSourceFile().fileName !== position.fileName) continue
		const start = name.getStart()
		if (component === owner.server) {
			const source = owner.server.toSource(start)
			const entry = owner.serverExports.find((item) => item.sourceStart === source)
			if (entry) return { ...position, fileName: owner.virtualFilename, offset: entry.generatedStart }
		} else {
			const entry = owner.serverExports.find((item) => item.generatedStart === start)
			const offset = entry && owner.server.toGenerated(entry.sourceStart)
			if (offset !== undefined) return { ...position, fileName: owner.server.virtualFilename, offset }
		}
	}
	return undefined
}

/** Qué nombra una posición. Un autoimport lleva a su declaración: su import no está en el archivo. */
function targetAt(position: ProgramPosition): Target {
	const { project } = position
	const node = identifierAt(position)
	const checker = project.service.getProgram()?.getTypeChecker()
	const symbol = node && checker && symbolOf(checker, node)
	if (!node || !symbol) return { kind: 'symbol', symbol: undefined, origin: undefined, starts: [position] }
	const origin = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
	const local: SymbolTarget = { kind: 'symbol', symbol, origin, starts: [position] }
	const declaration = symbol.declarations?.find((item) => (ts.isImportSpecifier(item) || ts.isNamespaceImport(item)) && item.getSourceFile().fileName === position.fileName)
	if (declaration && generated(position, position.fileName, ts.createTextSpanFromBounds(declaration.getStart(), declaration.getEnd()))) {
		const entry = project.autoImports().find((item) => item.name === symbol.name && item.component === ts.isNamespaceImport(declaration))
		if (entry?.component) return { kind: 'component', name: entry.name, file: entry.file }
		if (ts.isImportSpecifier(declaration)) return { kind: 'symbol', symbol: origin, origin, starts: [{ ...position, offset: (declaration.propertyName ?? declaration.name).getStart() }], entry }
	}
	const counterpart = pageDataCounterpart(position, symbol)
	return counterpart ? { ...local, starts: [position, counterpart] } : local
}

/** El `.meeko` de un nombre que declara un import explícito del mismo archivo. */
function importedComponent(position: ProgramPosition, symbol: ts.Symbol | undefined): string | undefined {
	const importer = position.project.virtualEntry(position.fileName)?.filename ?? position.fileName
	for (const declaration of symbol?.declarations ?? []) {
		const statement = ts.findAncestor(declaration, ts.isImportDeclaration)
		if (!statement || !ts.isStringLiteral(statement.moduleSpecifier) || !(ts.isImportClause(declaration) || ts.isNamespaceImport(declaration))) continue
		const file = resolveSpecifier(position.project, importer, statement.moduleSpecifier.text)?.file
		if (file?.endsWith('.meeko')) return file
	}
	return undefined
}

/** Una referencia y cómo llega el nombre hasta ella. */
interface Reference extends Location {
	readonly origin: UseOrigin
}

function dedupe(references: readonly Reference[]): Reference[] {
	return [...new Map(references.map((reference) => [`${reference.uri}:${JSON.stringify(reference.range)}`, reference])).values()]
}

const locationsOf = (references: readonly Reference[]): Location[] => references.map(({ uri, range }) => ({ uri, range }))

/** Añade al programa los módulos que pueden usar un símbolo; lo que declara un `.meeko` no se importa por su nombre. */
function includeUsers(position: ProgramPosition, { origin }: SymbolTarget, name: string | undefined): void {
	const { project } = position
	if (name !== undefined && origin?.declarations?.some((declaration) => !project.virtualEntry(declaration.getSourceFile().fileName))) project.includeModules((text) => hasWord(text, name))
}

/** Las referencias de un símbolo o un componente en todo el proyecto. */
function referencesOf(position: ProgramPosition, target: Target, includeDeclaration: boolean): Reference[] {
	const { project } = position
	const component = target.kind === 'component' ? target.file : importedComponent(position, target.symbol)
	if (component !== undefined || target.kind === 'component') return componentReferences(position, component!, includeDeclaration)
	includeUsers(position, target, identifierAt(target.starts[0]!)?.text)
	const symbols = target.starts.flatMap(({ fileName, offset }) => project.service.findReferences(fileName, offset) ?? [])
	const declarations = new Set(symbols.map((symbol) => `${symbol.definition.fileName}:${symbol.definition.textSpan.start}`))
	return dedupe(
		symbols.flatMap(({ definition, references }) => {
			// TypeScript groups the uses of an import under it.
			const origin = generated(position, definition.fileName, definition.textSpan) ? 'autoimport' : 'import'
			return references
				.filter((reference) => includeDeclaration || (!reference.isDefinition && !declarations.has(`${reference.fileName}:${reference.textSpan.start}`)))
				.flatMap((reference) => {
					const location = locationOf(position, reference.fileName, reference.textSpan)
					return location ? [{ ...location, origin } as const] : []
				})
		}),
	)
}

/** Los usos de un componente en etiquetas, scripts e imports; su declaración es el archivo. */
function componentReferences(scope: RenameScope, file: string, includeDeclaration: boolean): Reference[] {
	const targets = componentNames(scope.project, file)
	const words = [...targets.keys(), basename(file)]
	const uses = componentUses(
		scope.project,
		programFiles(scope.project, (source) => words.some((word) => source.includes(word))),
		targets.size ? targets : new Map([[basename(file), file]]),
	)
	const declaration = includeDeclaration ? scope.locate(file) : undefined
	return [
		...(declaration ? [{ uri: declaration.uri, range: toRange(declaration.document, 0, 0), origin: 'import' } as const] : []),
		...uses.flatMap(({ filename, start, name, origin }) => {
			const located = scope.locate(filename)
			return located ? [{ uri: located.uri, range: toRange(located.document, start, start + name.length), origin }] : []
		}),
	]
}

/** Posición en el programa de una del documento, con la etiqueta de componente que la contiene. */
function programPosition(base: FeatureContext, position: Position): { readonly at?: ProgramPosition; readonly tag?: { readonly name: string; readonly start: number; readonly file?: string | undefined; readonly builtin: boolean } } {
	const offset = base.document.offsetAt(position)
	for (const tag of base.component.componentTags ?? []) {
		const start = [tag.start, tag.closeStart].find((item) => item !== undefined && offset >= item && offset <= item + tag.name.length)
		if (start === undefined) continue
		// The closing tag is not in the program: it stands for the opening one.
		const generatedStart = base.component.toGenerated(tag.start)
		return { ...(generatedStart === undefined ? {} : { at: { ...base, fileName: base.component.virtualFilename, offset: generatedStart } }), tag: { name: tag.name, start, file: tag.file, builtin: tag.builtin !== undefined } }
	}
	for (const virtual of [base.component.server, base.component]) {
		const generatedStart = virtual && declaredOffset(virtual, offset)
		if (virtual && generatedStart !== undefined) return { at: { ...base, fileName: virtual.virtualFilename, offset: generatedStart } }
	}
	return {}
}

/**
 * Referencias de lo que hay en una posición de un `.meeko`, en todo el proyecto: también los usos
 * por autoimport y, de un componente, sus etiquetas.
 */
export function references(base: FeatureContext, position: Position, includeDeclaration: boolean): Location[] | undefined {
	const { at, tag } = programPosition(base, position)
	if (tag?.file) return locationsOf(componentReferences(base, tag.file, includeDeclaration))
	return at && locationsOf(referencesOf(at, targetAt(at), includeDeclaration))
}

/** Span of the destructuring of `defineProps` in the `<script>` (`{ label, size = "md" }`), if any. */
function definePropsPatternSpan(source: string, filename: string): { start: number; end: number } | undefined {
	let script: SfcSection
	try {
		script = parseSfc(source, filename).script
	} catch {
		return undefined
	}
	if (!script.content.includes('defineProps')) return undefined
	const file = ts.createSourceFile(filename, script.content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	for (const statement of file.statements) {
		if (!ts.isVariableStatement(statement)) continue
		for (const declaration of statement.declarationList.declarations) {
			const call = declaration.initializer
			if (ts.isObjectBindingPattern(declaration.name) && call && ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.expression.text === 'defineProps') {
				return { start: script.contentStart + declaration.name.getStart(file), end: script.contentStart + declaration.name.getEnd() }
			}
		}
	}
	return undefined
}

/** Rechaza un componente que este proyecto no puede renombrar entero. */
function checkComponent(scope: RenameScope, name: string, file: string, capabilities: RenameCapabilities): void {
	if (!scope.project.owns(file)) failure(t('Cannot rename <{0}>: it belongs to a package or an installed layer, not to this project.', name))
	if (!capabilities.renameFiles) failure(t('Cannot rename <{0}>: its name comes from its file and this editor does not support renaming files in an edit. Rename the file instead.', name))
}

/** Rechaza un símbolo cuya declaración no es del proyecto o cuyo nombre no viene de ella. */
function checkSymbol(scope: RenameScope, written: string, target: SymbolTarget): void {
	const { entry, symbol } = target
	const name = entry?.name ?? written
	if (entry?.componentType) failure(t('Cannot rename {0}: the name of this type comes from its component. Rename the component instead.', name))
	for (const declaration of symbol?.declarations ?? []) {
		const start = ts.getNameOfDeclaration(declaration)?.getStart()
		const implicit = scope.project.virtualEntry(declaration.getSourceFile().fileName)?.listNames?.find((item) => !item.written && item.generatedStart === start)
		if (implicit) failure(t('Cannot rename {0}: it is the default name in a list. Write {1}="{0}" next to each:of and rename it there.', name, implicit.directive))
	}
	const declarations = (symbol?.declarations ?? []).map((declaration) => declaration.getSourceFile().fileName)
	if (declarations.length && !declarations.some((file) => scope.project.virtualEntry(file) || scope.project.owns(file))) failure(t('Cannot rename {0}: it is declared outside this project, in a package or in generated code.', name))
	if (entry && entry.imported !== entry.name) failure(t('Cannot rename {0}: a module of the project registers this name for {1}. Change it there.', name, entry.imported))
}

/** Lo que se puede renombrar en una posición, o un error si el resultado quedaría a medias. */
export function prepareRename(base: FeatureContext, position: Position, capabilities: RenameCapabilities): { range: Range; placeholder: string } | undefined {
	const { at, tag } = programPosition(base, position)
	if (tag?.builtin) return failure(t('Cannot rename <{0}>: it is a tag of Meeko.', tag.name))
	if (!at) return undefined
	const target = targetAt(at)
	const node = identifierAt(at)
	if (target.kind === 'component') checkComponent(base, target.name, target.file, capabilities)
	else if (node) checkSymbol(base, node.text, target)
	if (tag) return { range: toRange(base.document, tag.start, tag.start + tag.name.length), placeholder: tag.name }
	const virtual = base.project.virtualEntry(at.fileName)
	const info = base.project.service.getRenameInfo(at.fileName, at.offset, renamePreferences)
	const range = virtual && info.canRename ? declaredRange(virtual, info.triggerSpan.start, info.triggerSpan.length) : undefined
	return range ? { range: toRange(base.document, range[0], range[1]), placeholder: base.document.getText().slice(range[0], range[1]) } : undefined
}

/** Un nombre de autoimport que ya da otro archivo en un ámbito común. */
function takenAutoImport(scope: RenameScope, entry: AutoImport, name: string): boolean {
	const separate = (other: AutoImport): boolean => (entry.scope === 'client' && other.scope === 'server') || (entry.scope === 'server' && other.scope === 'client')
	return scope.project.autoImports().some((other) => other.name === name && !other.componentType && !separate(other))
}

/** Un componente con un error de sintaxis que usa `name`: sus usos no se conocen. */
function checkBroken(scope: RenameScope, name: string): void {
	const { project } = scope
	if (!project.complete()) failure(t('Cannot rename: the project has too many files to review them all.'))
	const broken = project.componentSources().find(({ filename, source }) => project.componentError(filename) !== undefined && hasWord(source, name))
	if (broken) failure(t('Cannot rename: {0} has a syntax error and uses {1}. Fix it first.', relative(project.root, broken.filename).replaceAll('\\', '/'), name))
}

/** `{ greet }` conserva la propiedad al renombrar el valor y el valor al renombrar la propiedad. */
function shorthandAffixes(scope: RenameScope, location: ts.RenameLocation, property: boolean, name: string): { prefix: string; suffix: string } {
	const file = scope.project.service.getProgram()?.getSourceFile(location.fileName)
	const node = file && nodeAt(file, location.textSpan.start)
	if (location.prefixText || location.suffixText || !node || !ts.isShorthandPropertyAssignment(node.parent) || node.parent.name !== node) return { prefix: location.prefixText ?? '', suffix: location.suffixText ?? '' }
	return property ? { prefix: '', suffix: `: ${name}` } : { prefix: `${name}: `, suffix: '' }
}

/** Las ediciones de renombrar un símbolo, por URI. */
interface SymbolChanges {
	readonly changes: Record<string, TextEdit[]>
	/** Si faltan las de archivos que no son del proyecto. */
	readonly outside: boolean
	/** Si algún módulo lo usa por un autoimport, que la extensión de TypeScript no ve. */
	readonly autoImported: boolean
}

/** Las ediciones que propone TypeScript, sin comprobar que sean todas; `undefined` si no admite el renombrado. */
function symbolChanges(position: ProgramPosition, target: SymbolTarget, name: string | undefined, newName: string, pattern?: { start: number; end: number }): SymbolChanges | undefined {
	const { project } = position
	const { service } = project
	const info = service.getRenameInfo(target.starts[0]!.fileName, target.starts[0]!.offset, renamePreferences)
	if (!info.canRename) return undefined
	includeUsers(position, target, name)
	let locations = target.starts.flatMap(({ fileName, offset }) => service.findRenameLocations(fileName, offset, false, false, renamePreferences) ?? [])
	// A destructured name of `defineProps` is a local name: renaming it keeps the prop
	// (`{ label }` → `{ label: title }`), as in a JavaScript destructuring; the prop itself is
	// renamed from its declaration in the type.
	if (pattern) {
		const local = service.findRenameLocations(position.fileName, position.offset, false, false, aliasPreferences) ?? []
		const component = project.virtualEntry(position.fileName)
		const keeps = local.some((location) => {
			if (location.fileName !== position.fileName || !location.prefixText) return false
			const start = component?.toSource(location.textSpan.start)
			return start !== undefined && start >= pattern.start && start < pattern.end
		})
		if (keeps) locations = [...local]
	}
	const property = ((target.symbol?.flags ?? 0) & ts.SymbolFlags.Property) !== 0
	const changes: Record<string, TextEdit[]> = {}
	let outside = false
	let autoImported = false
	for (const location of locations) {
		if (!project.virtualEntry(location.fileName) && !project.owns(location.fileName)) {
			// Meeko writes the files of `.meeko/` again from the renamed sources.
			outside ||= !pathKey(location.fileName).startsWith(`${pathKey(join(project.root, '.meeko'))}/`)
			continue
		}
		autoImported ||= !project.virtualEntry(location.fileName) && generated(position, location.fileName, location.textSpan)
		const found = locationOf(position, location.fileName, location.textSpan)
		if (!found) continue
		const edits = (changes[found.uri] ??= [])
		if (edits.some(({ range }) => range.start.line === found.range.start.line && range.start.character === found.range.start.character)) continue
		const { prefix, suffix } = shorthandAffixes(position, location, property, name ?? '')
		edits.push({ range: found.range, newText: `${prefix}${newName}${suffix}` })
	}
	return { changes, outside, autoImported }
}

/** Renombra un símbolo en todo el proyecto y rechaza lo que lo dejaría a medias. */
function renameSymbol(position: ProgramPosition, target: SymbolTarget, name: string | undefined, newName: string, found: SymbolChanges | undefined): Record<string, TextEdit[]> | undefined {
	const { project } = position
	if (name !== undefined) checkSymbol(position, name, target)
	if (!found) return undefined
	const { changes, outside } = found
	if (name === undefined) return changes
	if (outside) return failure(t('Cannot rename {0}: it is declared outside this project, in a package or in generated code.', name))
	// Only a name that leaves its file can have uses in one that does not parse.
	if (Object.keys(changes).length > 1 || target.entry) checkBroken(position, name)
	const declared = new Set((target.origin?.declarations ?? []).map((declaration) => pathKey(declaration.getSourceFile().fileName)))
	const entry = target.entry ?? project.autoImports().find((item) => item.name === name && item.imported === name && !item.component && declared.has(pathKey(item.file)))
	if (!entry || newName === name) return changes
	if (!ts.isIdentifierStart(newName.codePointAt(0) ?? 0, ts.ScriptTarget.Latest) || !/^[\p{ID_Continue}$]+$/u.test(newName)) return failure(t('Cannot rename: {0} is not a valid name.', newName))
	if (takenAutoImport(position, entry, newName)) return failure(t('Cannot rename: another autoimport is already called {0}.', newName))
	const uris = new Set(Object.keys(changes))
	const collision = programFiles(project, (source) => hasWord(source, name) && hasWord(source, newName)).find(({ filename, file }) => uris.has(position.locate(filename)?.uri ?? '') && mentions(file, newName))
	return collision ? failure(t('Cannot rename: {0} already uses the name {1} for something else.', relative(project.root, collision.filename).replaceAll('\\', '/'), newName)) : changes
}

/** El archivo o la carpeta que hay que renombrar para que un componente se llame `newName`. */
function componentMove(scope: RenameScope, name: string, file: string, newName: string): FileMove {
	if (!/^[A-Z][A-Za-z0-9]*$/.test(newName)) return failure(t('Cannot rename: a component name starts with an uppercase letter and has only letters and numbers, not {0}.', newName))
	// `Layout/Index.meeko` is <Layout>: its folder gives the name.
	const folder = /^index$/i.test(basename(file, '.meeko')) && !name.endsWith('Index')
	const from = folder ? dirname(file) : file
	const segment = basename(from, '.meeko')
	const part = componentNamePart(segment)
	const prefix = name.slice(0, name.length - part.length)
	const rest = newName.slice(prefix.length)
	if (`${prefix}${part}` !== name || !newName.startsWith(prefix) || !/^[A-Z]/.test(rest)) return failure(t('Cannot rename: the name must start with {0}, which comes from the folder of the component. Move its file to change that part.', prefix))
	const separator = segment.includes('_') ? '_' : '-'
	const written = segment === part ? rest : rest.replace(/(?!^)(?=[A-Z])/g, separator).toLowerCase()
	const to = join(dirname(from), folder ? written : `${written}.meeko`)
	// On a case-insensitive disk, changing only the case finds the same file.
	if (existsSync(to) && to.toLowerCase() !== from.toLowerCase()) return failure(t('Cannot rename: {0} already exists.', relative(scope.project.root, to).replaceAll('\\', '/')))
	return { from, to }
}

/** El renombrado de un componente: su archivo, con las etiquetas y los imports de todo el proyecto. */
export interface ComponentRename {
	readonly move: FileMove
	readonly changes: FileMoveChanges['changes']
}

function renameComponent(scope: RenameScope, name: string, file: string, newName: string, capabilities: RenameCapabilities): ComponentRename {
	const { project } = scope
	checkComponent(scope, name, file, capabilities)
	const move = componentMove(scope, name, file, newName)
	const { changes, names, collisions, failure: problem } = fileMoveChanges(project, [move])
	if (problem !== undefined) return failure(t('Cannot rename: {0}', problem))
	if (names.get(name) !== newName) return failure(t('Cannot rename: the configuration of the project does not give the name {0} to {1}.', newName, relative(project.root, move.to).replaceAll('\\', '/')))
	for (const [old, next] of names) {
		checkBroken(scope, old)
		if (!names.has(next) && project.autoImports().some((entry) => entry.name === next && !entry.componentType)) return failure(t('Cannot rename: another autoimport is already called {0}.', next))
	}
	const [collision] = collisions
	if (collision) return failure(t('Cannot rename: {0} already uses the name {1} for something else.', relative(project.root, collision.filename).replaceAll('\\', '/'), collision.name))
	return { move, changes }
}

/** Una edición con el archivo renombrado al final: las de texto usan la ruta anterior. */
function componentEdit(scope: RenameScope, { move, changes }: ComponentRename): WorkspaceEdit {
	return { documentChanges: [...documentEdits(scope, changes), { kind: 'rename', oldUri: pathToFileURL(move.from).href, newUri: pathToFileURL(move.to).href }] }
}

/** Resultado de un renombrado, con el del componente si cambia un archivo. */
export interface RenameResult {
	readonly edit: WorkspaceEdit
	readonly component?: ComponentRename
}

/** Renombra lo que hay en una posición de un `.meeko`, con todos sus usos del proyecto. */
export function rename(base: FeatureContext, position: Position, newName: string, capabilities: RenameCapabilities): RenameResult | undefined {
	const { at, tag } = programPosition(base, position)
	if (tag?.builtin) return failure(t('Cannot rename <{0}>: it is a tag of Meeko.', tag.name))
	if (!at) return undefined
	const target = targetAt(at)
	if (target.kind === 'component') {
		if (target.name === newName) return { edit: { changes: {} } }
		const component = renameComponent(base, target.name, target.file, newName, capabilities)
		return { edit: componentEdit(base, component), component }
	}
	const pattern = at.fileName === base.component.virtualFilename ? definePropsPatternSpan(base.component.source, base.component.filename) : undefined
	const name = identifierAt(target.starts[0]!)?.text
	const changes = renameSymbol(at, target, name, newName, symbolChanges(at, target, name, newName, pattern))
	if (!changes) return undefined
	// The program has no closing tags: those of a component imported with this name change too.
	if (tag || base.component.componentTags?.length) {
		const edits = (changes[base.document.uri] ??= [])
		const opened = new Set(edits.map(({ range }) => base.document.offsetAt(range.start)))
		for (const { start, closeStart, name } of base.component.componentTags ?? []) {
			if (closeStart !== undefined && opened.has(start)) edits.push({ range: toRange(base.document, closeStart, closeStart + name.length), newText: newName })
		}
		if (!edits.length) delete changes[base.document.uri]
	}
	return { edit: { changes } }
}

const inComponent = (uri: string): boolean => uri.endsWith('.meeko')

/**
 * Las referencias de lo que hay en una posición de un módulo que TypeScript no da: las de los
 * `.meeko` y las de otros módulos a los que el nombre llega de otra forma. Desde la declaración o un
 * import explícito, TypeScript no ve los usos por autoimport. Desde uno de ellos ve los demás, por el
 * global que declara `.meeko/types/`, pero no la declaración ni los imports explícitos.
 */
export function scriptReferences(position: ProgramPosition, includeDeclaration: boolean): Location[] {
	const target = targetAt(position)
	const seen: UseOrigin = target.kind === 'component' || target.entry ? 'autoimport' : 'import'
	return locationsOf(referencesOf(position, target, includeDeclaration).filter(({ uri, origin }) => inComponent(uri) || origin !== seen))
}

/**
 * Renombra lo que hay en una posición de un módulo, con todos sus usos. `undefined` sólo si el
 * renombrado de TypeScript sería completo: no cambia ningún `.meeko` y ningún módulo usa el nombre
 * por un autoimport.
 */
export function scriptRename(position: ProgramPosition, newName: string, capabilities: RenameCapabilities): RenameResult | undefined {
	const target = targetAt(position)
	if (target.kind === 'component') {
		const component = renameComponent(position, target.name, target.file, newName, capabilities)
		return { edit: componentEdit(position, component), component }
	}
	const name = identifierAt(target.starts[0]!)?.text
	const found = symbolChanges(position, target, name, newName)
	if (!found || !(found.autoImported || Object.keys(found.changes).some(inComponent))) return undefined
	const changes = renameSymbol(position, target, name, newName, found)
	return changes && { edit: { changes } }
}
