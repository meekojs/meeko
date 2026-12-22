import type TS from '@typescript/typescript6'

import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'

import { repositoryRoot, sourceCache } from './repository'

/*
 * What the documentation reads of the installed `@meekojs/ui`, which lives in its own repository: this is the only
 * module that knows where the package is and how its API is found out. Its `dist` has the `.meeko` of each component and
 * the declarations beside it, with their JSDoc, and the TypeScript checker reads them. When the package publishes its
 * API as data (`api.json`), {@link readUIComponents} reads that file and the rest of this module goes.
 */

/** A prop as the package declares it, in Spanish. */
export interface UISourceProp {
	readonly name: string
	readonly type: string
	readonly description: string
	readonly default?: string
	readonly since?: string
}

/** A row as read from the package: a prop, a model, the slots of `ui`, or the attributes the root receives. */
export type UISourceRow = (UISourceProp & { readonly kind: 'prop'; readonly required: boolean }) | { readonly kind: 'model'; readonly name: string; readonly type: string; readonly default?: string } | { readonly kind: 'ui'; readonly slots: readonly string[] } | { readonly kind: 'attributes' }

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

/** What the package declares about a component. */
export interface UIPackageComponent {
	/** Its props in the order of its type, then its models, the slots of `ui` and the attributes of the root. */
	readonly rows: readonly UISourceRow[]
	readonly members: UIComponentMembers
	/** The props that every alternative of its type requires. */
	readonly required: readonly string[]
	/** The short shape of the props that are arrays of objects: `{title, description?, …}[]`. */
	readonly shapes: Readonly<Record<string, string>>
	/** The props that come from a variant of the recipe without a declaration of their own, so without JSDoc. */
	readonly undeclared: readonly string[]
}

/** A component in the `catalog.json` that the package publishes. */
export interface UICatalogPiece {
	/** One line, in English, for an agent: what it is for. */
	readonly summary: string
	/** The version that added it: `1.15.0`. */
	readonly since: string
}

/** The folder of the installed package, without symbolic links: TypeScript names its files by their real path. */
export function uiPackageFolder(): string {
	const manifest = createRequire(`${repositoryRoot()}/packages/docs-content/package.json`).resolve('@meekojs/ui/package.json')
	return dirname(realpathSync(manifest)).replaceAll('\\', '/')
}

/** The components of the `catalog.json` of the package, by name. */
export function readUICatalogPieces(): Record<string, UICatalogPiece> {
	const { pieces } = JSON.parse(readFileSync(`${uiPackageFolder()}/catalog.json`, 'utf8')) as { pieces: ReadonlyArray<UICatalogPiece & { readonly id: string; readonly kind: string }> }
	return Object.fromEntries(pieces.filter(({ kind }) => kind === 'component').map(({ id, summary, since }) => [id, { summary, since }]))
}

/** The components that have no props, so no table: `<UIApp>` only hosts the modals. */
const withoutProps = new Set(['UIApp'])

/** Every public component of `@meekojs/ui` and of `@meekojs/ui/editor`, with props or without them, by name. */
export function uiComponentNames(): string[] {
	return [...componentFiles(uiPackageFolder()).keys()].sort((a, b) => a.localeCompare(b))
}

/** Every public component of `@meekojs/ui` with props, by name: each one gets its table. */
export function documentedComponents(): string[] {
	return uiComponentNames().filter((name) => !withoutProps.has(name))
}

/**
 * The file of each component by its name, as the module of UI names them: `Page/Index.meeko` is `UIPage` and
 * `Layout/Default/Index.meeko` is `UILayoutDefault`.
 */
