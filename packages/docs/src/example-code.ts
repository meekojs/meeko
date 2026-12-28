import type { TemplateAttribute, TemplateNode } from '@meekojs/meeko/parse'

import { attributeValueStart, parseSfc, parseTemplate, scanInterpolations } from '@meekojs/meeko/parse'
import ts from 'typescript'

/** The message of a key of the catalogs in one language, or `undefined` when there is none. */
export type ExampleText = (key: string) => string | undefined

/** The source of a component of the examples by its name, `DemoNotices`, or `undefined` when it is not one. */
export type ExampleComponents = (name: string) => { readonly filename: string; readonly source: string } | undefined

/** A `<DocsExample>` of a page. */
export interface ExampleTag {
	readonly id: string
	/** Its code is written in the page instead of waiting for the reader to ask for it. */
	readonly open: boolean
	/** Where an attribute can be added to its tag. */
	readonly attributesAt: number
}

/** A `<DocsFile>` of a page: a whole file of the site to copy. */
export interface FileTag {
	/** The file, from the root of the site. */
	readonly path: string
	readonly open: boolean
	readonly attributesAt: number
}

interface Edit {
	readonly start: number
	readonly end: number
	readonly text: string
}

const exampleComponent = 'DocsExample'
const fileComponent = 'DocsFile'

/** Attributes without a colon whose value is an expression. */
const expressionAttributes = new Set(['args', 'bind', 'else-if', 'html', 'if', 'is', 'model', 'snippet'])

/** Attributes that name something new instead of reading it. */
const namingAttributes = new Set(['each:as', 'each:index', 'params'])

/** The layout of the examples in the site: whoever copies one has their own. */
const layoutClass = /^docs-/

/** What explains an example to who reads it, and is not part of it. */
const noteClass = 'docs-note'

const isExpression = ({ name }: TemplateAttribute): boolean => !namingAttributes.has(name) && (name.includes(':') || expressionAttributes.has(name))

const childrenOf = (node: TemplateNode): readonly TemplateNode[] => [...(node.childNodes ?? []), ...(node.content?.childNodes ?? [])]

function* descendants(node: TemplateNode): Generator<TemplateNode> {
	yield node
	for (const child of childrenOf(node)) yield* descendants(child)
}

const attributeOf = (node: TemplateNode, name: string): TemplateAttribute | undefined => node.attrs?.find((attribute) => attribute.name === name)

const componentNodes = (source: string, filename: string, component: string): TemplateNode[] => [...descendants(parseTemplate(source, parseSfc(source, filename).template, filename))].filter((node) => node.componentName === component)

function writtenAttribute(node: TemplateNode, name: string, filename: string, why: string): string {
	const value = attributeOf(node, name)?.value
	if (!value) throw new Error(`${filename}: every <${node.componentName}> needs a written ${name}, ${why}.`)
	return value
}

const idOf = (node: TemplateNode, filename: string): string => writtenAttribute(node, 'id', filename, 'the one of its address')

const tagOf = (node: TemplateNode, component: string) => ({
	open: attributeOf(node, 'open') !== undefined,
	attributesAt: node.start + 1 + component.length,
})

/**
 * The examples of a page, in its order.
 *
 * @param source Text of the `.meeko` file.
 * @param filename Its path, for the errors.
 */
export function exampleTags(source: string, filename: string): ExampleTag[] {
	return componentNodes(source, filename, exampleComponent).map((node) => ({ id: idOf(node, filename), ...tagOf(node, exampleComponent) }))
}

/**
 * The files that a page shows whole, in its order.
 *
 * @param source Text of the `.meeko` file.
 * @param filename Its path, for the errors.
 */
export function fileTags(source: string, filename: string): FileTag[] {
	return componentNodes(source, filename, fileComponent).map((node) => ({ path: writtenAttribute(node, 'path', filename, 'the file it shows'), ...tagOf(node, fileComponent) }))
}

/** A JavaScript string that also fits in an attribute between double quotes. */
const literal = (text: string): string =>
	`'${text
		.replaceAll('\\', '\\\\')
		.replaceAll("'", String.raw`\'`)
		.replaceAll('\n', String.raw`\n`)}'`

