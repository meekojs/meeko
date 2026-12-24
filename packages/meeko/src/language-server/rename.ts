import type { Location, Position, Range, TextEdit, WorkspaceEdit } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { LSPErrorCodes, ResponseError } from 'vscode-languageserver/node'

import type { AutoImport } from '../autoimports/registry'
import type { SfcSection } from '../compiler/parser/sfc'
import type { UseOrigin } from './component-uses'
import type { FeatureContext } from './features'
import type { FileMove, FileMoveChanges } from './file-rename'
import type { MeekoProject } from './project'
import type { NamePlace, TemplateName } from './template-names'

import { componentNamePart } from '../autoimports/registry'
import { parseSfc } from '../compiler/parser/sfc'
import { componentNames, componentUses, programFiles, resolveSpecifier, valueSymbol, writtenSpecifiers } from './component-uses'
import { documentEdits, fileMoveChanges, mentions, textEdits } from './file-rename'
import { t } from './l10n'
import { declaredOffset, declaredRange, locationOf, pathIn, sourceRange, toRange } from './locations'
import { serverVirtualFilenameOf, virtualFilenameOf } from './model'
import { pathKey } from './project'
import { nodeAt } from './reactivity'
import { copiedOffset, newNameProblem, templateNameAt, templateNamePlaces, writtenWords } from './template-names'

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
type Target = { readonly kind: 'component'; readonly name: string; readonly file: string } | SymbolTarget | TemplateName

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

/** Si un archivo es del proyecto; el de un documento virtual, el de su componente. */
const ownsFile = (project: MeekoProject, fileName: string): boolean => project.owns(project.virtualEntry(fileName)?.filename ?? fileName)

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

/**
 * El otro lado de una prop cuyo tipo se escribe dentro de `defineProps<{ … }>()`: TypeScript no
 * relaciona esa declaración con la de la copia, a la que llevan los atributos de las etiquetas.
 */
function propCounterparts(position: ProgramPosition, checker: ts.TypeChecker, node: ts.Identifier, symbol: ts.Symbol): ProgramPosition[] {
	const { parent } = node
	const property = ts.isPropertyAssignment(parent) && parent.name === node ? checker.getContextualType(parent.parent)?.getProperty(node.text) : symbol
	return (property?.declarations ?? []).flatMap((declaration) => {
		const file = declaration.getSourceFile()
		if (!(ts.isPropertySignature(declaration) || ts.isMethodSignature(declaration)) || !position.project.virtualEntry(file.fileName)) return []
		const offset = copiedOffset(file, declaration.name.getStart(file))
		return offset === undefined ? [] : [{ ...position, fileName: file.fileName, offset }]
	})
}

/** Qué nombra una posición. Un autoimport lleva a su declaración: su import no está en el archivo. */
function targetAt(position: ProgramPosition): Target {
	return templateNameAt(position.project, position) ?? symbolAt(position)
}

