import type { CodeAction, Range, TextEdit } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { CodeActionKind } from 'vscode-languageserver/node'

import type { SfcDocument } from '../compiler/parser/sfc'
import type { TemplateAttribute, TemplateNode } from '../compiler/parser/template'
import type { EditCapabilities } from './actions'
import type { FeatureContext } from './features'
import type { ScriptStyle } from './portable-types'

import { isWriteTarget } from '../app/definitions/scope'
import { parseSfc } from '../compiler/parser/sfc'
import { attributeValueStart, parseTemplate, templateElements } from '../compiler/parser/template'
import { isComponentName, isLeaves, scriptValueNames } from '../compiler/transforms/dynamic-tag'
import { builtinTag } from './builtin-tags'
import { extractedStyle, StyleOrderError } from './extract-style'
import { importEdit, importStatement, shadowedTagsOf } from './features'
import { camelPath, findString, freeName, nameUse, tag as tagLines, usableName } from './generate-fields'
import { t } from './l10n'
import { sourceRange, toRange } from './locations'
import { indentUnit, lineIndent, startTagEnd } from './native-forms'
import { PortableNames, UnportableName } from './portable-types'
import { isSignalType } from './reactivity'
import { templateExpressionRanges } from './regions'

/** Kind of the «Extract to a component» refactoring. */
export const extractComponentKind = `${CodeActionKind.RefactorExtract}.component`

/** The selection cannot become an equivalent component; the message says why to the user. */
class NotExtractable extends Error {}

/** Whole nodes of the template that share a parent. */
interface TemplateSelection {
	readonly nodes: readonly TemplateNode[]
	/** The nodes around them, in the same parent. */
	readonly siblings: readonly TemplateNode[]
	/** Elements that contain them, from the outermost one. */
	readonly ancestors: readonly TemplateNode[]
	readonly start: number
	readonly end: number
}

/** The markup that moves to the new component: the selection, without a condition that stays in the tag. */
interface MovedMarkup {
	readonly start: number
	readonly end: number
	/** Attribute (`else`, `if="…"`) that the tag of the new component keeps, with the space before it. */
	readonly lifted?: { readonly start: number; readonly end: number; readonly text: string }
}

/** A replacement in the source of the component. */
interface SourceEdit {
	readonly start: number
	readonly end: number
	readonly text: string
}

/** Function of the virtual module that holds the expressions of the template. */
const templateFunction = '__meeko_template'

const whitespace = /^[\t\n\f\r ]*$/
const conditionals = ['if', 'if:when', 'else-if', 'else']
const childrenOf = (node: TemplateNode): readonly TemplateNode[] => node.content?.childNodes ?? node.childNodes ?? []
const conditionOf = (node: TemplateNode | undefined): TemplateAttribute | undefined => node?.attrs?.find((attribute) => conditionals.includes(attribute.name))
const isContinuation = (node: TemplateNode | undefined): boolean => ['else-if', 'else'].includes(conditionOf(node)?.name ?? '')

/** The nodes that `start`–`end` covers whole, with at least one element; the spaces at its ends do not count. */
function selectNodes(root: TemplateNode, source: string, start: number, end: number): TemplateSelection | undefined {
	const text = source.slice(start, end)
	const from = start + (text.length - text.trimStart().length)
	const to = end - (text.length - text.trimEnd().length)
	if (from >= to) return undefined
	const ancestors: TemplateNode[] = []
	let siblings = childrenOf(root)
	for (;;) {
		const around = siblings.find((node) => node.tagName !== undefined && node.start <= from && node.end >= to && (node.start < from || node.end > to))
		if (!around) break
		ancestors.push(around)
		siblings = childrenOf(around)
	}
	const nodes = siblings.filter((node) => node.start < to && node.end > from)
	const [first, last] = [nodes[0], nodes.at(-1)]
	if (!first || !last || !nodes.some((node) => node.tagName !== undefined)) return undefined
	const covers = (node: TemplateNode, outside: string): boolean => outside === '' || (node.nodeName === '#text' && whitespace.test(outside))
	if (from < first.start || to > last.end || !covers(first, source.slice(first.start, from)) || !covers(last, source.slice(to, last.end))) return undefined
	return { nodes, siblings, ancestors, start: from, end: to }
}

/** Keeps an `if`/`else` chain whole: one of its branches leaves its condition in the tag. */
function movedMarkup(source: string, { nodes, siblings, start, end }: TemplateSelection): MovedMarkup {
	const elements = nodes.filter((node) => node.tagName !== undefined)
	const next = siblings.slice(siblings.indexOf(nodes.at(-1)!) + 1).find((node) => node.tagName !== undefined)
	if (!isContinuation(elements[0]) && !(conditionOf(elements.at(-1)) && isContinuation(next))) return { start, end }
	const [branch] = elements
	if (!branch || nodes.length > 1) throw new NotExtractable(t('It cuts an `if`/`else` chain: select the whole chain or only one branch.'))
	const condition = conditionOf(branch)!
	const space = /\s*$/.exec(source.slice(0, condition.start))![0].length
	const lifted = { start: condition.start - space, end: condition.end, text: source.slice(condition.start, condition.end) }
	// `<template else>` only groups its content, which is what moves.
	if (branch.tagName !== 'template') return { start, end, lifted }
	const content = childrenOf(branch)
	return { start: startTagEnd(branch), end: content.at(-1)?.end ?? startTagEnd(branch), lifted }
}