const parseCode = (code: string): ts.SourceFile => ts.createSourceFile('example.ts', code, ts.ScriptTarget.Latest, true)

function visit(node: ts.Node, visitor: (node: ts.Node) => boolean | void): void {
	if (visitor(node) === false) return
	ts.forEachChild(node, (child) => visit(child, visitor))
}

/** What a piece of code reads from outside of it. The name of a property is not one: neither `a.name` nor `{ name: 1 }`. */
function readNames(code: ts.Node, skip: (node: ts.Node) => boolean = () => false): Set<string> {
	const names = new Set<string>()
	visit(code, (node) => {
		if (skip(node)) return false
		if (!ts.isIdentifier(node)) return
		const { parent } = node
		if (ts.isPropertyAccessExpression(parent) && parent.name === node) return
		if ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent)) && parent.name === node) return
		names.add(node.text)
	})
	return names
}

/** A message with its parameters: the text and, between its parts, the code of each value. */
type MessagePart = { readonly text: string } | { readonly code: string }

function createMessages(text: ExampleText, filename: string) {
	const parts = (call: ts.CallExpression): MessagePart[] => {
		const [key, values] = call.arguments
		const message = key && ts.isStringLiteralLike(key) ? text(key.text) : undefined
		if (message === undefined) throw new Error(`${filename}: the code of an example shows its texts, and ${call.getText()} is not in the catalogs.`)
		const given = new Map<string, string>()
		if (values && ts.isObjectLiteralExpression(values))
			for (const property of values.properties) {
				if (ts.isPropertyAssignment(property)) given.set(property.name.getText(), resolve(property.initializer.getText()))
				else if (ts.isShorthandPropertyAssignment(property)) given.set(property.name.text, property.name.text)
			}
		return message.split(/(\{[^{}]*\})/).flatMap((piece): MessagePart[] => {
			if (!piece.startsWith('{')) return piece ? [{ text: piece }] : []
			const code = given.get(piece.slice(1, -1).trim())
			if (code === undefined) throw new Error(`${filename}: the code of an example cannot show the message of ${call.getText()}. Give it one with plain parameters.`)
			return [{ code }]
		})
	}
	const isMessage = (node: ts.Node): node is ts.CallExpression => ts.isCallExpression(node) && ((ts.isIdentifier(node.expression) && node.expression.text === 't') || (ts.isPropertyAccessExpression(node.expression) && node.expression.getText() === 'i18n.t'))
	const asCode = (call: ts.CallExpression): string => {
		const found = parts(call)
		if (found.every((part) => 'text' in part)) return literal(found.map((part) => ('text' in part ? part.text : '')).join(''))
		return `\`${found.map((part) => ('text' in part ? part.text.replace(/[`\\$]/g, String.raw`\$&`) : `\${${part.code}}`)).join('')}\``
	}
	/** The code with each message in the place of its call. */
	const resolve = (code: string): string => {
		const edits: Edit[] = []
		visit(parseCode(code), (node) => {
			if (!isMessage(node)) return
			edits.push({ start: node.getStart(), end: node.end, text: asCode(node) })
			return false
		})
		return applyEdits(code, edits)
	}
	return {
		resolve,
		/** The message a whole expression is, if it is only that. */
		only(code: string): MessagePart[] | undefined {
			const [statement, ...others] = parseCode(`(${code})`).statements
			if (others.length || !statement || !ts.isExpressionStatement(statement) || !ts.isParenthesizedExpression(statement.expression)) return undefined
			const { expression } = statement.expression
			return isMessage(expression) ? parts(expression) : undefined
		},
	}
}

function applyEdits(source: string, edits: readonly Edit[], from = 0, to = source.length): string {
	let result = ''
	let at = from
	for (const edit of edits.toSorted((a, b) => a.start - b.start || b.end - a.end)) {
		if (edit.start < at) continue
		result += source.slice(at, edit.start) + edit.text
		at = edit.end
	}
	return result + source.slice(at, to)
}