function symbolAt(position: ProgramPosition): Exclude<Target, TemplateName> {
	const { project } = position
	const node = identifierAt(position)
	const checker = project.service.getProgram()?.getTypeChecker()
	const symbol = node && checker && valueSymbol(checker, node)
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
	return { ...local, starts: [position, ...(counterpart ? [counterpart] : propCounterparts(position, checker, node, symbol))] }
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

/** La declaración de lo que nombra una posición, que es la misma en todos los proyectos que lo comparten. */
export function declarationAt(position: ProgramPosition | undefined): string | undefined {
	const target = position && targetAt(position)
	if (!target) return undefined
	if (target.kind === 'component') return pathKey(target.file)
	if (target.kind !== 'symbol') return [...target.keys].sort()[0]
	const declaration = target.origin?.declarations?.[0]
	const name = declaration && (ts.getNameOfDeclaration(declaration) ?? declaration)
	const location = name && locationOf(position, name.getSourceFile().fileName, ts.createTextSpanFromBounds(name.getStart(), name.getEnd()))
	return location && `${location.uri}:${JSON.stringify(location.range.start)}`
}

/** Añade al programa los módulos que pueden usar un símbolo; lo que declara un `.meeko` no se importa por su nombre. */
function includeUsers(position: ProgramPosition, { origin }: SymbolTarget, name: string | undefined): void {
	const { project } = position
	if (name !== undefined && origin?.declarations?.some((declaration) => !project.virtualEntry(declaration.getSourceFile().fileName))) project.includeModules((text) => hasWord(text, name))
}

/** Las referencias de un símbolo o un componente en todo el proyecto. */
function referencesOf(position: ProgramPosition, found: Target, includeDeclaration: boolean): Reference[] {
	const { project } = position
	// A name that no component of the project declares has the references of TypeScript.
	const target = 'owners' in found && !found.owners.length ? symbolAt(position) : found
	const component = target.kind === 'component' ? target.file : target.kind === 'symbol' ? importedComponent(position, target.symbol) : undefined
	if (component !== undefined || target.kind === 'component') return componentReferences(position, component!, includeDeclaration)
	// Looking for the places first adds to the program the modules that write the name.
	const places = target.kind === 'symbol' ? [] : placeReferences(position, templateNamePlaces(project, target).places, includeDeclaration)
	if (target.kind === 'symbol') includeUsers(position, target, identifierAt(target.starts[0]!)?.text)
	const symbols = target.starts.flatMap(({ fileName, offset }) => project.service.findReferences(fileName, offset) ?? [])
	const declarations = new Set(symbols.map((symbol) => `${symbol.definition.fileName}:${symbol.definition.textSpan.start}`))
	return dedupe([
		...symbols.flatMap(({ definition, references }) => {
			// TypeScript groups the uses of an import under it.
			const origin = generated(position, definition.fileName, definition.textSpan) ? 'autoimport' : 'import'
			return references
				.filter((reference) => includeDeclaration || (!reference.isDefinition && !declarations.has(`${reference.fileName}:${reference.textSpan.start}`)))
				.flatMap((reference) => {
					const location = locationOf(position, reference.fileName, reference.textSpan) ?? eventAttribute(position, reference)
					return location ? [{ uri: location.uri, range: location.range, origin } as const] : []
				})
		}),
		...places,
	])
}

function placeReferences(scope: RenameScope, places: readonly NamePlace[], includeDeclaration: boolean): Reference[] {
	return places.flatMap(({ filename, start, end, declaration }) => {
		const located = includeDeclaration || !declaration ? scope.locate(filename) : undefined
		return located ? [{ uri: located.uri, range: toRange(located.document, start, end), origin: 'text' } as const] : []
	})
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
export function programPosition(base: FeatureContext, position: Position): { readonly at?: ProgramPosition; readonly tag?: { readonly name: string; readonly start: number; readonly file?: string | undefined; readonly builtin: boolean } } {
	const offset = base.document.offsetAt(position)
	for (const tag of base.component.componentTags ?? []) {
		const start = [tag.start, tag.closeStart].find((item) => item !== undefined && offset >= item && offset <= item + tag.name.length)
		if (start === undefined) continue
		// The closing tag is not in the program: it stands for the opening one.
		const generatedStart = base.component.toGenerated(tag.start)
		return { ...(generatedStart === undefined ? {} : { at: { ...base, fileName: base.component.virtualFilename, offset: generatedStart } }), tag: { name: tag.name, start, file: tag.file, builtin: tag.builtin !== undefined } }
	}
	const ref = base.component.refNames?.find((item) => offset >= item.sourceStart && offset <= item.sourceEnd)
	if (ref) return { at: { ...base, fileName: base.component.virtualFilename, offset: ref.generatedStart } }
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
	if (declarations.length && !declarations.some((file) => ownsFile(scope.project, file))) failure(t('Cannot rename {0}: it is declared outside this project, in a package or in generated code.', name))
	if (entry && entry.imported !== entry.name) failure(t('Cannot rename {0}: a module of the project registers this name for {1}. Change it there.', name, entry.imported))
}

/** Rechaza un componente a medio escribir: su modelo es el del texto completado, y tras un error en una expresión TypeScript no entiende el resto. */
function checkFinished(base: FeatureContext): void {
	const { project } = base
	const { filename } = base.component
	const program = project.service.getProgram()
	const broken = [virtualFilenameOf(filename), serverVirtualFilenameOf(filename)].some((file) => {
		const source = program?.getSourceFile(file)
		return source !== undefined && program!.getSyntacticDiagnostics(source).length > 0
	})
	if (broken || project.componentError(filename) !== undefined) failure(t('Cannot rename: {0} has a syntax error. Fix it first.', pathIn(base, filename)))
}

/** El sitio de un nombre de la plantilla en una posición; `undefined` si el de TypeScript basta. Rechaza un nombre que no se puede renombrar entero. */
function placeAt(base: FeatureContext, position: Position, target: TemplateName): NamePlace | undefined {
	if (target.problem !== undefined) failure(target.problem)
	const { places, problem } = templateNamePlaces(base.project, target, base.component.filename)
	if (problem !== undefined) failure(problem)
	const offset = base.document.offsetAt(position)
	return places.find(({ start, end }) => offset >= start && offset <= end)
}

/** Lo que se puede renombrar en una posición, o un error si el resultado quedaría a medias. */
export function prepareRename(base: FeatureContext, position: Position, capabilities: RenameCapabilities): { range: Range; placeholder: string } | undefined {
	checkFinished(base)
	const { at, tag } = programPosition(base, position)
	if (tag?.builtin) return failure(t('Cannot rename <{0}>: it is a tag of Meeko.', tag.name))
	if (!at) return undefined
	const target = targetAt(at)
	const node = identifierAt(at)
	if (target.kind === 'component') checkComponent(base, target.name, target.file, capabilities)
	else if (target.kind !== 'symbol') {
		const place = placeAt(base, position, target)
		if (place) return { range: toRange(base.document, place.start, place.end), placeholder: base.document.getText().slice(place.start, place.end) }
	} else if (node) checkSymbol(base, node.text, target)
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

/**
 * Rechaza un archivo con un error de sintaxis que usa `name`, escrito de alguna de las formas `words`:
 * sus usos no se conocen. También el de una expresión o el del script, tras el que TypeScript no
 * entiende el resto del archivo.
 */
function checkBroken(scope: RenameScope, name: string, words: readonly string[] = [name]): void {
	const { project } = scope
	if (!project.complete()) failure(t('Cannot rename: the project has too many files to review them all.'))
	const writes = (source: string): boolean => words.some((word) => hasWord(source, word))
	const files = programFiles(project, writes)
	const program = project.service.getProgram()
	const broken = project.componentSources().find(({ filename, source }) => project.componentError(filename) !== undefined && writes(source)) ?? files.find(({ file, inProgram }) => inProgram && program?.getSyntacticDiagnostics(file).length)
	if (broken) failure(t('Cannot rename: {0} has a syntax error and uses {1}. Fix it first.', pathIn(scope, broken.filename), name))
}

/** Si otros archivos pueden usar un símbolo sin importarlo por su nombre: es de un tipo o de lo que exporta su módulo. */
function leavesFile(project: MeekoProject, { origin }: SymbolTarget): boolean {
	if (((origin?.flags ?? 0) & memberFlags) === 0) return false
	return (origin?.declarations ?? []).some((declaration) => {
		if (project.virtualEntry(declaration.getSourceFile().fileName)) return ts.isPropertySignature(declaration) || ts.isMethodSignature(declaration)
		return ts.findAncestor(declaration, (node) => ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword) ?? false)) !== undefined
	})
}

/** `{ greet }` conserva la propiedad al renombrar el valor y el valor al renombrar la propiedad. */
function shorthandAffixes(program: ts.Program | undefined, location: ts.RenameLocation, property: boolean, name: string): { prefix: string; suffix: string } {
	const file = program?.getSourceFile(location.fileName)
	const node = file && nodeAt(file, location.textSpan.start)
	if (location.prefixText || location.suffixText || !node || !ts.isShorthandPropertyAssignment(node.parent) || node.parent.name !== node) return { prefix: location.prefixText ?? '', suffix: location.suffixText ?? '' }
	return property ? { prefix: '', suffix: `: ${name}` } : { prefix: `${name}: `, suffix: '' }
}

/** Las ediciones de renombrar un símbolo, por URI. */
interface SymbolChanges {
	readonly changes: Record<string, TextEdit[]>
	/** Si faltan las de archivos que no son del proyecto. */
	readonly outside: boolean
	/** Si cambia algún módulo que la extensión de TypeScript no ve: usa el nombre por un autoimport o es JavaScript. */
	readonly unseen: boolean
}

/** Si un módulo del programa exporta un símbolo con un nombre, también cuando lo toma de otro módulo. */
function exportsSymbol(project: MeekoProject, filename: string, name: string, origin: ts.Symbol | undefined): boolean {
	const program = project.service.getProgram()
	const checker = program?.getTypeChecker()
	const file = program?.getSourceFile(filename.replaceAll('\\', '/'))
	const module = file && checker?.getSymbolAtLocation(file)
	const found = module && checker?.getExportsOfModule(module).find((item) => item.name === name)
	const symbol = found && found.flags & ts.SymbolFlags.Alias ? checker?.getAliasedSymbol(found) : found
	// By declaration: adding modules to the program makes another checker, with other symbols.
	return symbol?.declarations?.some((declaration) => origin?.declarations?.includes(declaration)) ?? false
}

/**
 * Las ediciones de los módulos JavaScript que importan un símbolo por su nombre. TypeScript no los
 * analiza sin `allowJs`, así que cada import conserva su nombre local: `{ greet }` pasa a
 * `{ hello as greet }`. Rechaza un uso que no nombra lo que importa, como `utils.greet`.
 */
function javaScriptEdits(position: ProgramPosition, { origin }: SymbolTarget, name: string, newName: string): { readonly filename: string; readonly start: number; readonly end: number; readonly text: string }[] {
	const { project } = position
	const files = programFiles(
		project,
		(source, filename) => /\.[cm]?jsx?$/.test(filename) && hasWord(source, name),
		() => false,
	)
	const imports = files
		.filter(({ inProgram }) => !inProgram)
		.flatMap((entry) =>
			writtenSpecifiers(entry).flatMap(({ node, text }) => {
				const file = resolveSpecifier(project, entry.filename, text)?.file
				return file ? [{ entry, parent: node.parent, file }] : []
			}),
		)
	if (!imports.length) return []
	const modules = new Set(imports.map(({ file }) => pathKey(file)))
	project.includeModules((_, file) => modules.has(pathKey(file)))
	return imports.flatMap(({ entry, parent, file }) => {
		if (!exportsSymbol(project, file, name, origin)) return []
		// `import "./greet"` names nothing.
		if (ts.isImportDeclaration(parent) && !parent.importClause?.namedBindings) return []
		const named = ts.isImportDeclaration(parent) ? parent.importClause?.namedBindings : ts.isExportDeclaration(parent) ? parent.exportClause : undefined
		if (!named || !(ts.isNamedImports(named) || ts.isNamedExports(named))) return failure(t('Cannot rename: {0} uses {1} through its module, and that use cannot be changed in JavaScript. Import it there by its name first.', pathIn(position, entry.filename), name))
		return [...named.elements].flatMap((element) => {
			const imported = element.propertyName ?? element.name
			const text = element.propertyName ? newName : `${newName} as ${name}`
			return imported.text === name ? [{ filename: entry.filename, start: imported.getStart(entry.file), end: imported.getEnd(), text }] : []
		})
	})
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
	const found = locationChanges(position, locations, ((target.symbol?.flags ?? 0) & ts.SymbolFlags.Property) !== 0, name ?? '', newName)
	let { unseen } = found
	for (const { filename, ...change } of name === undefined ? [] : javaScriptEdits(position, target, name, newName)) {
		const edits = textEdits(position, filename, [change])
		if (!edits) continue
		unseen = true
		found.changes[edits.uri] = [...(found.changes[edits.uri] ?? []), ...edits.edits]
	}
	return { ...found, unseen }
}

/** El `on:save` que escribe una prop `onSave` en una etiqueta: su mapa separa `on` y `Save`. */
function eventAttribute(scope: RenameScope, { fileName, textSpan }: ts.DocumentSpan): (Location & { readonly event: true }) | undefined {
	const component = scope.project.virtualEntry(fileName)
	const range = component && sourceRange(component, textSpan.start, 2)
	const located = range && component.source.startsWith('on:', range[0]) ? scope.locate(component.filename) : undefined
	return located && { uri: located.uri, range: toRange(located.document, range![0], range![0] + textSpan.length + 1), event: true }
}

/** Las ediciones de unos sitios que da TypeScript. */
function locationChanges(position: ProgramPosition, locations: readonly ts.RenameLocation[], property: boolean, name: string, newName: string): SymbolChanges {
	const { project } = position
	// Asking for it checks every file of the program again.
	const program = project.service.getProgram()
	const changes: Record<string, TextEdit[]> = {}
	const starts = new Set<string>()
	let outside = false
	let unseen = false
	for (const location of locations) {
		if (!ownsFile(project, location.fileName)) {
			// Meeko writes the files of `.meeko/` again from the renamed sources.
			outside ||= !pathKey(location.fileName).startsWith(`${pathKey(join(project.root, '.meeko'))}/`)
			continue
		}
		unseen ||= !project.virtualEntry(location.fileName) && generated(position, location.fileName, location.textSpan)
		const found = locationOf(position, location.fileName, location.textSpan) ?? eventAttribute(position, location)
		if (!found) continue
		const edits = (changes[found.uri] ??= [])
		const start = `${found.uri}:${found.range.start.line}:${found.range.start.character}`
		if (starts.has(start)) continue
		starts.add(start)
		const { prefix, suffix } = shorthandAffixes(program, location, property, name)
		// `on:save` sets the prop `onSave`.
		const event = 'event' in found ? (/^on[A-Z]/.test(newName) ? `on:${newName.charAt(2).toLowerCase()}${newName.slice(3)}` : `bind:${newName}`) : undefined
		edits.push({ range: found.range, newText: event ?? `${prefix}${newName}${suffix}` })
	}
	return { changes, outside, unseen }
}

/** Si un texto puede ser el nombre de una variable o, con `member`, el de una propiedad: `class` sólo es lo segundo. */
function validName(text: string, member: boolean): boolean {
	const { Identifier, FirstKeyword, LastKeyword, LastFutureReservedWord, AwaitKeyword, UndefinedKeyword } = ts.SyntaxKind
	const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, text)
	const kind = scanner.scan()
	if (scanner.getTokenEnd() !== text.length || !(kind === Identifier || (kind >= FirstKeyword && kind <= LastKeyword))) return false
	return member || (kind === Identifier ? !/^(?:arguments|eval)$/.test(text) : kind > LastFutureReservedWord && kind !== AwaitKeyword && kind !== UndefinedKeyword)
}