/** What the markup needs from its component that no other one can give it. */
function rejectOwnFeatures(selection: TemplateSelection, target: string, shadowed: ReadonlySet<string>): void {
	const preserved = selection.ancestors.find((node) => ['pre', 'textarea', 'listing'].includes(node.tagName ?? ''))
	if (preserved) throw new NotExtractable(t('It is inside `<{0}>`, which keeps its spaces.', preserved.tagName!))
	const select = selection.ancestors.find((node) => node.tagName === 'select' && node.componentName === undefined)
	if (select?.attrs?.some((attribute) => attribute.name === 'model')) throw new NotExtractable(t('The `model` of the `<select>` only marks the options written inside it.'))
	for (const node of selection.nodes) {
		if (node.tagName === 'snippet') throw new NotExtractable(t('A `<snippet>` must stay in the tag of its component.'))
		if (node.componentName === undefined && /\/(?:svg|MathML)$/.test(node.namespaceURI ?? '') && node.tagName !== 'svg' && node.tagName !== 'math') throw new NotExtractable(t('`<{0}>` only works inside its `<svg>` or `<math>`.', node.tagName ?? ''))
		for (const element of templateElements(node)) {
			const reference = element.attrs?.find((attribute) => attribute.name.startsWith('ref:'))
			if (reference) throw new NotExtractable(t('It uses `{0}`, which belongs to this component.', reference.name))
			const builtin = element.componentName !== undefined && !shadowed.has(element.componentName) ? builtinTag(element.componentName) : undefined
			if (builtin?.allowedIn && !builtin.allowedIn(target)) throw new NotExtractable(t('`<{0}>` only works in this file.', builtin.name))
		}
	}
}

/** Where a new component goes: the components folder of the application, or the nearest one of an engine-only project. */
function componentFolder(context: FeatureContext): { readonly folder: string; readonly autoImported: boolean } {
	const { filename } = context.component
	const root = context.project
		.sourceRoots()
		.filter((entry) => filename.startsWith(entry))
		.sort((a, b) => b.length - a.length)[0]
	if (root && existsSync(join(root, 'app'))) return { folder: join(root, 'app', 'components'), autoImported: true }
	for (let folder = dirname(filename); folder.startsWith(context.project.root); folder = dirname(folder)) {
		if (basename(folder) === 'components') return { folder, autoImported: false }
		if (existsSync(join(folder, 'components'))) return { folder: join(folder, 'components'), autoImported: false }
	}
	return { folder: dirname(filename), autoImported: false }
}

/** A reference of the moved markup to a name declared outside it. */
interface Use {
	readonly id: ts.Identifier
	readonly start: number
	/** It is in a function of the template, which runs later and forgets the conditions around it. */
	readonly closure: boolean
	/** It is in an `is` with conditions, whose generated code checks each branch: its type there is the one of a branch. */
	readonly branched: boolean
	/** Attribute whose value holds it, or `undefined` in an interpolation. */
	readonly attribute?: { readonly element: TemplateNode; readonly name: string; readonly value: string; readonly valueStart: number; /** The value as the source writes it, with its entities and line breaks. */ readonly raw: string }
}

/** A value that one use reads: `count.value`, `props.user` or the name itself. */
interface Occurrence {
	readonly use: Use
	readonly node: ts.Expression
}

/** The occurrences from the ones whose type is the one of the value to those whose type depends on their place. */
const byReliableType = (occurrences: readonly Occurrence[]): Occurrence[] => [...occurrences].sort((a, b) => Number(a.use.branched) * 2 + Number(a.use.closure) - Number(b.use.branched) * 2 - Number(b.use.closure))

/** What the new component receives and how its markup reads it. */
interface Interface {
	readonly props: Array<{ readonly name: string; readonly type: string; readonly value: string }>
	readonly models: Array<{ readonly name: string; readonly type: string; readonly value: string }>
	readonly events: Array<{ readonly name: string; readonly type: string; readonly handler: string }>
	readonly edits: SourceEdit[]
	/** Names of the `defineProps` and `defineEmits` variables. */
	readonly locals: { readonly props: string; readonly emit: string }
}

/** The name that a list gives to its item or its index. */
const listName = (element: TemplateNode, attribute: string, byDefault: string): string => element.attrs?.find(({ name }) => name === attribute)?.value || byDefault

/** Attributes whose value is an expression that reads names. */
const expressionAttribute = /^(?:bind|model|if|if:when|else-if|each:of|each:key|html|is|snippet|args|(?:bind|on|model):.+)$/

/** Attribute names of a component tag that are not a prop of their own. */
const reservedProps = ['is', 'ref', 'html', 'bind', 'model', 'modelValue']

/**
 * The interface of the component made of `markup`. A signal that is only read goes as its value
 * (`bind:count="count.value"`), which stays reactive because the binding is; one that is written, or
 * bound with `model`, goes as a model, the same signal. A function that only handles events is an
 * event of the component, and anything else, a prop.
 */
class InterfaceBuilder {
	private readonly checker: ts.TypeChecker
	private readonly taken = new Set(reservedProps)
	private readonly built: Interface
	private readonly attributes: Array<NonNullable<Use['attribute']>> = []
	/** Some condition around the markup may narrow the types inside. */
	private readonly guarded: boolean

