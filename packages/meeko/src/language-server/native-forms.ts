/**
 * Native forms of a component: `MEEK146`–`MEEK150`, read from the source without the type checker.
 *
 * A form `X` is `const X = useForm({ ... })` at the top level of the script, with its options as an
 * object literal. A `<form>` belongs to `X` when its `on:submit` is `X.submit`, `X.trySubmit`, an
 * arrow that calls them, or a function of the script that calls them. A control belongs to that
 * `<form>` when it is nested inside it, through HTML elements and `<template>`.
 *
 * The rule is no false positives: anything the source does not prove (a spread with `bind="obj"`
 * other than `X.formAttrs.value`, a computed name, a form passed in props, an `action` that is not a
 * string, the content of a component) is skipped silently.
 */
import ts from '@typescript/typescript6'

import type { CompileDiagnostic } from '../compiler/parser/sfc'
import type { TemplateAttribute, TemplateNode } from '../compiler/parser/template'
import type { ApiEndpoint } from '../server/runtime/discovery'

import { locate, parseSfc } from '../compiler/parser/sfc'
import { attributeValueStart, parseTemplate } from '../compiler/parser/template'
import { t } from './l10n'

/** A form of the script: `const name = useForm({ ... })`. */
export interface NativeFormDeclaration {
	readonly name: string
	/**
	 * Its `action`: the text of a string literal; `true` for a string whose value is not static (a
	 * template with substitutions); `false` without `action`; `undefined` when it cannot be read.
	 */
	readonly action: string | boolean | undefined
	/** Source text of the `action` value, to name it in a message. */
	readonly actionText?: string
	/** It has a `schema`: `undefined` when it cannot be read. */
	readonly schema: boolean | undefined
}

/** A field variable of the script: `const f = useField(X, 'k')` or `X.field('k')`. */
export interface FieldVariable {
	readonly form: string
	readonly key: string
}

/** What the script declares, read statically. */
export interface ScriptFacts {
	readonly forms: ReadonlyMap<string, NativeFormDeclaration>
	readonly fields: ReadonlyMap<string, FieldVariable>
	/** Top-level functions and the forms whose `submit`/`trySubmit` they call. */
	readonly submitters: ReadonlyMap<string, ReadonlySet<string>>
}

/** What a quick fix of a finding needs. */
export type NativeFormFix = { readonly kind: 'name'; readonly element: TemplateNode; readonly key: string; readonly field?: string } | { readonly kind: 'formAttrs'; readonly element: TemplateNode; readonly form: string; readonly keepNovalidate: boolean } | { readonly kind: 'csrf'; readonly element: TemplateNode; readonly form: string } | { readonly kind: 'enctype'; readonly element: TemplateNode } | { readonly kind: 'novalidate'; readonly element: TemplateNode }

/** A diagnostic of a native form with what its quick fix needs. */
export interface NativeFormFinding {
	readonly code: 'MEEK146' | 'MEEK147' | 'MEEK148' | 'MEEK149' | 'MEEK150'
	readonly offset: number
	readonly message: string
	readonly fix?: NativeFormFix
}

/** A file input of a `<form>` that posts to a static action, for the route check of `MEEK149`. */
export interface NativeFormFileInput {
	readonly offset: number
	readonly form: string
	readonly action: string
}

/** A static `action="…"` of a `<form>` that belongs to a form, with the span of its value. */
export interface NativeFormActionAttribute {
	readonly form: string
	readonly value: string
	readonly start: number
	readonly end: number
}

/** The analysis of a component. */
export interface NativeFormAnalysis {
	readonly findings: readonly NativeFormFinding[]
	readonly files: readonly NativeFormFileInput[]
	readonly actions: readonly NativeFormActionAttribute[]
	readonly forms: ReadonlyMap<string, NativeFormDeclaration>
	/** The variable of `useField(X, k)` or `X.field(k)` for a field, by `X` and `k`. */
	fieldVariable(form: string, key: string): string | undefined
}

const emptyAnalysis: NativeFormAnalysis = { findings: [], files: [], actions: [], forms: new Map(), fieldVariable: () => undefined }

export function unwrap(node: ts.Expression): ts.Expression {
	let current = node
	while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isNonNullExpression(current)) current = current.expression
	return current
}

function propertyName(name: ts.PropertyName | undefined): string | undefined {
	return name && (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) ? name.text : undefined
}

