/**
 * «Generate fields from the schema»: a refactoring of `const form = useForm({ schema, ... })` that
 * writes the `useField` variables of the script and, in the `<form>` of that form (or in a new one),
 * a label, a control and its message per field.
 *
 * The keys and their types come from the type checker (the `Values` of the `Form<Values, Result>`
 * that `useForm` returns, which is the input of the schema); the script and the template are read
 * like `native-forms.ts` does, without the checker. A field that already has a variable keeps it,
 * and one that already has a control in the form is left alone, so running the action again only
 * completes what is missing.
 */
import type { CodeAction, Range } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { CodeActionKind } from 'vscode-languageserver/node'

import type { SfcSection } from '../compiler/parser/sfc'
import type { TemplateNode } from '../compiler/parser/template'
import type { FeatureContext } from './features'
import type { FieldVariable, ScriptFacts } from './native-forms'

import { parseSfc } from '../compiler/parser/sfc'
import { parseTemplate } from '../compiler/parser/template'
import { t } from './l10n'
import { allElements, attribute, csrfInsertion, expression, fieldCall, hasCsrfInput, htmlElement, indentUnit, lineIndent, meekoComposable, modelField, scriptFacts, startTagEnd, submitForm, unwrap } from './native-forms'
import { nodeAt } from './reactivity'

/** A field of the schema's input, as the template needs to know it. */
export type FieldShape = { readonly kind: 'string' } | { readonly kind: 'boolean' } | { readonly kind: 'options'; readonly values: readonly string[] } | { readonly kind: 'object'; readonly entries: readonly FieldEntry[] } | { readonly kind: 'array'; readonly item: readonly FieldEntry[] } | { readonly kind: 'todo'; readonly type: string }

/** A property of the schema's input (or of an array item) with its shape. */
export interface FieldEntry {
	readonly key: string
	readonly shape: FieldShape
	/** Source text of the empty value, for the `push` of a new row; `undefined` leaves an optional property out. */
	readonly empty: string | undefined
}

/** An edit of the source text. */
export interface GenerationEdit {
	readonly start: number
	readonly end: number
	readonly text: string
}

/** The deepest path of `useField`: five segments. A row's `field` goes four deep (`RowPaths`). */
const maxSegments = 5
const maxRowSegments = 4

interface Reader {
	readonly checker: ts.TypeChecker
	readonly program: ts.Program
	readonly location: ts.Node
}

/**
 * An object whose properties are data: not a function, an array or a class of the platform (`Date`,
 * `File`). `some`, because `@types/node` adds its own declarations to the ones of the DOM library.
 */
function plainObject(reader: Reader, type: ts.Type): boolean {
	if (!(type.flags & ts.TypeFlags.Object)) return false
	if (reader.checker.isArrayType(type) || reader.checker.isTupleType(type)) return false
	if (type.getCallSignatures().length || type.getConstructSignatures().length) return false
	const declarations = type.getSymbol()?.declarations ?? []
	return !declarations.some((declaration) => reader.program.isSourceFileDefaultLibrary(declaration.getSourceFile()))
}

const identifier = /^[A-Za-z_$][\w$]*$/

function propertyKey(key: string): string {
	return identifier.test(key) ? key : `'${key}'`
}

function emptyObject(entries: readonly FieldEntry[]): string {
	const properties = entries.filter((entry) => entry.empty !== undefined).map((entry) => `${propertyKey(entry.key)}: ${entry.empty}`)
	return properties.length ? `{ ${properties.join(', ')} }` : '{}'
}

