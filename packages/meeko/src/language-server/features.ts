import type { CodeAction, CompletionItem, CompletionList, Diagnostic, DocumentSymbol, FoldingRange, FormattingOptions, Hover, Location, ParameterInformation, Position, Range, SemanticTokens, SemanticTokensEdit, SemanticTokensLegend, SignatureHelp, SignatureInformation, TextEdit, WorkspaceEdit } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { isBuiltin } from 'node:module'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { getCSSLanguageService } from 'vscode-css-languageservice'
import { getLanguageService as getHtmlLanguageService } from 'vscode-html-languageservice'
import { TextDocument } from 'vscode-languageserver-textdocument'
import { CodeActionKind, CompletionItemKind, CompletionItemTag, FoldingRangeKind, InsertTextFormat, MarkupKind, SemanticTokensBuilder, SymbolKind } from 'vscode-languageserver/node'

import type { AutoImport } from '../autoimports/registry'
import type { SfcSection } from '../compiler/parser/sfc'
import type * as PrettierEditor from '../formatters/prettier/editor'
import type { EditCapabilities } from './actions'
import type { AppIndex } from './app-index'
import type { ComponentSummary } from './components'
import type { TagContext } from './embedded'
import type { HoverSection } from './insights'
import type { ComponentTag, SnippetTag, VirtualComponent } from './model'
import type { MeekoProject } from './project'

import { autoImportedValues } from '../autoimports/transform'
import { deprecatedBuiltinTags, shadowedBuiltinTags } from '../compiler'
import { parseSfc } from '../compiler/parser/sfc'
import { serverOnlyCompletion } from '../compiler/transforms/client-boundary'
import { pageHeadApis } from '../compiler/transforms/server-script'
import { modelEventName, modelPropName } from '../shared/model-names'
import { eachKeyActions, sidecarActions } from './actions'
import { builtinTag, builtinTags } from './builtin-tags'
import { builtinTagDefinition, builtinTagHover } from './builtins'
import { componentSummary, componentSummaryMarkdown, documentationMarkdown, memberDocumentation, propSignature, tagSummary } from './components'
import { bindAttributeCompletion, domEventCompletion, dynamicTagAttributeCompletion, dynamicTagHover, dynamicTags, htmlAttributeCompletion, nativeTagName, specialTemplateDocumentation, tagAt } from './embedded'
import { generateFieldsActions } from './generate-fields'
import { appTargetDefinition, appTargetHover, componentFile, componentMarkdown, componentModuleAt, componentTagName, componentTypeAt, formActionDefinition, formActionHover, reactiveHover } from './insights'
import { localized, t } from './l10n'
import { locationOf, sourceRange, toRange } from './locations'
import { componentFiles, htmlDirectiveDocs } from './model'
import { meekoAutoImport, packageCompletion, pathKey } from './project'
import { analyzeReactivity } from './reactivity'
import { templateExpressionRanges } from './regions'
import { refNameCompletion, typedValueCompletion, valueSiteAt } from './template-values'

export { documentationMarkdown } from './components'

/** Documento resuelto para traducir posiciones de cualquier archivo de un resultado. */
export interface LocatedDocument {
	readonly uri: string
	readonly document: TextDocument
}

/** Contexto común de una petición sobre un componente abierto. */
export interface FeatureContext {
	readonly project: MeekoProject
	readonly component: VirtualComponent
	readonly document: TextDocument
	/** Traduce una ruta de archivo (componente o TypeScript) a su URI y texto actuales. */
	locate(filename: string): LocatedDocument | undefined
	/** Páginas, endpoints y procedimientos del proyecto para hover y definición de rutas, API y RPC. */
	readonly app?: AppIndex | undefined
}

const semanticTypes = ['class', 'enum', 'interface', 'namespace', 'typeParameter', 'type', 'parameter', 'variable', 'enumMember', 'property', 'function', 'method']
/**
 * The first five modifiers are TypeScript's, in its bit order. `modification` (LSP) marks a write of
 * `.value` or a call that reloads a resource; `signal`, `computed` and `resource` mark a reactive
 * declaration and its uses; `reactive` marks the tokens of a template expression that reads one.
 */
const semanticModifiers = ['declaration', 'static', 'async', 'readonly', 'defaultLibrary', 'modification', 'signal', 'computed', 'resource', 'reactive']
const modifierBit = (name: string): number => 1 << semanticModifiers.indexOf(name)

/** Leyenda de tokens semánticos que anuncia el servidor. */
export const semanticTokensLegend: SemanticTokensLegend = { tokenTypes: semanticTypes, tokenModifiers: semanticModifiers }

const htmlLanguageService = getHtmlLanguageService()
const cssLanguageService = getCSSLanguageService()
const userPreferences: ts.UserPreferences = {
	quotePreference: 'double',
	importModuleSpecifierPreference: 'relative',
	includeCompletionsForModuleExports: true,
	includeCompletionsWithInsertText: true,
	// Like tsserver: auto-import entries whose module specifier is not resolved within TypeScript's
	// budget come back unresolved and the list is incomplete, so the editor asks again as the user
	// types. Without it, every completion resolved the specifier of every export (about 6 s).
	allowIncompleteCompletions: true,
	// Only the public entries of a package: never a file of its `dist/` or `src/` nor Meeko's
	// `internal` entry, which only compiled components import. A package linked with `link:` is
	// outside node_modules once resolved; its relative paths are filtered in completionList.
	autoImportSpecifierExcludeRegexes: ['^@meekojs/meeko/(?:internal|dist|src)(?:/|$)'],
}
/**
 * Whether the project resolves modules like Node (`node16`, `nodenext`, also implied by such a
 * `module`), where a relative import of an ES module needs its extension (`./context.js`).
 */
function nodeModuleResolution(options: ts.CompilerOptions): boolean {
	const resolution = options.moduleResolution
	if (resolution !== undefined) return resolution === ts.ModuleResolutionKind.Node16 || resolution === ts.ModuleResolutionKind.NodeNext
	return options.module !== undefined && options.module >= ts.ModuleKind.Node16 && options.module <= ts.ModuleKind.NodeNext
}

/**
 * Preferences of the TypeScript service for the imports it writes (auto-import completion, "Add
 * import"): a relative import without extension (`./settings/context`), which Vite and the
 * `Bundler` resolution of Meeko's tsconfig accept, unless the project's tsconfig resolves modules
 * like Node and requires `./settings/context.js`.
 */
function editorPreferences(options: ts.CompilerOptions): ts.UserPreferences {
	return { ...userPreferences, importModuleSpecifierEnding: nodeModuleResolution(options) ? 'js' : 'minimal' }
}
// Renaming an imported symbol renames its declaration and every importer, across .meeko and
// .ts files, instead of introducing a local `import { a as b }` alias.
/** Trigger characters that TypeScript understands; `:` and others are Meeko's own. */
const typescriptTriggers = ['.', '"', "'", '`', '/', '@', '<', '#', ' '] as const
const renamePreferences: ts.UserPreferences = { ...userPreferences, providePrefixAndSuffixTextForRename: false }

function generatedOffset(context: FeatureContext, position: Position): number | undefined {
	return context.component.toGenerated(context.document.offsetAt(position))
}

/** Documentos virtuales de un componente: el del script y plantilla y, si existe, el del bloque server. */
export function virtualDocuments(component: VirtualComponent): VirtualComponent[] {
	return component.server ? [component, component.server] : [component]
}

/**
 * Contexto cuyo documento virtual contiene `offset`: dentro de `<script server>` es el módulo
 * del bloque; en cualquier otra posición, el del componente.
 */
export function contextAt(context: FeatureContext, offset: number): FeatureContext {
	const server = context.component.server
	return server && server.toGenerated(offset) !== undefined ? { ...context, component: server } : context
}

function contextAtPosition(context: FeatureContext, position: Position): FeatureContext {
	return contextAt(context, context.document.offsetAt(position))
}

function dedupeLocations(locations: readonly Location[]): Location[] {
	const seen = new Set<string>()
	return locations.filter((location) => {
		const key = `${location.uri}:${location.range.start.line}:${location.range.start.character}:${location.range.end.line}:${location.range.end.character}`
		if (seen.has(key)) return false
		seen.add(key)
		return true
	})
}

function completionKind(kind: string): CompletionItemKind {
	switch (kind) {
		case 'function':
		case 'local function':
			return CompletionItemKind.Function
		case 'method':
		case 'construct':
		case 'call':
			return CompletionItemKind.Method
		case 'class':
		case 'local class':
			return CompletionItemKind.Class
		case 'interface':
			return CompletionItemKind.Interface
		case 'type':
		case 'type parameter':
			return CompletionItemKind.TypeParameter
		case 'enum':
			return CompletionItemKind.Enum
		case 'enum member':
			return CompletionItemKind.EnumMember
		case 'module':
		case 'external module name':
			return CompletionItemKind.Module
		case 'property':
		case 'getter':
		case 'setter':
		case 'memberVariable':
			return CompletionItemKind.Property
		case 'keyword':
			return CompletionItemKind.Keyword
		case 'const':
			return CompletionItemKind.Constant
		case 'string':
			return CompletionItemKind.Value
		default:
			return CompletionItemKind.Variable
	}
}

/** A helper of the virtual code (`__MeekoEmit`, `__meeko_tag`…): never shown in completion, hover or definition. */
export function internalName(name: string): boolean {
	return /^__meeko/i.test(name)
}

/** {@link generatedExports} of each virtual file, while its text does not change. */
const generatedExportsCache = new WeakMap<ts.SourceFile, ReadonlySet<string>>()

/**
 * Values that the virtual code exports for the component module (`renderToString`,
 * `renderWithState`, `hydrate`, `hydrateScope`, `css`): the compiled component's API for its
 * parent and the runtime, not names of its script. Declarations mapped to the `.meeko` are left in.
 */
function generatedExports(component: VirtualComponent, file: ts.SourceFile): ReadonlySet<string> {
	const cached = generatedExportsCache.get(file)
	if (cached) return cached
	const generated = new Set<string>()
	const own = new Set<string>()
	for (const statement of file.statements) {
		const names = ts.isFunctionDeclaration(statement) && statement.name ? [statement.name] : ts.isVariableStatement(statement) ? statement.declarationList.declarations.map((declaration) => declaration.name).filter(ts.isIdentifier) : []
		const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : []
		const declared = modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) && modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DeclareKeyword)
		for (const name of names) {
			if (sourceRange(component, name.getStart(file), name.getWidth(file))) own.add(name.text)
			else if (declared) generated.add(name.text)
		}
	}
	for (const name of own) generated.delete(name)
	generatedExportsCache.set(file, generated)
	return generated
}

/** {@link nodeOnlyGlobals} of each program. */
const nodeGlobalsCache = new WeakMap<ts.Program, ReadonlySet<string>>()

/**
 * Global values that only `@types/node` declares (`__dirname`, `require`, `process`, `Buffer`…):
 * the project's tsconfig may load those types, but a component's `<script>` and template also run
 * in the browser, where they do not exist. Globals that the DOM library declares too
 * (`setTimeout`, `fetch`, `URL`…) stay.
 */
function nodeOnlyGlobals(program: ts.Program, file: ts.SourceFile): ReadonlySet<string> {
	const cached = nodeGlobalsCache.get(program)
	if (cached) return cached
	const node = /[\\/]node_modules[\\/]@types[\\/]node[\\/]/
	const names = new Set(
		program
			.getTypeChecker()
			.getSymbolsInScope(file, ts.SymbolFlags.Value)
			.filter((symbol) => symbol.declarations?.length && symbol.declarations.every((declaration) => node.test(declaration.getSourceFile().fileName)))
			.map((symbol) => symbol.name),
	)
	nodeGlobalsCache.set(program, names)
	return names
}

/**
 * Whether TypeScript lists `entry` as a global of the libraries or a keyword. TypeScript's public
 * API has no such flag: it sorts them with its internal `SortText.GlobalsOrKeywords` ("15"). Any
 * reading of that value lives here; `tests/language-server-autoimport-completion.test.ts` fails
 * if a TypeScript version changes it.
 */
export function isGlobalOrKeyword(entry: Pick<ts.CompletionEntry, 'sortText'>): boolean {
	return entry.sortText === '15'
}

/**
 * Whether a completion of a component's `<script>` or template, which also run in the browser,
 * only exists in Node: a global of {@link nodeOnlyGlobals} or an auto-import from a built-in
 * module of Node (`os`, `node:fs`…), as `@types/node` declares them.
 */
function nodeOnlyCompletion(entry: ts.CompletionEntry, globals: ReadonlySet<string>): boolean {
	if (isGlobalOrKeyword(entry) && entry.source === undefined && !entry.hasAction) return globals.has(entry.name)
	const module = entry.data?.ambientModuleName
	return module !== undefined && isBuiltin(module)
}

/** Members of an interface of the default library (`HTMLElementTagNameMap`), by lib file. */
const libInterfaces = new WeakMap<ts.SourceFile, Map<string, Map<string, string>>>()

function libMember(program: ts.Program | undefined, name: string, member: string): string | undefined {
	for (const file of program?.getSourceFiles() ?? []) {
		if (!program!.isSourceFileDefaultLibrary(file)) continue
		let interfaces = libInterfaces.get(file)
		if (!interfaces) {
			interfaces = new Map()
			for (const statement of file.statements) {
				if (!ts.isInterfaceDeclaration(statement)) continue
				const members = interfaces.get(statement.name.text) ?? new Map<string, string>()
				for (const item of statement.members) {
					if (ts.isPropertySignature(item) && item.type && (ts.isStringLiteral(item.name) || ts.isIdentifier(item.name))) members.set(item.name.text, item.type.getText(file))
				}
				interfaces.set(statement.name.text, members)
			}
			libInterfaces.set(file, interfaces)
		}
		const found = interfaces.get(name)?.get(member)
		if (found) return found
	}
	return undefined
}

/**
 * A type as TypeScript prints it, without the helpers of the virtual code: the element and the
 * event of `on:click` on an `<a>` (`__MeekoElementOf<"a", false>` is `HTMLAnchorElement`) and the
 * types of `defineEmits` and `defineSnippets` under their names in the package (`Emit`, `SnippetMap`).
 */