/** `useForm` and `useField` are Meeko's: not declared in the script nor imported from another package. */
export function meekoComposable(file: ts.SourceFile, name: string): boolean {
	for (const statement of file.statements) {
		if (ts.isImportDeclaration(statement) && statement.importClause && ts.isStringLiteral(statement.moduleSpecifier)) {
			const clause = statement.importClause
			const bindings = clause.namedBindings
			const imported = clause.name?.text === name || (bindings && ts.isNamedImports(bindings) && bindings.elements.some((element) => element.name.text === name)) || (bindings && ts.isNamespaceImport(bindings) && bindings.name.text === name)
			if (imported && !statement.moduleSpecifier.text.startsWith('@meekojs/meeko')) return false
		}
		if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) return false
		if (ts.isVariableStatement(statement) && statement.declarationList.declarations.some((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === name)) return false
		if ((ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) && statement.name?.text === name) return false
	}
	return true
}

function formDeclaration(name: string, call: ts.CallExpression, file: ts.SourceFile): NativeFormDeclaration {
	const options = call.arguments.length === 1 ? unwrap(call.arguments[0]!) : undefined
	if (!options || !ts.isObjectLiteralExpression(options) || options.properties.some((property) => !ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property) && !ts.isMethodDeclaration(property))) {
		return { name, action: undefined, schema: undefined }
	}
	let action: string | boolean | undefined = false
	let actionText: string | undefined
	let schema: boolean | undefined = false
	for (const property of options.properties) {
		const key = propertyName(property.name)
		if (key === undefined) {
			// A computed key could be any option.
			return { name, action: undefined, schema: undefined }
		}
		if (key === 'action') {
			const value = ts.isPropertyAssignment(property) ? unwrap(property.initializer) : undefined
			actionText = value?.getText(file)
			action = value && ts.isStringLiteralLike(value) ? value.text : value && ts.isTemplateExpression(value) ? true : undefined
		}
		if (key === 'schema') {
			if (ts.isShorthandPropertyAssignment(property)) schema = true
			else if (ts.isPropertyAssignment(property)) {
				const value = unwrap(property.initializer)
				schema = ts.isIdentifier(value) ? value.text !== 'undefined' : ts.isCallExpression(value) || ts.isPropertyAccessExpression(value) || ts.isObjectLiteralExpression(value) ? true : undefined
			} else schema = undefined
		}
	}
	return { name, action, ...(actionText ? { actionText } : {}), schema }
}

/** `useField(X, 'k')` or `X.field('k')`, for a known form `X`. */
export function fieldCall(expression: ts.Expression, forms: ReadonlyMap<string, NativeFormDeclaration>, useField: boolean): FieldVariable | undefined {
	const call = unwrap(expression)
	if (!ts.isCallExpression(call)) return undefined
	const callee = call.expression
	if (useField && ts.isIdentifier(callee) && callee.text === 'useField' && call.arguments.length === 2) {
		const [form, key] = call.arguments
		if (form && ts.isIdentifier(form) && forms.has(form.text) && key && ts.isStringLiteralLike(key)) return { form: form.text, key: key.text }
	}
	if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'field' && ts.isIdentifier(callee.expression) && forms.has(callee.expression.text) && call.arguments.length === 1) {
		const key = call.arguments[0]!
		if (ts.isStringLiteralLike(key)) return { form: callee.expression.text, key: key.text }
	}
	return undefined
}

/** The forms whose `submit` or `trySubmit` a function body calls, also through other functions of the script. */
function submittedForms(node: ts.Node, forms: ReadonlyMap<string, NativeFormDeclaration>, functions: ReadonlyMap<string, ts.Node>, seen: Set<string> = new Set()): Set<string> {
	const found = new Set<string>()
	const visit = (current: ts.Node): void => {
		if (ts.isCallExpression(current)) {
			const callee = current.expression
			if (ts.isPropertyAccessExpression(callee) && (callee.name.text === 'submit' || callee.name.text === 'trySubmit') && ts.isIdentifier(callee.expression) && forms.has(callee.expression.text)) found.add(callee.expression.text)
			if (ts.isIdentifier(callee) && functions.has(callee.text) && !seen.has(callee.text)) {
				seen.add(callee.text)
				for (const form of submittedForms(functions.get(callee.text)!, forms, functions, seen)) found.add(form)
			}
		}
		ts.forEachChild(current, visit)
	}
	visit(node)
	return found
}