function componentFiles(folder: string): Map<string, string> {
	const files = new Map<string, string>()
	// The components of the module and those of `@meekojs/ui/editor`, a module of its own.
	for (const components of [`${folder}/dist/app/components`, `${folder}/dist/editor/components`]) {
		// Sorted: the checker writes a union in the order it first sees its values, so the file system must not decide it.
		for (const entry of (readdirSync(components, { recursive: true }) as string[]).sort()) {
			const path = entry.replaceAll('\\', '/')
			if (!/(?:^|\/)Index\.meeko$/.test(path) || path.split('/').includes('internal')) continue
			files.set(`UI${path.split('/').slice(0, -1).join('')}`, `${components}/${path}`)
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
function componentModels(ts: typeof TS, file: string): UISourceRow[] {
	const script = /<script\b[^>]*lang="ts"[^>]*>([\s\S]*?)<\/script>/.exec(readFileSync(file, 'utf8'))?.[1] ?? ''
	const source = ts.createSourceFile(file, script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const models: UISourceRow[] = []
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

/** The options that the declarations of the package are read with: those of its own build. */
const compilerOptions = (ts: typeof TS): TS.CompilerOptions => ({
	target: ts.ScriptTarget.ESNext,
	module: ts.ModuleKind.ESNext,
	moduleResolution: ts.ModuleResolutionKind.Bundler,
	lib: ['lib.esnext.d.ts', 'lib.dom.d.ts'],
	types: [],
	strict: true,
	skipLibCheck: true,
	noEmit: true,
})

/** What the package declares about `components`, in Spanish, by name. Read once per source context: it takes seconds. */
export function readUIComponents(components: readonly string[]): Record<string, UIPackageComponent> {
	const all = sourceCache('ui-package:components', () => analyzeUIPackage())
	return Object.fromEntries(
		components.map((name) => {
			const component = all[name]
			if (!component) throw new Error(`${name}: @meekojs/ui has no such component with props`)
			return [name, component]
		}),
	)
}

function analyzeUIPackage(): Record<string, UIPackageComponent> {
	const ts = createRequire(import.meta.url)('@typescript/typescript6') as typeof TS
	const folder = uiPackageFolder()
	const files = componentFiles(folder)
	// The props type of a component lives in the types.d.ts beside it (`UIContainerProps`, even if
	// @meekojs/ui/runtime does not export it) or, for an older one, comes from the runtime entry.
	const beside = (file: string, name: string): string => file.replace(/Index\.meeko$/, name)
	const typeFiles = [...files.values()].flatMap((file) => ['types.d.ts', 'theme.d.ts'].map((name) => beside(file, name))).filter((file) => existsSync(file))
	const entry = `${folder}/dist/runtime.d.ts`
	// The script of each component, as a TypeScript file beside it: its imports resolve as in the editor.
	const scripts = new Map([...files.values()].map((file) => [`${file}.ts`, componentScript(file)]))
	const options = compilerOptions(ts)
	const host = ts.createCompilerHost(options)
	const { fileExists, getSourceFile, readFile } = host
	host.fileExists = (name) => scripts.has(name) || fileExists.call(host, name)
	host.readFile = (name) => scripts.get(name) ?? readFile.call(host, name)
	host.getSourceFile = (name, language, ...rest) => (scripts.has(name) ? ts.createSourceFile(name, scripts.get(name)!, language, true, ts.ScriptKind.TS) : getSourceFile.call(host, name, language, ...rest))
	const program = ts.createProgram([entry, ...typeFiles, ...scripts.keys()], options, host)
	const checker = program.getTypeChecker()
	const exportsOf = (file: string): Map<string, TS.Symbol> => {
		const module = program.getSourceFile(file) && checker.getSymbolAtLocation(program.getSourceFile(file)!)
		return new Map(module ? checker.getExportsOfModule(module).map((symbol) => [symbol.name, symbol]) : [])
	}
	const runtime = exportsOf(entry)
	const own = (declaration: TS.Declaration): boolean => declaration.getSourceFile().fileName.startsWith(`${folder}/dist/`)
	const found: Record<string, UIPackageComponent> = {}
	for (const component of documentedComponents()) {
		const file = files.get(component)!
		const symbol = exportsOf(beside(file, 'types.d.ts')).get(`${component}Props`) ?? runtime.get(`${component}Props`)
		if (!symbol) throw new Error(`${component}: neither its types.d.ts nor @meekojs/ui/runtime export ${component}Props`)
		const type = checker.getDeclaredTypeOfSymbol(symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol)
		const defaults = propDefaults(ts, file)
		const script = program.getSourceFile(`${file}.ts`)
		// The variants of the recipes of the component: the properties of the `<Name>ThemeProps` of its theme.d.ts.
		const variants = new Set([...exportsOf(beside(file, 'theme.d.ts')).values()].filter((exported) => exported.name.endsWith('ThemeProps')).flatMap((exported) => checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(exported)).map((variant) => variant.name)))
		const rows: UISourceRow[] = []
		const required: string[] = []
		const shapes: Record<string, string> = {}
		const undeclared: string[] = []
		let attributes = false
		for (const property of checker.getPropertiesOfType(type)) {
			const declaration = (property.getDeclarations() ?? []).find(own)
			if (!declaration) {
				if (variants.has(property.name)) undeclared.push(property.name)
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
			if (isRequired) required.push(property.name)
			const shape = arrayShape(ts, checker, propertyType)
			if (shape) shapes[property.name] = shape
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
		found[component] = { rows, members: { snippets: componentMembers(ts, checker, script, 'defineSnippets'), events: componentMembers(ts, checker, script, 'defineEmits') }, required, shapes, undeclared }
	}
	return found
}