/** Without the indentation that all of its lines share, nor the empty lines around it. */
function dedent(text: string): string {
	const lines = text
		.replace(/^(?:[^\S\n]*\n)+/, '')
		.trimEnd()
		.split('\n')
	const shared = Math.min(...lines.filter((line) => line.trim()).map((line) => /^\t*/.exec(line)![0].length))
	return lines.map((line) => line.slice(shared).trimEnd()).join('\n')
}

const indent = (text: string): string => text.replace(/^(?=[^\n])/gm, '\t')

/** A text of the catalogs in a template, where these characters mean something. */
const templateText = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('{', '&#123;')

/** The markup of an example as it would be written on its own, and the expressions it has. */
function readMarkup(source: string, children: readonly TemplateNode[], text: ExampleText, filename: string): { markup: string; expressions: string[] } {
	const messages = createMessages(text, filename)
	const edits: Edit[] = []
	const expressions: string[] = []
	/** Lines that go one level back, because what was around them is not shown. */
	const outdented = new Map<number, number>()

	const read = (node: TemplateNode): void => {
		if (node.nodeName === '#text') {
			const raw = source.slice(node.start, node.end)
			for (const segment of scanInterpolations(raw).segments) {
				const start = node.start + segment.start
				const end = node.start + segment.end
				const message = messages.only(segment.expression)
				if (message) {
					edits.push({ start, end, text: message.map((part) => ('text' in part ? templateText(part.text) : `{${part.code}}`)).join('') })
					for (const part of message) if ('code' in part) expressions.push(part.code)
					continue
				}
				const code = messages.resolve(segment.expression)
				expressions.push(code)
				if (code !== segment.expression) edits.push({ start, end, text: `{${code}}` })
			}
			return
		}
		if (attributeOf(node, 'class')?.value === noteClass) {
			// With its line, so it does not leave an empty one.
			edits.push({ start: source.lastIndexOf('\n', node.start), end: node.end, text: '' })
			return
		}
		if (node.componentName === 'DocsText') {
			const key = attributeOf(node, 'key')?.value ?? ''
			const message = text(key)
			if (message === undefined) throw new Error(`${filename}: the text ${key} of an example is not in the catalogs.`)
			edits.push({ start: node.start, end: node.end, text: message.replace(/<(?!\/?(?:code|em|kbd|strong)>)[^>]*>/g, '') })
			return
		}
		for (const attribute of node.attrs ?? []) {
			const { name, start, end } = attribute
			// The space before it goes too when it is not shown.
			const spaced = start - /\s*$/.exec(source.slice(0, start))![0].length
			if (name === 'class') {
				const own = attribute.value.split(/\s+/).filter((token) => !layoutClass.test(token))
				if (own.join(' ') !== attribute.value) edits.push(own.length ? { start, end, text: `class="${own.join(' ')}"` } : { start: spaced, end, text: '' })
				continue
			}
			if (!isExpression(attribute) || !attribute.value) continue
			const at = attributeValueStart(source, attribute)!
			const raw = source.slice(at, /["']/.test(source[at - 1]!) ? end - 1 : end)
			const message = name.startsWith('bind:') ? messages.only(raw) : undefined
			if (message?.every((part) => 'text' in part)) {
				const value = message.map((part) => ('text' in part ? part.text : '')).join('')
				const quote = value.includes('"') ? "'" : '"'
				// As it is written: the parser gives the name in lower case.
				const written = source.slice(start + 'bind:'.length, start + name.length)
				edits.push({ start, end, text: `${written}=${quote}${value.replaceAll('&', '&amp;').replaceAll(quote, quote === '"' ? '&quot;' : '&#39;')}${quote}` })
				continue
			}
			const code = messages.resolve(raw)
			expressions.push(code)
			if (code !== raw) edits.push({ start: at, end: at + raw.length, text: code.replaceAll('"', '&quot;') })
		}
		const children = childrenOf(node)
		const attributes = node.attrs ?? []
		const first = children[0]
		const last = children.at(-1)
		const onlyLayout = node.tagName === 'div' && attributes.length > 0 && attributes.every(({ name, value }) => name.startsWith('data-') || (name === 'class' && value.split(/\s+/).every((token) => layoutClass.test(token))))
		if (onlyLayout && first && last) {
			const lineStart = source.lastIndexOf('\n', node.start) + 1
			// From the start of its line to that of its first child, and the same with the closing tag.
			const contentStart = first.start + /^[^\S\n]*\n?/.exec(source.slice(first.start, last.end))![0].length
			const lastBreak = source.lastIndexOf('\n', node.end - 1)
			const contentEnd = lastBreak >= last.start ? lastBreak : last.end
			edits.push({ start: source.slice(lineStart, node.start).trim() ? node.start : lineStart, end: contentStart, text: '' }, { start: contentEnd, end: node.end, text: '' })
			for (let line = contentStart; line > 0 && line < contentEnd; line = source.indexOf('\n', line) + 1) if (source[line - 1] === '\n') outdented.set(line, (outdented.get(line) ?? 0) + 1)
		}
		for (const child of children) read(child)
	}

	for (const child of children) read(child)
	for (const [line, levels] of outdented) {
		const tabs = Math.min(levels, /^\t*/.exec(source.slice(line))![0].length)
		if (tabs) edits.push({ start: line, end: line + tabs, text: '' })
	}
	return { markup: dedent(applyEdits(source, edits, children[0]!.start, children.at(-1)!.end)), expressions }
}

interface Statement {
	readonly code: string
	readonly declares: ReadonlySet<string>
	readonly reads: ReadonlySet<string>
	/** It does something by itself, such as `onMounted(…)`, so it goes with what it uses. */
	readonly acts: boolean
	/** It is right under the one before, without an empty line. */
	readonly together: boolean
}

function declaredNames(statement: ts.Statement): Set<string> {
	const names = new Set<string>()
	const add = (name: ts.BindingName | ts.Identifier): void => {
		if (ts.isIdentifier(name)) names.add(name.text)
		else for (const element of name.elements) if (ts.isBindingElement(element)) add(element.name)
	}
	if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations) add(declaration.name)
	else if (ts.isImportDeclaration(statement)) {
		const clause = statement.importClause
		if (clause?.name) add(clause.name)
		const bindings = clause?.namedBindings
		if (bindings && ts.isNamespaceImport(bindings)) add(bindings.name)
		else if (bindings) for (const element of bindings.elements) add(element.name)
	} else if ((ts.isFunctionDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) add(statement.name)
	return names
}

/** An import with only the names that something reads: a page has one for all its examples. */
function importOnly(code: string, needed: ReadonlySet<string>): string {
	const [statement] = parseCode(code).statements
	const bindings = statement && ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : undefined
	if (!bindings || !ts.isNamedImports(bindings)) return code
	const names = bindings.elements.filter((element) => needed.has(element.name.text)).map((element) => element.getText())
	return `${code.slice(0, bindings.getStart())}{ ${names.join(', ')} }${code.slice(bindings.end)}`
}

/** What a page takes from `useI18n()`, with only what something reads, such as `localePath`. */
const i18nOnly = (code: string, needed: ReadonlySet<string>): string =>
	code.replace(
		/\{([^{}]*)\}(?= = (?:useI18n|await usePageI18n)\(\))/,
		(_, names: string) =>
			`{ ${names
				.split(',')
				.map((name) => name.trim())
				.filter((name) => needed.has(name))
				.join(', ')} }`,
	)

/** The part of the script of a page that some expressions need, in the order of the page. */
function readScript(script: string, expressions: readonly string[], text: ExampleText, filename: string): string {
	const messages = createMessages(text, filename)
	const file = parseCode(script)
	const statements = file.statements.map((statement): Statement => {
		const declares = declaredNames(statement)
		const own = script.slice(statement.getFullStart(), statement.end)
		// The way a page gets its texts is not part of its examples: with the messages in their place, nothing reads it.
		const isI18n = declares.has('t') || declares.has('i18n')
		const code = isI18n ? own : messages.resolve(own)
		return { code: dedent(code), declares, reads: ts.isImportDeclaration(statement) ? new Set() : readNames(parseCode(code)), acts: ts.isExpressionStatement(statement), together: !/^\s*\n\s*\n/.test(own) }
	})
	const needed = new Set<string>()
	for (const expression of expressions) for (const name of readNames(parseCode(`(${expression})`))) needed.add(name)
	const shown = new Set<Statement>()
	for (let size = -1; size !== shown.size;) {
		size = shown.size
		const declared = new Set([...shown].flatMap((statement) => [...statement.declares]))
		for (const statement of statements) {
			if (shown.has(statement)) continue
			if (![...statement.declares].some((name) => needed.has(name)) && !(statement.acts && [...statement.reads].some((name) => declared.has(name)))) continue
			shown.add(statement)
			for (const name of statement.reads) if (!statement.declares.has(name)) needed.add(name)
		}
	}
	let result = ''
	let previous: Statement | undefined
	for (const statement of statements) {
		if (shown.has(statement)) result += (result && (statement.together && previous && shown.has(previous) ? '\n' : '\n\n')) + i18nOnly(importOnly(statement.code, needed), needed)
		previous = statement
	}
	return result
}

/** Some markup with the part of the script of its file that it uses: a template or, when it needs a script, a whole component. */
function readComponent(source: string, children: readonly TemplateNode[], text: ExampleText, filename: string): string {
	const { markup, expressions } = readMarkup(source, children, text, filename)
	const script = readScript(parseSfc(source, filename).script.content, expressions, text, filename)
	return script ? `<script lang="ts">\n${indent(script)}\n</script>\n\n<template>\n${indent(markup)}\n</template>` : markup
}

/**
 * The code of an example, taken from the page that shows it: its markup and, from the script, only what it uses. Its
 * texts are those of one language instead of keys, and the layout of the site (`docs-…` classes) is left out. A component
 * of the examples goes after it, and in its place when it is all there is.
 *
 * @param source Text of the `.meeko` file.
 * @param filename Its path, for the errors.
 * @param id The example.
 * @param text The messages of the language.
 * @param components The components of the examples.
 */
export function exampleCode(source: string, filename: string, id: string, text: ExampleText, components: ExampleComponents = () => undefined): string {
	const example = componentNodes(source, filename, exampleComponent).find((node) => idOf(node, filename) === id)
	if (!example) throw new Error(`${filename} has no example ${id}.`)
	const children = childrenOf(example)
	if (!children.some((child) => source.slice(child.start, child.end).trim())) throw new Error(`${filename}: the example ${id} is empty.`)
	const code = readComponent(source, children, text, filename)
	const files = new Map<string, string>()
	const addComponents = (from: string): void => {
		for (const [name] of from.matchAll(/\b[A-Z]\w+/g)) {
			const component = files.has(name) ? undefined : components(name)
			if (!component) continue
			const own = readComponent(component.source, childrenOf(parseTemplate(component.source, parseSfc(component.source, component.filename).template, component.filename)), text, component.filename)
			files.set(name, own)
			addComponents(own)
		}
	}
	addComponents(code)
	const [only] = /^<(\w+) \/>$/.exec(code) ? files.values() : []
	if (only !== undefined && files.size === 1) return only
	return [code, ...[...files].map(([name, own]) => `<!-- ${name}.meeko -->\n${own}`)].join('\n\n')
}

/** The screens of a site: the folder of `app/pages` that has them, such as `demo`. */
export interface Screens {
	readonly folder: string
	/** The family whose pages are those of the site itself: it goes to the root, and its layout is the default one. */
	readonly home?: string
}

/** Where the file of a screen goes in the site of who copies it: without the folder they are in here. */
export function copiedPath(path: string, { folder, home }: Screens): string {
	const rooted = home ? path.replace(`/${folder}/${home}/`, '/').replace(`/layouts/${home}.`, '/layouts/default.') : path
	return rooted.replace(`/${folder}/`, '/')
}

/** The same for what is written inside: a link, `'/demo/access'`, or a pattern of pages, `'!demo/access/**'`. */
function outsideScreens(code: string, { folder, home }: Screens): string {
	const rooted = home ? code.replace(new RegExp(`(['"\`])/${folder}/${home}(?=['"\`])`, 'g'), '$1/').replace(new RegExp(`(['"\`]!?/?)${folder}/${home}/`, 'g'), '$1') : code
	return rooted.replace(new RegExp(`(['"\`]!?/?)${folder}/`, 'g'), '$1')
}

/** Who copies a page has no languages: `localePath('/a')` and `localePath(href('/a/[id]', …))` are their `href()`. */
function withoutLocalePath(code: string): string {
	const call = /\b(?:i18n\.)?localePath\(/.exec(code)
	if (!call) return code
	const start = call.index + call[0].length
	let end = start
	for (let depth = 1; depth && end < code.length; end++) depth += code[end] === '(' ? 1 : code[end] === ')' ? -1 : 0
	const argument = code.slice(start, end - 1)
	const link = argument.startsWith('href(') ? argument : `href(${argument})`
	return code.slice(0, call.index) + link + withoutLocalePath(code.slice(end))
}

/** Names that a file takes from the languages and that stop being read with its texts in their place. */
const translatorNames = new Set(['i18n', 'localePath', 't'])

/** `const { t } = useI18n()`, `const { t } = await usePageI18n()` or `const { t } = i18n`. */
function isTranslator(statement: ts.Node): statement is ts.VariableStatement {
	return (
		ts.isVariableStatement(statement) &&
		statement.declarationList.declarations.some(({ initializer }) => {
			const value = initializer && ts.isAwaitExpression(initializer) ? initializer.expression : initializer
			if (!value) return false
			return ts.isCallExpression(value) ? /^use(?:Page)?I18n$/.test(value.expression.getText()) : value.getText() === 'i18n'
		})
	)
}

/** Without what only gave texts. Its language, where something reads it, is the one of who copies: written. */
function translatorEdit(statement: ts.VariableStatement, needed: ReadonlySet<string>, locale: string): Edit {
	const kept = new Set([...declaredNames(statement)].filter((name) => needed.has(name) && (name === 'i18n' || !translatorNames.has(name))))
	if (!kept.size) return lineEdit(statement)
	const text = kept.size === 1 && kept.has('locale') ? `const locale = ${literal(locale)}` : i18nOnly(statement.getText(), kept)
	return { start: statement.getStart(), end: statement.end, text }
}

/**
 * The sample data of the screens takes the `t()` of a page to name itself. Who copies it writes their texts in it: a
 * function that only took `t` is its value, and who called it with `t` reads it.
 */
function withoutTranslate(code: string): string {
	const edits: Edit[] = []
	visit(parseCode(code), (node) => {
		if (!ts.isArrowFunction(node) || node.parameters.length !== 1 || node.parameters[0]!.type?.getText() !== 'Translate') return
		const start = node.body.getStart()
		edits.push({ start: node.getStart(), end: start, text: '' })
		// What was on its own line, under the arrow, goes one level back.
		if (code.slice(node.equalsGreaterThanToken.end, start).includes('\n')) for (const { index } of code.slice(start, node.body.end).matchAll(/\n\t/g)) edits.push({ start: start + index + 1, end: start + index + 2, text: '' })
		let body: ts.Node = node.body
		while (ts.isAsExpression(body) || ts.isSatisfiesExpression(body)) body = body.expression
		// An object needs them only as the body of an arrow.
		if (ts.isParenthesizedExpression(body) && ts.isObjectLiteralExpression(body.expression)) edits.push({ start: body.getStart(), end: body.getStart() + 1, text: '' }, { start: body.end - 1, end: body.end, text: '' })
	})
	return applyEdits(code, edits).replace(/\b(\w+)\(t\)/g, '$1')
}

const isLayoutClaim = (statement: ts.Statement): boolean => ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression) && statement.expression.expression.getText() === 'defineLayout'

/** The headers of a route are those of the site, such as who can frame it: they go, and the route with them if that was all. */
function headersEdit(statement: ts.Statement): Edit | undefined {
	if (!ts.isVariableStatement(statement)) return undefined
	const call = statement.declarationList.declarations[0]?.initializer
	if (!call || !ts.isCallExpression(call) || call.expression.getText() !== 'definePage') return undefined
	const [options] = call.arguments
	if (!options || !ts.isObjectLiteralExpression(options)) return undefined
	const headers = options.properties.find((property) => property.name?.getText() === 'headers')
	if (!headers) return undefined
	if (options.properties.length === 1) return lineEdit(statement)
	const rest = options.properties.filter((property) => property !== headers).map((property) => property.getText())
	return { start: options.getStart(), end: options.end, text: `{ ${rest.join(', ')} }` }
}

/** Takes out a statement with its lines, and the empty ones after it. */
function lineEdit(statement: ts.Statement): Edit {
	const code = statement.getSourceFile().text
	const start = code.lastIndexOf('\n', statement.getStart()) + 1
	return { start, end: statement.end + /^[^\S\n]*(?:\n(?:[^\S\n]*(?=\n))*)?\n?/.exec(code.slice(statement.end))![0].length, text: '' }
}

/**
 * A whole file of a screen as who copies it has it: its texts are those of one language instead of keys, its links are
 * theirs, and what is only of the site is left out.
 *
 * @param source Text of the file.
 * @param filename Its path, for the errors.
 * @param text The messages of the language.
 * @param screens Those of the site.
 * @param locale The language of the texts.
 */
export function fileCode(source: string, filename: string, text: ExampleText, screens: Screens, locale: string): string {
	const unix = source.replaceAll('\r\n', '\n')
	const messages = createMessages(text, filename)
	if (!filename.endsWith('.meeko')) {
		const code = messages.resolve(unix)
		const file = parseCode(code)
		const needed = readNames(file, isTranslator)
		const edits: Edit[] = []
		visit(file, (node) => {
			if (isTranslator(node)) edits.push(translatorEdit(node, needed, locale))
		})
		return outsideScreens(withoutTranslate(applyEdits(code, edits)), screens).trimEnd()
	}
	const sfc = parseSfc(unix, filename)
	const template = parseTemplate(unix, sfc.template, filename)
	const { markup, expressions } = readMarkup(unix, childrenOf(template), text, filename)
	const scripts = [sfc.server, sfc.script]
		.filter((section) => section !== undefined && !section.implicit)
		.map((section) => {
			const code = withoutTranslate(withoutLocalePath(messages.resolve(section!.content)))
			return { section: section!, code, statements: parseCode(code).statements }
		})
	const needed = new Set<string>()
	const read = (node: ts.Node) => {
		for (const name of readNames(node)) needed.add(name)
	}
	for (const { statements } of scripts) for (const statement of statements) if (!isTranslator(statement)) read(statement)
	for (const expression of expressions) read(parseCode(`(${withoutTranslate(withoutLocalePath(expression))})`))

	// The default layout is that of every page that no other one asks for: it does not say which.
	const isHomeLayout = screens.home !== undefined && filename.replaceAll('\\', '/').endsWith(`/layouts/${screens.home}.meeko`)

	const edits: Edit[] = [{ start: sfc.template.contentStart, end: sfc.template.contentEnd, text: `\n${indent(withoutTranslate(withoutLocalePath(markup)))}\n` }]
	for (const { section, code, statements } of scripts) {
		const own = statements.flatMap((statement): Edit[] => {
			if (isHomeLayout && isLayoutClaim(statement)) return [lineEdit(statement)]
			if (!isTranslator(statement)) {
				const headers = headersEdit(statement)
				return headers ? [headers] : []
			}
			return [translatorEdit(statement, needed, locale)]
		})
		const result = applyEdits(code, own)
			.replace(/^\n(?:[^\S\n]*\n)+/, '\n')
			.replace(/\n(?:[^\S\n]*\n)+$/, '\n')
		if (result.trim()) edits.push({ start: section.contentStart, end: section.contentEnd, text: result })
		// An empty block goes with the lines that set it apart.
		else edits.push({ start: section.start, end: section.end + /^\s*/.exec(unix.slice(section.end))![0].length, text: '' })
	}
	return outsideScreens(applyEdits(unix, edits), screens).trimEnd()
}