const memberFlags = ts.SymbolFlags.Property | ts.SymbolFlags.Method | ts.SymbolFlags.Accessor | ts.SymbolFlags.EnumMember

/** El texto de una posición, si TypeScript lo relaciona con uno que nombra un evento, un modelo o un snippet. */
function nameTextAt({ project, fileName, offset }: ProgramPosition): string | undefined {
	const program = project.service.getProgram()
	for (const location of project.service.findRenameLocations(fileName, offset, false, false, renamePreferences) ?? []) {
		if (templateNameAt(project, { fileName: location.fileName, offset: location.textSpan.start })) return program?.getSourceFile(location.fileName)?.text.substr(location.textSpan.start, location.textSpan.length)
	}
	return undefined
}

/** Renombra un símbolo en todo el proyecto y rechaza lo que lo dejaría a medias. */
function renameSymbol(position: ProgramPosition, target: SymbolTarget, name: string | undefined, newName: string, found: SymbolChanges | undefined): Record<string, TextEdit[]> | undefined {
	const { project } = position
	if (name !== undefined) checkSymbol(position, name, target)
	if (!found) return undefined
	const { changes, outside } = found
	if (name === undefined) {
		// TypeScript relates the texts of a type, but not with the event or the snippet that some of them name.
		const text = nameTextAt(position)
		if (text !== undefined) failure(t('Cannot rename {0} from this type: it also names an event, a model or a snippet. Rename it where a component declares it.', text))
		return changes
	}
	if (!validName(newName, ((target.origin?.flags ?? 0) & memberFlags) !== 0)) return failure(t('Cannot rename: {0} is not a valid name.', newName))
	if (outside) return failure(t('Cannot rename {0}: it is declared outside this project, in a package or in generated code.', name))
	const entry = target.entry ?? project.autoImports().find((item) => item.name === name && item.imported === name && !item.component && exportsSymbol(project, item.file, name, target.origin))
	// Only a name that leaves its file can have uses in one that does not parse.
	if (Object.keys(changes).length > 1 || entry || leavesFile(project, target)) checkBroken(position, name)
	if (!entry || newName === name) return changes
	if (takenAutoImport(position, entry, newName)) return failure(t('Cannot rename: another autoimport is already called {0}.', newName))
	const uris = new Set(Object.keys(changes))
	const collision = programFiles(project, (source) => hasWord(source, name) && hasWord(source, newName)).find(({ filename, file }) => uris.has(position.locate(filename)?.uri ?? '') && mentions(file, newName))
	return collision ? failure(t('Cannot rename: {0} already uses the name {1} for something else.', pathIn(position, collision.filename), newName)) : changes
}

