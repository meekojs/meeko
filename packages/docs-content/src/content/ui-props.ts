import type TS from '@typescript/typescript6'

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import { currentLocale, repositoryRoot, sourceCache } from './repository'

/*
 * The props of the components of `@meekojs/ui`, read from their sources with the TypeScript checker: the
 * type, the description and the version come from the JSDoc of `UI<Name>Props` (the same text the editor
 * shows), and the default from `defineProps` in the component. The JSDoc is in Spanish; the English text of
 * each description lives in apps/ui/translations/props/<Component>.json next to the Spanish it translates, so a
 * changed JSDoc shows as an outdated translation. The site of UI shows the tables with <DocsApi>;
 * scripts/ui-props.ts writes them to apps/ui before its dev, build and check, and the guide of the components
 * gets its reference when it is rendered (see {@link withUIApiReference}), so that no table is written by hand.
 */

/** A row of the props table of a component, the shape <DocsApi> takes. */
export interface UIPropRow {
	readonly name: string
	readonly type: string
	readonly description: string
	readonly default?: string
	readonly since?: string
}

/** The languages of the site of UI: Spanish, from the JSDoc, and English, from the translations. */
export type UIPropLocale = 'en' | 'es'

/** A row as read from the sources: a prop, the slots of `ui`, or the attributes the root receives. */
type SourceRow = (UIPropRow & { readonly kind: 'prop'; readonly required: boolean }) | { readonly kind: 'model'; readonly name: string; readonly type: string; readonly default?: string } | { readonly kind: 'ui'; readonly slots: readonly string[] } | { readonly kind: 'attributes' }

/** The English text of each prop description, with the Spanish it was translated from: `UIPage.layout`. */
export type UIPropTranslations = Readonly<Record<string, Readonly<Record<string, { readonly es: string; readonly en: string }>>>>

/** A snippet or an event of a component, with the names of its parameters: `item(item, current)`, `close`. */
export interface UIComponentMember {
	readonly name: string
	readonly params: readonly string[]
}

/** The snippets and the events of a component, as its `defineSnippets` and `defineEmits` declare them. */
export interface UIComponentMembers {
	readonly snippets: readonly UIComponentMember[]
	readonly events: readonly UIComponentMember[]
}

/**
 * The tables in every language; the descriptions whose English is missing or was written for another text; and
 * the props that come from a variant of the recipe without a declaration of their own (`VariantProps` gives them
 * no JSDoc, so neither the editor nor the table could describe them); the snippets and events of each one; the
 * props that every alternative of its type requires; and the shape of the props that are arrays of objects.
 */
export interface UIPropTables {
	readonly tables: Readonly<Record<UIPropLocale, Readonly<Record<string, readonly UIPropRow[]>>>>
	readonly missing: readonly string[]
	readonly outdated: readonly string[]
	readonly undeclared: readonly string[]
	readonly members: Readonly<Record<string, UIComponentMembers>>
	readonly required: Readonly<Record<string, readonly string[]>>
	/** The short shape of the props that are arrays of objects, by component and prop: `{title, description?, …}[]`. */
	readonly shapes: Readonly<Record<string, Readonly<Record<string, string>>>>
	/** The fields of the objects that the props take, by component: `items.badge`, with the types of UI that declare each one. */
	readonly fields: Readonly<Record<string, readonly UIPropField[]>>
}

/** A field of an object that a prop takes, written from the prop: `groups.items.badge`. */
export interface UIPropField {
	readonly path: string
	/** The interfaces and type aliases of the sources that declare it; none for an object written in place. */
	readonly types: readonly string[]
}

/** The components that have no props, so no table: `<UIApp>` only hosts the modals. */
const withoutProps = new Set(['UIApp'])

/** Every public component of `@meekojs/ui` and of `@meekojs/ui/editor`, with props or without them, by name. */
export function uiComponentNames(): string[] {
	return [...componentFiles(repositoryRoot()).keys()].sort((a, b) => a.localeCompare(b))
}