export function scriptFacts(content: string, filename: string): ScriptFacts {
	const file = ts.createSourceFile(filename, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const forms = new Map<string, NativeFormDeclaration>()
	const fields = new Map<string, FieldVariable>()
	const functions = new Map<string, ts.Node>()
	const useForm = meekoComposable(file, 'useForm')
	const useField = meekoComposable(file, 'useField')
	const constants: ts.VariableDeclaration[] = []
	for (const statement of file.statements) {
		if (ts.isFunctionDeclaration(statement) && statement.name && statement.body) functions.set(statement.name.text, statement.body)
		if (!ts.isVariableStatement(statement)) continue
		const constant = (statement.declarationList.flags & ts.NodeFlags.Const) !== 0
		for (const declaration of statement.declarationList.declarations) {
			if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue
			const initializer = unwrap(declaration.initializer)
			if ((ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) && constant) functions.set(declaration.name.text, initializer.body)
			if (!constant) continue
			constants.push(declaration)
			if (useForm && ts.isCallExpression(initializer) && ts.isIdentifier(initializer.expression) && initializer.expression.text === 'useForm') forms.set(declaration.name.text, formDeclaration(declaration.name.text, initializer, file))
		}
	}
	for (const declaration of constants) {
		const field = fieldCall(declaration.initializer!, forms, useField)
		if (field) fields.set((declaration.name as ts.Identifier).text, field)
	}
	const submitters = new Map<string, ReadonlySet<string>>()
	for (const [name, body] of functions) submitters.set(name, submittedForms(body, forms, functions, new Set([name])))
	return { forms, fields, submitters }
}

/** The expression of an attribute value, or `undefined` if it is not one. */
export function expression(text: string): ts.Expression | undefined {
	const file = ts.createSourceFile('expression.ts', `(${text}\n)`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const statement = file.statements[0]
	if (file.statements.length !== 1 || !statement || !ts.isExpressionStatement(statement) || (file as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics?.length) return undefined
	return unwrap(statement.expression)
}

/** `X.member` with `X` a known form: its name. */
function formMember(node: ts.Expression, facts: ScriptFacts, member: string): string | undefined {
	return ts.isPropertyAccessExpression(node) && node.name.text === member && ts.isIdentifier(node.expression) && facts.forms.has(node.expression.text) ? node.expression.text : undefined
}

/** The form of a `<form>`'s `on:submit`, or `undefined` if it is none or not only one. */
export function submitForm(value: string, facts: ScriptFacts): string | undefined {
	const node = expression(value)
	if (!node) return undefined
	const direct = formMember(node, facts, 'submit') ?? formMember(node, facts, 'trySubmit')
	if (direct) return direct
	let forms: ReadonlySet<string> | undefined
	if (ts.isIdentifier(node)) forms = facts.submitters.get(node.text)
	else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
		const found = new Set<string>()
		const visit = (current: ts.Node): void => {
			if (ts.isCallExpression(current)) {
				const callee = current.expression
				const called = ts.isPropertyAccessExpression(callee) && (callee.name.text === 'submit' || callee.name.text === 'trySubmit') && ts.isIdentifier(callee.expression) && facts.forms.has(callee.expression.text) ? callee.expression.text : undefined
				if (called) found.add(called)
				if (ts.isIdentifier(callee)) for (const form of facts.submitters.get(callee.text) ?? []) found.add(form)
			}
			ts.forEachChild(current, visit)
		}
		visit(node.body)
		forms = found
	}
	return forms?.size === 1 ? [...forms][0] : undefined
}

/** A field of a known form that `model` binds: `X.fields.k`, `X.fields['k']`, `f.value` or `X.field('k').value`. */
export function modelField(value: string, facts: ScriptFacts): (FieldVariable & { variable?: string }) | undefined {
	const node = expression(value)
	if (!node) return undefined
	if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'fields' && ts.isIdentifier(node.expression.expression) && facts.forms.has(node.expression.expression.text)) {
		const key = ts.isPropertyAccessExpression(node) ? node.name.text : ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : undefined
		return key === undefined ? undefined : { form: node.expression.expression.text, key }
	}
	if (ts.isPropertyAccessExpression(node) && node.name.text === 'value') {
		const target = unwrap(node.expression)
		if (ts.isIdentifier(target)) {
			const field = facts.fields.get(target.text)
			return field && { ...field, variable: target.text }
		}
		return fieldCall(target, facts.forms, false)
	}
	return undefined
}

export const attribute = (element: TemplateNode, name: string): TemplateAttribute | undefined => element.attrs?.find((candidate) => candidate.name === name)

const children = (element: TemplateNode): TemplateNode[] => [...(element.childNodes ?? []), ...(element.content?.childNodes ?? [])]

/** An HTML element written in the template, not a component nor one of Meeko's own tags. */
export function htmlElement(node: TemplateNode, tag?: string): boolean {
	if (node.tagName === undefined || node.componentName !== undefined) return false
	if (node.namespaceURI !== undefined && node.namespaceURI !== 'http://www.w3.org/1999/xhtml') return false
	return tag === undefined || node.tagName === tag
}

/** Tags whose content renders somewhere else or comes from elsewhere. */
const elsewhere = new Set(['snippet', 'render', 'component', 'slot'])

/**
 * The elements inside `root` whose place in the DOM the template proves: through HTML elements and
 * `<template>`, never into a component (its content goes where it places it) nor a snippet.
 */
function placedDescendants(root: TemplateNode, found: TemplateNode[] = []): TemplateNode[] {
	for (const child of children(root)) {
		if (child.tagName === undefined || !htmlElement(child) || elsewhere.has(child.tagName)) continue
		found.push(child)
		placedDescendants(child, found)
	}
	return found
}

/** Every element of the tree, depth first. */
export function allElements(root: TemplateNode, found: TemplateNode[] = []): TemplateNode[] {
	for (const child of children(root)) {
		if (child.tagName === undefined) continue
		found.push(child)
		allElements(child, found)
	}
	return found
}

const spread = (element: TemplateNode): TemplateAttribute | undefined => attribute(element, 'bind')

/** A control with a field component's props, which renders a field and never the `_csrf` input. */
function fieldComponent(element: TemplateNode): boolean {
	return (element.attrs ?? []).some((candidate) => candidate.name === 'bind:field' || candidate.name === 'model' || candidate.name.startsWith('model:'))
}

/**
 * Whether the form contains a `<input name="_csrf">`; `undefined` when its content is not fully
 * known (a component, `<render>`, `html`, an input whose name is dynamic).
 */
export function hasCsrfInput(form: TemplateNode): boolean | undefined {
	let opaque = false
	for (const element of allElements(form)) {
		if (element.tagName === 'input' && htmlElement(element) && attribute(element, 'name')?.value === '_csrf') return true
		if (element.componentName !== undefined) {
			if (!fieldComponent(element)) opaque = true
		} else if (elsewhere.has(element.tagName!) || element.tagName!.includes('-')) opaque = true
		if (attribute(element, 'html') || attribute(element, 'bind:html')) opaque = true
		if (element.tagName === 'input' && (spread(element) || attribute(element, 'bind:name'))) opaque = true
	}
	return opaque ? undefined : false
}

/** Line indentation before `offset`. */
export function lineIndent(source: string, offset: number): string {
	const lineStart = Math.max(source.lastIndexOf('\n', offset - 1) + 1, 0)
	return /^[ \t]*/.exec(source.slice(lineStart, offset))![0]
}

/** End of an element's start tag in the source. */
export function startTagEnd(element: TemplateNode): number {
	const tag = element.sourceCodeLocation?.startTag
	return tag ? element.start + (tag.endOffset - tag.startOffset) : element.start
}

/** `"value"` of a static attribute without quotes, with its span. */
function attributeValueSpan(source: string, attr: TemplateAttribute): { start: number; end: number } | undefined {
	const start = attributeValueStart(source, attr)
	if (start === undefined) return undefined
	const quoted = source[start - 1] === '"' || source[start - 1] === "'"
	return { start, end: quoted ? attr.end - 1 : attr.end }
}

/** How an action is named in a message: its literal, or its source text. */
function actionLabel(form: NativeFormDeclaration): string {
	if (typeof form.action === 'string') return form.action
	const text = (form.actionText ?? form.name).replace(/\s+/g, ' ')
	return text.length > 60 ? `${text.slice(0, 57)}...` : text
}

/**
 * Analyzes the native forms of a component. A component that does not parse has no findings: the
 * compiler reports it.
 */
export function analyzeNativeForms(source: string, filename: string): NativeFormAnalysis {
	if (!source.includes('useForm')) return emptyAnalysis
	let root: TemplateNode
	let facts: ScriptFacts
	try {
		const sfc = parseSfc(source, filename)
		if (sfc.script.implicit) return emptyAnalysis
		facts = scriptFacts(sfc.script.content, filename)
		if (!facts.forms.size) return emptyAnalysis
		root = parseTemplate(source, sfc.template, filename)
	} catch {
		return emptyAnalysis
	}
	const findings: NativeFormFinding[] = []
	const files: NativeFormFileInput[] = []
	const actions: NativeFormActionAttribute[] = []
	const everything = allElements(root)
	// A control outside its `<form>` with `form="id"` (or one inside it that posts with another form).
	const external = everything.some((element) => attribute(element, 'form') || attribute(element, 'bind:form'))
	for (const element of everything) {
		if (!htmlElement(element, 'form')) continue
		const submit = attribute(element, 'on:submit')
		const name = submit ? submitForm(submit.value, facts) : undefined
		const form = name === undefined ? undefined : facts.forms.get(name)
		if (!form) continue
		const bound = spread(element)
		const boundNode = bound && expression(bound.value)
		const formAttrs = boundNode !== undefined && ts.isPropertyAccessExpression(boundNode) && boundNode.name.text === 'value' && formMember(unwrap(boundNode.expression), facts, 'formAttrs') === form.name
		// Another spread may carry any attribute: nothing about this `<form>` can be proven.
		if (bound && !formAttrs) continue
		const staticAction = attribute(element, 'action')
		const dynamicAction = attribute(element, 'bind:action')
		if (staticAction && !dynamicAction) {
			const span = attributeValueSpan(source, staticAction)
			if (span) actions.push({ form: form.name, value: staticAction.value, ...span })
		}
		const placed = placedDescendants(element)
		// A submit button can override the method, action, encoding or validation of its form.
		const overridden = (prefix: string): boolean => placed.some((child) => attribute(child, prefix) || attribute(child, `bind:${prefix}`))
		const hasAction = form.action === true || typeof form.action === 'string'
		const label = actionLabel(form)
		const fileInputs = placed.filter((child) => child.tagName === 'input' && !spread(child) && !attribute(child, 'bind:type') && attribute(child, 'type')?.value.trim().toLowerCase() === 'file' && !attribute(child, 'disabled') && !attribute(child, 'form'))
		const effectiveAction = formAttrs ? (typeof form.action === 'string' ? form.action : undefined) : staticAction && !dynamicAction && !overridden('formaction') ? staticAction.value.trim() : undefined
		if (effectiveAction) for (const input of fileInputs) files.push({ offset: input.start, form: form.name, action: effectiveAction })
		if (hasAction) {
			// MEEK146: a control bound to a field whose `name` is not the field's.
			for (const control of placed) {
				if (control.tagName !== 'input' && control.tagName !== 'select' && control.tagName !== 'textarea') continue
				if (spread(control) || attribute(control, 'bind:name') || attribute(control, 'form') || attribute(control, 'bind:form') || attribute(control, 'disabled')) continue
				const model = attribute(control, 'model')
				const field = model ? modelField(model.value, facts) : undefined
				if (!field || field.form !== form.name) continue
				const written = attribute(control, 'name')
				if (written && (written.value === field.key || /[{}]/.test(written.value))) continue
				const variable = field.variable ?? analysisFieldVariable(facts, form.name, field.key)
				findings.push({
					code: 'MEEK146',
					offset: control.start,
					message: written ? t('This control is bound to the field `{0}` of `{1}` but its `name` is `{2}`: without JavaScript the browser sends its value as `{2}` and `{3}` does not receive `{0}`.', field.key, form.name, written.value, label) : t('This control is bound to the field `{0}` of `{1}` but has no `name`: without JavaScript the browser does not send its value and `{2}` does not receive `{0}`.', field.key, form.name, label),
					fix: { kind: 'name', element: control, key: field.key, ...(variable ? { field: variable } : {}) },
				})
			}
			if (!formAttrs) {
				// MEEK147: the `<form>` itself does not post to the action of its form.
				const method = attribute(element, 'method')
				const methodProblem = !attribute(element, 'bind:method') && !overridden('formmethod') && (!method || method.value.trim().toLowerCase() !== 'post')
				const actionProblem = !dynamicAction && !overridden('formaction') && (!staticAction ? 'missing' : typeof form.action === 'string' && staticAction.value.trim() !== form.action ? 'different' : undefined)
				const message = methodProblem ? t('This `<form>` of `{0}` does not have `method="post"`: without JavaScript the browser sends the fields in the query of a GET instead of posting them to `{1}`.', form.name, label) : actionProblem === 'missing' ? t('This `<form>` of `{0}` has no `action`: without JavaScript the browser posts the fields to the current page instead of `{1}`.', form.name, label) : actionProblem === 'different' ? t('The `action` of this `<form>` is `{0}` but `{1}` sends to `{2}`: without JavaScript the browser posts the fields to `{0}`.', staticAction!.value.trim(), form.name, label) : undefined
				if (message) findings.push({ code: 'MEEK147', offset: element.start, message, fix: { kind: 'formAttrs', element, form: form.name, keepNovalidate: form.schema !== true } })
				// MEEK149: a file input without `multipart/form-data`.
				const enctype = attribute(element, 'enctype')
				if (!attribute(element, 'bind:enctype') && !overridden('formenctype') && enctype?.value.trim().toLowerCase() !== 'multipart/form-data') {
					for (const input of fileInputs) {
						findings.push({
							code: 'MEEK149',
							offset: input.start,
							message: t('This file input is in a `<form>` of `{0}` without `enctype="multipart/form-data"`: without JavaScript the browser sends only the name of the file to `{1}`, not its content.', form.name, label),
							fix: { kind: 'enctype', element },
						})
					}
				}
			}
			// MEEK148: no `_csrf` field, which the session check of a native post needs.
			if (!external && hasCsrfInput(element) === false) {
				findings.push({
					code: 'MEEK148',
					offset: element.start,
					message: t('This `<form>` of `{0}` has no `<input type="hidden" name="_csrf">`: without JavaScript the CSRF check of the session rejects what it posts to `{1}`.', form.name, label),
					fix: { kind: 'csrf', element, form: form.name },
				})
			}
		}
		// MEEK150: a static constraint of a control makes the browser validate first, hiding the schema's messages.
		const constraint = form.schema === true && !formAttrs && !attribute(element, 'novalidate') && !attribute(element, 'bind:novalidate') && !overridden('formnovalidate') ? nativeConstraint(placed) : undefined
		if (constraint) {
			findings.push({
				code: 'MEEK150',
				offset: element.start,
				message: t('This `<form>` of `{0}` validates with a schema but has no `novalidate`, and one of its controls has `{1}`: the browser validates it first, blocks the submission and hides the messages of the schema.', form.name, source.slice(constraint.start, constraint.end)),
				fix: { kind: 'novalidate', element },
			})
		}
	}
	return { findings, files, actions, forms: facts.forms, fieldVariable: (form, key) => analysisFieldVariable(facts, form, key) }
}

/** Attributes that make the browser validate a control before submitting its form. */
const constraintAttributes = ['required', 'pattern', 'min', 'max', 'minlength', 'maxlength']

/** Input types that the browser validates by themselves. */
const constrainedTypes = new Set(['email', 'url', 'number'])

/**
 * The first static native constraint of a control of the form (`required`, `pattern`, `min`, `max`,
 * `minlength`, `maxlength`, or `type` `email`, `url` or `number`). A dynamic `bind:required` does not
 * count, nor a control that may be disabled, hidden or of another type.
 */
function nativeConstraint(placed: readonly TemplateNode[]): TemplateAttribute | undefined {
	for (const control of placed) {
		if (control.tagName !== 'input' && control.tagName !== 'select' && control.tagName !== 'textarea') continue
		if (spread(control) || attribute(control, 'disabled') || attribute(control, 'bind:disabled') || attribute(control, 'bind:type') || attribute(control, 'form') || attribute(control, 'bind:form')) continue
		const type = attribute(control, 'type')
		if (control.tagName === 'input' && type?.value.trim().toLowerCase() === 'hidden') continue
		const found = constraintAttributes.map((name) => attribute(control, name)).find((item) => item !== undefined)
		if (found) return found
		if (control.tagName === 'input' && type && constrainedTypes.has(type.value.trim().toLowerCase())) return type
	}
	return undefined
}

function analysisFieldVariable(facts: ScriptFacts, form: string, key: string): string | undefined {
	for (const [variable, field] of facts.fields) if (field.form === form && field.key === key) return variable
	return undefined
}

/**
 * `MEEK146`–`MEEK150` of a component, as `meeko check`, `meeko build` and the editor report them:
 * warnings, which never fail a check.
 */
export function nativeFormDiagnostics(source: string, filename: string): CompileDiagnostic[] {
	return analyzeNativeForms(source, filename).findings.map((finding) => ({
		code: finding.code,
		message: finding.message,
		filename,
		location: locate(source, finding.offset),
		severity: 'warning',
	}))
}

/** The options of `form` of an API route, read statically. */
export interface FormRouteOptions {
	/** `files: true`: `true`; `false` when it is absent or `false`; `undefined` when it cannot be read. */
	readonly files: boolean | undefined
	/** The names of `echo`, if it is a literal list of strings. */
	readonly echo?: readonly string[]
	/** It declares `redirect`. */
	readonly redirect?: boolean
}

/**
 * The `form` option of `defineApiRoute`, read statically: `undefined` without it or with `false`,
 * as `contracts-generate.ts` reads it.
 */
export function formRouteOptions(expression: ts.Expression | undefined): FormRouteOptions | undefined {
	if (!expression) return undefined
	const value = unwrap(expression)
	if (value.kind === ts.SyntaxKind.FalseKeyword) return undefined
	if (value.kind === ts.SyntaxKind.TrueKeyword) return { files: false }
	if (!ts.isObjectLiteralExpression(value)) return { files: undefined }
	let files: boolean | undefined = false
	let echo: string[] | undefined
	let redirect = false
	for (const property of value.properties) {
		const key = propertyName(property.name)
		if (key === undefined) {
			files = undefined
			continue
		}
		const initializer = ts.isPropertyAssignment(property) ? unwrap(property.initializer) : undefined
		if (key === 'files') files = initializer?.kind === ts.SyntaxKind.TrueKeyword ? true : initializer?.kind === ts.SyntaxKind.FalseKeyword ? false : undefined
		if (key === 'redirect') redirect = true
		if (key === 'echo' && initializer && ts.isArrayLiteralExpression(initializer) && initializer.elements.every(ts.isStringLiteralLike)) echo = initializer.elements.map((element) => (element as ts.StringLiteralLike).text)
	}
	return { files, ...(echo ? { echo } : {}), ...(redirect ? { redirect } : {}) }
}

/** Whether a route pathname (`/api/posts/[id]`, `/api/files/[...path]`) matches a concrete action. */
function pathnameMatches(pathname: string, action: string): boolean {
	const wanted = action.replace(/[?#].*$/, '').split('/')
	const parts = pathname.split('/')
	for (let index = 0; index < parts.length; index++) {
		const part = parts[index]!
		if (/^\[\[\.\.\.[^\]]+\]\]$/.test(part)) return index === parts.length - 1
		if (/^\[\.\.\.[^\]]+\]$/.test(part)) return index === parts.length - 1 && wanted.length > index && wanted.slice(index).every(Boolean)
		const value = wanted[index]
		if (value === undefined) return false
		if (/^\[[^\]]+\]$/.test(part)) {
			if (!value) return false
		} else if (part !== value) return false
	}
	return wanted.length === parts.length
}