/** El nombre nuevo de una declaración, escrito en `place`: `Save` de `bind:onSave` es el evento `save`. */
function declaredName({ name }: TemplateName, written: string, place: NamePlace | undefined): string {
	return place?.capital && !/^[A-Z]/.test(name) ? `${written.charAt(0).toLowerCase()}${written.slice(1)}` : written
}

/** Renombra lo que nombra una posición, si no es un componente. */
function renameTarget(position: ProgramPosition, target: Target, newName: string): Record<string, TextEdit[]> | undefined {
	if (target.kind === 'component') return undefined
	if (target.kind !== 'symbol') return renameTemplateName(position, target, newName)
	const name = identifierAt(target.starts[0]!)?.text
	return renameSymbol(position, target, name, newName, symbolChanges(position, target, name, newName))
}

/** Renombra un nombre que comparten el script y la plantilla. */
function renameTemplateName(position: ProgramPosition, target: TemplateName, newName: string): Record<string, TextEdit[]> {
	const { project } = position
	const { name } = target
	if (target.problem !== undefined) return failure(target.problem)
	const invalid = newNameProblem(project, target, newName)
	if (invalid !== undefined) return failure(invalid)
	if (target.kind !== 'ref') checkBroken(position, name, writtenWords(target))
	const { places, problem } = templateNamePlaces(project, target)
	if (problem !== undefined) return failure(problem)
	const locations = target.starts.flatMap(({ fileName, offset }) => project.service.findRenameLocations(fileName, offset, false, false, renamePreferences) ?? [])
	const { changes, outside } = locationChanges(position, locations, true, name, newName)
	if (outside) return failure(t('Cannot rename {0}: it is declared outside this project, in a package or in generated code.', name))
	for (const { filename, start, end, capital } of places) {
		const text = capital ? `${newName.charAt(0).toUpperCase()}${newName.slice(1)}` : newName
		const found = textEdits(position, filename, [{ start, end, text }])
		if (!found) continue
		const [edit] = found.edits
		const edits = (changes[found.uri] ??= [])
		if (!edits.some(({ range }) => range.start.line === edit!.range.start.line && range.start.character === edit!.range.start.character)) edits.push(edit!)
	}
	return changes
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
	if (existsSync(to) && to.toLowerCase() !== from.toLowerCase()) return failure(t('Cannot rename: {0} already exists.', pathIn(scope, to)))
	return { from, to }
}