/** Text of an option value that the template can write without escaping. */
const plainOption = /^[\p{L}\p{N}_ .,:;/+@#%*()!?=-]+$/u

function readEntries(reader: Reader, type: ts.Type, segments: number, row: boolean): FieldEntry[] {
	const entries: FieldEntry[] = []
	for (const property of reader.checker.getPropertiesOfType(type)) {
		// Symbol keys (`__@iterator@12`) are not fields.
		if (property.name.startsWith('__@')) continue
		const { shape, empty } = readShape(reader, reader.checker.getTypeOfSymbolAtLocation(property, reader.location), segments + 1, row)
		entries.push({ key: property.name, shape, empty: property.flags & ts.SymbolFlags.Optional ? undefined : empty })
	}
	return entries
}

/** The shape of a value of `segments` path segments, and the text of its empty value. */
function readShape(reader: Reader, declared: ts.Type, segments: number, row: boolean): { shape: FieldShape; empty: string } {
	const { checker } = reader
	const text = checker.typeToString(declared, undefined, ts.TypeFormatFlags.NoTruncation)
	const declaredMembers = declared.isUnion() ? declared.types : [declared]
	const undefinedAllowed = declaredMembers.some((member) => member.flags & ts.TypeFlags.Undefined)
	const nullAllowed = declaredMembers.some((member) => member.flags & ts.TypeFlags.Null)
	const fallback = undefinedAllowed ? 'undefined' : nullAllowed ? 'null' : 'undefined as never'
	const todo = (empty = fallback) => ({ shape: { kind: 'todo', type: text } as const, empty })
	const type = checker.getNonNullableType(declared)
	const members = type.isUnion() ? type.types : [type]
	if (members.some((member) => member.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never))) return todo()
	// `model` on a text control or a `<select>` needs a `Signal<string>`; a checkbox takes `boolean | undefined`.
	if (members.every((member) => member.flags & ts.TypeFlags.BooleanLiteral)) return nullAllowed ? todo('false') : { shape: { kind: 'boolean' }, empty: 'false' }
	if (members.every((member) => member.flags & ts.TypeFlags.StringLiteral)) {
		const values = [...new Set(members.map((member) => (member as ts.StringLiteralType).value))]
		const first = values.find((value) => plainOption.test(value))
		const empty = first === undefined ? fallback : `'${first}'`
		return undefinedAllowed || nullAllowed ? todo(empty) : { shape: { kind: 'options', values }, empty }
	}
	if (members.length !== 1) return todo()
	const member = members[0]!
	if (member.flags & (ts.TypeFlags.String | ts.TypeFlags.TemplateLiteral | ts.TypeFlags.StringMapping)) return undefinedAllowed || nullAllowed ? todo("''") : { shape: { kind: 'string' }, empty: "''" }
	if (member.flags & ts.TypeFlags.NumberLike) return todo('0')
	if (member.flags & ts.TypeFlags.BigIntLike) return todo('0n')
	if (!(member.flags & ts.TypeFlags.Object)) return todo()
	if (member.getSymbol()?.name === 'Date') return todo('new Date()')
	if (checker.isTupleType(member)) return todo()
	if (checker.isArrayType(member)) {
		const item = checker.getTypeArguments(member as ts.TypeReference)[0]
		const itemType = item && checker.getNonNullableType(item)
		// An array inside a row has no `useFieldArray`; the rest of the arrays hold their own `useFieldArray` path.
		if (row || segments > maxSegments || !itemType || !plainObject(reader, itemType)) return todo('[]')
		const entries = readEntries(reader, itemType, 0, true)
		return entries.length ? { shape: { kind: 'array', item: entries }, empty: '[]' } : todo('[]')
	}
	if (!plainObject(reader, member) || segments >= (row ? maxRowSegments : maxSegments)) return todo()
	const entries = readEntries(reader, member, segments, row)
	return entries.length ? { shape: { kind: 'object', entries }, empty: emptyObject(entries) } : todo('{}')
}

/**
 * The fields of the form variable `declaration` that a `useForm` call declares: the properties of
 * the `Values` of its `Form<Values, Result>`, read from the virtual component. `undefined` when the
 * type is not known (an error in the schema) or is not an object.
 */