/** Every public component of `@meekojs/ui` with props, by name: each one gets its table. */
export function documentedComponents(): string[] {
	return uiComponentNames().filter((name) => !withoutProps.has(name))
}

/** Where scripts/ui-props.ts writes the tables, from the repository root; ignored by git, like every `*.generated.ts`. */
export const uiPropsModulePath = 'apps/ui/app/utils/ui-props.generated.ts'

/** The English descriptions, one file per component (`UIPage.json`), from the repository root. */
export const uiPropsTranslationsPath = 'apps/ui/translations/props'

/** The English descriptions of every component, from their files in uiPropsTranslationsPath. */
export function readUIPropTranslations(): UIPropTranslations {
	const folder = `${repositoryRoot()}/${uiPropsTranslationsPath}`
	if (!existsSync(folder)) return {}
	const translations: Record<string, UIPropTranslations[string]> = {}
	for (const file of readdirSync(folder).filter((name) => name.endsWith('.json'))) translations[file.replace(/\.json$/, '')] = JSON.parse(readFileSync(`${folder}/${file}`, 'utf8')) as UIPropTranslations[string]
	return translations
}

const uiFolder = 'packages/ui'

/** The rows the generator writes itself, in each language. */
const generatedText: Record<UIPropLocale, { required: string; model: (binding: string) => string; slots: (names: string) => string; attributes: UIPropRow }> = {
	es: {
		required: 'Obligatoria.',
		model: (binding) => `Modelo: enlaza una señal con \`${binding}\`.`,
		slots: (names) => `Clases adicionales de cada slot: ${names}.`,
		attributes: { name: 'atributos', type: 'HTML', description: 'Los demás atributos, como `lang` o `dir`, llegan a la raíz.' },
	},
	en: {
		required: 'Required.',
		model: (binding) => `Model: bind a signal with \`${binding}\`.`,
		slots: (names) => `Additional classes of each slot: ${names}.`,
		attributes: { name: 'attributes', type: 'HTML', description: 'The other attributes, such as `lang` or `dir`, reach the root.' },
	},
}

/**
 * The file of each component by its name, as the module of UI names them: `Page/Index.meeko` is `UIPage` and
 * `Layout/Default/Index.meeko` is `UILayoutDefault` (see packages/ui/src/component-names.ts).
 */
function componentFiles(root: string): Map<string, string> {
	const files = new Map<string, string>()
	// The components of the module and those of `@meekojs/ui/editor`, a module of its own.
	for (const folder of [`${root}/${uiFolder}/src/app/components`, `${root}/${uiFolder}/src/editor/components`]) {
		for (const entry of readdirSync(folder, { recursive: true }) as string[]) {
			const path = entry.replaceAll('\\', '/')
			if (!/(?:^|\/)Index\.meeko$/.test(path) || path.split('/').includes('internal')) continue
			files.set(`UI${path.split('/').slice(0, -1).join('')}`, `${folder}/${path}`)
		}
	}
	return files
}

/**
 * The defaults that the `<script>` of a component gives its props, as source text: in the destructuring,
 * `const { a = 'x' } = defineProps<…>()`, or in the argument, `defineProps<…>({ a: 'x' })`. A default that is a
 * constant is left out: its name says nothing to the reader, and the JSDoc of the prop gives the value.
 */