/** El renombrado de un componente: su archivo, con las etiquetas y los imports de todo el proyecto. */
export interface ComponentRename {
	readonly move: FileMove
	readonly changes: FileMoveChanges['changes']
}

function renameComponent(scope: RenameScope, name: string, file: string, newName: string, capabilities: RenameCapabilities): ComponentRename {
	checkComponent(scope, name, file, capabilities)
	const move = componentMove(scope, name, file, newName)
	return { move, changes: movedComponentChanges(scope, move, [name, newName]) }
}

/** Lo que cambia en un proyecto al mover un componente, que en él puede tener otro nombre si no se da `renamed`. */
function movedComponentChanges(scope: RenameScope, move: FileMove, renamed?: readonly [name: string, newName: string]): FileMoveChanges['changes'] {
	const { project } = scope
	const { changes, names, collisions, lost, failure: problem } = fileMoveChanges(project, [move])
	if (problem !== undefined) return failure(t('Cannot rename: {0}', problem))
	if (lost.length) return failure(t('Cannot rename <{0}>: {1} already has another component called {2}.', lost[0]!, pathIn(scope, project.root) || project.root, basename(move.to, '.meeko')))
	if (renamed && names.get(renamed[0]) !== renamed[1]) return failure(t('Cannot rename: the configuration of the project does not give the name {0} to {1}.', renamed[1], pathIn(scope, move.to)))
	for (const [old, next] of names) {
		checkBroken(scope, old)
		if (!names.has(next) && project.autoImports().some((entry) => entry.name === next && !entry.componentType)) return failure(t('Cannot rename: another autoimport is already called {0}.', next))
	}
	const [collision] = collisions
	if (collision) return failure(t('Cannot rename: {0} already uses the name {1} for something else.', pathIn(scope, collision.filename), collision.name))
	return changes
}