/** Static segments first: `/api/posts/new` before `/api/posts/[id]`. */
function specificity(pathname: string): number {
	return pathname.split('/').reduce((score, part) => score * 3 + (part.startsWith('[[') ? 0 : part.startsWith('[...') ? 1 : part.startsWith('[') ? 1.5 : 2), 0)
}

/**
 * The `POST` endpoints that a form action posts to: those of the most specific matching route
 * (static segments win), a dynamic segment matching a concrete value; the query is ignored.
 */
export function formActionEndpoints(api: readonly ApiEndpoint[], action: string): ApiEndpoint[] {
	const matching = api.filter((endpoint) => endpoint.method === 'POST' && pathnameMatches(endpoint.pathname, action))
	if (!matching.length) return []
	const best = Math.max(...matching.map((endpoint) => specificity(endpoint.pathname)))
	return matching.filter((endpoint) => specificity(endpoint.pathname) === best)
}

/**
 * `MEEK149` of the routes: a file input of a `<form>` whose action is a `POST` route with `form`
 * that does not declare `files: true`. `routeForm` reads a handler's `form` option.
 */
export function formFilesRouteDiagnostics(source: string, filename: string, api: readonly ApiEndpoint[], routeForm: (file: string) => FormRouteOptions | undefined, describe: (file: string) => string = (file) => file): CompileDiagnostic[] {
	const diagnostics: CompileDiagnostic[] = []
	for (const input of analyzeNativeForms(source, filename).files) {
		const endpoints = formActionEndpoints(api, input.action)
		if (endpoints.length !== 1) continue
		const endpoint = endpoints[0]!
		const options = routeForm(endpoint.file)
		if (!options || options.files !== false) continue
		diagnostics.push({
			code: 'MEEK149',
			filename,
			location: locate(source, input.offset),
			severity: 'warning',
			message: t('This file input posts to `{0}`, whose route ({1}) does not declare `form: { files: true }`: without JavaScript the server answers `FILES_NOT_ALLOWED` (400) when a file is chosen.', input.action, describe(endpoint.file)),
		})
	}
	return diagnostics
}