function propDefaults(ts: typeof TS, file: string): Map<string, string> {
	const script = /<script\b[^>]*lang="ts"[^>]*>([\s\S]*?)<\/script>/.exec(readFileSync(file, 'utf8'))?.[1] ?? ''
	const source = ts.createSourceFile(file, script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const defaults = new Map<string, string>()
	const text = (node: TS.Expression): string => (ts.isStringLiteral(node) ? node.text : node.getText())
	const add = (name: string, value: TS.Expression): void => {
		if (!ts.isIdentifier(value)) defaults.set(name, text(value))
	}
	const visit = (node: TS.Node): void => {
		if (ts.isCallExpression(node) && node.expression.getText() === 'defineProps') {
			const [argument] = node.arguments
			if (argument && ts.isObjectLiteralExpression(argument)) {
				for (const property of argument.properties) if (ts.isPropertyAssignment(property)) add(property.name.getText(), property.initializer)
			}
			const declaration = node.parent
			if (ts.isVariableDeclaration(declaration) && ts.isObjectBindingPattern(declaration.name)) {
				for (const element of declaration.name.elements) if (element.initializer) add((element.propertyName ?? element.name).getText(), element.initializer)
			}
		}
		ts.forEachChild(node, visit)
	}
	visit(source)
	return defaults
}

/** The models of a component, `defineModel<T>(name?, { default })`: `model` binds the unnamed one, `model:name` the others. */
function componentModels(ts: typeof TS, file: string): SourceRow[] {
	const script = /<script\b[^>]*lang="ts"[^>]*>([\s\S]*?)<\/script>/.exec(readFileSync(file, 'utf8'))?.[1] ?? ''
	const source = ts.createSourceFile(file, script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const models: SourceRow[] = []
	const visit = (node: TS.Node): void => {
		if (ts.isCallExpression(node) && node.expression.getText() === 'defineModel') {
			const [first, second] = node.arguments
			const name = first && ts.isStringLiteral(first) ? first.text : undefined
			const options = [first, second].find((argument) => argument && ts.isObjectLiteralExpression(argument)) as TS.ObjectLiteralExpression | undefined
			const initial = options?.properties.find((property): property is TS.PropertyAssignment => ts.isPropertyAssignment(property) && property.name.getText() === 'default')?.initializer
			const value = initial === undefined ? undefined : ts.isStringLiteral(initial) ? initial.text : initial.getText().replace(/\s+as\s+.*$/, '')
			models.push({ kind: 'model', name: name === undefined ? 'model' : `model:${name}`, type: node.typeArguments?.[0]?.getText() ?? 'unknown', ...(value === undefined ? {} : { default: value }) })
		}
		ts.forEachChild(node, visit)
	}
	visit(source)
	return models
}

/** The `<script lang="ts">` of a component, which the program loads as `Index.meeko.ts` beside it. */
const componentScript = (file: string): string => /<script\b[^>]*lang="ts"[^>]*>([\s\S]*?)<\/script>/.exec(readFileSync(file, 'utf8'))?.[1] ?? ''

/** The name an index signature gives its members: `panel-<id>` for `[id: \`panel-${string}\`]`, `<key>` for any other key. */
function indexName(ts: typeof TS, index: TS.IndexInfo): string {
	if (!(index.keyType.flags & ts.TypeFlags.TemplateLiteral)) return '<key>'
	const parameter = index.declaration?.parameters[0]?.name.getText() ?? 'key'
	return (index.keyType as TS.TemplateLiteralType).texts.join(`<${parameter}>`)
}

/**
 * The members of the type that `defineSnippets<…>()` or `defineEmits<…>()` receive in the `<script>` of a
 * component, loaded in the program as `Index.meeko.ts` so that its imports resolve: written inline
 * (`{ close: []; change: [page: number] }`, also intersections and one per key, `cell-<key>`) or a type the
 * checker resolves (`TooltipSnippets`, `ThemeToggleSnippets` of the core). A string index, one per name, is
 * `<key>`; an index of a template literal is named after its key, with the name of the parameter in place of the
 * placeholder: `[id: \`panel-${string}\`]` is `panel-<id>`.
 */
function componentMembers(ts: typeof TS, checker: TS.TypeChecker, source: TS.SourceFile | undefined, macro: string): UIComponentMember[] {
	let argument: TS.TypeNode | undefined
	const visit = (node: TS.Node): void => {
		if (ts.isCallExpression(node) && node.expression.getText() === macro) argument ??= node.typeArguments?.[0]
		ts.forEachChild(node, visit)
	}
	if (source) visit(source)
	if (!argument) return []
	const params = (node: TS.TypeNode | undefined): string[] => (node && ts.isTupleTypeNode(node) ? node.elements.map((element) => (ts.isNamedTupleMember(element) ? element.name.text : element.getText())) : [])
	const written = (node: TS.TypeNode): UIComponentMember[] | undefined => {
		if (ts.isTypeLiteralNode(node)) return node.members.filter(ts.isPropertySignature).map((member) => ({ name: member.name.getText(), params: params(member.type) }))
		if (ts.isIntersectionTypeNode(node)) {
			const parts = node.types.map(written)
			return parts.every(Boolean) ? parts.flatMap((part) => part!) : undefined
		}
		// One per key, `[K in keyof T as \`cell-${K}\`]`: written as the pattern of its name, `cell-<key>`.
		if (ts.isMappedTypeNode(node))
			return [
				{
					name: node.nameType
						? node.nameType
								.getText()
								.replace(/^`|`$/g, '')
								.replace(/\$\{\w+\}/g, '<key>')
						: '<key>',
					params: params(node.type),
				},
			]
		return undefined
	}
	const inline = written(argument)
	if (inline) return inline
	const tupleParams = (type: TS.Type): string[] => {
		const tuple = checker.getNonNullableType(type)
		const labels = checker.isTupleType(tuple) ? (tuple as TS.TupleTypeReference).target.labeledElementDeclarations : undefined
		return (labels ?? []).map((label) => (label ? label.name.getText() : '')).filter(Boolean)
	}
	const type = checker.getTypeFromTypeNode(argument)
	const members = checker.getPropertiesOfType(type).map((property) => ({ name: property.name, params: tupleParams(checker.getTypeOfSymbol(property)) }))
	for (const index of checker.getIndexInfosOfType(type)) members.push({ name: indexName(ts, index), params: tupleParams(index.type) })
	return members
}

/** The most keys of an object that {@link arrayShape} names before it cuts with `…`. */
const maxShapeKeys = 6

/**
 * The short shape of an array of objects, `{title, description?, …}[]`: the keys of its element in the order its
 * type declares them, `?` for an optional one, cut at {@link maxShapeKeys}. `undefined` for anything else: a union or
 * a generic element, an array of primitives, a function.
 */
function arrayShape(ts: typeof TS, checker: TS.TypeChecker, type: TS.Type): string | undefined {
	const array = checker.getNonNullableType(type)
	if (!checker.isArrayType(array)) return undefined
	const element = checker.getTypeArguments(array as TS.TypeReference)[0]
	if (!element || element.isUnion() || !(element.flags & ts.TypeFlags.Object) || checker.getSignaturesOfType(element, ts.SignatureKind.Call).length) return undefined
	const keys = checker.getPropertiesOfType(element)
	if (!keys.length) return undefined
	const named = keys.slice(0, maxShapeKeys).map((key) => (key.flags & ts.SymbolFlags.Optional ? `${key.name}?` : key.name))
	return `{${named.join(', ')}${keys.length > maxShapeKeys ? ', …' : ''}}[]`
}

/** The most objects inside objects that {@link propFields} follows from a prop: `groups.items.badge`. */
const maxFieldDepth = 3

/**
 * The fields that the sources of UI declare for the object, or the array of objects, that a prop takes, also those
 * of only some of the alternatives of a union. A type inside itself, such as a tree of items, is followed once.
 */
function propFields(ts: typeof TS, checker: TS.TypeChecker, own: (declaration: TS.Declaration) => boolean, type: TS.Type, path: string, outer: readonly TS.Symbol[] = []): UIPropField[] {
	const alternatives = (value: TS.Type): TS.Type[] => {
		const present = checker.getNonNullableType(value)
		if (present.isUnion()) return present.types.flatMap(alternatives)
		return checker.isArrayType(present) ? alternatives(checker.getTypeArguments(present as TS.TypeReference)[0]!) : [present]
	}
	const fields = new Map<string, Set<string>>()
	for (const object of alternatives(type)) {
		if (!(object.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) || checker.getSignaturesOfType(object, ts.SignatureKind.Call).length) continue
		for (const property of checker.getPropertiesOfType(object)) {
			const declarations = (property.getDeclarations() ?? []).filter((declaration) => own(declaration) && ts.isPropertySignature(declaration))
			if (!declarations.length || outer.includes(property)) continue
			const name = `${path}.${property.name}`
			const types = fields.get(name) ?? new Set<string>()
			fields.set(name, types)
			for (const { parent } of declarations) {
				const declared = ts.isInterfaceDeclaration(parent) ? parent : ts.findAncestor(parent, ts.isTypeAliasDeclaration)
				if (declared) types.add(declared.name.text)
			}
			if (outer.length + 1 >= maxFieldDepth) continue
			for (const field of propFields(ts, checker, own, checker.getTypeOfSymbol(property), name, [...outer, property])) fields.set(field.path, new Set([...(fields.get(field.path) ?? []), ...field.types]))
		}
	}
	return [...fields].map(([path, types]) => ({ path, types: [...types] }))
}

/**
 * A type as the table writes it: a union of literals spelled out (`docs | dashboard | landing`), and any other
 * type as its declaration writes it (`UIBrand`, `readonly UINavigationLink[]`), without the `undefined` of an
 * optional prop.
 */
function typeText(ts: typeof TS, checker: TS.TypeChecker, type: TS.Type, declaration: TS.Declaration | undefined): string {
	const members = (type.isUnion() ? type.types : [type]).filter((member) => !(member.flags & ts.TypeFlags.Undefined))
	if (members.length && members.every((member) => member.isStringLiteral())) return members.map((member) => (member as TS.StringLiteralType).value).join(' | ')
	if (members.length && members.every((member) => member.flags & ts.TypeFlags.BooleanLiteral)) return 'boolean'
	const written = declaration && ts.isPropertySignature(declaration) ? declaration.type?.getText().replace(/\s*\|\s*undefined$/, '') : undefined
	return written ?? members.map((member) => checker.typeToString(member, undefined, ts.TypeFormatFlags.NoTruncation)).join(' | ')
}

/**
 * Whether a file of the TypeScript program is a source of `@meekojs/ui`. TypeScript names its files with `/`, also on
 * Windows, where the root of the repository comes with `\`: both are compared with `/`.
 */
export function isUISource(fileName: string, root: string): boolean {
	return fileName.replaceAll('\\', '/').startsWith(`${root.replaceAll('\\', '/')}/${uiFolder}/src/`)
}

/** The rows of each component as its sources give them, in Spanish. */
function sourceRows(components: readonly string[], undeclared: string[], members: Record<string, UIComponentMembers>, required: Record<string, string[]>, shapes: Record<string, Record<string, string>>, fields: Record<string, UIPropField[]>): Record<string, SourceRow[]> {
	const ts = createRequire(import.meta.url)('@typescript/typescript6') as typeof TS
	// With `/`, as TypeScript names the files it asks the host for: the scripts of the components are found by that name.
	const root = repositoryRoot().replaceAll('\\', '/')
	const parsed = ts.getParsedCommandLineOfConfigFile(
		`${root}/${uiFolder}/tsconfig.json`,
		{},
		{
			...ts.sys,
			onUnRecoverableConfigFileDiagnostic(diagnostic) {
				throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
			},
		},
	)
	if (!parsed) throw new Error(`${uiFolder}/tsconfig.json could not be read`)
	const files = componentFiles(root)
	// The props type of a component lives in the types.ts beside it (`UIContainerProps`, even if
	// @meekojs/ui/runtime does not export it) or, for an older one, comes from the runtime entry.
	const typeFiles = [...files.values()].flatMap((file) => ['types.ts', 'theme.ts'].map((name) => file.replace(/Index\.meeko$/, name))).filter((file) => existsSync(file))
	const entry = `${root}/${uiFolder}/src/runtime.ts`
	// The script of each component, as a TypeScript file beside it: its imports resolve as in the editor.
	const scripts = new Map([...files.values()].map((file) => [`${file}.ts`, componentScript(file)]))
	const host = ts.createCompilerHost({ ...parsed.options, noEmit: true })
	const { fileExists, getSourceFile, readFile } = host
	host.fileExists = (name) => scripts.has(name) || fileExists.call(host, name)
	host.readFile = (name) => scripts.get(name) ?? readFile.call(host, name)
	host.getSourceFile = (name, language, ...rest) => (scripts.has(name) ? ts.createSourceFile(name, scripts.get(name)!, language, true, ts.ScriptKind.TS) : getSourceFile.call(host, name, language, ...rest))
	const program = ts.createProgram([entry, ...typeFiles, ...scripts.keys()], { ...parsed.options, noEmit: true }, host)
	const checker = program.getTypeChecker()
	const exportsOf = (file: string): Map<string, TS.Symbol> => {
		const module = program.getSourceFile(file) && checker.getSymbolAtLocation(program.getSourceFile(file)!)
		return new Map(module ? checker.getExportsOfModule(module).map((symbol) => [symbol.name, symbol]) : [])
	}
	const runtime = exportsOf(entry)
	const own = (declaration: TS.Declaration): boolean => isUISource(declaration.getSourceFile().fileName, root)
	const tables: Record<string, SourceRow[]> = {}
	const objects: Array<{ component: string; name: string; type: TS.Type }> = []
	for (const component of components) {
		const file = files.get(component)
		if (!file) throw new Error(`${component}: no Index.meeko in ${uiFolder}/src/app/components`)
		const symbol = exportsOf(file.replace(/Index\.meeko$/, 'types.ts')).get(`${component}Props`) ?? runtime.get(`${component}Props`)
		if (!symbol) throw new Error(`${component}: neither its types.ts nor @meekojs/ui/runtime export ${component}Props`)
		const type = checker.getDeclaredTypeOfSymbol(symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol)
		const defaults = propDefaults(ts, file)
		const script = program.getSourceFile(`${file}.ts`)
		members[component] = { snippets: componentMembers(ts, checker, script, 'defineSnippets'), events: componentMembers(ts, checker, script, 'defineEmits') }
		// The variants of the recipes of the component: the properties of the `<Name>ThemeProps` of its theme.ts.
		const variants = new Set([...exportsOf(file.replace(/Index\.meeko$/, 'theme.ts')).values()].filter((exported) => exported.name.endsWith('ThemeProps')).flatMap((exported) => checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(exported)).map((variant) => variant.name)))
		const rows: SourceRow[] = []
		const requiredProps: string[] = (required[component] = [])
		const componentShapes: Record<string, string> = (shapes[component] = {})
		let attributes = false
		for (const property of checker.getPropertiesOfType(type)) {
			const declaration = (property.getDeclarations() ?? []).find(own)
			if (!declaration) {
				if (variants.has(property.name)) undeclared.push(`${component}.${property.name}`)
				else attributes = true
				continue
			}
			const propertyType = checker.getTypeOfSymbol(property)
			if (property.name === 'ui') {
				rows.push({ kind: 'ui', slots: checker.getPropertiesOfType(checker.getNonNullableType(propertyType)).map((slot) => slot.name) })
				continue
			}
			const since = property
				.getJsDocTags(checker)
				.find((tag) => tag.name === 'since')
				?.text?.map((part) => part.text)
				.join('')
				.trim()
			const value = defaults.get(property.name)
			// Required only if every alternative of a union asks for it: `aria-label` of <UIButton> is required in
			// one (an icon button without `ariaLabel`), not in the others.
			const isRequired = (type.isUnion() ? type.types : [type]).every((member) => {
				const own = checker.getPropertyOfType(member, property.name)
				return own !== undefined && !(own.flags & ts.SymbolFlags.Optional)
			})
			if (isRequired) requiredProps.push(property.name)
			const shape = arrayShape(ts, checker, propertyType)
			if (shape) componentShapes[property.name] = shape
			objects.push({ component, name: property.name, type: propertyType })
			rows.push({
				kind: 'prop',
				required: isRequired,
				name: property.name,
				type: typeText(ts, checker, propertyType, declaration),
				description: ts.displayPartsToString(property.getDocumentationComment(checker)).replace(/\s+/g, ' ').trim(),
				...(value === undefined ? {} : { default: value }),
				...(since ? { since } : {}),
			})
		}
		// The models go after the props and before `ui`, which the props loop added last.
		const at = rows.findIndex((row) => row.kind === 'ui')
		rows.splice(at === -1 ? rows.length : at, 0, ...componentModels(ts, file))
		if (attributes) rows.push({ kind: 'attributes' })
		tables[component] = rows
	}
	// After every table: resolving the types of the fields would change the order in which TypeScript lists some props.
	for (const { component, name, type } of objects) (fields[component] ??= []).push(...propFields(ts, checker, own, type, name))
	return tables
}

/**
 * The props table of each component in Spanish and English: the props that `@meekojs/ui` declares, in the order
 * of its type, then `ui` with the names of its slots and one row for the attributes the root receives. A prop
 * without JSDoc has an empty description, and one without a current translation keeps its Spanish text in the
 * English table: ui-props.test.ts rejects both.
 */
export function uiPropTables(components: readonly string[], translations: UIPropTranslations): UIPropTables {
	const undeclared: string[] = []
	const members: Record<string, UIComponentMembers> = {}
	const required: Record<string, string[]> = {}
	const shapes: Record<string, Record<string, string>> = {}
	const fields: Record<string, UIPropField[]> = {}
	const sources = sourceRows(components, undeclared, members, required, shapes, fields)
	const missing: string[] = []
	const outdated: string[] = []
	const tables = { es: {}, en: {} } as Record<UIPropLocale, Record<string, UIPropRow[]>>
	for (const locale of ['es', 'en'] as const) {
		for (const [component, rows] of Object.entries(sources)) {
			tables[locale][component] = rows.map((row): UIPropRow => {
				if (row.kind === 'attributes') return generatedText[locale].attributes
				if (row.kind === 'model') return { name: row.name, type: row.type, description: generatedText[locale].model(row.name), ...(row.default === undefined ? {} : { default: row.default }) }
				if (row.kind === 'ui') return { name: 'ui', type: `{ ${row.slots.map((slot) => `${slot}?`).join(', ')} }`, description: generatedText[locale].slots(row.slots.map((slot) => `\`${slot}\``).join(', ')) }
				const { kind: _kind, required, ...prop } = row
				const translation = translations[component]?.[prop.name]
				if (locale === 'en' && !translation) missing.push(`${component}.${prop.name}`)
				else if (locale === 'en' && translation!.es !== prop.description) outdated.push(`${component}.${prop.name}`)
				// A required prop says so: the table has no column for it.
				const description = locale === 'en' ? (translation?.en ?? prop.description) : prop.description
				return { ...prop, description: required ? `${generatedText[locale].required} ${description}` : description }
			})
		}
	}
	return { tables, missing, outdated, undeclared, members, required, shapes, fields }
}

/** A string as a single-quoted TypeScript literal. */
const quote = (text: string): string => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`

/** The module with the tables, formatted as Prettier and Perfectionist leave it: keys in order, one row per line. */
export function uiPropsModule(tables: UIPropTables['tables']): string {
	const rows = (list: readonly UIPropRow[]): string =>
		list
			.map((row) => {
				const fields = Object.entries(row)
					.filter(([, value]) => value !== undefined)
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([key, value]) => `${key}: ${quote(String(value))}`)
				return `\t\t\t{ ${fields.join(', ')} },\n`
			})
			.join('')
	const locale = (name: UIPropLocale): string =>
		`\t${name}: {\n${Object.keys(tables[name])
			.sort((a, b) => a.localeCompare(b))
			.map((component) => `\t\t${component}: [\n${rows(tables[name][component]!)}\t\t],\n`)
			.join('')}\t},\n`
	return [
		'// Generado a partir del JSDoc de @meekojs/ui y de apps/ui/translations por `pnpm -F meeko-docs-content ui-props`, que',
		'// ejecutan dev, build y check de apps/ui; git lo ignora. Para cambiar una tabla, cambia el JSDoc de las props del',
		'// componente (su types.ts) y su traducción.',
		`export const uiComponentProps = {\n${locale('en')}${locale('es')}} as const\n`,
	].join('\n')
}

/**
 * Where `docs/ui-api.md` and its translation take the reference of the components: a comment on its own line.
 * The document holds only this marker; {@link withUIApiReference} replaces it with the generated tables when
 * the guide is rendered, so no table is stored in the guide.
 */
export const uiApiMarker = '<!-- ui-props -->'

const referenceText: Record<UIPropLocale, { heading: (component: string) => string; header: readonly string[]; snippets: string; events: string }> = {
	es: {
		heading: (component) => `### Props de ${component}`,
		header: ['Prop', 'Tipo', 'Por defecto', 'Descripción'],
		snippets: 'Snippets',
		events: 'Eventos',
	},
	en: {
		heading: (component) => `### ${component} props`,
		header: ['Prop', 'Type', 'Default', 'Description'],
		snippets: 'Snippets',
		events: 'Events',
	},
}