export function publicTypeText(program: ts.Program | undefined, text: string): string {
	if (!text.includes('__Meeko')) return text
	return text
		.replace(/__MeekoElementOf<"([^"]*)", (true|false)>/g, (_, tag: string, svg: string) => libMember(program, svg === 'true' ? 'SVGElementTagNameMap' : 'HTMLElementTagNameMap', tag) ?? (svg === 'true' ? 'SVGElement' : 'HTMLElement'))
		.replace(/__MeekoEventOf<"([^"]*)", (true|false)>/g, (_, event: string, svg: string) => (event === 'command' ? 'CommandEvent' : (libMember(program, svg === 'true' ? 'SVGElementEventMap' : 'HTMLElementEventMap', event) ?? 'Event')))
		.replace(/\b__MeekoEmit</g, 'Emit<')
		.replace(/\b__MeekoSnippetMap</g, 'SnippetMap<')
}

/** Datos que conserva un elemento de completado para resolver su detalle. */
export interface CompletionData {
	readonly uri: string
	readonly offset: number
	/** `true` si el completado se pidió dentro del bloque `<script server>`. */
	readonly server?: boolean
	readonly name: string
	readonly source?: string
	readonly data?: ts.CompletionEntryData
	/**
	 * Public entry of `@meekojs/meeko` to import the name from (`@meekojs/meeko/framework`), where
	 * TypeScript would write a path into a linked package.
	 */
	readonly publicImport?: string
	/**
	 * A name the project autoimports (`formatPrice` of `app/utils/price.ts`): completed without an
	 * import, which the build adds. `file` and `imported` locate its export for the detail.
	 */
	readonly autoImport?: { readonly file: string; readonly imported: string }
}

/** Etiqueta PascalCase cuyo nombre, de apertura o de cierre, contiene `offset`. */
function componentTagAt(component: VirtualComponent, offset: number): ComponentTag | undefined {
	return component.componentTags?.find((tag) => [tag.start, tag.closeStart].some((start) => start !== undefined && offset >= start && offset <= start + tag.name.length))
}

/** Nombres de evento tras `on:` en un componente, a partir de sus props callback `onEvento`. */
function componentEventCompletion(context: FeatureContext, span: { start: number; end: number }, sourceOffset: number): CompletionItem[] | undefined {
	const offset = context.component.toGenerated(sourceOffset)
	if (offset === undefined) return undefined
	const result = context.project.service.getCompletionsAtPosition(context.component.virtualFilename, offset, editorPreferences(context.project.compilerOptions))
	return result?.entries
		.filter((entry) => /^on[A-Z]/.test(entry.name))
		.map((entry): CompletionItem => {
			const event = `${entry.name.charAt(2).toLowerCase()}${entry.name.slice(3)}`
			const data: CompletionData = { uri: context.document.uri, offset, name: entry.name }
			return {
				label: event,
				kind: CompletionItemKind.Event,
				sortText: entry.sortText,
				textEdit: { range: toRange(context.document, span.start, span.end), newText: event },
				data,
			}
		})
}

/** Nombres de modelo tras `model:` en un componente, a partir de su defineModel. */
function componentModelCompletion(context: FeatureContext, span: { start: number; end: number }, sourceOffset: number): CompletionItem[] | undefined {
	const offset = context.component.toGenerated(sourceOffset)
	if (offset === undefined) return undefined
	const result = context.project.service.getCompletionsAtPosition(context.component.virtualFilename, offset, editorPreferences(context.project.compilerOptions))
	// `default` is the model of `model="…"`, never `model:default`.
	return result?.entries
		.filter((entry) => entry.kind === ts.ScriptElementKind.memberVariableElement && /^[A-Za-z_$][\w$]*$/.test(entry.name) && entry.name !== 'default')
		.map((entry): CompletionItem => ({
			label: entry.name,
			kind: CompletionItemKind.Property,
			sortText: entry.sortText,
			textEdit: { range: toRange(context.document, span.start, span.end), newText: entry.name },
			data: { uri: context.document.uri, offset, name: entry.name } satisfies CompletionData,
		}))
}

/** `<snippet>` cuyo `name` o `params` contiene `offset`. */
function snippetTagAt(component: VirtualComponent, offset: number, part: 'name' | 'params'): SnippetTag | undefined {
	return component.snippetTags?.find((tag) => (part === 'name' ? offset >= tag.nameStart && offset <= tag.nameEnd : tag.paramsStart !== undefined && tag.paramsEnd !== undefined && offset >= tag.paramsStart && offset <= tag.paramsEnd))
}

/** Nodo más interno del código virtual que contiene la posición fuente `sourceOffset`. */
function virtualNodeAt(context: FeatureContext, sourceOffset: number): { node: ts.Node; checker: ts.TypeChecker } | undefined {
	const offset = context.component.toGenerated(sourceOffset)
	const program = context.project.service.getProgram()
	const file = program?.getSourceFile(context.component.virtualFilename)
	if (offset === undefined || !program || !file) return undefined
	let node: ts.Node | undefined
	const visit = (current: ts.Node): void => {
		if (offset < current.getStart(file) || offset > current.end) return
		node = current
		ts.forEachChild(current, visit)
	}
	visit(file)
	return node ? { node, checker: program.getTypeChecker() } : undefined
}

/**
 * Llamada `__meeko_snippet((params) => ...)` del código virtual de un `<snippet>` y la propiedad de
 * su nombre en el argumento de snippets de la comprobación de la etiqueta. Con `if:when`, el valor
 * es `!!(condición) ? __meeko_snippet(...) : undefined!`.
 */
function snippetCall(context: FeatureContext, tag: SnippetTag): { call: ts.CallExpression; property: ts.PropertyAssignment; checker: ts.TypeChecker } | undefined {
	const found = virtualNodeAt(context, tag.nameStart)
	let node: ts.Node | undefined = found?.node
	while (node && !ts.isPropertyAssignment(node)) node = node.parent
	const property = node && ts.isPropertyAssignment(node) ? node : undefined
	let call = property?.initializer
	if (call && ts.isConditionalExpression(call)) call = call.whenTrue
	return property && call && ts.isCallExpression(call) && ts.isIdentifier(call.expression) && call.expression.text === '__meeko_snippet' && call.arguments[0] ? { call, property, checker: found!.checker } : undefined
}

/** Snippets que declara el defineSnippets del hijo, o `undefined` si no declara ninguno. */
function childSnippets(property: ts.PropertyAssignment, checker: ts.TypeChecker): ts.Symbol[] | undefined {
	const type = snippetsArgumentType(property, checker)
	const snippets = type ? checker.getPropertiesOfType(type) : []
	return snippets.length ? snippets : undefined
}

/** The snippets argument of the tag check, typed with the child's type parameters resolved. */
function snippetsArgumentType(property: ts.PropertyAssignment, checker: ts.TypeChecker): ts.Type | undefined {
	const object = property.parent
	const type = ts.isObjectLiteralExpression(object) ? checker.getContextualType(object) : undefined
	return type && !(type.flags & ts.TypeFlags.Null) ? type : undefined
}

/**
 * Snippet names that only a pattern tells: the `` `cell-${string}` `` keys of a child whose mapped
 * snippets (`cell-<key>`) do not resolve to concrete keys, as when its rows are typed as `object`
 * or `Record<string, unknown>`. Each gives its prefix and the parameters of its snippets.
 */
function snippetNamePatterns(property: ts.PropertyAssignment, checker: ts.TypeChecker): Array<{ prefix: string; type: ts.Type }> {
	const type = snippetsArgumentType(property, checker)
	if (!type) return []
	return checker.getIndexInfosOfType(type).flatMap((info) => {
		const key = info.keyType
		if (!(key.flags & ts.TypeFlags.TemplateLiteral)) return []
		const { texts, types } = key as ts.TemplateLiteralType
		return texts[0] && types.length === 1 && types[0]!.flags & ts.TypeFlags.String && texts[1] === '' ? [{ prefix: texts[0], type: info.type }] : []
	})
}

/**
 * Resumen de una etiqueta de componente genérico con los parámetros de tipo que infieren sus props,
 * desde la comprobación de la etiqueta en el código virtual del padre.
 */
function genericTagMarkdown(context: FeatureContext, tag: ComponentTag): string | undefined {
	let node: ts.Node | undefined = virtualNodeAt(context, tag.start)?.node
	while (node && !(ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === '__meeko_tag')) node = node.parent
	const check = node?.parent
	if (!node || !check || !ts.isCallExpression(check) || check.expression !== node) return undefined
	const summary = tagSummary(context.project.service.getProgram()!.getTypeChecker(), check)
	return summary?.typeParameters ? componentSummaryMarkdown(summary, tag.name, tag.file ? componentFile(context, tag.file) : undefined) : undefined
}

/**
 * Parámetros que el hijo da a un `<snippet>`: el tipo contextual de la función que el código
 * virtual escribe para él.
 */