/** The static `action` of a `<form>` of a form at `offset` of the source, if any. */
export function formActionAttributeAt(source: string, filename: string, offset: number): NativeFormActionAttribute | undefined {
	return analyzeNativeForms(source, filename).actions.find((action) => offset >= action.start && offset <= action.end)
}

/** One indentation step of the template: a tab, or the spaces the file uses. */
export function indentUnit(source: string, indent: string): string {
	if (indent.includes('\t') || /^\t/m.test(source)) return '\t'
	return /^( {2,4})\S/m.exec(source)?.[1] ?? '  '
}

/**
 * The start tag of `element` rewritten with `attributes` (raw text), one per line as Prettier
 * prints them with `singleAttributePerLine`: on the tag's line when there is only one.
 */
export function rewriteStartTag(source: string, element: TemplateNode, attributes: readonly string[]): { start: number; end: number; text: string } {
	const end = startTagEnd(element)
	const original = source.slice(element.start, end)
	const name = /^<[^\s/>]+/.exec(original)![0]
	const close = /\/\s*>$/.test(original) ? '/>' : '>'
	const indent = lineIndent(source, element.start)
	const newline = source.includes('\r\n') ? '\r\n' : '\n'
	if (attributes.length <= 1) return { start: element.start, end, text: `${name}${attributes.length ? ` ${attributes[0]}` : ''}${close === '/>' ? ' />' : '>'}` }
	const first = element.attrs?.[0]
	const attributeIndent = first && original.includes('\n') && /^[ \t]*$/.test(source.slice(source.lastIndexOf('\n', first.start - 1) + 1, first.start)) ? lineIndent(source, first.start) : indent + indentUnit(source, indent)
	return { start: element.start, end, text: `${name}${attributes.map((text) => `${newline}${attributeIndent}${text}`).join('')}${newline}${indent}${close}` }
}