/** Un nombre que otros paquetes pueden usar, con su declaración. */
export interface SharedName {
	readonly name: string
	/** Los textos que tiene un archivo que lo usa. */
	readonly words: readonly string[]
	/** El archivo que lo declara; de un componente, él mismo. */
	readonly filename: string
	/** Dónde empieza en el archivo; falta en un componente, que se llama como su archivo. */
	readonly start?: number
	/** Si es de una propiedad, una prop o un evento: se usa sin importarlo por su nombre. */
	readonly member: boolean
}

/** Lo que nombra una posición, si puede usarlo otro paquete: un componente, un export o un miembro. */
export function sharedNameAt(position: ProgramPosition): SharedName | undefined {
	const { project } = position
	const target = targetAt(position)
	if (target.kind === 'component') return project.owns(target.file) ? sharedComponent(position, target.file) : undefined
	if (target.kind === 'ref' || (target.kind !== 'symbol' && target.problem !== undefined)) return undefined
	const name = target.kind === 'symbol' ? target.origin?.name : target.name
	const declared = target.kind === 'symbol' ? (target.origin?.declarations ?? []).flatMap((declaration) => ts.getNameOfDeclaration(declaration) ?? []).map((node) => ({ fileName: node.getSourceFile().fileName, offset: node.getStart() })) : target.starts
	// A copy that Meeko writes of a declaration is not in the text.
	const location = name === undefined ? undefined : declared.map(({ fileName, offset }) => locationOf(position, fileName, { start: offset, length: name.length })).find((item) => item !== undefined)
	const filename = location && fileURLToPath(location.uri)
	if (!filename || !project.owns(filename)) return declaredModel(position, target)
	const member = target.kind !== 'symbol' || ((target.origin?.flags ?? 0) & memberFlags) !== 0
	if (!member && !exportsSymbol(project, filename, name!, target.kind === 'symbol' ? target.origin : undefined)) return undefined
	const document = position.locate(filename)?.document
	return document && { name: name!, words: target.kind === 'symbol' ? [name!] : writtenWords(target), filename, start: document.offsetAt(location.range.start), member }
}

/** Un modelo no tiene más declaración en el texto que su `defineModel('nombre')`. */
function declaredModel({ project }: RenameScope, target: Target): SharedName | undefined {
	if (target.kind !== 'model') return undefined
	const place = templateNamePlaces(project, target).places.find(({ declaration, filename }) => declaration && project.owns(filename))
	return place && { name: target.name, words: writtenWords(target), filename: place.filename, start: place.start, member: true }
}