/** A table cell: the pipe escaped, as GitHub Markdown asks inside a table, also in code. */
const cell = (text: string): string => text.replaceAll('|', '\\|')
/** Inline code that may hold a backtick, as a template literal type does. */
const code = (text: string): string => (text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``)
/** A snippet or an event as it is called: `item(item, current)`, `close`. */
export const uiMemberSignature = (entry: UIComponentMember): string => (entry.params.length ? `${entry.name}(${entry.params.join(', ')})` : entry.name)
const member = (entry: UIComponentMember): string => code(uiMemberSignature(entry))

/**
 * The reference of every component in one language, which replaces the {@link uiApiMarker} of its guide: a
 * table of props and models (type, default and description), then its snippets and events.
 */
export function uiApiReference(tables: UIPropTables['tables'], members: UIPropTables['members'], locale: UIPropLocale): string {
	const text = referenceText[locale]
	return Object.keys(tables[locale])
		.sort((a, b) => a.localeCompare(b))
		.map((component) => {
			const rows = tables[locale][component]!.map((row) => `| ${[code(row.name), code(row.type), row.default === undefined ? '' : code(row.default), row.description].map(cell).join(' | ')} |`)
			const { snippets = [], events = [] } = members[component] ?? {}
			const lines = [snippets.length ? `${text.snippets}: ${snippets.map(member).join(', ')}.` : '', events.length ? `${text.events}: ${events.map(member).join(', ')}.` : ''].filter(Boolean)
			return [text.heading(component), '', `| ${text.header.join(' | ')} |`, `| ${text.header.map(() => '---').join(' | ')} |`, ...rows, ...(lines.length ? ['', lines.join(' ')] : [])].join('\n')
		})
		.join('\n\n')
}

/**
 * The catalog `transform` of the guide of the components: replaces its {@link uiApiMarker} with the reference
 * in the language of the current context. A guide without the marker is returned as it is. The tables read the
 * types of `@meekojs/ui`, so they are computed once per context, not per page.
 */
export function withUIApiReference(markdown: string): string {
	if (!markdown.includes(uiApiMarker)) return markdown
	const locale = currentLocale()
	const reference = sourceCache(`ui-props:reference:${locale}`, () => {
		const { tables, members } = sourceCache('ui-props:tables', () => uiPropTables(documentedComponents(), readUIPropTranslations()))
		return uiApiReference(tables, members, locale)
	})
	// A replacer function: the reference has `$` in its types, which a string replacement would read as patterns.
	return markdown.replace(uiApiMarker, () => reference)
}