export function snippetParameters(context: FeatureContext, tag: SnippetTag): { optional: boolean; parameters: Array<{ name: string; type: string }>; documentation?: string } | undefined {
	const located = snippetCall(context, tag)
	if (!located) return undefined
	const { call, property, checker } = located
	const body = call.arguments[0]!
	// The child's snippet, with its type parameters resolved, keeps the labels it declares.
	const key = property.name
	const name = ts.isIdentifier(key) || ts.isStringLiteral(key) ? key.text : ''
	const entry = childSnippets(property, checker)?.find((symbol) => symbol.name === name)
	const snippet = entry ? checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(entry, call)) : undefined
	const declared = snippet && (snippet.flags & ts.TypeFlags.Object) !== 0 && ((snippet as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0 ? checker.getTypeArguments(snippet as ts.TypeReference)[0] : undefined
	const rest = declared ? undefined : checker.getContextualType(body)?.getCallSignatures()[0]?.parameters[0]
	const tuple = declared ?? (rest ? checker.getTypeOfSymbolAtLocation(rest, body) : undefined)
	if (!tuple || !checker.isTupleType(tuple)) return undefined
	const labels = (tuple as ts.TupleTypeReference).target.labeledElementDeclarations ?? []
	const parameters = checker.getTypeArguments(tuple as ts.TypeReference).map((type, index) => {
		const label = labels[index]
		const labelName = label && (ts.isNamedTupleMember(label) || ts.isParameter(label)) && ts.isIdentifier(label.name) ? label.name.text : `arg${index}`
		return { name: labelName, type: checker.typeToString(type, body) }
	})
	// The child's snippet map marks an optional snippet with `?`; its JSDoc documents it.
	const documentation = entry && memberDocumentation(checker, entry)
	return { optional: Boolean(entry && entry.flags & ts.SymbolFlags.Optional), parameters, ...(documentation ? { documentation } : {}) }
}

/** Nombres de snippet en `name` de un `<snippet>`, según el defineSnippets del hijo. */
function snippetNameCompletion(context: FeatureContext, tag: SnippetTag): CompletionItem[] | undefined {
	const located = snippetCall(context, tag)
	const snippets = located && childSnippets(located.property, located.checker)
	const range = toRange(context.document, tag.nameStart, tag.nameEnd)
	// Mapped names (`cell-<key>`, since 1.8) whose keys are not known: their prefix, as a snippet.
	const patterns = located
		? snippetNamePatterns(located.property, located.checker)
				.filter((pattern) => !snippets?.some((symbol) => symbol.name.startsWith(pattern.prefix)))
				.map((pattern): CompletionItem => ({
					label: `${pattern.prefix}…`,
					kind: CompletionItemKind.Field,
					detail: `${pattern.prefix}\${string}: ${located.checker.typeToString(pattern.type, located.call)}`,
					filterText: pattern.prefix,
					insertTextFormat: InsertTextFormat.Snippet,
					textEdit: { range, newText: `${pattern.prefix}$1` },
				}))
		: []
	if (!snippets && patterns.length) return patterns
	if (!snippets) {
		// `<MeekoThemeToggle>` while its snippets are an index signature (a `theme` that only running
		// meeko.config.* tells): the choices of `theme: true`, as its hover lists them.
		const parent = context.component.componentTags?.filter((component) => component.start < tag.nameStart && (component.closeStart ?? -1) > tag.nameStart).reduce<ComponentTag | undefined>((inner, component) => (inner && inner.start > component.start ? inner : component), undefined)
		const builtin = parent?.builtin && builtinTag(parent.builtin.name)
		return builtin?.component
			? builtin.snippets.map((snippet): CompletionItem => ({
					label: snippet.name,
					kind: CompletionItemKind.Field,
					detail: `${snippet.name}${snippet.optional ? '?' : ''}: [${snippet.parameters}]`,
					documentation: { kind: MarkupKind.Markdown, value: snippet.documentation },
					textEdit: { range: toRange(context.document, tag.nameStart, tag.nameEnd), newText: snippet.name },
				}))
			: undefined
	}
	return [
		...snippets.map((symbol): CompletionItem => ({
			label: symbol.name,
			kind: CompletionItemKind.Field,
			detail: `${symbol.name}${symbol.flags & ts.SymbolFlags.Optional ? '?' : ''}: ${located!.checker.typeToString(located!.checker.getTypeOfSymbolAtLocation(symbol, located!.call))}`,
			textEdit: { range, newText: symbol.name },
		})),
		...patterns,
	]
}

/** Nombres de parámetro en `params` de un `<snippet>`, según los que le da el hijo. */
function snippetParamsCompletion(context: FeatureContext, tag: SnippetTag, sourceOffset: number): CompletionItem[] {
	const source = context.component.source
	const value = source.slice(tag.paramsStart, tag.paramsEnd)
	const at = sourceOffset - tag.paramsStart!
	const start = tag.paramsStart! + at - (/[\w$]*$/.exec(value.slice(0, at))?.[0].length ?? 0)
	const end = tag.paramsStart! + at + (/^[\w$]*/.exec(value.slice(at))?.[0].length ?? 0)
	const index = value.slice(0, at).split(',').length - 1
	const parameters = snippetParameters(context, tag)?.parameters ?? []
	const written = new Set(value.split(',').map((part) => part.trim()))
	return parameters.flatMap((parameter, position): CompletionItem[] => {
		if (written.has(parameter.name) && source.slice(start, end) !== parameter.name) return []
		return [
			{
				label: parameter.name,
				kind: CompletionItemKind.Variable,
				detail: parameter.type,
				// The parameter in the position being written goes first.
				sortText: `${position === index ? 0 : 1}${String(position).padStart(3, '0')}`,
				textEdit: { range: toRange(context.document, start, end), newText: parameter.name },
			},
		]
	})
}

/**
 * Etiquetas propias de Meeko (`MeekoLink`, `MeekoOutlet`, `MeekoThemeToggle`) que en este documento
 * son un componente del proyecto, autoimportado o importado en el script, como en el compilador.
 */
export function shadowedTagsOf(project: MeekoProject, source: string): Set<string> {
	const script = /<script(?![^>]*\bserver\b)[^>]*>([\s\S]*?)<\/script>/.exec(source)?.[1] ?? ''
	return shadowedBuiltinTags(script, autoImportedValues(project.autoImports()))
}

/**
 * Nombres de componente al escribir `<A` en la plantilla. No depende del modelo virtual, que
 * no se puede construir mientras la etiqueta está a medio escribir.
 */
export function componentNameCompletion(project: MeekoProject, document: TextDocument, filename: string, position: Position): CompletionItem[] | undefined {
	const source = document.getText()
	const offset = document.offsetAt(position)
	const typed = /<([A-Z][\w$]*)$/.exec(source.slice(Math.max(0, offset - 256), offset))?.[1]
	if (typed === undefined) return undefined
	const open = /<template(?=[\s>])[^>]*>/.exec(source)
	const close = source.lastIndexOf('</template>')
	if (!open || offset - typed.length <= open.index + open[0].length || (close >= 0 && offset > close)) return undefined
	const script = /<script(?![^>]*\bserver\b)[^>]*>([\s\S]*?)<\/script>/.exec(source)?.[1] ?? ''
	const files = componentFiles(ts.createSourceFile(filename, script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS), filename, project.autoImports())
	// The old name of a `Carpeta/Index.meeko` still resolves, but it is no longer offered.
	for (const entry of project.autoImports()) if (entry.component && entry.deprecatedFor) files.delete(entry.name)
	const start = document.positionAt(offset - typed.length)
	// Meeko's own tags where they are valid: MeekoLink anywhere, MeekoOutlet in app.meeko and the layouts,
	// and MeekoThemeToggle with `theme` in meeko.config.ts (or a configuration that only running it tells).
	const builtins = builtinTags.filter((builtin) => (!builtin.allowedIn || builtin.allowedIn(filename)) && (!builtin.enabled || builtin.enabled(project.root)) && !files.has(builtin.name)).map((builtin) => ({ name: builtin.name, detail: builtin.completion }))
	return [
		...[...files].map(([name, file]): CompletionItem => ({
			label: name,
			kind: CompletionItemKind.Class,
			detail: relative(project.root, file).replaceAll('\\', '/'),
			textEdit: { range: { start, end: position }, newText: name },
		})),
		...builtins.map((builtin): CompletionItem => ({
			label: builtin.name,
			kind: CompletionItemKind.Class,
			detail: builtin.detail,
			...(deprecatedBuiltinTags[builtin.name] ? { tags: [CompletionItemTag.Deprecated] } : {}),
			textEdit: { range: { start, end: position }, newText: builtin.name },
		})),
	]
}

/**
 * The attributes of `items` without their value (`on:click` instead of `on:click="$1"`) when the
 * name being edited already has one: `valued`, an `=` right after it.
 */
function nameOnly(items: CompletionItem[], valued: boolean): CompletionItem[] {
	if (!valued) return items
	return items.map((item) => (item.textEdit && 'range' in item.textEdit ? { ...item, textEdit: { ...item.textEdit, newText: item.textEdit.newText.replace(/=(["'])[^"']*\1$/, '') } } : item))
}

/** `onSelect` as the event `select` of `on:select`, or `undefined` for another name. */
function callbackEvent(name: string): string | undefined {
	return /^on[A-Z]/.test(name) ? `${name.charAt(2).toLowerCase()}${name.slice(3)}` : undefined
}

/** A prop, event or model of a component tag: its JSDoc under its signature. */
function memberDocumentationOf(signature: string, documentation: string | undefined): { kind: 'markdown'; value: string } {
	return { kind: MarkupKind.Markdown, value: ['```ts', signature, '```', ...(documentation ? ['', documentation] : [])].join('\n') }
}

/**
 * Props, eventos y modelos de una etiqueta de componente, como ofrece los atributos el editor de
 * HTML o de Vue: se insertan como snippet con su valor (`title="$1"`, `bind:item="$1"`,
 * `on:save="$1"`, `model:open="$1"`) y el cursor entre las comillas, o sólo el nombre si le sigue
 * un `=`. Una prop de texto va como texto; una booleana, sin valor y con `bind:`; una que admite
 * texto y otros tipos, de las dos formas, y las demás con `bind:`. Las obligatorias van primero y
 * se omiten las ya escritas. Tras `bind:`, `on:` o `model:`, sólo ese canal. Un modelo se ofrece como
 * `model`, y también por su prop y su evento (`bind:modelValue`, `on:update:modelValue`), salvo que
 * ya esté escrita la otra forma.
 *
 * @example
 * componentMemberCompletion(summary, "it", new Set(), range, false)
 * // [{ label: "bind:item", textEdit: { newText: 'bind:item="$1"' } }, { label: "title", … }, …]
 */
export function componentMemberCompletion(summary: ComponentSummary, word: string, present: ReadonlySet<string>, range: Range, valued: boolean): CompletionItem[] {
	const prefix = /^(bind|on|model):/.exec(word)?.[1]
	const item = (label: string, kind: CompletionItemKind, sortText: string, detail: string, documentation: string | undefined, value: 'bare' | 'quoted' | 'values'): CompletionItem => ({
		label,
		kind,
		detail,
		documentation: memberDocumentationOf(detail, documentation),
		sortText,
		filterText: label,
		insertTextFormat: InsertTextFormat.Snippet,
		textEdit: { range, newText: valued || value === 'bare' ? label : `${label}="$1"` },
		// A literal union offers its values inside the quotes.
		...(value === 'values' && !valued ? { command: { title: 'Valores', command: 'editor.action.triggerSuggest' } } : {}),
	})
	const events = new Map(summary.events.map((event) => [event.name, `on:${event.name}(${event.type.replace(/^\[(.*)\]$/, '$1')})`]))
	const documented = new Map(summary.events.map((event) => [event.name, event.documentation]))
	const items: CompletionItem[] = []
	for (const prop of summary.props) {
		const event = callbackEvent(prop.name)
		// A callback prop is an event of the tag: `onSelect` is `on:select`.
		if (event !== undefined) {
			if (!events.has(event)) {
				events.set(event, `on:${event}: ${prop.type}`)
				documented.set(event, prop.documentation)
			}
			continue
		}
		if (present.has(prop.name) || present.has(`bind:${prop.name}`)) continue
		const order = prop.optional ? '1' : '0'
		const signature = propSignature(prop)
		const attribute = prop.attribute ?? 'expression'
		// `is`, `ref`, `html`, `bind` and names with `-` are not static props (MEEK032).
		const reserved = ['is', 'ref', 'html', 'bind'].includes(prop.name) || prop.name.includes('-')
		if (prefix === undefined && !reserved && attribute !== 'expression') {
			items.push(item(prop.name, CompletionItemKind.Property, `0${order}${prop.name}`, signature, prop.documentation, attribute === 'flag' ? 'bare' : prop.values?.length ? 'values' : 'quoted'))
		}
		// After `bind:`, every prop: a text prop may also take an expression (`bind:title="todo.title"`);
		// without a prefix, a text prop's `bind:` goes after the other members, for `bind` to find it.
		if (prefix === 'bind' || (prefix === undefined && (attribute !== 'text' || reserved))) {
			items.push(item(`bind:${prop.name}`, CompletionItemKind.Property, `0${order}${prop.name}~`, signature, prop.documentation, 'quoted'))
		} else if (prefix === undefined) {
			items.push(item(`bind:${prop.name}`, CompletionItemKind.Property, `04${prop.name}`, signature, prop.documentation, 'quoted'))
		}
	}
	if (prefix === undefined || prefix === 'on') {
		for (const [event, signature] of events) {
			if (present.has(`on:${event}`) || present.has(`bind:on${event.charAt(0).toUpperCase()}${event.slice(1)}`)) continue
			items.push(item(`on:${event}`, CompletionItemKind.Event, `02${event}`, signature, documented.get(event), 'quoted'))
		}
	}
	for (const model of summary.models) {
		const label = model.name === 'default' ? 'model' : `model:${model.name}`
		const prop = modelPropName(model.name)
		const event = modelEventName(model.name)
		// A model goes by its signal or by its prop and event (`MEEK066`): once one is written, the other is not offered.
		const bySignal = present.has(label)
		const byProp = present.has(`bind:${prop}`) || present.has(`on:${event}`)
		// `model:` completes the named models; `model` is the default one.
		if ((prefix === undefined || prefix === 'model') && !bySignal && !byProp && !(prefix === 'model' && model.name === 'default')) {
			items.push(item(label, CompletionItemKind.Field, `03${model.name === 'default' ? '' : model.name}`, `${label}${model.optional ? '?' : ''}: Signal<${model.type}>`, model.documentation, 'quoted'))
		}
		if (bySignal) continue
		if ((prefix === undefined || prefix === 'bind') && !present.has(`bind:${prop}`)) {
			items.push(item(`bind:${prop}`, CompletionItemKind.Property, `04${prop}`, `${prop}${model.optional ? '?' : ''}: ${model.type}`, model.documentation, 'quoted'))
		}
		if ((prefix === undefined || prefix === 'on') && !present.has(`on:${event}`)) {
			items.push(item(`on:${event}`, CompletionItemKind.Event, `05${prop}`, `on:${event}(next: ${model.type})`, model.documentation, 'quoted'))
		}
	}
	return items
}

/**
 * Lo que declara la etiqueta de un componente del proyecto que rodea `position` (props, eventos y
 * modelos): de su comprobación en el código virtual, con los parámetros de tipo que infieren sus
 * props, o del módulo del hijo si falta. `undefined` fuera del nombre de un atributo de una
 * etiqueta de componente y en las etiquetas propias de Meeko, que tienen sus props en su tabla.
 *
 * @example
 * componentTagMembers(context, position)?.props.map((prop) => prop.name) // ["item", "title"]
 */
export function componentTagMembers(context: FeatureContext, position: Position): ComponentSummary | undefined {
	const source = context.document.getText()
	const offset = context.document.offsetAt(position)
	const tag = tagAt(source, offset)
	if (!tag || tag.value || !tag.component) return undefined
	const found = context.component.componentTags?.find((candidate) => candidate.start === tag.tagStart + 1 && !candidate.builtin)
	if (!found) return undefined
	const program = context.project.service.getProgram()
	if (!program) return undefined
	let node: ts.Node | undefined = virtualNodeAt(context, found.start)?.node
	while (node && !(ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === '__meeko_tag')) node = node.parent
	const check = node?.parent
	const summary = node && check && ts.isCallExpression(check) && check.expression === node ? tagSummary(program.getTypeChecker(), check) : undefined
	if (summary) return summary
	const generated = context.component.toGenerated(found.start)
	const child = generated === undefined ? undefined : componentModuleAt(context, generated)
	return child ? componentSummary(program, child.component) : undefined
}

/** Una directiva de la plantilla: su nombre, lo que inserta y en qué etiquetas vale. */
interface TemplateDirective {
	readonly name: string
	readonly detail: string
	/** Snippet que inserta; un prefijo como `on:` vuelve a pedir el completado para su nombre. */
	readonly insert: string
	readonly on: 'all' | 'element' | 'component'
	/** Sólo en estos elementos HTML. */
	readonly elements?: readonly string[]
}

/** What a `<snippet>` admits: the child's snippet it fills, its parameters and its condition. */
const snippetAttributes = localized(
	() =>
		[
			{ name: 'name', detail: t('Child snippet it fills'), insert: 'name="$1"' },
			{ name: 'params', detail: t('Names of its parameters, separated by commas'), insert: 'params="$1"' },
			{ name: 'if', detail: t('Passes the snippet only while the expression is true; the child must declare it optional'), insert: 'if="$1"' },
			{ name: 'if:when', detail: t('Passes the snippet only while the expression is true; the child must declare it optional'), insert: 'if:when="$1"' },
		] as const,
)

const templateDirectives = localized((): readonly TemplateDirective[] => [
	{ name: 'if', detail: t('First branch of a conditional chain'), insert: 'if="$1"', on: 'all' },
	{ name: 'else-if', detail: t('Alternative branch if the previous one was not met'), insert: 'else-if="$1"', on: 'all' },
	{ name: 'else', detail: t('Final branch when no previous condition is met'), insert: 'else', on: 'all' },
	{ name: 'if:when', detail: t('Shows the tag while the expression is true'), insert: 'if:when="$1"', on: 'all' },
	{ name: 'each:of', detail: t('Repeats the tag for each item in the list'), insert: 'each:of="$1"', on: 'all' },
	{ name: 'each:as', detail: t('Name of each each:of item'), insert: 'each:as="$1"', on: 'all' },
	{ name: 'each:key', detail: t('Unique key of each each:of item (string or number)'), insert: 'each:key="$1"', on: 'all' },
	{ name: 'each:index', detail: t('Name of the each:of index (default: index)'), insert: 'each:index="$1"', on: 'all' },
	{ name: 'bind:', detail: t('Attribute or prop with the value of an expression'), insert: 'bind:', on: 'all' },
	{ name: 'on:', detail: t('Event handler'), insert: 'on:', on: 'all' },
	{ name: 'ref:', detail: t('Reference to the tag for useElementRef'), insert: 'ref:$1', on: 'all' },
	{ name: 'model', detail: t('Binds the control value to a signal'), insert: 'model="$1"', on: 'element', elements: ['input', 'textarea', 'select'] },
	{ name: 'html', detail: t('Inserts the expression as unescaped HTML'), insert: 'html="$1"', on: 'element' },
	{ name: 'bind', detail: t('Attributes (or component props) from an object; explicit ones win'), insert: 'bind="$1"', on: 'all' },
	{ name: 'model:', detail: t('Binds a component model (defineModel) to a signal'), insert: 'model:', on: 'component' },
	{ name: 'load:lazy', detail: t('Loads the component only in the browser, in a chunk of its own: when the parent mounts, or with "idle", "visible" or "interaction"'), insert: 'load:lazy', on: 'component' },
])

/** The conditional directives, of which a tag takes one. */
const conditionalDirectives = ['if', 'if:when', 'else-if', 'else']

/**
 * Directivas de Meeko en el nombre de un atributo de una etiqueta de la plantilla (`each:`,
 * `if:when`, `bind:`…), también en las etiquetas de componente. Lee el texto, como
 * {@link componentNameCompletion}: la etiqueta suele estar a medio escribir.
 */
export function directiveNameCompletion(document: TextDocument, position: Position, shadowed: ReadonlySet<string> = new Set(), members?: ComponentSummary): CompletionItem[] | undefined {
	const source = document.getText()
	const offset = document.offsetAt(position)
	const context = tagAt(source, offset)
	if (!context || context.value) return undefined
	const word = /[\w:.-]*$/.exec(source.slice(context.tagStart, offset))![0]
	if (!/\s/.test(source[offset - word.length - 1] ?? '')) return undefined
	// The attribute being edited, whole: `bind:ty|pe="x"` replaces `bind:type` and keeps its value,
	// and it is no duplicate of itself.
	const nameEnd = offset + (/^[\w:.-]*/.exec(source.slice(offset))?.[0].length ?? 0)
	const valued = source[nameEnd] === '='
	const start = document.positionAt(offset - word.length)
	const end = document.positionAt(nameEnd)
	const present = writtenAttributes(source, context, offset - word.length)
	// A tag takes one conditional directive (if, if:when, else-if or else): once one is written, the
	// others would only lead to the compiler's error.
	const conditional = conditionalDirectives.some((name) => present.has(name))
	const offered = (name: string): boolean => !present.has(name) && !(conditional && conditionalDirectives.includes(name))
	// Items whose range ends at the cursor (`bindAttributeCompletion`…) replace the whole name.
	const whole = (items: CompletionItem[]): CompletionItem[] => (nameEnd === offset ? items : items.map((item) => (item.textEdit && 'range' in item.textEdit && document.offsetAt(item.textEdit.range.end) === offset ? { ...item, textEdit: { ...item.textEdit, range: { start: item.textEdit.range.start, end } } } : item)))
	if (context.tag === 'render') {
		return [
			{ name: 'snippet', detail: t('Snippet to render'), insert: 'snippet="$1"' },
			{ name: 'args', detail: t('Arguments of the snippet, separated by commas'), insert: 'args="$1"' },
			{ name: 'if', detail: t('First conditional branch'), insert: 'if="$1"' },
			{ name: 'else-if', detail: t('Alternative to the previous condition'), insert: 'else-if="$1"' },
			{ name: 'else', detail: t('Final branch'), insert: 'else' },
			{ name: 'if:when', detail: t('Renders only if the expression is true'), insert: 'if:when="$1"' },
		]
			.filter((attribute) => offered(attribute.name))
			.map((attribute, index): CompletionItem => ({
				label: attribute.name,
				kind: CompletionItemKind.Property,
				detail: attribute.detail,
				documentation: { kind: MarkupKind.Markdown, value: specialTemplateDocumentation('render', attribute.name)! },
				sortText: `0${index}`,
				insertTextFormat: InsertTextFormat.Snippet,
				textEdit: { range: { start, end }, newText: valued ? attribute.name : attribute.insert },
			}))
	}
	// `<snippet>` only admits name, params and if:when (MEEK061).
	if (context.tag === 'snippet') {
		return snippetAttributes()
			.filter((attribute) => offered(attribute.name))
			.map((attribute, index): CompletionItem => ({
				label: attribute.name,
				kind: attribute.name === 'if' || attribute.name === 'if:when' ? CompletionItemKind.Keyword : CompletionItemKind.Property,
				detail: attribute.detail,
				documentation: { kind: MarkupKind.Markdown, value: specialTemplateDocumentation('snippet', attribute.name)! },
				sortText: `0${String(index).padStart(2, '0')}`,
				insertTextFormat: InsertTextFormat.Snippet,
				textEdit: { range: { start, end }, newText: valued ? attribute.name : attribute.insert },
				...(attribute.name === 'name' && !valued ? { command: { title: 'Snippets', command: 'editor.action.triggerSuggest' } } : {}),
			}))
	}
	// A built-in tag (`<MeekoLink>` renders an `<a>`): its own props, plus the directives and the
	// attributes of the element it renders, if any. A component of the project with its name is a
	// component tag, with its own props.
	// `<MeekoThemeToggle>` is a component that Meeko ships: its props, then a component tag's directives.
	const builtin = shadowed.has(context.tag) ? undefined : builtinTag(context.tag)
	// `<component is="href ? 'a' : 'button'">` is an element: the attributes of its tags.
	const tags = builtin ? undefined : dynamicTags(source, context)
	const component = context.component && (!builtin || builtin.component === true) && !tags
	const ownProps = builtin
		? builtin.props
				.filter((prop) => !prop.attributes.some((attribute) => present.has(attribute)))
				.map((prop, index): CompletionItem => ({
					label: prop.attributes[0]!,
					kind: CompletionItemKind.Property,
					detail: prop.detail,
					sortText: `.${index}`,
					insertTextFormat: InsertTextFormat.Snippet,
					textEdit: { range: { start, end }, newText: valued ? prop.attributes[0]! : prop.insert },
					...(prop.suggest && !valued ? { command: { title: 'Valores', command: 'editor.action.triggerSuggest' } } : {}),
				}))
		: []
	// `<MeekoOutlet />` admits nothing else.
	if (builtin && !builtin.element && !builtin.component) return /^(?:on|model|bind|ref):./.test(word) ? undefined : ownProps
	// `ref:nombre`: the names that the script reads with useElementRef, those without a tag first.
	if (/^ref:/.test(word)) return refNameCompletion(source, { start, end }, present)
	// A component of the project: the props, events and models that its tag check declares.
	const memberItems = component && !builtin && members ? componentMemberCompletion(members, word, present, { start, end }, valued) : undefined
	if (memberItems && /^(?:on|bind|model):/.test(word)) return memberItems
	// DOM events of an element after `on:`; a component's come from its props.
	if (/^on:/.test(word)) return component ? undefined : whole(nameOnly(domEventCompletion(document, position, context, word, builtin?.element), valued))
	if (/^bind:/.test(word) && !component) {
		const builtinProps =
			builtin?.props.flatMap((prop, index): CompletionItem[] =>
				prop.attributes
					.filter((attribute) => attribute.startsWith('bind:') && !present.has(attribute))
					.map((attribute) => ({
						label: attribute,
						kind: CompletionItemKind.Property,
						detail: prop.detail,
						documentation: { kind: MarkupKind.Markdown, value: prop.documentation },
						sortText: `0${String(index).padStart(2, '0')}`,
						insertTextFormat: InsertTextFormat.Snippet,
						textEdit: { range: { start, end }, newText: prop.insert.startsWith('bind:') ? prop.insert : `${attribute}="$1"` },
					})),
			) ?? []
		const rejected = new Set(builtin?.rejected ?? [])
		const html = bindAttributeCompletion(document, position, word, tags ?? [builtin?.element ?? nativeTagName(context)], present, '1').filter((item) => !rejected.has(item.label.slice(5)) && !builtinProps.some((prop) => prop.label === item.label))
		return whole(nameOnly([...builtinProps, ...html], valued))
	}
	// `model:va`, `ref:ti`: the name after the prefix has its own completion.
	if (/^(?:model|ref):./.test(word) || (component && /^bind:./.test(word))) return undefined
	const directives = templateDirectives()
		.filter((directive) => directive.on === 'all' || directive.on === (component ? 'component' : 'element'))
		.filter((directive) => !directive.elements || directive.elements.includes((builtin?.element ?? context.tag).toLowerCase()))
		.filter((directive) => directive.name.endsWith(':') || offered(directive.name))
		// The child's own models replace the generic `model:`.
		.filter((directive) => !(memberItems && directive.name === 'model:'))
		// `load:lazy` loads a module of the project: not Meeko's own tags nor `<component is>` (MEEK142).
		.filter((directive) => directive.name !== 'load:lazy' || (!builtin && context.tag !== 'component'))
		.map((directive, index): CompletionItem => ({
			label: directive.name,
			kind: CompletionItemKind.Keyword,
			detail: directive.detail,
			// After the props of a component, which go first.
			sortText: `${memberItems ? '1' : '0'}${String(index).padStart(2, '0')}`,
			insertTextFormat: InsertTextFormat.Snippet,
			textEdit: { range: { start, end }, newText: valued && !directive.name.endsWith(':') ? directive.name : directive.insert },
			...(directive.name.endsWith(':') ? { command: { title: 'Completar', command: 'editor.action.triggerSuggest' } } : {}),
		}))
	// The refs that the script declares and no tag has yet, after the directives.
	const refs = refNameCompletion(source, { start, end }, present)
		.filter((item) => item.sortText?.startsWith('0'))
		.map((item) => ({ ...item, sortText: `0z${item.sortText}` }))
	// The HTML attributes of an element (`type`, `href`, `aria-*`…) after Meeko's directives.
	if (component) return [...ownProps, ...(memberItems ?? []), ...directives, ...refs]
	const rejected = new Set(builtin?.rejected ?? [])
	const html = tags ? whole(nameOnly(dynamicTagAttributeCompletion(document, position, word, tags, present), valued)) : htmlAttributeCompletion(document, position, present, builtin?.element).filter((item) => !rejected.has(item.label))
	// Then each attribute with `bind:` (`bind:class`, `bind:type`…), which `bind` filters to.
	const builtinBound = new Set(builtin?.props.flatMap((prop) => prop.attributes) ?? [])
	const bound = bindAttributeCompletion(document, position, word, tags ?? [builtin?.element ?? nativeTagName(context)], present, '2').filter((item) => !rejected.has(item.label.slice(5)) && !builtinBound.has(item.label) && !builtinBound.has(item.label.slice(5)))
	return [...ownProps, ...directives, ...refs, ...html, ...whole(nameOnly(bound, valued))]
}

/** The attribute names written in the tag of `context`, without the one that starts at `nameStart`. */
function writtenAttributes(source: string, context: TagContext, nameStart: number): Set<string> {
	const names = new Set<string>()
	for (const match of source.slice(context.tagStart, context.tagEnd).matchAll(/\s([^\s=/>"']+)/g)) {
		if (context.tagStart + match.index + 1 !== nameStart) names.add(match[1]!)
	}
	return names
}

export function completion(base: FeatureContext, position: Position): CompletionItem[] | undefined {
	return completionList(base, position)?.items
}

/** Completado con `isIncomplete`: TypeScript no resolvió todavía todos los autoimports. */
export function completionList(base: FeatureContext, position: Position, triggerCharacter?: string): CompletionList | undefined {
	const list = (items: CompletionItem[] | undefined, isIncomplete = false): CompletionList | undefined => items && { isIncomplete, items }
	const sourceOffset = base.document.offsetAt(position)
	const event = base.component.componentEvents?.find((span) => sourceOffset >= span.start && sourceOffset <= span.end)
	if (event) return list(componentEventCompletion(base, event, sourceOffset))
	const model = base.component.componentModels?.find((span) => sourceOffset >= span.start && sourceOffset <= span.end)
	if (model) return list(componentModelCompletion(base, model, sourceOffset))
	const params = snippetTagAt(base.component, sourceOffset, 'params')
	if (params) return list(snippetParamsCompletion(base, params, sourceOffset))
	const snippetName = snippetTagAt(base.component, sourceOffset, 'name')
	if (snippetName) return list(snippetNameCompletion(base, snippetName))
	const context = contextAtPosition(base, position)
	const offset = generatedOffset(context, position)
	if (offset === undefined) return undefined
	// TypeScript answers a trigger character only where it means something: "/" in an import path,
	// a quote in a string with known values (href("/…")), "<" in a type argument.
	// The opening quote of an attribute's value (`bind:item="`) starts an expression: a request
	// without trigger, as if invoked, completes it; TypeScript would only complete a string there.
	const source = base.document.getText()
	const opening = (triggerCharacter === '"' || triggerCharacter === "'") && source[sourceOffset - 1] === triggerCharacter && source[sourceOffset - 2] === '='
	const trigger = triggerCharacter && !opening && (typescriptTriggers as readonly string[]).includes(triggerCharacter) ? { triggerCharacter: triggerCharacter as ts.CompletionsTriggerCharacter, triggerKind: ts.CompletionTriggerKind.TriggerCharacter } : {}
	if (triggerCharacter && !opening && !('triggerCharacter' in trigger)) return undefined
	// Inside a string of `bind:attr="'…'"` TypeScript may have nothing to say: the HTML values still apply.
	const result = context.project.service.getCompletionsAtPosition(context.component.virtualFilename, offset, { ...editorPreferences(context.project.compilerOptions), ...trigger }) ?? (context.component === base.component && valueSiteAt(source, sourceOffset)?.attribute?.startsWith('bind:') ? noCompletions : undefined)
	if (!result) return undefined
	// The script and template of a component outside server/ also run in the browser: no server
	// APIs and no route options there (MEEK108, MEEK073, MEEK109). `<script server>` keeps them all.
	const serverDirectories = context.project.sourceRoots().map((root) => join(root, 'server'))
	const browser =
		context.component === base.component &&
		!serverDirectories.some((directory) => {
			const path = relative(directory, context.component.filename)
			return !path.startsWith('..') && !isAbsolute(path)
		})
	// Never the helpers of the virtual code (`__MeekoEmit`…) nor a name of `@meekojs/meeko` that no
	// public entry exports; one that a public entry exports is imported from it, never by its path.
	const publicImports = new Map<ts.CompletionEntry, string>()
	const offered = new Set<string>()
	// `<script server>` and a component under server/ (an email template) run only on the server:
	// the virtual code and the SSR graph resolve their autoimports with the server target.
	const serverTarget = !browser
	const serverBlock = context.component !== base.component
	// A type the project autoimports (`MeekoLinkProps`) needs no import: its own item stands for it.
	const autoTypes = new Set(
		context.project
			.autoImports()
			.filter((entry) => autoImportedType(entry) && !(serverTarget && entry.browserCode))
			.map((entry) => entry.name),
	)
	const browserCodeNames = new Set(
		context.project
			.autoImports()
			.filter((entry) => entry.browserCode)
			.map((entry) => entry.name),
	)
	const program = context.project.service.getProgram()
	const file = program?.getSourceFile(context.component.virtualFilename)
	const generated = file ? generatedExports(context.component, file) : new Set<string>()
	// getProgram synchronizes the language-service host: capture it once, never per suggestion.
	const publicExports = context.project.publicMeekoExports(program)
	const visible = result.entries.filter((entry) => {
		if (internalName(entry.name) || (entry.hasAction && autoTypes.has(entry.name))) return false
		if (entry.source === undefined && !entry.hasAction && generated.has(entry.name)) return false
		const meeko = meekoAutoImport(context.project, entry, publicExports)
		if (meeko && 'hidden' in meeko) return false
		// `useHead` and `useSeoMeta` are browser code, but a page's `<script server>` imports them from the framework.
		if (serverTarget && entry.hasAction && browserCodeNames.has(entry.name) && !(serverBlock && (pageHeadApis as readonly string[]).includes(entry.name))) return false
		if (meeko) publicImports.set(entry, meeko.specifier)
		const module = meeko?.specifier ?? entry.data?.moduleSpecifier
		if (!entry.hasAction || module === undefined) return true
		// Two paths to the same export become one import.
		const key = `${entry.name}\0${module}`
		if (offered.has(key)) return false
		offered.add(key)
		return true
	})
	const nodeGlobals = browser && program && file ? nodeOnlyGlobals(program, file) : new Set<string>()
	const entries = browser ? visible.filter((entry) => !nodeOnlyCompletion(entry, nodeGlobals) && ![entry.source, entry.data?.moduleSpecifier, entry.data?.fileName].some((module) => serverOnlyCompletion(entry.name, module, serverDirectories))) : visible
	const componentTypes = context.component === base.component ? componentTypeCompletion(context, result) : []
	// The project's own autoimports need no import, as in the build: TypeScript offers them as an
	// import of their file, or not at all when its program lacks the file or a global with the same
	// name (`navigation` of the DOM) hides it. Only where TypeScript lists the globals: any name may go.
	const autoImports = result.isMemberCompletion || !result.entries.some(isGlobalOrKeyword) ? new Map<string, AutoImport>() : projectAutoImports(context.project.autoImports(), serverTarget ? 'server' : 'client')
	const autoImportOf = (entry: ts.CompletionEntry): AutoImport | undefined => {
		const candidate = autoImports.get(entry.name)
		const file = entry.data?.fileName
		return candidate && entry.hasAction && file && pathKey(file) === pathKey(candidate.file) && (entry.data?.exportName ?? entry.name) === candidate.imported ? candidate : undefined
	}
	// A global that the autoimport replaces in the build, as `navigation` replaces the DOM's.
	const completed = entries.filter((entry) => !(autoImports.has(entry.name) && !entry.hasAction && isGlobalOrKeyword(entry)))
	const listed = new Set(completed.filter((entry) => !entry.hasAction || autoImportOf(entry)).map((entry) => entry.name))
	const types = result.entries.some((entry) => entry.kind === ts.ScriptElementKind.interfaceElement || entry.kind === ts.ScriptElementKind.typeElement)
	const values = result.entries.some((entry) => valueKinds.has(entry.kind))
	const missing = [...autoImports.values()].filter((entry) => !listed.has(entry.name) && (entry.typeOnly ? types : values || (entry.alsoType === true && types)))
	const items = [
		...componentTypes,
		...missing.map((entry) => autoImportCompletion(context, entry, offset, base)),
		...completed.flatMap((entry): CompletionItem[] => {
			const autoImport = autoImportOf(entry)
			if (autoImport) return [{ ...autoImportCompletion(context, autoImport, offset, base, entry), kind: completionKind(entry.kind), sortText: entry.sortText }]
			// Another import of a name that the project autoimports, or of one that a local name already takes.
			if (entry.hasAction && autoImports.has(entry.name)) return []
			// A package's exports after the local names and the project's own auto-imports.
			const item: CompletionItem = { label: entry.name, kind: completionKind(entry.kind), sortText: packageCompletion(context.project, entry) ? `${entry.sortText}~` : entry.sortText }
			if (entry.insertText !== undefined) item.insertText = entry.insertText
			if (entry.filterText !== undefined) item.filterText = entry.filterText
			// The identifier being written, as TypeScript tells it: the editor's word may be another
			// (`active:na` with `:` in the word), and the insertion must replace exactly that name.
			const span = entry.replacementSpan ?? result.optionalReplacementSpan
			if (span) {
				const range = sourceRange(context.component, span.start, span.length)
				if (range) item.textEdit = { range: toRange(context.document, range[0], range[1]), newText: entry.insertText ?? entry.name }
			}
			const publicImport = publicImports.get(entry)
			const description = publicImport ?? entry.source
			if (description !== undefined && entry.hasAction) item.labelDetails = { description }
			const data: CompletionData = {
				uri: context.document.uri,
				offset,
				...(context.component === base.component ? {} : { server: true }),
				name: entry.name,
				...(entry.source === undefined ? {} : { source: entry.source }),
				...(entry.data === undefined ? {} : { data: entry.data }),
				...(publicImport === undefined ? {} : { publicImport }),
			}
			item.data = data
			return [item]
		}),
	]
	// In a value of the template (`on:click="…"`, `if:when="…"`, `{…}`): what fits the directive first.
	const site = context.component === base.component && !result.isMemberCompletion && program && file ? valueSiteAt(source, sourceOffset) : undefined
	if (!site || !program || !file) return list(items, result.isIncomplete === true)
	// The whole identifier around the cursor (`ch|ecked`), with the members already written after it
	// (`checked|.value`) unless they are called: a path (`checked.value`) replaces the reference.
	const written = /[\w$]*$/.exec(source.slice(0, sourceOffset))![0]
	const rest = source.slice(sourceOffset)
	const identifier = /^[\w$]*/.exec(rest)![0]
	const members = /^(?:\.[\w$]+)*/.exec(rest.slice(identifier.length))![0]
	const called = /^\s*\(/.test(rest.slice(identifier.length + members.length))
	const range = { start: base.document.positionAt(sourceOffset - written.length), end: base.document.positionAt(sourceOffset + identifier.length + (called ? 0 : members.length)) }
	const mapped = (start: number, end: number): Range | undefined => {
		const span = sourceRange(context.component, start, end - start)
		return span && toRange(context.document, span[0], span[1])
	}
	const local = (item: CompletionItem): boolean => {
		const data = item.data as CompletionData | undefined
		return data !== undefined && data.source === undefined && data.data === undefined
	}
	return list(typedValueCompletion({ program, file, offset, site, range, sourceRange: mapped, items, local }), result.isIncomplete === true)
}

const noCompletions: ts.CompletionInfo = { isGlobalCompletion: false, isMemberCompletion: false, isNewIdentifierLocation: false, entries: [] }

const valueKinds: ReadonlySet<string> = new Set([
	ts.ScriptElementKind.variableElement,
	ts.ScriptElementKind.constElement,
	ts.ScriptElementKind.letElement,
	ts.ScriptElementKind.functionElement,
	ts.ScriptElementKind.localFunctionElement,
])

/**
 * The autoimports of the project's own files (the folders of `app/`, `shared/` and `server/` of the
 * project, its layers and modules), by name, that a component's script (`client`) or its
 * `<script server>` block (`server`) resolves as the build does. Package exports such as `useHead`
 * keep TypeScript's import from their public entry; components are tags, and the quick fix of an
 * ambiguous name imports one of its files.
 */
function projectAutoImports(registry: readonly AutoImport[], target: 'client' | 'server'): Map<string, AutoImport> {
	const available = registry.filter((entry) => (entry.scope === 'shared' || entry.scope === 'app' || entry.scope === target) && !(entry.browserCode && target === 'server'))
	// An ambiguous name (two files export it) completes through TypeScript's import, never alone.
	const counts = new Map<string, number>()
	for (const entry of available) counts.set(entry.name, (counts.get(entry.name) ?? 0) + 1)
	const result = new Map<string, AutoImport>()
	for (const entry of available) {
		if (entry.specifier !== undefined || entry.component || entry.componentType) continue
		if (counts.get(entry.name) === 1) result.set(entry.name, entry)
	}
	return result
}

/**
 * An autoimported name, completed without an import. With TypeScript's `entry`, its details come from
 * TypeScript without the import; without it, from the export in the program.
 */
function autoImportCompletion(context: FeatureContext, autoImport: AutoImport, offset: number, base: FeatureContext, entry?: ts.CompletionEntry): CompletionItem {
	const data: CompletionData = {
		uri: context.document.uri,
		offset,
		...(context.component === base.component ? {} : { server: true }),
		name: autoImport.name,
		...(entry?.source === undefined ? {} : { source: entry.source }),
		...(entry?.data === undefined ? {} : { data: entry.data }),
		autoImport: { file: autoImport.file, imported: autoImport.imported },
	}
	return {
		label: autoImport.name,
		kind: autoImport.typeOnly ? CompletionItemKind.Interface : autoImport.alsoType ? CompletionItemKind.Class : CompletionItemKind.Variable,
		sortText: '16',
		labelDetails: { description: relative(context.project.root, autoImport.file).replaceAll('\\', '/') },
		data,
	}
}

/** The type of an autoimported export, when its file is in the program. */
function autoImportDetail(program: ts.Program | undefined, name: string, autoImport: { readonly file: string; readonly imported: string }): string | undefined {
	const source = program?.getSourceFile(autoImport.file)
	if (!program || !source) return undefined
	const checker = program.getTypeChecker()
	const module = checker.getSymbolAtLocation(source)
	let symbol = module && checker.getExportsOfModule(module).find((candidate) => candidate.name === autoImport.imported)
	if (!symbol) return undefined
	if (symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
	if (!(symbol.flags & ts.SymbolFlags.Value)) {
		return `type ${name} = ${checker.typeToString(checker.getDeclaredTypeOfSymbol(symbol), undefined, ts.TypeFormatFlags.InTypeAlias)}`
	}
	return `${name}: ${checker.typeToString(checker.getTypeOfSymbolAtLocation(symbol, source))}`
}

/** Note of an autoimported name in its completion. */
function autoImportNote(project: MeekoProject, file: string): string {
	return t('Auto-imported from `{0}`: it needs no import.', relative(project.root, file).replaceAll('\\', '/'))
}

/**
 * Types that the project autoimports from a package or a component: those of the components
 * (`AppCardProps`…), of the built-in tags (`MeekoLinkProps`…) and `RouteId`.
 */
function autoImportedType(entry: AutoImport): boolean {
	return entry.componentType === true || (entry.typeOnly && entry.specifier !== undefined)
}

/**
 * The types the project autoimports (`AppCardProps`, `MeekoLinkProps`, `RouteId`…) where TypeScript
 * completes type names, without an import: the component's script gets them when it uses them, so
 * they are not in scope until then. One the component already uses is TypeScript's own entry.
 */
function componentTypeCompletion(context: FeatureContext, result: ts.CompletionInfo): CompletionItem[] {
	if (!result.entries.some((entry) => entry.kind === ts.ScriptElementKind.interfaceElement || entry.kind === ts.ScriptElementKind.typeElement)) return []
	const listed = new Set(result.entries.filter((entry) => !entry.hasAction).map((entry) => entry.name))
	return context.project
		.autoImports()
		.filter((entry) => autoImportedType(entry) && !entry.deprecatedFor && !listed.has(entry.name))
		.map((entry): CompletionItem => {
			const path = entry.specifier ?? relative(context.project.root, entry.file).replaceAll('\\', '/')
			return {
				label: entry.name,
				kind: CompletionItemKind.Interface,
				sortText: '15',
				labelDetails: { description: path },
				detail: `type ${entry.name} = ${entry.imported}`,
				documentation: { kind: MarkupKind.Markdown, value: t('`{0}` from `{1}`, auto-imported.', entry.imported, path) },
			}
		})
}

export function resolveCompletion(base: FeatureContext, item: CompletionItem): CompletionItem {
	const data = item.data as CompletionData | undefined
	if (!data) return item
	const server = data.server ? base.component.server : undefined
	if (data.server && !server) return item
	const context = server ? { ...base, component: server } : base
	if (data.autoImport && !data.data) {
		const detail = autoImportDetail(context.project.service.getProgram(), data.name, data.autoImport)
		if (detail) item.detail = detail
		item.documentation = { kind: MarkupKind.Markdown, value: autoImportNote(context.project, data.autoImport.file) }
		return item
	}
	const details = context.project.service.getCompletionEntryDetails(context.component.virtualFilename, data.offset, data.name, formatSettings({ tabSize: 2, insertSpaces: true }), data.source, editorPreferences(context.project.compilerOptions), data.data)
	if (!details) return item
	const detail = publicTypeText(context.project.service.getProgram(), ts.displayPartsToString(details.displayParts))
	if (detail) item.detail = detail
	const documentation = documentationMarkdown(details.documentation)
	if (data.autoImport) {
		// The build adds the import; TypeScript's code action would write it into the component.
		const note = autoImportNote(context.project, data.autoImport.file)
		item.documentation = { kind: MarkupKind.Markdown, value: documentation ? `${documentation}\n\n${note}` : note }
		return item
	}
	if (documentation) item.documentation = { kind: MarkupKind.Markdown, value: documentation }
	// A name of `@meekojs/meeko` that TypeScript would import by its path comes from its public entry.
	const typeOnly = details.kind === ts.ScriptElementKind.interfaceElement || details.kind === ts.ScriptElementKind.typeElement
	const actions =
		data.publicImport === undefined
			? details.codeActions
			: [
					{
						description: `import from ${data.publicImport}`,
						changes: [
							{
								fileName: context.component.virtualFilename,
								textChanges: [{ span: { start: 0, length: 0 }, newText: `import { ${typeOnly ? 'type ' : ''}${data.data?.exportName ?? data.name} } from ${JSON.stringify(data.publicImport)};\n` }],
							},
						],
					},
				]
	const edits =
		actions?.flatMap((action) => {
			const mapped = mapFileChanges(context, action.changes)
			return mapped?.[context.document.uri] ?? []
		}) ?? []
	if (edits.length) item.additionalTextEdits = edits
	return item
}

export function hover(base: FeatureContext, position: Position): Hover | undefined {
	const sourceOffset = base.document.offsetAt(position)
	const tag = componentTagAt(base.component, sourceOffset)
	const tagStart = tag && (tag.closeStart !== undefined && sourceOffset >= tag.closeStart ? tag.closeStart : tag.start)
	// `<MeekoLink>`, `<MeekoOutlet />`: the props of Meeko's own tag, with its documentation.
	const builtin = tag && builtinTagHover(base, tag)
	if (tag && builtin) return { contents: { kind: MarkupKind.Markdown, value: builtin }, range: toRange(base.document, tagStart!, tagStart! + tag.name.length) }
	if (tag?.file) {
		const child = base.project.component(tag.file)
		// A generic child shows its type parameters as this tag's props resolve them.
		const summary = genericTagMarkdown(base, tag) ?? (child && componentMarkdown(base, child, tag.name))
		const file = componentFile(base, tag.file)
		return {
			contents: { kind: MarkupKind.Markdown, value: summary ?? ['```ts', `<${tag.name} />`, '```', '', t('Component · [{0}]({1})', file.label, file.uri)].join('\n') },
			range: toRange(base.document, tagStart!, tagStart! + tag.name.length),
		}
	}
	// `<component is>` with HTML tags: the elements it may render.
	const element = dynamicTagHover(base.document, position)
	if (element) return element
	// The `html` directive inserts unescaped HTML: its hover carries the safety warning.
	const htmlDirective = base.component.htmlDirectives?.find((span) => sourceOffset >= span.start && sourceOffset < span.end)
	if (htmlDirective) {
		return { contents: { kind: MarkupKind.Markdown, value: htmlDirectiveDocs() }, range: toRange(base.document, htmlDirective.start, htmlDirective.end) }
	}
	// The static `action="/api/…"` of a `<form>` of `useForm`: its route, as the `action` of the script shows it.
	const action = formActionHover(base, sourceOffset)
	if (action) return { contents: { kind: MarkupKind.Markdown, value: action.markdown }, ...(action.range ? { range: toRange(base.document, action.range[0], action.range[1]) } : {}) }
	const snippet = snippetTagAt(base.component, sourceOffset, 'name')
	const snippetSignature = snippet ? snippetParameters(base, snippet) : undefined
	if (snippet && snippetSignature) {
		const name = base.component.source.slice(snippet.nameStart, snippet.nameEnd)
		const parameters = snippetSignature.parameters.map((parameter) => `${parameter.name}: ${parameter.type}`).join(', ')
		return {
			contents: {
				kind: MarkupKind.Markdown,
				value: ['```ts', `(snippet) ${name}${snippetSignature.optional ? '?' : ''}(${parameters})`, '```', ...(snippetSignature.documentation ? ['', snippetSignature.documentation] : [])].join('\n'),
			},
			range: toRange(base.document, snippet.nameStart, snippet.nameEnd),
		}
	}
	const context = contextAtPosition(base, position)
	const offset = generatedOffset(context, position)
	if (offset === undefined) return undefined
	// Meeko's own sections: routes, endpoints and procedures, child components and reactive values.
	const sections: HoverSection[] = []
	const target = appTargetHover(context, offset)
	if (target) sections.push(target)
	if (context.component === base.component) {
		const module = componentModuleAt(context, offset)
		const summary = module && componentMarkdown(context, module.component, module.node.text)
		if (module && summary) sections.push({ markdown: summary })
		// `AppCardSnippets` (or an imported `ComponentSnippets`): the component it belongs to.
		const typed = module ? undefined : componentTypeAt(context, offset)
		const typedSummary = typed && componentMarkdown(context, typed.component, componentTagName(context, typed.component), false)
		if (typed) {
			const file = componentFile(context, typed.component.filename)
			sections.push({ markdown: [t('`{0}` from [{1}]({2})', typed.type, file.label, file.uri), ...(typedSummary ? ['', typedSummary] : [])].join('\n') })
		}
		const reactive = reactiveHover(context, sourceOffset)
		if (reactive) sections.push(reactive)
	}
	const quick = context.project.service.getQuickInfoAtPosition(context.component.virtualFilename, offset)
	// The helpers of the virtual code (`__MeekoEmit`, `__meeko_tag`…) are not the component's.
	const info = quick && !internalName(context.component.code.slice(quick.textSpan.start, quick.textSpan.start + quick.textSpan.length)) ? quick : undefined
	if (!info && !sections.length) return undefined
	const parts: string[] = []
	let range: readonly [number, number] | undefined
	if (info) {
		let signature = publicTypeText(context.project.service.getProgram(), ts.displayPartsToString(info.displayParts ?? []))
		// A prop on a component tag shows its default value: `(property) size?: "sm" | "md" = "md"`.
		if (info.kind === ts.ScriptElementKind.memberVariableElement && context.component === base.component) {
			const name = context.component.code.slice(info.textSpan.start, info.textSpan.start + info.textSpan.length).replace(/^["']|["']$/g, '')
			const prop = componentTagMembers(base, position)?.props.find((member) => member.name === name)
			if (prop?.default !== undefined) signature = `${signature} = ${prop.default}`
		}
		const documentation = documentationMarkdown(info.documentation)
		const tags = (info.tags ?? []).map((tag) => `*@${tag.name}*${tag.text ? ` — ${documentationMarkdown(tag.text)}` : ''}`)
		parts.push(['```typescript', signature, '```', ...(documentation ? ['', documentation] : []), ...(tags.length ? ['', tags.join('\n\n')] : [])].join('\n'))
		range = sourceRange(context.component, info.textSpan.start, info.textSpan.length)
	}
	for (const section of sections) {
		parts.push(section.markdown)
		range ??= section.range
	}
	const value = parts.join('\n\n---\n\n')
	return { contents: { kind: MarkupKind.Markdown, value }, ...(range ? { range: toRange(context.document, range[0], range[1]) } : {}) }
}

export function definition(base: FeatureContext, position: Position): Location[] | undefined {
	// A component tag goes to its `.meeko`, also when it is an autoimport without a source import.
	const tag = componentTagAt(base.component, base.document.offsetAt(position))
	// `<MeekoLink>` goes to the interface of its props, `MeekoLinkProps`.
	const builtin = tag?.builtin && builtinTagDefinition(base, tag)
	if (builtin) return builtin
	const target = tag?.file ? base.locate(tag.file) : undefined
	if (target) return [{ uri: target.uri, range: toRange(target.document, 0, 0) }]
	// The static `action="/api/…"` of a `<form>` of `useForm` goes to its handler.
	const action = formActionDefinition(base, base.document.offsetAt(position))
	if (action) return action
	const context = contextAtPosition(base, position)
	const offset = generatedOffset(context, position)
	if (offset === undefined) return undefined
	// A route id goes to its page and an endpoint or procedure to its handler.
	const app = appTargetDefinition(context, offset)
	if (app) return app
	// A component's type goes to the macro that declares it in its `.meeko`, or to its start.
	const typed = componentTypeAt(context, offset)
	const owner = typed && base.locate(typed.component.filename)
	if (typed && owner) {
		const macro = componentTypeDeclaration(typed.component.source, typed.type)
		return [{ uri: owner.uri, range: toRange(owner.document, macro?.start ?? 0, macro?.end ?? 0) }]
	}
	const definitions = (context.project.service.getDefinitionAtPosition(context.component.virtualFilename, offset) ?? []).filter((item) => !internalName(item.name))
	return dedupeLocations(definitions.flatMap((item) => serverExportLocation(context, item.fileName, item.textSpan) ?? locationOf(context, item.fileName, item.textSpan) ?? []))
}

/** Macro whose type argument or value gives each type of a component's module. */
const componentTypeMacros: Readonly<Record<string, string>> = {
	ComponentProps: 'defineProps',
	ComponentEmits: 'defineEmits',
	ComponentSnippets: 'defineSnippets',
	ComponentModels: 'defineModel',
	ComponentExposed: 'defineExpose',
}

/** Span of the macro behind a component type in the component's `<script>`, if it has one. */
function componentTypeDeclaration(source: string, type: string): { start: number; end: number } | undefined {
	const macro = componentTypeMacros[type]
	const script = /<script\b(?![^>]*\bserver\b)[^>]*>/.exec(source)
	if (!macro || !script) return undefined
	const body = script.index + script[0].length
	const match = new RegExp(`\\b${macro}\\b`).exec(source.slice(body))
	return match ? { start: body + match.index, end: body + match.index + macro.length } : undefined
}

/** A page-data declaration goes to the export of `<script server>` that it stands for. */
function serverExportLocation(context: FeatureContext, fileName: string, span: ts.TextSpan): Location | undefined {
	const virtual = context.project.virtualEntry(fileName)
	const declaration = virtual?.serverExports?.find((entry) => span.start >= entry.generatedStart && span.start < entry.generatedEnd)
	const target = declaration && context.locate(virtual!.filename)
	return declaration && target ? { uri: target.uri, range: toRange(target.document, declaration.sourceStart, declaration.sourceEnd) } : undefined
}

export function references(base: FeatureContext, position: Position, includeDeclaration: boolean): Location[] | undefined {
	const context = contextAtPosition(base, position)
	const offset = generatedOffset(context, position)
	if (offset === undefined) return undefined
	const symbols = context.project.service.findReferences(context.component.virtualFilename, offset) ?? []
	const declarations = new Set(symbols.map((symbol) => `${symbol.definition.fileName}:${symbol.definition.textSpan.start}`))
	const locations = symbols.flatMap((symbol) => symbol.references.filter((reference) => includeDeclaration || (!reference.isDefinition && !declarations.has(`${reference.fileName}:${reference.textSpan.start}`))).flatMap((reference) => locationOf(context, reference.fileName, reference.textSpan) ?? []))
	return dedupeLocations(locations)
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

export function prepareRename(base: FeatureContext, position: Position): { range: Range; placeholder: string } | undefined {
	const context = contextAtPosition(base, position)
	const offset = generatedOffset(context, position)
	if (offset === undefined) return undefined
	const info = context.project.service.getRenameInfo(context.component.virtualFilename, offset, renamePreferences)
	if (!info.canRename) return undefined
	const range = sourceRange(context.component, info.triggerSpan.start, info.triggerSpan.length)
	return range ? { range: toRange(context.document, range[0], range[1]), placeholder: context.document.getText().slice(range[0], range[1]) } : undefined
}

export function rename(base: FeatureContext, position: Position, newName: string): WorkspaceEdit | undefined {
	const context = contextAtPosition(base, position)
	const offset = generatedOffset(context, position)
	if (offset === undefined) return undefined
	const info = context.project.service.getRenameInfo(context.component.virtualFilename, offset, renamePreferences)
	if (!info.canRename) return undefined
	let locations = context.project.service.findRenameLocations(context.component.virtualFilename, offset, false, false, renamePreferences) ?? []
	// A destructured name of `defineProps` is a local name: renaming it keeps the prop
	// (`{ label }` → `{ label: title }`), as in a JavaScript destructuring; the prop itself is
	// renamed from its declaration in the type.
	const pattern = context === base ? definePropsPatternSpan(base.component.source, base.component.filename) : undefined
	if (pattern) {
		const local = context.project.service.findRenameLocations(context.component.virtualFilename, offset, false, false, { ...userPreferences, providePrefixAndSuffixTextForRename: true }) ?? []
		const keeps = local.some((location) => {
			if (location.fileName !== context.component.virtualFilename || !location.prefixText) return false
			const start = context.component.toSource(location.textSpan.start)
			return start !== undefined && start >= pattern.start && start < pattern.end
		})
		if (keeps) locations = local
	}
	const changes: Record<string, TextEdit[]> = {}
	const seen = new Set<string>()
	for (const location of locations) {
		const target = locationOf(context, location.fileName, location.textSpan)
		if (!target) continue
		const key = `${target.uri}:${target.range.start.line}:${target.range.start.character}`
		if (seen.has(key)) continue
		seen.add(key)
		;(changes[target.uri] ??= []).push({ range: target.range, newText: `${location.prefixText ?? ''}${newName}${location.suffixText ?? ''}` })
	}
	return { changes }
}

/**
 * Edits that replace every use of the variable declared at `position` (not its declaration), in
 * the script and the template: `replacement` receives the name and gives the new text. A
 * shorthand property keeps its key (`{ x }` → `{ x: x.value }`).
 */
export function usageEdits(base: FeatureContext, position: Position, replacement: (name: string) => string): TextEdit[] | undefined {
	const context = contextAtPosition(base, position)
	const offset = generatedOffset(context, position)
	if (offset === undefined) return undefined
	const locations = context.project.service.findRenameLocations(context.component.virtualFilename, offset, false, false, { ...userPreferences, providePrefixAndSuffixTextForRename: true }) ?? []
	const declaration = base.document.offsetAt(position)
	const edits: TextEdit[] = []
	const seen = new Set<string>()
	for (const location of locations) {
		const target = locationOf(context, location.fileName, location.textSpan)
		if (!target || target.uri !== base.document.uri) continue
		const start = base.document.offsetAt(target.range.start)
		const key = `${start}:${base.document.offsetAt(target.range.end)}`
		if (start === declaration || seen.has(key)) continue
		seen.add(key)
		const name = base.document.getText(target.range)
		edits.push({ range: target.range, newText: `${location.prefixText ?? ''}${replacement(name)}${location.suffixText ?? ''}` })
	}
	return edits
}

export function signatureHelp(base: FeatureContext, position: Position): SignatureHelp | undefined {
	const context = contextAtPosition(base, position)
	const offset = generatedOffset(context, position)
	if (offset === undefined) return undefined
	const help = context.project.service.getSignatureHelpItems(context.component.virtualFilename, offset, {})
	if (!help) return undefined
	const signatures = help.items.map((item): SignatureInformation => {
		const separator = ts.displayPartsToString(item.separatorDisplayParts)
		let label = ts.displayPartsToString(item.prefixDisplayParts)
		const parameters: ParameterInformation[] = item.parameters.map((parameter, index) => {
			if (index > 0) label += separator
			const start = label.length
			label += ts.displayPartsToString(parameter.displayParts)
			const documentation = documentationMarkdown(parameter.documentation)
			return { label: [start, label.length], ...(documentation ? { documentation } : {}) }
		})
		label += ts.displayPartsToString(item.suffixDisplayParts)
		const documentation = documentationMarkdown(item.documentation)
		return { label, parameters, ...(documentation ? { documentation: { kind: MarkupKind.Markdown, value: documentation } } : {}) }
	})
	return { signatures, activeSignature: help.selectedItemIndex, activeParameter: help.argumentIndex }
}

/** Tokens semánticos de script y expresiones de plantilla; los multilínea se dividen por línea. */
export function semanticTokens(context: FeatureContext): SemanticTokens {
	const { document } = context
	const tokens: Array<{ start: number; end: number; type: number; modifiers: number }> = []
	for (const component of virtualDocuments(context.component)) {
		const encoded = context.project.service.getEncodedSemanticClassifications(component.virtualFilename, { start: 0, length: component.code.length }, ts.SemanticClassificationFormat.TwentyTwenty).spans
		for (let index = 0; index < encoded.length; index += 3) {
			const generatedStart = encoded[index]!
			const length = encoded[index + 1]!
			const classification = encoded[index + 2]!
			const type = (classification >> 8) - 1
			if (type < 0 || type >= semanticTypes.length || length <= 0) continue
			const range = sourceRange(component, generatedStart, length)
			if (!range) continue
			// TypeScript encodes modifiers from bit 0 in the legend's order. The declaration bit is
			// dropped so a declaration and its uses share one color; bits beyond the legend are ignored.
			tokens.push({ start: range[0], end: range[1], type, modifiers: classification & 0b11110 })
		}
	}
	addReactiveModifiers(context, tokens)
	tokens.sort((left, right) => left.start - right.start || left.end - right.end)
	// Tag and attribute names keep the grammar's color: `variant` in `<Button variant="…">` is a prop
	// key in the virtual code, and its `property` token would paint it like a TypeScript property.
	const template = templateExpressionRanges(document.getText())
	let range = 0
	const painted = (start: number): boolean => {
		if (!template || start < template.template.contentStart || start >= template.template.contentEnd) return true
		while (range < template.ranges.length && template.ranges[range]![1] <= start) range++
		const current = template.ranges[range]
		return current !== undefined && current[0] <= start
	}
	const builder = new SemanticTokensBuilder()
	let previousEnd = -1
	for (const token of tokens) {
		if (token.start < previousEnd || !painted(token.start)) continue
		previousEnd = token.end
		const start = document.positionAt(token.start)
		const end = document.positionAt(token.end)
		for (let line = start.line; line <= end.line; line++) {
			const from = line === start.line ? start.character : 0
			const to = line === end.line ? end.character : lineLength(document, line)
			if (to > from) builder.push(line, from, to - from, token.type, token.modifiers)
		}
	}
	return builder.build()
}

/**
 * Tokens semánticos de las líneas de un rango, a partir de los del documento completo (en caché por
 * versión): el editor pinta antes lo visible sin recalcular el componente.
 * @param tokens Tokens del documento completo.
 * @param range Rango visible que pide el cliente.
 * @returns Tokens que empiezan dentro de las líneas del rango.
 */
export function semanticTokensInRange(tokens: SemanticTokens, range: Range): SemanticTokens {
	const data: number[] = []
	let line = 0
	let character = 0
	let previousLine = 0
	let previousCharacter = 0
	for (let index = 0; index < tokens.data.length; index += 5) {
		const deltaLine = tokens.data[index]!
		line += deltaLine
		character = deltaLine === 0 ? character + tokens.data[index + 1]! : tokens.data[index + 1]!
		if (line < range.start.line) continue
		if (line > range.end.line) break
		data.push(line - previousLine, line === previousLine ? character - previousCharacter : character, tokens.data[index + 2]!, tokens.data[index + 3]!, tokens.data[index + 4]!)
		previousLine = line
		previousCharacter = character
	}
	return { data }
}

/**
 * Diferencia entre dos resultados de tokens semánticos como una sola edición: el prefijo y el sufijo
 * comunes no se envían. Al escribir en una línea sólo cambian sus tokens y los desplazamientos.
 * @param previous Datos que el cliente ya tiene.
 * @param next Datos nuevos del documento.
 * @returns Las ediciones que convierten `previous` en `next`; vacías si son iguales.
 */
export function semanticTokensEdits(previous: readonly number[], next: readonly number[]): SemanticTokensEdit[] {
	let start = 0
	while (start < previous.length && start < next.length && previous[start] === next[start]) start++
	let previousEnd = previous.length
	let nextEnd = next.length
	while (previousEnd > start && nextEnd > start && previous[previousEnd - 1] === next[nextEnd - 1]) {
		previousEnd--
		nextEnd--
	}
	if (start === previousEnd && start === nextEnd) return []
	return [{ start, deleteCount: previousEnd - start, data: next.slice(start, nextEnd) }]
}

/**
 * Marks reactive declarations and their uses (`signal`, `computed`, `resource`), writes of `.value`
 * (`modification`) and the tokens of template expressions that read a reactive value (`reactive`).
 */
function addReactiveModifiers(context: FeatureContext, tokens: Array<{ start: number; end: number; type: number; modifiers: number }>): void {
	const analysis = analyzeReactivity(context.project.service, context.component)
	const extra = new Map<number, { end: number; type: number; modifiers: number }>()
	const add = (start: number, end: number, type: string, modifiers: number): void => {
		const previous = extra.get(start)
		extra.set(start, { end, type: semanticTypes.indexOf(type), modifiers: (previous?.modifiers ?? 0) | modifiers })
	}
	for (const declaration of analysis.declarations) {
		const kind = modifierBit(declaration.kind)
		add(declaration.start, declaration.end, 'variable', kind)
		for (const access of declaration.accesses) {
			add(access.start, access.end, 'variable', kind)
			if (access.write && access.member) add(access.member.start, access.member.end, access.member.name === 'value' ? 'property' : 'method', modifierBit('modification'))
		}
	}
	// A template expression may appear more than once in the virtual code: every copy gets the modifiers.
	const starts = new Set<number>()
	for (const token of tokens) {
		const found = extra.get(token.start)
		if (!found) continue
		token.modifiers |= found.modifiers
		starts.add(token.start)
	}
	for (const [start, token] of extra) {
		if (!starts.has(start)) tokens.push({ start, end: token.end, type: token.type, modifiers: token.modifiers })
	}
	if (!analysis.reactiveExpressions.length) return
	const reactive = modifierBit('reactive')
	for (const token of tokens) {
		if (analysis.reactiveExpressions.some(([start, end]) => token.start >= start && token.end <= end)) token.modifiers |= reactive
	}
}

function lineLength(document: TextDocument, line: number): number {
	const text = document.getText({ start: { line, character: 0 }, end: { line: line + 1, character: 0 } })
	return text.replace(/\r?\n$|\r$/, '').length
}

const navigationKinds: Record<string, SymbolKind> = {
	module: SymbolKind.Module,
	class: SymbolKind.Class,
	'local class': SymbolKind.Class,
	enum: SymbolKind.Enum,
	'enum member': SymbolKind.EnumMember,
	interface: SymbolKind.Interface,
	type: SymbolKind.TypeParameter,
	method: SymbolKind.Method,
	property: SymbolKind.Property,
	getter: SymbolKind.Property,
	setter: SymbolKind.Property,
	constructor: SymbolKind.Constructor,
	function: SymbolKind.Function,
	'local function': SymbolKind.Function,
	const: SymbolKind.Constant,
	let: SymbolKind.Variable,
	var: SymbolKind.Variable,
	'local var': SymbolKind.Variable,
	alias: SymbolKind.Variable,
}

function sections(source: string, filename: string): SfcSection[] {
	const parsed = parseSfc(source, filename)
	// The implicit script of a file without `<script lang="ts">` has no text to edit or navigate.
	return [...(parsed.script.implicit ? [] : [parsed.script]), ...(parsed.server ? [parsed.server] : []), parsed.template, ...(parsed.style ? [parsed.style] : [])].sort((left, right) => left.start - right.start)
}

/** Documento virtual de una sección TypeScript (`<script>` o `<script server>`). */
function sectionDocument(component: VirtualComponent, section: SfcSection): VirtualComponent | undefined {
	return section.name === 'server' ? component.server : section.name === 'script' ? component : undefined
}

/** Documento con todo el texto fuera de una sección sustituido por espacios; conserva posiciones. */
function maskedSection(document: TextDocument, section: SfcSection, language: string): TextDocument {
	const source = document.getText()
	const masked = source.slice(0, section.contentStart).replace(/[^\r\n]/g, ' ') + section.content + source.slice(section.contentEnd).replace(/[^\r\n]/g, ' ')
	return TextDocument.create(`${document.uri}#${language}`, language, document.version, masked)
}

export function documentSymbols(context: FeatureContext): DocumentSymbol[] {
	const { document } = context
	const byPosition = (left: DocumentSymbol, right: DocumentSymbol) => left.range.start.line - right.range.start.line || left.range.start.character - right.range.start.character
	const scriptSymbols = (component: VirtualComponent): DocumentSymbol[] => {
		const convert = (item: ts.NavigationTree): DocumentSymbol | undefined => {
			const span = item.spans[0]
			const body = span && sourceRange(component, span.start, span.length)
			if (!body || item.text.startsWith('__meeko_')) return undefined
			const name = (item.nameSpan && sourceRange(component, item.nameSpan.start, item.nameSpan.length)) ?? [body[0], body[0]]
			// The selection must lie inside the range: in `sender.value = () => {}` TypeScript gives the
			// function as the span and `value` as the name, so the range grows to cover both.
			const range: [number, number] = [Math.min(body[0], name[0]), Math.max(body[1], name[1])]
			const children = (item.childItems ?? []).flatMap((child) => convert(child) ?? []).sort(byPosition)
			return {
				name: item.text,
				kind: navigationKinds[item.kind] ?? SymbolKind.Variable,
				range: toRange(document, range[0], range[1]),
				selectionRange: toRange(document, name[0], name[1]),
				...(children.length ? { children } : {}),
			}
		}
		const tree = context.project.service.getNavigationTree(component.virtualFilename)
		return (tree.childItems ?? []).flatMap((item) => convert(item) ?? []).sort(byPosition)
	}
	return sections(document.getText(), context.component.filename).map((section) => {
		let children: DocumentSymbol[] = []
		const virtual = sectionDocument(context.component, section)
		if (virtual) children = scriptSymbols(virtual)
		else if (section.name === 'template') {
			const html = maskedSection(document, section, 'html')
			children = htmlLanguageService.findDocumentSymbols2(html, htmlLanguageService.parseHTMLDocument(html))
		} else if (section.name === 'style') {
			const css = maskedSection(document, section, 'css')
			children = cssLanguageService.findDocumentSymbols2(css, cssLanguageService.parseStylesheet(css))
		}
		const tagEnd = section.contentStart
		return {
			name: section.name === 'server' ? '<script server>' : `<${section.name}>`,
			kind: SymbolKind.Module,
			range: toRange(document, section.start, section.end),
			selectionRange: toRange(document, section.start, tagEnd),
			...(children.length ? { children } : {}),
		}
	})
}

export function foldingRanges(context: FeatureContext): FoldingRange[] {
	const { component, document } = context
	const ranges: FoldingRange[] = []
	const add = (startLine: number, endLine: number, kind?: string): void => {
		if (endLine > startLine) ranges.push({ startLine, endLine, ...(kind ? { kind } : {}) })
	}
	for (const section of sections(document.getText(), component.filename)) {
		add(document.positionAt(section.start).line, document.positionAt(section.end).line - 1)
		if (section.name === 'template') {
			ranges.push(...htmlLanguageService.getFoldingRanges(maskedSection(document, section, 'html'), {}))
		} else if (section.name === 'style') {
			ranges.push(...cssLanguageService.getFoldingRanges(maskedSection(document, section, 'css'), {}))
		}
	}
	for (const virtual of virtualDocuments(component))
		for (const span of context.project.service.getOutliningSpans(virtual.virtualFilename)) {
			const range = sourceRange(virtual, span.textSpan.start, span.textSpan.length)
			if (!range) continue
			const kind = span.kind === ts.OutliningSpanKind.Comment ? FoldingRangeKind.Comment : span.kind === ts.OutliningSpanKind.Imports ? FoldingRangeKind.Imports : span.kind === ts.OutliningSpanKind.Region ? FoldingRangeKind.Region : undefined
			const end = document.positionAt(range[1])
			// Like VS Code's TypeScript support, keep the closing brace line visible.
			const endLine = end.character > 0 && /^\s*[}\])]/.test(document.getText().slice(document.offsetAt({ line: end.line, character: 0 }), range[1])) ? end.line - 1 : end.line
			add(document.positionAt(range[0]).line, endLine, kind)
		}
	const seen = new Set<string>()
	return ranges
		.filter((range) => {
			const key = `${range.startLine}:${range.endLine}`
			if (seen.has(key)) return false
			seen.add(key)
			return true
		})
		.sort((left, right) => left.startLine - right.startLine || right.endLine - left.endLine)
}

function formatSettings(options: Pick<FormattingOptions, 'tabSize' | 'insertSpaces'>, newline = '\n'): ts.FormatCodeSettings {
	return {
		tabSize: options.tabSize,
		indentSize: options.tabSize,
		convertTabsToSpaces: options.insertSpaces,
		newLineCharacter: newline,
		insertSpaceBeforeAndAfterBinaryOperators: true,
		insertSpaceAfterCommaDelimiter: true,
		insertSpaceAfterSemicolonInForStatements: true,
	}
}

/** Opciones de formato de Meeko; el servidor las lee de la sección `meeko.format`. */
export interface MeekoFormatSettings {
	/**
	 * Indenta un nivel el contenido de `<script>`, `<script server>`, `<template>` y `<style>`,
	 * como `vueIndentScriptAndStyle` de Prettier. Con `false` (por defecto) se quita esa indentación.
	 */
	readonly indentSections?: boolean
}

/**
 * Formatea los scripts con TypeScript y plantilla y estilos con los servicios HTML y CSS.
 * Formatear es idempotente con y sin `indentSections`.
 */
/** Entorno del formateo que decide el servidor, no el usuario. */
export interface FormattingEnvironment {
	/** `false` en workspaces no confiables: no se carga el Prettier del proyecto. Por defecto `true`. */
	readonly trusted?: boolean
	readonly log?: (message: string) => void
}

/**
 * Formatea el documento completo con Prettier y el plugin `@meekojs/meeko/prettier`: el Prettier
 * del proyecto con su configuración si el workspace es confiable y lo tiene, o el incluido con las
 * opciones del editor. El formateador anterior sólo se usa si no hay ningún Prettier disponible.
 * Un archivo que no compila no se formatea, ni uno que `.prettierignore` o `.gitignore` excluyen
 * (como en la CLI de Prettier; tampoco cae al formateador anterior). No admite formateo de rango.
 */
export async function formatting(context: FeatureContext, options: FormattingOptions, settings: MeekoFormatSettings = {}, environment: FormattingEnvironment = {}): Promise<TextEdit[]> {
	const { component, document } = context
	const source = document.getText()
	const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error))
	let editor: typeof PrettierEditor | undefined
	try {
		editor = await import('../formatters/prettier/editor')
	} catch (error) {
		environment.log?.(t('Prettier is not available; using the bundled formatter: {0}', describe(error)))
	}
	if (editor) {
		try {
			const result = await editor.formatWithPrettier({
				text: source,
				filename: component.filename,
				tabSize: options.tabSize,
				insertSpaces: options.insertSpaces,
				...(settings.indentSections !== undefined ? { indentSections: settings.indentSections } : {}),
				trusted: environment.trusted !== false,
			})
			if (result?.ignored) return []
			if (result) return result.text === source ? [] : [{ range: toRange(document, 0, source.length), newText: result.text }]
			environment.log?.(t('Prettier is not installed; using the bundled formatter'))
		} catch (error) {
			environment.log?.(t('{0}: could not format: {1}', component.filename, describe(error)))
			return []
		}
	}
	return builtinFormatting(context, options, settings)
}

/** Formateador anterior (TypeScript, HTML y CSS por sección), último recurso sin Prettier. */
function builtinFormatting(context: FeatureContext, options: FormattingOptions, settings: MeekoFormatSettings): TextEdit[] {
	const { component, document } = context
	const source = document.getText()
	const edits: TextEdit[] = []
	const newline = source.includes('\r\n') ? '\r\n' : '\n'
	const indent = settings.indentSections === true
	const unit = options.insertSpaces ? ' '.repeat(options.tabSize) : '\t'
	for (const section of sections(source, component.filename)) {
		const virtual = sectionDocument(component, section)
		if (virtual) {
			const script = virtual.spans[0]!
			const generated = context.project.service.getFormattingEditsForRange(virtual.virtualFilename, script.generatedStart, script.generatedEnd, { ...formatSettings(options, newline), baseIndentSize: indent ? options.tabSize : 0 })
			for (const edit of generated) {
				const range = sourceRange(virtual, edit.span.start, edit.span.length)
				if (!range || range[1] > section.contentEnd) continue
				// Code that starts on the opening tag's line stays right after it.
				if (indent && range[0] === section.contentStart && !edit.newText.trim() && !/[\r\n]/.test(edit.newText)) continue
				edits.push({ range: toRange(document, range[0], range[1]), newText: edit.newText })
			}
			continue
		}
		const language = section.name === 'template' ? 'html' : 'css'
		// The HTML formatter has no base indentation: wrapping the template in an
		// element makes it indent every top-level node one level while still
		// leaving `pre`, `textarea` and other unformatted content untouched.
		const wrap = language === 'html' && indent
		const wrapperStart = `<meeko-template>${newline}`
		const wrapperEnd = `${newline}</meeko-template>`
		const input = wrap ? `${wrapperStart}${section.content.trim()}${wrapperEnd}` : section.content
		const embedded = TextDocument.create(`${document.uri}#${language}`, language, document.version, input)
		const generated = language === 'html' ? htmlLanguageService.format(embedded, undefined, { tabSize: options.tabSize, insertSpaces: options.insertSpaces }) : cssLanguageService.format(embedded, undefined, { tabSize: options.tabSize, insertSpaces: options.insertSpaces })
		let formatted = input
		for (const edit of [...generated].sort((a, b) => embedded.offsetAt(b.range.start) - embedded.offsetAt(a.range.start))) {
			formatted = formatted.slice(0, embedded.offsetAt(edit.range.start)) + edit.newText + formatted.slice(embedded.offsetAt(edit.range.end))
		}
		if (wrap) {
			const start = formatted.indexOf('>') + 1
			const end = formatted.lastIndexOf('</meeko-template>')
			formatted = formatted
				.slice(start, end)
				.replace(/^[ \t]*(?:\r\n|\r|\n)/, '')
				.replace(/(?:\r\n|\r|\n)[ \t]*$/, '')
		}
		// The HTML and CSS formatters may emit LF in a CRLF document.
		formatted = formatted.replace(/\r\n|\r|\n/g, newline)
		if (language === 'css') {
			// The CSS formatter starts every rule at column 0; the base level is added afterwards.
			formatted = formatted
				.split(/\r\n|\r|\n/)
				.map((line) => (indent && line.trim() ? `${unit}${line}` : line))
				.join(newline)
		}
		if (formatted.trim()) {
			if (!formatted.startsWith('\n') && !formatted.startsWith('\r\n')) formatted = newline + formatted
			if (!formatted.endsWith('\n')) formatted += newline
		}
		if (formatted !== section.content) edits.push({ range: toRange(document, section.contentStart, section.contentEnd), newText: formatted })
	}
	return edits
}

/** `code` wrapped in the `<script lang="ts">` that a file without one gets before its template. */
function implicitScriptText(source: string, code: string): string {
	const newline = source.includes('\r\n') ? '\r\n' : '\n'
	const body = code.endsWith('\n') ? code : `${code}${newline}`
	return `<script lang="ts">${newline}${body}</script>${newline}${newline}`
}

/** Traduce cambios de TypeScript; descarta el conjunto si algún cambio cae en código sintético. */
/**
 * TypeScript adds a name to an import that the virtual code generated for an autoimport
 * (`import { signal as signal } from "@meekojs/meeko"` gets `, type Signal`), which does not exist in
 * the `.meeko`: the name gets an import of its own, `import { type Signal } from "@meekojs/meeko";`.
 */
function generatedImportAddition(code: string, change: ts.TextChange): string | undefined {
	if (/^\s*import\b/.test(change.newText)) return undefined
	const lineStart = code.lastIndexOf('\n', change.span.start - 1) + 1
	const lineEnd = code.indexOf('\n', change.span.start)
	const statement = /^import\s+(type\s+)?\{[^}]*\}\s+from\s+(["'][^"']+["'])/.exec(code.slice(lineStart, lineEnd < 0 ? undefined : lineEnd))
	const names = change.newText.replace(/^[\s,]+|[\s,]+$/g, '')
	if (!statement || !names || /[{}\n]/.test(names)) return undefined
	return `import ${statement[1] ?? ''}{ ${names} } from ${statement[2]};\n`
}

export function mapFileChanges(context: FeatureContext, changes: readonly ts.FileTextChanges[]): Record<string, TextEdit[]> | undefined {
	const result: Record<string, TextEdit[]> = {}
	for (const change of changes) {
		if (change.isNewFile) return undefined
		const virtual = context.project.virtualEntry(change.fileName)
		const target = context.locate(virtual?.filename ?? change.fileName)
		if (!target) return undefined
		for (const textChange of change.textChanges) {
			let range: [number, number] | undefined
			let newText = textChange.newText
			if (virtual) {
				range = sourceRange(virtual, textChange.span.start, textChange.span.length)
				const script = virtual.spans[0]!
				const added = !range && textChange.span.start < script.generatedStart ? generatedImportAddition(virtual.code, textChange) : undefined
				if (added) newText = added
				if ((textChange.span.length === 0 || added) && (!range || range[0] === script.sourceStart) && textChange.span.start <= script.generatedStart) {
					// New imports go at the top of the script, after the line break that follows <script>.
					let at = script.sourceStart
					const text = target.document.getText()
					if (text.startsWith('\r\n', at)) at += 2
					else if (text[at] === '\n') at += 1
					range = [at, at]
					// A file without <script lang="ts"> gets one, before its template.
					if (virtual.implicitScript) {
						;(result[target.uri] ??= []).push({ range: toRange(target.document, at, at), newText: implicitScriptText(text, newText) })
						continue
					}
				}
			} else range = [textChange.span.start, textChange.span.start + textChange.span.length]
			if (!range) return undefined
			;(result[target.uri] ??= []).push({ range: toRange(target.document, range[0], range[1]), newText })
		}
	}
	return result
}

function overlaps(left: Range, right: Range): boolean {
	const before = (a: Position, b: Position) => a.line < b.line || (a.line === b.line && a.character <= b.character)
	return before(left.start, right.end) && before(right.start, left.end)
}

/**
 * Correcciones rápidas: imports de TypeScript, autoimports ambiguos, `params` en rutas estáticas y
 * `each:key` en listas; la refactorización de un sidecar `x.route.ts` a `<script server>` y «Generar
 * campos desde el schema» sobre un `useForm`.
 */
export function codeActions(context: FeatureContext, range: Range, diagnostics: readonly Diagnostic[], capabilities: EditCapabilities = {}, only?: readonly string[]): CodeAction[] {
	const { document } = context
	const actions: CodeAction[] = []
	const service = context.project.service
	const fixable = new Set(service.getSupportedCodeFixes().map(Number))
	for (const diagnostic of diagnostics) {
		const code = typeof diagnostic.code === 'string' ? Number(/^TS(\d+)$/.exec(diagnostic.code)?.[1]) : diagnostic.code
		if (code === undefined || !Number.isFinite(code) || !fixable.has(code)) continue
		const scoped = contextAt(context, document.offsetAt(diagnostic.range.start))
		const component = scoped.component
		const start = component.toGenerated(document.offsetAt(diagnostic.range.start))
		const end = component.toGenerated(document.offsetAt(diagnostic.range.end))
		if (start === undefined || end === undefined) continue
		let fixes: readonly ts.CodeFixAction[]
		try {
			fixes = service.getCodeFixesAtPosition(component.virtualFilename, start, Math.max(start, end), [code], formatSettings({ tabSize: 2, insertSpaces: true }), editorPreferences(context.project.compilerOptions))
		} catch {
			continue
		}
		for (const fix of fixes) {
			const changes = mapFileChanges(scoped, fix.changes)
			if (!changes) continue
			actions.push({
				title: fix.description,
				kind: CodeActionKind.QuickFix,
				diagnostics: [diagnostic],
				...(fix.fixName === 'import' ? { isPreferred: true } : {}),
				edit: { changes },
			})
		}
	}
	for (const component of virtualDocuments(context.component)) {
		const scoped = { ...context, component }
		actions.push(...autoImportActions(scoped, range, diagnostics))
		actions.push(...staticHrefActions(scoped, range, diagnostics))
	}
	actions.push(...eachKeyActions(context, range))
	actions.push(...sidecarActions(context, range, capabilities, only))
	actions.push(...generateFieldsActions(context, range))
	if (!only?.length) return actions
	// A client that asks for some kinds only gets those and their subkinds.
	return actions.filter((action) => action.kind !== undefined && only.some((kind) => action.kind === kind || action.kind!.startsWith(`${kind}.`)))
}

function importStatement(context: FeatureContext, entry: AutoImport): string {
	const component = context.component
	let specifier = entry.specifier ?? relative(dirname(component.filename), entry.file).replaceAll('\\', '/')
	if (!entry.specifier && !specifier.startsWith('.')) specifier = `./${specifier}`
	// With the extension only where the project's tsconfig requires it, like TypeScript's own imports.
	if (!entry.component && !entry.specifier) specifier = specifier.replace(/\.[cm]?ts$/, nodeModuleResolution(context.project.compilerOptions) ? '.js' : '')
	return entry.component ? `import * as ${entry.name} from ${JSON.stringify(specifier)};` : `import ${entry.typeOnly ? 'type ' : ''}{ ${entry.imported === entry.name ? entry.name : `${entry.imported} as ${entry.name}`} } from ${JSON.stringify(specifier)};`
}

function scriptInsertion(context: FeatureContext): Range {
	const script = context.component.spans[0]!
	const text = context.document.getText()
	let at = script.sourceStart
	if (text.startsWith('\r\n', at)) at += 2
	else if (text[at] === '\n') at += 1
	return toRange(context.document, at, at)
}

function autoImportActions(context: FeatureContext, range: Range, diagnostics: readonly Diagnostic[]): CodeAction[] {
	const actions: CodeAction[] = []
	const reported = diagnostics.filter((item) => item.code === 'MEEK_AUTOIMPORT')
	for (const problem of context.component.problems) {
		if (problem.kind !== 'ambiguous') continue
		const occurrence = identifierRange(context, problem.name)
		// A component and its <script server> block resolve autoimports separately.
		const related = occurrence ? reported.filter((item) => overlaps(item.range, occurrence)) : reported
		if (!related.length && !(occurrence && overlaps(occurrence, range))) continue
		for (const candidate of problem.candidates) {
			const statement = importStatement(context, candidate)
			const newline = context.document.getText().includes('\r\n') ? '\r\n' : '\n'
			actions.push({
				title: t('Import {0} from {1}', problem.name, candidate.specifier ?? relative(dirname(context.component.filename), candidate.file).replaceAll('\\', '/')),
				kind: CodeActionKind.QuickFix,
				...(related.length ? { diagnostics: related } : {}),
				edit: {
					changes: {
						[context.document.uri]: [
							{
								range: scriptInsertion(context),
								newText: context.component.implicitScript ? implicitScriptText(context.document.getText(), `${statement}${newline}`) : `${statement}${newline}`,
							},
						],
					},
				},
			})
		}
	}
	return actions
}

/** Rango de la primera referencia a un identificador en el código del componente. */
export function identifierRange(context: Pick<FeatureContext, 'component' | 'document'>, name: string): Range | undefined {
	const { component, document } = context
	const file = ts.createSourceFile(component.virtualFilename, component.code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	let found: [number, number] | undefined
	const visit = (node: ts.Node): void => {
		if (found) return
		if (ts.isIdentifier(node) && node.text === name) {
			const range = sourceRange(component, node.getStart(file), node.getWidth(file))
			if (range) {
				found = range
				return
			}
		}
		ts.forEachChild(node, visit)
	}
	visit(file)
	return found ? toRange(document, found[0], found[1]) : undefined
}

function staticHrefActions(context: FeatureContext, range: Range, diagnostics: readonly Diagnostic[]): CodeAction[] {
	const { component, document } = context
	const file = ts.createSourceFile(component.virtualFilename, component.code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const actions: CodeAction[] = []
	const visit = (node: ts.Node): void => {
		if (ts.isCallExpression(node)) {
			const callee = node.expression
			const named = (ts.isIdentifier(callee) && callee.text === 'href') || (ts.isPropertyAccessExpression(callee) && callee.name.text === 'href')
			// `href(id, options)` or `href(routes, id, options)`.
			const [first, second, third] = node.arguments
			const [id, options] = first && ts.isStringLiteralLike(first) ? [first, second] : [second, third]
			if (named && id && options && ts.isStringLiteralLike(id) && !id.text.includes('[') && ts.isObjectLiteralExpression(options)) {
				const index = options.properties.findIndex((property) => property.name && ts.isIdentifier(property.name) && property.name.text === 'params')
				const property = options.properties[index]
				if (property) {
					let start: number
					let end: number
					if (options.properties.length === 1) {
						start = id.getEnd()
						end = options.getEnd()
					} else if (index < options.properties.length - 1) {
						start = property.getStart(file)
						end = options.properties[index + 1]!.getStart(file)
					} else {
						start = options.properties[index - 1]!.getEnd()
						end = property.getEnd()
					}
					const removal = sourceRange(component, start, end - start)
					const call = sourceRange(component, node.getStart(file), node.getWidth(file))
					if (removal && call) {
						const target = toRange(document, removal[0], removal[1])
						const callRange = toRange(document, call[0], call[1])
						const related = diagnostics.filter((item) => overlaps(item.range, callRange))
						if (overlaps(callRange, range) || related.length) {
							actions.push({
								title: t('Remove params from the static route {0}', JSON.stringify(id.text)),
								kind: CodeActionKind.QuickFix,
								...(related.length ? { diagnostics: related, isPreferred: true } : {}),
								edit: { changes: { [document.uri]: [{ range: target, newText: '' }] } },
							})
						}
					}
				}
			}
		}
		ts.forEachChild(node, visit)
	}
	visit(file)
	return actions
}