/** Si un archivo puede usar un nombre compartido. El de un componente puede llevar un prefijo en otra aplicación. */
export function writesName({ start, words }: SharedName, text: string): boolean {
	return words.some((word) => (start === undefined ? text.includes(word) : hasWord(text, word)))
}

/** Un componente de un proyecto, como lo pueden usar otros paquetes. */
export function sharedComponent({ project }: RenameScope, file: string): SharedName {
	const names = [...componentNames(project, file).keys()]
	return { name: names[0] ?? basename(file, '.meeko'), words: [...names, basename(file, '.meeko')], filename: file, member: false }
}

/** La posición de un nombre compartido en el programa de otro proyecto que tiene su archivo. */
function sharedPosition(scope: RenameScope, { filename, start }: SharedName): ProgramPosition | undefined {
	const { project } = scope
	const located = start === undefined ? undefined : scope.locate(filename)
	if (!located) return undefined
	if (!filename.endsWith('.meeko')) return modulePosition(scope, filename, start!)
	const component = project.component(filename)
	return component && programPosition({ ...scope, component, document: located.document }, located.document.positionAt(start!)).at
}

/** La posición en el programa de una de un módulo. */
export function modulePosition({ project, locate }: RenameScope, filename: string, offset: number): ProgramPosition {
	project.includeModules((_, file) => pathKey(file) === pathKey(filename))
	// Reading the program first: it tells how many characters the autoimports add.
	project.service.getProgram()
	return { project, locate, fileName: filename.replaceAll('\\', '/'), offset: offset + project.autoImportOffset(filename) }
}

/** Si un import o un `export … from` trae un nombre, también con todo el módulo. */
function bringsName({ parent }: ts.Node, name: string): boolean {
	if (!ts.isImportDeclaration(parent) && !ts.isExportDeclaration(parent)) return true
	const clause = ts.isImportDeclaration(parent) ? parent.importClause?.namedBindings : (parent.exportClause ?? parent)
	return clause !== undefined && (!(ts.isNamedImports(clause) || ts.isNamedExports(clause)) || clause.elements.some((element) => (element.propertyName ?? element.name).text === name))
}

/** Un paquete cuyos nombres usan otros. */
export interface SharedPackage {
	readonly root: string
	/** Los nombres con los que se importan él y los paquetes que lo alcanzan. */
	readonly names: ReadonlySet<string>
	/** Si el código de un archivo lo pueden usar a su vez otros paquetes. */
	readonly republished: (filename: string) => boolean
}

/** Rechaza un import del paquete, o de uno por el que se llega a él, que no lleva a su código y por tanto no se puede seguir ni cambiar. */
function checkPackageImports(scope: RenameScope, shared: SharedName, { root, names, republished }: SharedPackage): void {
	const { project } = scope
	const component = shared.start === undefined ? basename(shared.filename) : undefined
	const inside = (filename: string): boolean => pathKey(filename).startsWith(`${pathKey(root)}/`)
	const nameOf = (specifier: string): string | undefined => [...names].find((name) => specifier === name || specifier.startsWith(`${name}/`))
	const modules = new Set(project.moduleFiles().map(pathKey))
	// A member arrives with any value, also to a file that gets it from another one of its package.
	const files = programFiles(
		project,
		(source, filename) => !inside(filename) && [...names].some((name) => source.includes(name)) && (shared.member || writesName(shared, source)),
		() => false,
	)
	for (const entry of files) {
		for (const { node, text } of writtenSpecifiers(entry)) {
			const name = nameOf(text)
			if (name === undefined || (component === undefined ? !shared.member && !bringsName(node, shared.name) : !text.endsWith(`/${component}`))) continue
			const file = project.resolveModule(text, entry.filename)
			// An installed copy of the package is other code.
			if (file !== undefined && /[\\/]node_modules[\\/]/.test(file)) continue
			const relative = pathIn(scope, entry.filename)
			const source = file !== undefined && (modules.has(pathKey(file)) || project.virtualEntry(file) !== undefined)
			if (component !== undefined || (source && /\.[cm]?jsx?$/.test(entry.filename) && inside(file) && writesName(shared, entry.source))) failure(t('Cannot rename {0}: {1} imports it from {2}, and the editor cannot change that import.', shared.name, relative, name))
			if (!source) failure(t('Cannot rename {0}: {1} imports it from {2}, which does not lead to its source code.', shared.name, relative, name))
			if (!shared.member && ts.isExportDeclaration(node.parent) && republished(entry.filename)) failure(t('Cannot rename {0}: {1} exports it again for other packages.', shared.name, relative))
		}
	}
}