/** Raw text of each attribute of `element`. */
export function attributeTexts(source: string, element: TemplateNode): Array<{ name: string; text: string }> {
	return (element.attrs ?? []).map((item) => ({ name: item.name, text: source.slice(item.start, item.end) }))
}

/** The text of the hidden `_csrf` input, as the first child of the `<form>`, and where it goes. */
export function csrfInsertion(source: string, form: TemplateNode, name: string): { at: number; text: string } {
	const at = startTagEnd(form)
	const newline = source.includes('\r\n') ? '\r\n' : '\n'
	const indent = lineIndent(source, form.start)
	const firstChild = (form.childNodes ?? []).find((child) => child.tagName !== undefined)
	const childIndent = firstChild && /^[ \t]*$/.test(source.slice(source.lastIndexOf('\n', firstChild.start - 1) + 1, firstChild.start)) ? lineIndent(source, firstChild.start) : indent + indentUnit(source, indent)
	const inner = childIndent + indentUnit(source, childIndent)
	const input = `<input${['type="hidden"', 'name="_csrf"', `bind:value="${name}.csrfToken"`].map((text) => `${newline}${inner}${text}`).join('')}${newline}${childIndent}/>`
	const rest = source.slice(at)
	const followed = /^[ \t]*\r?\n/.test(rest)
	return { at, text: `${newline}${childIndent}${input}${followed ? '' : `${newline}${indent}`}` }
}