	constructor(
		private readonly context: FeatureContext,
		private readonly program: ts.Program,
		private readonly file: ts.SourceFile,
		private readonly sfc: SfcDocument,
		private readonly names: PortableNames,
		private readonly markup: MovedMarkup,
		selection: TemplateSelection,
	) {
		this.checker = program.getTypeChecker()
		this.guarded = markup.lifted !== undefined || selection.ancestors.some((node) => conditionOf(node) !== undefined || node.componentName === 'MeekoAwait')
		const { source } = context.component
		for (const node of selection.nodes) {
			for (const element of templateElements(node)) {
				for (const attribute of element.attrs ?? []) {
					const valueStart = attributeValueStart(source, attribute)
					if (valueStart === undefined) continue
					const raw = source.slice(valueStart, /["']/.test(source[valueStart - 1]!) ? attribute.end - 1 : attribute.end)
					this.attributes.push({ element, name: /^[^\s=]+/.exec(source.slice(attribute.start, attribute.end))![0], value: attribute.value, valueStart, raw })
				}
			}
		}
		this.built = { props: [], models: [], events: [], edits: [], locals: { props: 'props', emit: 'emit' } }
	}

	build(): Interface {
		const { groups, kept } = this.collect()
		for (const name of kept) this.taken.add(name)
		const locals = { props: freeName('props', (name) => kept.has(name)), emit: freeName('emit', (name) => kept.has(name)) }
		Object.assign(this.built.locals, locals)
		this.importNamedTags()
		for (const [symbol, uses] of groups) this.add(symbol, uses)
		this.quoteEditedValues()
		return this.built
	}

	/** The names of the component that the markup reads, by symbol in source order, and the names that stay as they are. */
	private collect(): { groups: Map<ts.Symbol, Use[]>; kept: Set<string> } {
		const { component } = this.context
		const groups = new Map<ts.Symbol, Use[]>()
		const kept = new Set<string>()
		const seen = new Set<number>()
		const visit = (node: ts.Node): void => {
			ts.forEachChild(node, visit)
			if (!ts.isIdentifier(node) || !nameUse(node)) return
			const range = this.locate(node.getStart(this.file), node.getWidth(this.file))
			if (!range || !this.moves(range[0]) || seen.has(range[0]) || component.source.slice(range[0], range[1]) !== node.text) return
			seen.add(range[0])
			const symbol = ts.isShorthandPropertyAssignment(node.parent) ? this.checker.getShorthandAssignmentValueSymbol(node.parent) : this.checker.getSymbolAtLocation(node)
			const declaration = symbol?.valueDeclaration ?? symbol?.declarations?.[0]
			if (!symbol || declaration?.getSourceFile() !== this.file) return
			const origin = this.originOf(declaration)
			if (origin === 'inside' || origin === 'module') kept.add(node.text)
			if (origin === 'module') this.names.need(node.text)
			else if (origin === 'component') groups.set(symbol, [...(groups.get(symbol) ?? []), this.referenceAt(node, range[0])])
		}
		for (const statement of this.file.statements) if (ts.isFunctionDeclaration(statement) && statement.name?.text === templateFunction) visit(statement)
		this.checkLocated(seen)
		for (const uses of groups.values()) uses.sort((a, b) => a.start - b.start)
		return { groups: new Map([...groups].sort(([, a], [, b]) => a[0]!.start - b[0]!.start)), kept }
	}

	/**
	 * Where the source writes a piece of the generated code. The code of an attribute has its decoded
	 * value: with `\r\n` it is shorter than the source, and with entities its places are not known.
	 */
	private locate(start: number, length: number): [number, number] | undefined {
		const range = sourceRange(this.context.component, start, length)
		const attribute = range && this.attributes.find(({ value, valueStart }) => range[0] >= valueStart && range[0] < valueStart + value.length)
		if (!attribute || attribute.raw === attribute.value) return range
		const { name, value, valueStart, raw } = attribute
		if (raw.replaceAll('\r\n', '\n') !== value) throw new NotExtractable(t('The expression of `{0}` has HTML entities: write their characters as they are.', name))
		const inSource = (offset: number): number => {
			let at = 0
			for (let left = offset - valueStart; left > 0; left--) at += raw.startsWith('\r\n', at) ? 2 : 1
			return valueStart + at
		}
		return [inSource(range[0]), inSource(range[1])]
	}

	/** Every name in the expressions of the markup has been read: one that the generated code hides would stay without its value. */
	private checkLocated(seen: ReadonlySet<number>): void {
		const { source } = this.context.component
		// The ranges are the interpolations and the quoted values, which may also start with a brace.
		const quoted = new Set(this.attributes.map(({ valueStart }) => valueStart))
		const interpolations = (templateExpressionRanges(source)?.ranges ?? []).filter(([start]) => source[start] === '{' && !quoted.has(start)).map(([start, end]) => ({ start: start + 1, text: source.slice(start + 1, end - 1), own: [] as string[] }))
		const values = this.attributes
			.filter(({ name }) => expressionAttribute.test(name))
			.map(({ element, name, valueStart, raw }) => ({
				start: valueStart,
				text: raw,
				// The generated code leaves out the `each:key` of a component tag: the names of its own list need nothing.
				own: name === 'each:key' ? [listName(element, 'each:as', 'item'), listName(element, 'each:index', 'index')] : [],
			}))
		for (const { start, text, own } of [...interpolations, ...values]) {
			if (!this.moves(start)) continue
			const file = ts.createSourceFile('expression.ts', `(${text.replace(/&#?\w+;/g, (entity) => ' '.repeat(entity.length))})`, ts.ScriptTarget.Latest, true)
			const visit = (node: ts.Node): void => {
				if (ts.isIdentifier(node) && node.text && nameUse(node) && !own.includes(node.text) && !seen.has(start + node.getStart(file) - 1)) throw new NotExtractable(t('The use of `{0}` cannot be followed.', node.text))
				ts.forEachChild(node, visit)
			}
			visit(file)
		}
	}

	private moves(offset: number): boolean {
		const { start, end, lifted } = this.markup
		return offset >= start && offset < end && !(lifted && offset >= lifted.start && offset < lifted.end)
	}

	/** Who declares a name: the markup itself, the component, one of its imports or types, or the generated code. */
	private originOf(declaration: ts.Declaration): 'component' | 'generated' | 'inside' | 'module' {
		if (ts.isImportClause(declaration) || ts.isImportSpecifier(declaration) || ts.isNamespaceImport(declaration) || ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration)) return 'module'
		const { component } = this.context
		const name = ts.getNameOfDeclaration(declaration)
		if (!name) return 'generated'
		const own = this.locate(name.getStart(this.file), name.getWidth(this.file))
		if (own) return this.moves(own[0]) ? 'inside' : 'component'
		if (component.serverExports?.some((span) => span.generatedStart === name.getStart(this.file))) return 'component'
		// The item and the index of a list are declared by generated code around its expression.
		let list: ts.Node | undefined = declaration
		while (list && !ts.isForOfStatement(list)) list = list.parent
		const expression = list && ts.isParenthesizedExpression(list.expression) ? list.expression.expression : undefined
		const range = expression && sourceRange(component, expression.getStart(this.file), 1)
		return !range ? 'generated' : this.moves(range[0]) ? 'inside' : 'component'
	}

	private referenceAt(id: ts.Identifier, start: number): Use {
		let closure = false
		for (let node: ts.Node = id.parent; !ts.isSourceFile(node) && !closure; node = node.parent) {
			closure = ts.isFunctionLike(node) && sourceRange(this.context.component, node.getStart(this.file), node.getWidth(this.file)) !== undefined
		}
		const attribute = this.attributes.find(({ raw, valueStart }) => start >= valueStart && start < valueStart + raw.length)
		const branched = attribute?.name === 'is' && isLeaves(attribute.value).length > 1
		return { id, start, closure, branched, ...(attribute ? { attribute } : {}) }
	}

	/** `<component is="wide ? 'AppCard' : 'a'">` names its components in strings, which need the same imports. */
	private importNamedTags(): void {
		const imported = scriptValueNames(this.sfc.script.content)
		for (const { name, value, valueStart } of this.attributes) {
			if (name !== 'is' || !this.moves(valueStart)) continue
			for (const { literal } of isLeaves(value)) if (literal !== undefined && isComponentName(literal) && imported.has(literal)) this.names.need(literal)
		}
	}

	private add(symbol: ts.Symbol, uses: readonly Use[]): void {
		const name = symbol.name
		let root: ts.Node = symbol.valueDeclaration!
		while (ts.isBindingElement(root) || ts.isObjectBindingPattern(root) || ts.isArrayBindingPattern(root)) root = root.parent
		const initializer = ts.isVariableDeclaration(root) ? root.initializer : undefined
		const macro = initializer && ts.isCallExpression(initializer) && ts.isIdentifier(initializer.expression) ? initializer.expression.text : undefined
		if (macro === 'defineSnippets') throw new NotExtractable(t('It uses `{0}`, which belongs to this component.', name))
		if (macro === 'defineEmits') return this.addEmits(name, uses, initializer as ts.CallExpression)
		if (macro === 'defineProps' && root === symbol.valueDeclaration) return this.addProps(name, uses)
		// A `let` is not reactive: a prop would hold the value it had when the component rendered.
		if (ts.isVariableDeclaration(root) && ts.isVariableDeclarationList(root.parent) && !(root.parent.flags & ts.NodeFlags.Const) && this.reassigned(symbol)) throw new NotExtractable(t('It uses `{0}`, a variable that changes without being a signal.', name))
		const type = this.typeAt(uses[0]!.id)
		if (isSignalType(this.checker, type, this.context.component)) return this.addSignal(name, uses, type)
		if (this.addEvent(name, uses, type)) return
		this.addValues(
			name,
			uses.map((use) => ({ use, node: use.id })),
		)
	}

	private typeAt(node: ts.Node): ts.Type {
		return this.checker.getTypeAtLocation(node)
	}

	/** Whether some code of the component writes the variable. */
	private reassigned(symbol: ts.Symbol): boolean {
		let found = false
		const visit = (node: ts.Node): void => {
			found ||= ts.isIdentifier(node) && node.text === symbol.name && isWriteTarget(node) && this.checker.getSymbolAtLocation(node) === symbol
			if (!found) ts.forEachChild(node, visit)
		}
		visit(this.file)
		return found
	}

	private addProps(name: string, uses: readonly Use[]): void {
		const members = new Map<string, Occurrence[]>()
		for (const use of uses) {
			const access = use.id.parent
			const key = ts.isPropertyAccessExpression(access) ? access.name.text : ts.isElementAccessExpression(access) && ts.isStringLiteralLike(access.argumentExpression) ? access.argumentExpression.text : undefined
			if (key === undefined || (access as ts.PropertyAccessExpression).expression !== use.id) throw new NotExtractable(t('It uses all of `{0}`, not some of its props.', name))
			members.set(key, [...(members.get(key) ?? []), { use, node: access as ts.PropertyAccessExpression }])
		}
		// `props.kind` tells the type of `props.data` only while both are read from the same object.
		const [first, ...rest] = uses.filter((use) => !use.closure).map((use) => this.typeAt(use.id))
		if (members.size > 1 && first && rest.some((type) => this.narrower(type, first))) throw this.narrowingError(name)
		for (const [key, occurrences] of members) this.addValues(key, occurrences)
	}

	private addSignal(name: string, uses: readonly Use[], type: ts.Type): void {
		const isBound = ({ attribute, id }: Use): boolean => attribute !== undefined && /^model(?::|$)/.test(attribute.name) && attribute.value.trim() === id.text
		const access = ({ id }: Use): ts.PropertyAccessExpression | undefined => (ts.isPropertyAccessExpression(id.parent) && id.parent.expression === id && id.parent.name.text === 'value' ? id.parent : undefined)
		const isWritten = (use: Use): boolean => access(use) !== undefined && isWriteTarget(access(use)!)
		const shared = uses.some((use) => isBound(use) || isWritten(use))
		if (!shared && uses.some((use) => !access(use))) {
			this.addValues(
				name,
				uses.map((use) => ({ use, node: use.id })),
			)
			return
		}
		if (!shared) {
			this.addValues(
				name,
				uses.map((use) => ({ use, node: access(use)! })),
			)
			return
		}
		const value = this.checker.getTypeOfSymbolAtLocation(this.checker.getNonNullableType(type).getProperty('value')!, uses[0]!.id)
		const reads = uses.flatMap((use) => (access(use) && !isWritten(use) ? [{ use, node: access(use)! }] : []))
		// A read whose type an outer condition narrows is a prop of its own: the model has the whole type.
		const narrowed = this.outerNarrowed(reads)
		const model = this.nameFor(name, [...this.names.names(), ...Object.values(this.built.locals)])
		this.built.models.push({ name: model, type: this.print(value, name), value: name })
		const own: Occurrence[] = []
		for (const use of uses) {
			const read = reads.find((candidate) => candidate.use === use)
			if (read && this.prefixes(read.node).some((node) => narrowed.has(pathOf(node)))) own.push(read)
			else if (model !== name) this.replace(use, use.id, model)
		}
		if (own.length) this.addValues(name, own)
	}

	/** A function used only to handle events: `on:click="save"`, `on:click="() => save(id)"`. */
	private addEvent(name: string, uses: readonly Use[], type: ts.Type): boolean {
		const [signature, ...overloads] = type.getCallSignatures()
		if (!signature || overloads.length || type.getProperties().length || signature.typeParameters?.length) return false
		const parameters = signature.getParameters().map((symbol) => ({ symbol, declaration: symbol.valueDeclaration }))
		const declarations = parameters.flatMap(({ declaration }) => (declaration && ts.isParameter(declaration) ? [declaration] : []))
		if (declarations.length !== parameters.length || declarations[0]?.name.getText() === 'this') return false
		const isOpen = (parameter: ts.ParameterDeclaration): boolean => parameter.dotDotDotToken !== undefined || this.checker.isOptionalParameter(parameter)
		const isHandler = ({ attribute, id }: Use): boolean => attribute?.value.trim() === id.text && ((attribute.element.componentName === undefined && attribute.element.tagName !== 'component') || !declarations.some(isOpen)) && !declarations[0]?.dotDotDotToken
		if (!uses.every((use) => use.attribute?.name.startsWith('on:') && (isHandler(use) || discardedCall(use.id)))) return false
		const event = this.nameFor(name.replace(/^(?:on|handle)(?=[A-Z])/, '').replace(/^[A-Z]/, (letter) => letter.toLowerCase()))
		const members = parameters.map(({ symbol }, index) => {
			const declaration = declarations[index]!
			const label = ts.isIdentifier(declaration.name) ? declaration.name.text : `argument${index + 1}`
			const optional = !declaration.dotDotDotToken && this.checker.isOptionalParameter(declaration)
			const parameterType = this.checker.getTypeOfSymbolAtLocation(symbol, declaration)
			return { label, text: `${declaration.dotDotDotToken ? '...' : ''}${label}${optional ? '?' : ''}: ${this.print(optional ? this.checker.getNonNullableType(parameterType) : parameterType, name)}` }
		})
		this.built.events.push({ name: event, type: `[${members.map((member) => member.text).join(', ')}]`, handler: name })
		const { emit } = this.built.locals
		for (const use of uses) {
			const call = discardedCall(use.id)
			const literal = `${this.quoteIn(use)}${event}${this.quoteIn(use)}`
			if (call) this.emitCall(use, call, literal)
			else {
				const isElement = use.attribute!.element.componentName === undefined && use.attribute!.element.tagName !== 'component'
				const list = !members.length ? [] : isElement ? ['event'] : members.map((member) => member.label)
				this.replace(use, use.id, `(${list.join(', ')}) => ${emit}(${[literal, ...list].join(', ')})`)
			}
		}
		return true
	}

	/** `save(id)` as `emit('save', id)`. */
	private emitCall(use: Use, call: ts.CallExpression, literal: string): void {
		this.replace(use, use.id, this.built.locals.emit)
		const at = this.locate(call.arguments.pos, 0)![0]
		this.built.edits.push({ start: at, end: at, text: call.arguments.length ? `${literal}, ` : literal })
	}

	/** The events of the component that the markup emits: the new one emits them and the tag passes them on. */
	private addEmits(name: string, uses: readonly Use[], macro: ts.CallExpression): void {
		const declared = macro.typeArguments?.[0]
		const events = new Map<string, string>()
		for (const use of uses) {
			const call = use.id.parent
			const literal = ts.isCallExpression(call) && call.expression === use.id && call.arguments[0] && ts.isStringLiteralLike(call.arguments[0]) ? call.arguments[0] : undefined
			const symbol = literal && declared && this.checker.getPropertyOfType(this.checker.getTypeFromTypeNode(declared), literal.text)
			if (!literal || !symbol || !usableName(literal.text)) throw new NotExtractable(t('It uses `{0}`, which belongs to this component.', name))
			let event = events.get(literal.text)
			if (event === undefined) {
				event = this.nameFor(literal.text)
				events.set(literal.text, event)
				const type = this.checker.getNonNullableType(this.checker.getTypeOfSymbolAtLocation(symbol, macro))
				const empty = this.checker.isTupleType(type) && this.checker.getTypeArguments(type as ts.TypeReference).length === 0
				this.built.events.push({ name: event, type: this.print(type, name), handler: empty ? `() => ${name}('${literal.text}')` : `(...args) => ${name}('${literal.text}', ...args)` })
			}
			if (this.built.locals.emit !== name) this.replace(use, use.id, this.built.locals.emit)
			if (event !== literal.text) this.replace(use, literal, `${this.quoteIn(use)}${event}${this.quoteIn(use)}`)
		}
	}

	/** One prop for the value that `occurrences` read, and one more for each path whose type an outer condition narrows. */
	private addValues(name: string, occurrences: readonly Occurrence[]): void {
		const narrowed = this.outerNarrowed(occurrences)
		const paths = new Map<string, { readonly name: string; readonly occurrences: Occurrence[] }>()
		for (const { use, node } of occurrences) {
			const [base, ...deeper] = this.prefixes(node)
			const chosen = deeper.reverse().find((prefix) => narrowed.has(pathOf(prefix))) ?? base!
			const path = pathOf(chosen)
			const found = paths.get(path) ?? { name: chosen === base ? name : propName(chosen, name), occurrences: [] }
			found.occurrences.push({ use, node: chosen })
			paths.set(path, found)
		}
		for (const path of paths.values()) {
			const [{ use, node }] = byReliableType(path.occurrences) as [Occurrence]
			const prop = this.nameFor(camelPath(path.name) || 'value')
			this.built.props.push({ name: prop, type: this.print(this.valueType(name, use, node, path.occurrences), name), value: node.getText(this.file) })
			for (const occurrence of path.occurrences) this.replace(occurrence.use, occurrence.node, `${this.built.locals.props}.${prop}`)
		}
	}

	/**
	 * The type of a prop. `const size = 'sm'` is a `'sm'` that the tag of a component passes as `string`,
	 * so the prop is a `string` too, unless the markup needs the literal.
	 */
	private valueType(name: string, use: Use, node: ts.Expression, occurrences: readonly Occurrence[]): ts.Type {
		const declared = this.declaredType(node)
		const type = (use.branched ? declared : undefined) ?? this.typeAt(node)
		const literals = !declared || !ts.isIdentifier(node) ? [] : declared.isUnion() ? declared.types : [declared]
		if (!literals.some((part) => (part as ts.FreshableType).freshType === part)) return type
		const widened = this.checker.getBaseTypeOfLiteralType(type)
		for (const {
			use: { attribute },
			node: shown,
		} of occurrences) {
			const expected = this.checker.getContextualType(shown)
			// `html` takes a constant text of the script, but not any `string` (MEEK107).
			if (attribute?.name === 'html' || (expected && !this.checker.isTypeAssignableTo(widened, expected))) throw new NotExtractable(t('It needs the literal type of `{0}`, which the tag of a component passes as a wider one.', name))
		}
		return widened
	}

	/** `user.value`, `user.value.address`, `user.value.address.city`: a value and the members read from it. */
	private prefixes(base: ts.Expression): ts.Expression[] {
		const found = [base]
		for (let node = base; ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node && !isWriteTarget(node.parent); node = node.parent) found.push(node.parent)
		return found
	}

	/** Paths whose type is already narrower than the declared one the first time the markup reads them. */
	private outerNarrowed(occurrences: readonly Occurrence[]): ReadonlySet<string> {
		const first = new Map<string, Occurrence>()
		for (const { use, node } of byReliableType(occurrences)) {
			for (const prefix of this.prefixes(node)) if (!first.has(pathOf(prefix))) first.set(pathOf(prefix), { use, node: prefix })
		}
		const narrowed = new Set<string>()
		for (const [path, { use, node }] of first) {
			const declared = this.declaredType(node)
			if (!declared || !this.narrower(this.typeAt(node), declared) || (use.branched && !this.guarded)) continue
			if (!this.guarded || use.branched) throw this.narrowingError(path)
			narrowed.add(path)
		}
		return narrowed
	}

	private declaredType(node: ts.Expression): ts.Type | undefined {
		if (ts.isIdentifier(node)) {
			const symbol = ts.isShorthandPropertyAssignment(node.parent) ? this.checker.getShorthandAssignmentValueSymbol(node.parent) : this.checker.getSymbolAtLocation(node)
			return symbol && this.checker.getTypeOfSymbol(symbol)
		}
		if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return undefined
		const key = ts.isPropertyAccessExpression(node) ? node.name.text : (node.argumentExpression as ts.StringLiteral).text
		const property = this.checker.getPropertyOfType(this.checker.getNonNullableType(this.typeAt(node.expression)), key)
		return property && this.checker.getTypeOfSymbol(property)
	}

	private narrower(type: ts.Type, declared: ts.Type): boolean {
		return type !== declared && !(declared.flags & ts.TypeFlags.Any) && !this.checker.isTypeAssignableTo(declared, type)
	}

	private narrowingError(name: string): NotExtractable {
		return new NotExtractable(t('A condition on another value gives `{0}` its type.', name))
	}

	/** `type` in the new file; `name` is the value it belongs to, for the message. */
	private print(type: ts.Type, name: string): string {
		try {
			return this.names.print(type)
		} catch (error) {
			if (error instanceof UnportableName) throw new NotExtractable(t('The type of `{0}` cannot be written in another file.', name))
			throw error
		}
	}

	/** A free member name of the new component; `declared` are names that it cannot take as a variable. */
	private nameFor(base: string, declared: readonly string[] = []): string {
		const name = freeName(reservedProps.includes(base) ? 'value' : base, (candidate) => this.taken.has(candidate) || declared.includes(candidate))
		this.taken.add(name)
		return name
	}

	/** The quote of a string written in a template expression: not the one around its attribute. */
	private quoteIn({ attribute }: Use): '"' | "'" {
		return attribute && this.context.component.source[attribute.valueStart - 1] === "'" ? '"' : "'"
	}

	private replace(use: Use, node: ts.Node, text: string): void {
		const [start, end] = this.locate(node.getStart(this.file), node.getWidth(this.file)) ?? [use.start, use.start + use.id.text.length]
		this.built.edits.push({ start, end, text: ts.isShorthandPropertyAssignment(node.parent) ? `${use.id.text}: ${text}` : text })
	}

	/** An unquoted value (`on:click=save`) gets quotes when its new text needs them. */
	private quoteEditedValues(): void {
		const { source } = this.context.component
		for (const { raw, valueStart } of this.attributes) {
			const end = valueStart + raw.length
			if (/["']/.test(source[valueStart - 1]!) || !this.built.edits.some((edit) => edit.start >= valueStart && edit.end <= end && /[\s"'=<>`]/.test(edit.text))) continue
			this.built.edits.unshift({ start: valueStart, end: valueStart, text: '"' })
			this.built.edits.push({ start: end, end, text: '"' })
		}
	}
}

/** `user.value.address` of a chain of accesses, whatever its spaces or `?.`. */
function pathOf(node: ts.Expression): string {
	if (ts.isPropertyAccessExpression(node)) return `${pathOf(node.expression)}.${node.name.text}`
	if (ts.isElementAccessExpression(node)) return `${pathOf(node.expression)}[${(node.argumentExpression as ts.StringLiteral).text}]`
	return node.getText()
}

/** The name of the value at the end of a path: `address` for `user.value.address`, `items` for `items.data.value`. */
function propName(node: ts.Expression, root: string): string {
	const names: string[] = []
	for (let current = node; ts.isPropertyAccessExpression(current); current = current.expression) names.push(current.name.text)
	return names.find((name) => name !== 'value' && name !== 'data') ?? root
}

/** The call of `id` whose result nobody reads: a statement, or what the arrow of the handler returns. */
function discardedCall(id: ts.Identifier): ts.CallExpression | undefined {
	const call = id.parent
	if (!ts.isCallExpression(call) || call.expression !== id || call.questionDotToken || call.typeArguments) return undefined
	let node: ts.Node = call
	for (;;) {
		const parent: ts.Node = node.parent
		const isLastOperand = ts.isBinaryExpression(parent) && parent.right === node && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.CommaToken].includes(parent.operatorToken.kind)
		if (!isLastOperand && !(ts.isConditionalExpression(parent) && parent.condition !== node) && !ts.isParenthesizedExpression(parent) && !ts.isVoidExpression(parent)) break
		node = parent
	}
	if (ts.isExpressionStatement(node.parent)) return call
	const arrow = node.parent
	if (!ts.isArrowFunction(arrow) || arrow.body !== node) return undefined
	// `items.some((item) => check(item))` reads what its arrow returns; the handler's own arrow is in no other function.
	for (let outer: ts.Node = arrow.parent; !ts.isSourceFile(outer); outer = outer.parent) {
		if (ts.isFunctionLike(outer)) return ts.isFunctionDeclaration(outer) && outer.name?.text === templateFunction ? call : undefined
	}
	return undefined
}

/** `text` with the edits that fall in `start`–`end` of the source it comes from. */
function applyEdits(source: string, start: number, end: number, edits: readonly SourceEdit[]): string {
	let text = ''
	let at = start
	for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
		text += source.slice(at, edit.start) + edit.text
		at = edit.end
	}
	return text + source.slice(at, end)
}

/** The moved markup one level inside `<template>`; as it is when its line breaks are part of the content. */
function indented(source: string, start: number, text: string, unit: string): string {
	const from = start + (text.length - text.trimStart().length)
	const content = text.trim()
	if (/<(?:pre|textarea|listing)\b/i.test(content) || /`[^`]*\n[^`]*`/.test(content)) return `${unit}${content}`
	const base = lineIndent(source, from)
	return content
		.split('\n')
		.map((line, index) => (line.trim() === '' ? line.trim() : `${unit}${index && line.startsWith(base) ? line.slice(base.length) : line}`))
		.join('\n')
}

/** The attribute `name="value"` with quotes that `value` does not hold. */
const attributeText = (name: string, value: string): string => (value.includes('"') ? `${name}='${value}'` : `${name}="${value}"`)

/** The text of the new component. */
function componentText(built: Interface, names: PortableNames, markup: string, css: string | undefined, unit: string, { quote, semicolon }: ScriptStyle): string {
	const { props, models, events, locals } = built
	const { imports, types } = names.lines()
	const members = (list: ReadonlyArray<{ readonly name: string; readonly type: string }>): string[] => list.map(({ name, type }) => `${unit}${name}: ${type.replaceAll('\n', `\n${unit}`)}${semicolon}`)
	const macros = [
		...(props.length ? [`const ${locals.props} = defineProps<Props>()${semicolon}`] : []),
		...models.map(({ name, type }) => `const ${name} = defineModel<${type}>(${quote}${name}${quote})${semicolon}`),
		...(events.length ? [`const ${locals.emit} = defineEmits<{\n${members(events).join('\n')}\n}>()${semicolon}`] : []),
	]
	const blocks = [imports.join('\n'), ...types, ...(props.length ? [`export interface Props {\n${members(props).join('\n')}\n}`] : []), macros.join('\n')].filter(Boolean)
	const sections = [...(blocks.length ? [`<script lang="ts">\n${blocks.join('\n\n')}\n</script>`] : []), `<template>\n${markup}\n</template>`, ...(css === undefined ? [] : [`<style scoped>\n${css}\n</style>`])]
	return `${sections.join('\n\n')}\n`
}

/** The scoped rules that go with the markup. */
function movedStyle(css: string, nodes: readonly TemplateNode[]): string | undefined {
	try {
		return extractedStyle(css, nodes)
	} catch (error) {
		throw new NotExtractable(error instanceof StyleOrderError ? t('Its styles would load in another order: they depend on `:global(…)`, `@import` or `@layer` rules of this component.') : t('The CSS of `<style scoped>` has an error.'))
	}
}

/** The new file and the edits of the component it comes from. */
function extraction(context: FeatureContext, sfc: SfcDocument, selection: TemplateSelection): { readonly file: string; readonly text: string; readonly edits: TextEdit[] } {
	const { component, document, project } = context
	const source = component.source
	const program = project.service.getProgram()
	const file = program?.getSourceFile(component.virtualFilename)
	if (!program || !file) throw new NotExtractable(t('The project is not ready yet.'))

	const { folder, autoImported } = componentFolder(context)
	const registered = new Set(project.autoImports().map((entry) => entry.name))
	const name = freeName('NewComponent', (candidate) => existsSync(join(folder, `${candidate}.meeko`)) || registered.has(candidate) || new RegExp(`\\b${candidate}\\b`).test(source))
	const target = join(folder, `${name}.meeko`)
	rejectOwnFeatures(selection, target, shadowedTagsOf(project, source))

	const markup = movedMarkup(source, selection)
	const css = sfc.style?.attributes.some((attribute) => attribute.name === 'scoped') ? movedStyle(sfc.style.content, selection.nodes) : undefined
	const style: ScriptStyle = { quote: findString(ts.createSourceFile('script.ts', sfc.script.content, ts.ScriptTarget.Latest, true))?.startsWith("'") ? "'" : '"', semicolon: /;[ \t]*\r?$/m.test(sfc.script.content) || !sfc.script.content.trim() ? ';' : '' }
	const names = new PortableNames(context, program, file, target, style)
	const built = new InterfaceBuilder(context, program, file, sfc, names, markup, selection).build()

	const { lifted } = markup
	const isInside = lifted && lifted.start >= markup.start && lifted.end <= markup.end
	const indent = lineIndent(source, selection.start)
	const unit = indentUnit(source, indent)
	const moved = applyEdits(source, markup.start, markup.end, [...built.edits, ...(isInside ? [{ start: lifted.start, end: lifted.end, text: '' }] : [])])
	const newline = source.includes('\r\n') ? '\r\n' : '\n'
	const text = componentText(built, names, indented(source, markup.start, moved, unit), css, unit, style)

	const attributes = [...(lifted ? [lifted.text] : []), ...built.props.map((prop) => attributeText(`bind:${prop.name}`, prop.value)), ...built.models.map((model) => attributeText(`model:${model.name}`, model.value)), ...built.events.map((event) => attributeText(`on:${event.name}`, event.handler))]
	const tag = tagLines(name, attributes, undefined, true)
		.map((line, index) => (index ? indent : '') + line.replace(/^\t/, unit))
		.join(newline)
	const edits: TextEdit[] = [{ range: toRange(document, selection.start, selection.end), newText: tag }]
	if (!autoImported) edits.push(importEdit(context, importStatement(context, { component: true, file: target, imported: '*', name, typeOnly: false })))

	try {
		for (const [filename, content] of [
			[target, text],
			[component.filename, source.slice(0, selection.start) + tag + source.slice(selection.end)],
		] as const) {
			parseTemplate(content, parseSfc(content, filename).template, filename)
		}
	} catch {
		throw new NotExtractable(t('The selection is not valid as a component of its own.'))
	}
	return { file: target, text: text.replace(/\r?\n/g, newline), edits }
}

/**
 * «Extraer a un componente»: mueve los nodos completos que cubre la selección a un `.meeko` nuevo de
 * la carpeta de componentes, con las props, modelos y eventos que necesitan, y deja su etiqueta en
 * su lugar. Cuando el resultado no sería equivalente, la acción se devuelve desactivada con el
 * motivo, o no se devuelve si el cliente no admite acciones desactivadas.
 */
export function extractComponentActions(context: FeatureContext, range: Range, capabilities: EditCapabilities, only?: readonly string[]): CodeAction[] {
	if (!capabilities.createFiles || !context.component.filename.endsWith('.meeko')) return []
	if (only?.length && !only.some((kind) => extractComponentKind === kind || extractComponentKind.startsWith(`${kind}.`))) return []
	const { document, component } = context
	const [start, end] = [document.offsetAt(range.start), document.offsetAt(range.end)]
	if (start === end || component.source !== document.getText()) return []
	const sfc = parseSfc(component.source, component.filename)
	if (start < sfc.template.contentStart || end > sfc.template.contentEnd) return []
	const selection = selectNodes(parseTemplate(component.source, sfc.template, component.filename), component.source, start, end)
	if (!selection) return []
	const action = { title: t('Extract to a component'), kind: extractComponentKind }
	try {
		const { file, text, edits } = extraction(context, sfc, selection)
		const uri = pathToFileURL(file).href
		return [
			{
				...action,
				edit: {
					documentChanges: [
						{ kind: 'create', uri, options: { ignoreIfExists: false } },
						{ textDocument: { uri, version: null }, edits: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, newText: text }] },
						{ textDocument: { uri: document.uri, version: document.version }, edits },
					],
				},
			},
		]
	} catch (error) {
		if (!(error instanceof NotExtractable)) throw error
		return capabilities.disabledActions ? [{ ...action, disabled: { reason: error.message } }] : []
	}
}