export function readFormFields(context: FeatureContext, declaration: ts.Identifier, scriptStart: number, file: ts.SourceFile): FieldEntry[] | undefined {
	const program = context.project.service.getProgram()
	const virtual = program?.getSourceFile(context.component.virtualFilename)
	const generated = context.component.toGenerated(scriptStart + declaration.getStart(file))
	if (!program || !virtual || generated === undefined) return undefined
	const node = nodeAt(virtual, generated)
	if (!node || !ts.isIdentifier(node) || node.text !== declaration.text) return undefined
	const checker = program.getTypeChecker()
	const type = checker.getTypeAtLocation(node)
	if (!(type.flags & ts.TypeFlags.Object) || !((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) || type.getSymbol()?.name !== 'Form') return undefined
	const values = checker.getTypeArguments(type as ts.TypeReference)[0]
	if (!values || values.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return undefined
	const reader: Reader = { checker, program, location: node }
	// `Complete<Input>` hides an array or a tuple behind a mapped type: look at the input.
	const input = values.aliasSymbol?.name === 'Complete' ? values.aliasTypeArguments?.[0] : values
	if (!input || !plainObject(reader, input) || !plainObject(reader, values)) return undefined
	const entries = readEntries(reader, values, 0, false)
	return entries.length ? entries : undefined
}

/** `firstName` → `First name`; the segments of a path are joined by spaces. */
function humanize(path: string): string {
	const words = path
		.split('.')
		.join(' ')
		.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
		.replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
		.replace(/[_-]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.toLowerCase()
	return words.charAt(0).toUpperCase() + words.slice(1)
}

/** A key that a path, a label and a comment can carry as it is. */
const safeKey = /^[\p{L}\p{N}_$-]+$/u

/** Words that cannot name a variable of a module: reserved ones, strict-mode ones and the globals that must not be shadowed. */
const reservedWords = new Set(['arguments', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'eval', 'export', 'extends', 'false', 'finally', 'for', 'function', 'globalThis', 'if', 'implements', 'import', 'in', 'Infinity', 'instanceof', 'interface', 'let', 'NaN', 'new', 'null', 'package', 'private', 'protected', 'public', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'void', 'while', 'with', 'yield'])

/** Whether `name` can name a variable of a module. */
export function usableName(name: string): boolean {
	return /^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u.test(name) && !reservedWords.has(name)
}

/** `address.city` → `addressCity`; characters that an identifier cannot hold start a new word. */
export function camelPath(path: string): string {
	return path
		.split(/[^\p{L}\p{N}_$]+/u)
		.filter(Boolean)
		.map((word, index) => (index ? word.charAt(0).toUpperCase() + word.slice(1) : word))
		.join('')
}

/** `base`, or `base2`, `base3`… if it is taken. */
export function freeName(base: string, taken: (name: string) => boolean): string {
	let name = base
	for (let count = 2; taken(name); count++) name = `${base}${count}`
	return name
}

/** Whether `node` is a use of a name (a declaration or a reference) and not a property name. */
export function nameUse(node: ts.Identifier): boolean {
	const parent = node.parent
	if (ts.isPropertyAccessExpression(parent) || ts.isQualifiedName(parent)) return (ts.isPropertyAccessExpression(parent) ? parent.name : parent.right) !== node
	if (ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent) || ts.isMethodSignature(parent) || ts.isGetAccessorDeclaration(parent) || ts.isSetAccessorDeclaration(parent) || ts.isEnumMember(parent)) return parent.name !== node
	if (ts.isBindingElement(parent) || ts.isImportSpecifier(parent)) return parent.propertyName !== node
	return true
}

function usedNames(file: ts.SourceFile): Set<string> {
	const names = new Set<string>()
	const visit = (node: ts.Node): void => {
		if (ts.isIdentifier(node) && nameUse(node)) names.add(node.text)
		ts.forEachChild(node, visit)
	}
	visit(file)
	return names
}

/** `const items = useFieldArray(form, 'items')` of the script: variable → the array. */
function arrayVariables(file: ts.SourceFile, forms: ReadonlyMap<string, unknown>): Map<string, FieldVariable> {
	const arrays = new Map<string, FieldVariable>()
	for (const statement of file.statements) {
		if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue
		for (const declaration of statement.declarationList.declarations) {
			const call = declaration.initializer && unwrap(declaration.initializer)
			if (!ts.isIdentifier(declaration.name) || !call || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression) || call.expression.text !== 'useFieldArray') continue
			const [form, path] = call.arguments
			if (form && ts.isIdentifier(form) && forms.has(form.text) && path && ts.isStringLiteralLike(path)) arrays.set(declaration.name.text, { form: form.text, key: path.text })
		}
	}
	return arrays
}

/** One element in the lines of the template, with one tab per level (the caller replaces them). */
export function tag(name: string, attributes: readonly string[], content?: string | readonly string[], voidElement = false): string[] {
	const open = attributes.length <= 1 ? [`<${name}${attributes.length ? ` ${attributes[0]}` : ''}${voidElement ? ' />' : '>'}`] : [`<${name}`, ...attributes.map((text) => `\t${text}`), voidElement ? '/>' : '>']
	if (voidElement) return open
	if (attributes.length <= 1 && (content === undefined || typeof content === 'string')) return [`${open[0]}${content ?? ''}</${name}>`]
	const lines = typeof content === 'string' ? [content] : (content ?? [])
	return [...open, ...lines.map((line) => `\t${line}`), `</${name}>`]
}

function errorMessage(ref: string): string[] {
	return tag('p', [`if:when="${ref}.error.value"`, `bind:id="${ref}.errorId"`], `{${ref}.error.value}`)
}

/** The label, control and message of a leaf field whose state is `ref` (`email`, `row.field('name')`). */
function controlBlock(ref: string, label: string, shape: FieldShape): string[] {
	const labelLines = tag('label', [`bind:for="${ref}.id"`], label)
	const model = [`model="${ref}.value"`, `bind="${ref}.attrs.value"`]
	if (shape.kind === 'boolean') return [...tag('input', ['type="checkbox"', ...model], undefined, true), ...labelLines, ...errorMessage(ref)]
	if (shape.kind === 'options' && shape.values.every((value) => plainOption.test(value))) {
		return [
			...labelLines,
			...tag(
				'select',
				model,
				shape.values.flatMap((value) => tag('option', [`value="${value}"`], value)),
			),
			...errorMessage(ref),
		]
	}
	return [...labelLines, ...tag('input', model, undefined, true), ...errorMessage(ref)]
}

/** A leaf the template can write: a string, a boolean or options without special characters. */
function controllable(shape: FieldShape): boolean {
	return shape.kind === 'string' || shape.kind === 'boolean' || (shape.kind === 'options' && shape.values.every((value) => plainOption.test(value)))
}

function todoLine(path: string, type: string): string {
	// `--` would end the comment early.
	return `<!-- TODO: ${path.replaceAll('--', '- -')} (${type.replaceAll('--', '- -')}) -->`
}

/** The variable that a field of the form is already read through, in a `bind`, a `model` or a `bind:field` of the template. */
function fieldRef(node: ts.Expression | undefined, facts: ScriptFacts): FieldVariable | undefined {
	if (!node) return undefined
	const target = unwrap(node)
	if (ts.isIdentifier(target)) return facts.fields.get(target.text)
	return fieldCall(target, facts.forms, true)
}

interface Bound {
	/** Paths of the form that a control already reads. */
	readonly paths: Set<string>
	/** Variables of `useFieldArray` whose rows the form already paints. */
	readonly arrays: Set<string>
}

function boundControls(form: TemplateNode, formName: string, facts: ScriptFacts): Bound {
	const bound: Bound = { paths: new Set(), arrays: new Set() }
	for (const element of allElements(form)) {
		for (const attr of element.attrs ?? []) {
			if (attr.name === 'model' || attr.name.startsWith('model:')) {
				const field = modelField(attr.value, facts)
				if (field?.form === formName) bound.paths.add(field.key)
			} else if (attr.name === 'bind:field') {
				const field = fieldRef(expression(attr.value), facts)
				if (field?.form === formName) bound.paths.add(field.key)
			} else if (attr.name === 'bind') {
				// `bind="email.attrs.value"`
				const node = expression(attr.value)
				const attrs = node && ts.isPropertyAccessExpression(node) && node.name.text === 'value' ? unwrap(node.expression) : undefined
				const field = attrs && ts.isPropertyAccessExpression(attrs) && attrs.name.text === 'attrs' ? fieldRef(attrs.expression, facts) : undefined
				if (field?.form === formName) bound.paths.add(field.key)
			} else if (attr.name === 'each:of') {
				// `items.rows.value`
				const node = expression(attr.value)
				const rows = node && ts.isPropertyAccessExpression(node) && node.name.text === 'value' ? unwrap(node.expression) : undefined
				if (rows && ts.isPropertyAccessExpression(rows) && rows.name.text === 'rows' && ts.isIdentifier(rows.expression)) bound.arrays.add(rows.expression.text)
			}
		}
	}
	return bound
}

/** The end tag of an element: where its children stop. */
function endTagStart(source: string, element: TemplateNode): number | undefined {
	const endTag = element.sourceCodeLocation?.endTag
	if (!endTag) return undefined
	const start = element.end - (endTag.endOffset - endTag.startOffset)
	return source.startsWith('</', start) ? start : undefined
}

const blank = /^[ \t]*$/

/** Whether the line of `offset` has only blanks before it. */
function startsLine(source: string, offset: number): boolean {
	return blank.test(source.slice(source.lastIndexOf('\n', offset - 1) + 1, offset))
}

/**
 * The edits that generate the fields of `entries` for the form `formName` of a component, or
 * `undefined` when it has none to add or the source is not one the edit can follow (it does not
 * parse, the script is implicit, `useField` is not Meeko's, the form has no end tag).
 */
export function planFieldGeneration(source: string, filename: string, formName: string, entries: readonly FieldEntry[]): GenerationEdit[] | undefined {
	let sfc: ReturnType<typeof parseSfc>
	let root: TemplateNode
	try {
		sfc = parseSfc(source, filename)
		if (sfc.script.implicit) return undefined
		root = parseTemplate(source, sfc.template, filename)
	} catch {
		return undefined
	}
	const script: SfcSection = sfc.script
	const file = ts.createSourceFile(filename, script.content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	if (!meekoComposable(file, 'useField') || !meekoComposable(file, 'useFieldArray')) return undefined
	const facts = scriptFacts(script.content, filename)
	const declaration = facts.forms.get(formName)
	const statement = file.statements.find((candidate): candidate is ts.VariableStatement => ts.isVariableStatement(candidate) && candidate.declarationList.declarations.some((item) => ts.isIdentifier(item.name) && item.name.text === formName))
	if (!declaration || !statement) return undefined

	const newline = source.includes('\r\n') ? '\r\n' : '\n'
	const statementStart = script.contentStart + statement.getStart(file)
	const scriptIndent = lineIndent(source, statementStart)
	const semicolon = statement.getText(file).endsWith(';') ? ';' : ''
	const quote = findString(file)?.[0] ?? "'"
	const taken = usedNames(file)
	const arrays = arrayVariables(file, facts.forms)

	// The `<form>` of this form, and what it already binds.
	const formElement = allElements(root).find((element) => {
		if (!htmlElement(element, 'form')) return false
		const submit = attribute(element, 'on:submit')
		return submit !== undefined && submitForm(submit.value, facts) === formName
	})
	const bound: Bound = formElement ? boundControls(formElement, formName, facts) : { paths: new Set(), arrays: new Set() }
	const formText = formElement ? source.slice(formElement.start, formElement.end) : ''
	const isBound = (path: string): boolean => [...bound.paths].some((item) => path === item || path.startsWith(`${item}.`))

	const scriptLines: string[] = []
	const templateLines: string[] = []

	/** A free name for the variable of `path`, or `undefined`. */
	const newName = (path: string): string | undefined => {
		const base = camelPath(path)
		const name = [base, `${base}Field`].find((candidate) => usableName(candidate) && !taken.has(candidate))
		if (name) taken.add(name)
		return name
	}
	const todo = (path: string, type: string): void => {
		const line = todoLine(path, type)
		if (!formText.includes(line)) templateLines.push(line)
	}
	const existingVariable = (path: string): string | undefined => {
		for (const [variable, field] of facts.fields) if (field.form === formName && field.key === path) return variable
		return undefined
	}

	const emitRow = (rowEntries: readonly FieldEntry[], prefix: string, arrayPath: string): string[] => {
		const lines: string[] = []
		for (const entry of rowEntries) {
			const sub = prefix ? `${prefix}.${entry.key}` : entry.key
			const shown = `${arrayPath}[].${sub}`
			if (!safeKey.test(entry.key)) lines.push(todoLine(shown, `unsupported key`))
			else if (entry.shape.kind === 'object') lines.push(...emitRow(entry.shape.entries, sub, arrayPath))
			else if (controllable(entry.shape)) lines.push(...controlBlock(`row.field('${sub}')`, humanize(sub), entry.shape))
			else lines.push(todoLine(shown, entry.shape.kind === 'todo' ? entry.shape.type : entry.shape.kind === 'array' ? 'array' : entry.shape.kind))
		}
		return lines
	}

	const emit = (list: readonly FieldEntry[], prefix: string): void => {
		for (const entry of list) {
			const path = prefix ? `${prefix}.${entry.key}` : entry.key
			const { shape } = entry
			if (!safeKey.test(entry.key)) {
				todo(path, 'unsupported key')
				continue
			}
			if (shape.kind === 'object') {
				emit(shape.entries, path)
				continue
			}
			if (shape.kind === 'todo') {
				todo(path, shape.type)
				continue
			}
			if (shape.kind === 'array') {
				const existing = [...arrays].find(([, array]) => array.form === formName && array.key === path)?.[0]
				if (existing !== undefined && bound.arrays.has(existing)) continue
				if (existing === undefined && isBound(path)) continue
				const variable = existing ?? newName(path)
				if (variable === undefined) {
					todo(path, 'no free name')
					continue
				}
				if (existing === undefined) scriptLines.push(`const ${variable} = useFieldArray(${formName}, ${quote}${path}${quote})${semicolon}`)
				const rows = emitRow(shape.item, '', path)
				templateLines.push(...tag('p', [`if:when="${variable}.error.value"`], `{${variable}.error.value}`), ...tag('fieldset', [`each:of="${variable}.rows.value"`, 'each:as="row"', 'each:key="row.key"'], [...rows, ...tag('button', ['type="button"', 'on:click="row.remove"'], t('Remove'))]), ...tag('button', ['type="button"', `on:click="() => ${variable}.push(${emptyObject(shape.item)})"`], t('Add')))
				continue
			}
			if (isBound(path) || !controllable(shape)) {
				if (!isBound(path)) todo(path, shape.kind === 'options' ? 'string literals with special characters' : shape.kind)
				continue
			}
			let variable = existingVariable(path)
			if (variable === undefined) {
				variable = newName(path)
				if (variable === undefined) {
					todo(path, 'no free name')
					continue
				}
				scriptLines.push(`const ${variable} = useField(${formName}, ${quote}${path}${quote})${semicolon}`)
			}
			templateLines.push(...controlBlock(variable, humanize(path), shape))
		}
	}
	emit(entries, '')
	if (!scriptLines.length && !templateLines.length) return undefined

	const unit = indentUnit(source, scriptIndent)
	const apply = (lines: readonly string[], indent: string): string[] => lines.map((line) => indent + line.replace(/^\t+/, (tabs) => unit.repeat(tabs.length)))
	const edits: GenerationEdit[] = []

	if (scriptLines.length) {
		let at = script.contentStart + statement.getEnd()
		// After a comment that ends the line, not between the statement and it.
		const lineEnd = source.indexOf('\n', at) < 0 ? source.length : source.indexOf('\n', at)
		const rest = source.slice(at, lineEnd).replace(/\r$/, '')
		if (blank.test(rest) || /^\s*(\/\/|\/\*)/.test(rest)) at = lineEnd - (source[lineEnd - 1] === '\r' ? 1 : 0)
		edits.push({
			start: at,
			end: at,
			text: apply(scriptLines, scriptIndent)
				.map((line) => `${newline}${line}`)
				.join(''),
		})
	}

	const csrf = typeof declaration.action === 'string'
	if (formElement) {
		const end = endTagStart(source, formElement)
		if (end === undefined) return undefined
		const first = (formElement.childNodes ?? []).find((child) => child.tagName !== undefined)
		const formIndent = lineIndent(source, formElement.start)
		const childIndent = first && startsLine(source, first.start) ? lineIndent(source, first.start) : formIndent + indentUnit(source, formIndent)
		let lines = templateLines
		const needsCsrf = csrf && hasCsrfInput(formElement) === false
		const startEnd = startTagEnd(formElement)
		if (needsCsrf && startEnd === end) lines = [...tag('input', ['type="hidden"', 'name="_csrf"', `bind:value="${formName}.csrfToken"`], undefined, true), ...lines]
		else if (needsCsrf) {
			const insertion = csrfInsertion(source, formElement, formName)
			edits.push({ start: insertion.at, end: insertion.at, text: insertion.text })
		}
		if (lines.length) {
			const block = apply(lines, childIndent)
			if (startsLine(source, end)) {
				const at = source.lastIndexOf('\n', end - 1) + 1
				edits.push({ start: at, end: at, text: block.map((line) => `${line}${newline}`).join('') })
			} else edits.push({ start: end, end, text: `${newline}${block.join(newline)}${newline}${formIndent}` })
		}
	} else {
		const firstRoot = (root.childNodes ?? []).find((child) => child.tagName !== undefined)
		const rootIndent = firstRoot && startsLine(source, firstRoot.start) ? lineIndent(source, firstRoot.start) : unit
		const inner = csrf ? tag('input', ['type="hidden"', 'name="_csrf"', `bind:value="${formName}.csrfToken"`], undefined, true) : []
		const lines = tag('form', [`bind="${formName}.formAttrs.value"`, `on:submit="${formName}.submit"`], [...inner, ...templateLines, ...tag('button', ['type="submit"'], t('Submit'))])
		const block = apply(lines, rootIndent)
		const end = sfc.template.contentEnd
		const lineStart = source.lastIndexOf('\n', end - 1) + 1
		if (lineStart >= sfc.template.contentStart && blank.test(source.slice(lineStart, end))) edits.push({ start: lineStart, end: lineStart, text: block.map((line) => `${line}${newline}`).join('') })
		else edits.push({ start: end, end, text: `${newline}${block.join(newline)}${newline}` })
	}
	return edits
}

/** The first string literal of the script, to follow its quotes. */
export function findString(file: ts.SourceFile): string | undefined {
	let found: string | undefined
	const visit = (node: ts.Node): void => {
		if (found !== undefined) return
		if (ts.isStringLiteral(node)) found = node.getText(file)
		else ts.forEachChild(node, visit)
	}
	visit(file)
	return found
}

function intersects(range: Range, start: { line: number }, end: { line: number }): boolean {
	return range.start.line <= end.line && range.end.line >= start.line
}

/**
 * «Generate fields from the schema» on a `const form = useForm({ schema, ... })` at the top level of
 * the script that the range touches: `useField` variables and a label, control and message per
 * field, in the form's `<form>` or in a new one at the end of the template.
 */
export function generateFieldsActions(context: FeatureContext, range: Range): CodeAction[] {
	const { document, component } = context
	const source = document.getText()
	if (!source.includes('useForm') || !component.filename.endsWith('.meeko')) return []
	let script: SfcSection
	try {
		script = parseSfc(source, component.filename).script
	} catch {
		return []
	}
	if (script.implicit) return []
	const file = ts.createSourceFile(component.filename, script.content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const actions: CodeAction[] = []
	for (const statement of file.statements) {
		if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue
		const first = document.positionAt(script.contentStart + statement.getStart(file))
		const last = document.positionAt(script.contentStart + statement.getEnd())
		if (!intersects(range, first, last)) continue
		for (const declaration of statement.declarationList.declarations) {
			const call = declaration.initializer && unwrap(declaration.initializer)
			if (!ts.isIdentifier(declaration.name) || !call || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression) || call.expression.text !== 'useForm') continue
			const form = scriptFacts(script.content, component.filename).forms.get(declaration.name.text)
			if (form?.schema !== true) continue
			const entries = readFormFields(context, declaration.name, script.contentStart, file)
			const edits = entries && planFieldGeneration(source, component.filename, declaration.name.text, entries)
			if (!edits) continue
			actions.push({
				title: t('Generate fields from the schema'),
				kind: CodeActionKind.RefactorRewrite,
				edit: { changes: { [document.uri]: edits.map((edit) => ({ range: { start: document.positionAt(edit.start), end: document.positionAt(edit.end) }, newText: edit.text })) } },
			})
		}
	}
	return actions
}