/** A quick fix of a native form: a title and its edits of the source. */
export interface NativeFormQuickFix {
	readonly title: string
	readonly edits: ReadonlyArray<{ readonly start: number; readonly end: number; readonly text: string }>
}

/** The start tag of `element` without the attributes `drop`, with `added` where the first dropped one was (or at the end). */
function replaceAttributes(source: string, element: TemplateNode, drop: (name: string) => boolean, added: string): { start: number; end: number; text: string } {
	const texts = attributeTexts(source, element)
	const first = texts.findIndex((item) => drop(item.name))
	const kept = texts.filter((item) => !drop(item.name)).map((item) => item.text)
	const position = first < 0 ? kept.length : texts.slice(0, first).filter((item) => !drop(item.name)).length
	kept.splice(position, 0, added)
	return rewriteStartTag(source, element, kept)
}

/** The start tag of `element` with `added` after its attributes. */
function addAttribute(source: string, element: TemplateNode, added: string): { start: number; end: number; text: string } {
	return rewriteStartTag(source, element, [...attributeTexts(source, element).map((item) => item.text), added])
}

/**
 * The quick fixes of a finding of {@link analyzeNativeForms}, the preferred one first: `name` for
 * `MEEK146` (and `bind="<f>.attrs.value"` when the field has a variable), `formAttrs` for `MEEK147`,
 * the `_csrf` input for `MEEK148`, `enctype` for `MEEK149` and `novalidate` for `MEEK150`.
 */