/** Renombra en un proyecto un nombre que declara un paquete suyo, con todos sus usos; `move` es el del archivo de un componente. */
export function renameShared(scope: RenameScope, shared: SharedName, from: SharedPackage, newName: string, move: FileMove | undefined): WorkspaceEdit {
	checkPackageImports(scope, shared, from)
	if (move) return { documentChanges: documentEdits(scope, movedComponentChanges(scope, move)) }
	const position = sharedPosition(scope, shared)
	const changes = position && renameTarget(position, targetAt(position), newName)
	return changes ? { changes } : failure(t('Cannot rename {0}: its uses in {1} are not known.', shared.name, pathIn(scope, scope.project.root) || scope.project.root))
}

/** Las referencias en un proyecto de un nombre que declara un paquete suyo. Con `script`, sólo las que no da TypeScript. */
export function referencesToShared(scope: RenameScope, shared: SharedName, includeDeclaration: boolean, script: boolean): Location[] {
	const position = sharedPosition(scope, shared)
	const found = position ? referencesOf(position, targetAt(position), includeDeclaration) : shared.start === undefined ? componentReferences(scope, shared.filename, includeDeclaration) : []
	return locationsOf(found.filter(({ uri, origin }) => !script || inComponent(uri) || origin !== 'import'))
}

/** Une dos ediciones sin repetir un cambio; las operaciones de archivos quedan al final. */
export function mergeEdits(left: WorkspaceEdit, right: WorkspaceEdit): WorkspaceEdit {
	const files = new Map<string, { version: number | null; edits: TextEdit[] }>()
	const add = (uri: string, version: number | null, edits: readonly TextEdit[]): void => {
		const file = files.get(uri) ?? { version, edits: [] }
		files.set(uri, file)
		for (const edit of edits) if (!file.edits.some(({ range }) => JSON.stringify(range) === JSON.stringify(edit.range))) file.edits.push(edit)
	}
	const operations = [left, right].flatMap(({ changes, documentChanges }) => {
		for (const [uri, edits] of Object.entries(changes ?? {})) add(uri, null, edits)
		return (documentChanges ?? []).filter((change) => {
			if (!('textDocument' in change)) return true
			add(change.textDocument.uri, change.textDocument.version, change.edits as TextEdit[])
			return false
		})
	})
	if (!left.documentChanges) return { changes: Object.fromEntries([...files].map(([uri, { edits }]) => [uri, edits])) }
	return { documentChanges: [...[...files].map(([uri, { version, edits }]) => ({ textDocument: { uri, version }, edits })), ...operations] }
}

/** Una edición con el archivo renombrado al final: las de texto usan la ruta anterior. */
function componentEdit(scope: RenameScope, { move, changes }: ComponentRename): WorkspaceEdit {
	return { documentChanges: [...documentEdits(scope, changes), { kind: 'rename', oldUri: pathToFileURL(move.from).href, newUri: pathToFileURL(move.to).href }] }
}

/** Resultado de un renombrado, con el del componente si cambia un archivo. */
export interface RenameResult {
	readonly edit: WorkspaceEdit
	readonly component?: ComponentRename
	/** El nombre nuevo de la declaración, si la posición lo escribe de otra forma. */
	readonly newName?: string
}

/** Renombra lo que hay en una posición de un `.meeko`, con todos sus usos del proyecto. */
export function rename(base: FeatureContext, position: Position, newName: string, capabilities: RenameCapabilities): RenameResult | undefined {
	checkFinished(base)
	const { at, tag } = programPosition(base, position)
	if (tag?.builtin) return failure(t('Cannot rename <{0}>: it is a tag of Meeko.', tag.name))
	if (!at) return undefined
	const target = targetAt(at)
	if (target.kind === 'component') {
		if (target.name === newName) return { edit: { changes: {} } }
		const component = renameComponent(base, target.name, target.file, newName, capabilities)
		return { edit: componentEdit(base, component), component }
	}
	if (target.kind !== 'symbol') {
		const declared = declaredName(target, newName, placeAt(base, position, target))
		return { edit: { changes: renameTemplateName(at, target, declared) }, newName: declared }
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
	const seen: UseOrigin = target.kind === 'component' || (target.kind === 'symbol' && target.entry) ? 'autoimport' : 'import'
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
	if (target.kind !== 'symbol') return { edit: { changes: renameTemplateName(position, target, newName) } }
	const name = identifierAt(target.starts[0]!)?.text
	const found = symbolChanges(position, target, name, newName)
	if (!found || !(found.unseen || Object.keys(found.changes).some(inComponent))) return undefined
	const changes = renameSymbol(position, target, name, newName, found)
	return changes && { edit: { changes } }
}