export function nativeFormFixes(source: string, finding: NativeFormFinding): NativeFormQuickFix[] {
	const fix = finding.fix
	if (!fix) return []
	const { element } = fix
	if (fix.kind === 'name') {
		const written = attribute(element, 'name')
		const span = written && attributeValueSpan(source, written)
		const quoted = span !== undefined && (source[span.start - 1] === '"' || source[span.start - 1] === "'")
		const edit = written && span && quoted ? { start: span.start, end: span.end, text: fix.key } : written ? { start: written.start, end: written.end, text: `name="${fix.key}"` } : addAttribute(source, element, `name="${fix.key}"`)
		const fixes: NativeFormQuickFix[] = [{ title: t('Set name="{0}"', fix.key), edits: [edit] }]
		if (fix.field) fixes.push({ title: t('Use bind="{0}.attrs.value"', fix.field), edits: [replaceAttributes(source, element, (name) => name === 'name', `bind="${fix.field}.attrs.value"`)] })
		return fixes
	}
	if (fix.kind === 'formAttrs') {
		const replaced = new Set(['method', 'action', 'enctype', ...(fix.keepNovalidate ? [] : ['novalidate'])])
		return [{ title: t('Use bind="{0}.formAttrs.value"', fix.form), edits: [replaceAttributes(source, element, (name) => replaced.has(name.replace(/^bind:/, '')), `bind="${fix.form}.formAttrs.value"`)] }]
	}
	if (fix.kind === 'csrf') {
		const insertion = csrfInsertion(source, element, fix.form)
		return [{ title: t('Add the hidden _csrf field'), edits: [{ start: insertion.at, end: insertion.at, text: insertion.text }] }]
	}
	if (fix.kind === 'enctype') {
		const written = attribute(element, 'enctype')
		return [{ title: t('Add enctype="multipart/form-data"'), edits: [written ? { start: written.start, end: written.end, text: 'enctype="multipart/form-data"' } : addAttribute(source, element, 'enctype="multipart/form-data"')] }]
	}
	return [{ title: t('Add novalidate'), edits: [addAttribute(source, element, 'novalidate')] }]
}
