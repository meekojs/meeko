import ts from '@typescript/typescript6'

import type { LazyLoadMode } from '../../shared/lazy-load'
import type { TemplateAttribute, TemplateNode } from '../parser/template'

import { compileError } from '../parser/sfc'

export type { LazyLoadMode } from '../../shared/lazy-load'

/** The values that `load:lazy="…"` admits; without a value it is `mount`. */
const lazyValues: ReadonlySet<string> = new Set(['idle', 'visible', 'interaction'])

/** `load:lazy` of a component tag, already checked. */
export interface LazyDirective {
	readonly mode: LazyLoadMode
	readonly attribute: TemplateAttribute
}

/**
 * MEEK142: `load:lazy` on what is not a component tag of the project, an unknown value, another
 * `load:` directive or `ref:` on the same tag. Returns `undefined` when the tag has no directive
 * that the compiler reads: an HTML element keeps any other `load:…` attribute as text, as before
 * 1.14. `builtin` marks a tag that Meeko compiles itself (`<MeekoLink>`, `<MeekoOutlet>`…).
 */
export function lazyDirective(node: TemplateNode, source: string, filename: string, builtin: boolean): LazyDirective | undefined {
	const attributes = (node.attrs ?? []).filter((attribute) => attribute.name.startsWith('load:'))
	const component = node.componentName !== undefined && node.tagName !== 'component'
	const lazy = attributes.find((attribute) => attribute.name === 'load:lazy')
	const fail = (message: string, offset: number): never => {
		throw compileError(source, filename, 'MEEK142', message, offset)
	}
	if (!component) {
		if (!lazy) return undefined
		if (node.tagName === 'component') fail('load:lazy no se admite en <component is>: su componente se elige en ejecución. Para enviar al navegador sólo el código del elegido, declara los candidatos con defineLazyComponents; para cargarlo bajo demanda, usa resolveComponent o pon load:lazy en la etiqueta del componente, como <AppDialog load:lazy />', lazy.start)
		fail(`load:lazy sólo se usa en la etiqueta de un componente, como <AppDialog load:lazy />: <${node.tagName ?? node.nodeName}> no es un componente`, lazy.start)
	}
	const unknown = attributes.find((attribute) => attribute !== lazy)
	if (unknown) fail(`Directiva desconocida: ${unknown.name}; la única es load:lazy, con idle, visible, interaction o sin valor`, unknown.start)
	if (!lazy) return undefined
	if (builtin) fail(`load:lazy no se admite en <${node.componentName}>: es una etiqueta propia de Meeko, que viaja con el componente que la usa`, lazy.start)
	const value = lazy.value
	if (value !== '' && !lazyValues.has(value)) {
		fail(`load:lazy no admite "${value}": escribe load:lazy (al montar el padre), load:lazy="idle", load:lazy="visible" o load:lazy="interaction". El valor es una palabra, no una expresión`, lazy.start)
	}
	const ref = node.attrs?.find((attribute) => attribute.name.startsWith('ref:'))
	if (ref) fail('load:lazy no admite ref:, porque el componente no existe hasta que se carga en el navegador. Expón lo que necesites con un evento (on:ready) o quita load:lazy', ref.start)
	return { mode: value === '' ? 'mount' : (value as LazyLoadMode), attribute: lazy }
}

/**
 * Namespace imports of the script by binding name, such as `import * as Dialog from
 * "./Dialog.meeko"`: the module that the `import()` of a `load:lazy` tag loads.
 */
export function namespaceImports(script: string): Map<string, string> {
	const found = new Map<string, string>()
	if (!script.includes('import')) return found
	const file = ts.createSourceFile('script.ts', script, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
	for (const statement of file.statements) {
		if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
		const clause = statement.importClause
		if (!clause || clause.isTypeOnly || !clause.namedBindings || !ts.isNamespaceImport(clause.namedBindings)) continue
		found.set(clause.namedBindings.name.text, statement.moduleSpecifier.text)
	}
	return found
}

/**
 * Removes from the emitted module each `import * as X` of `names` that nothing reads outside the
 * callbacks of `bindLazy`, whose parameter `X` shadows it. Without this, a project that transpiles
 * with `verbatimModuleSyntax` keeps the static import, the module joins the page's static graph and
 * the `import()` of `load:lazy` gets no chunk of its own. A name that something else reads (a tag
 * without `load:lazy`, the script, an expression of the template) keeps its import. `code` may carry
 * the source marks of {@link markSource}: they are comments, and the removed line takes its own.
 */
export function dropLazyOnlyImports(code: string, names: ReadonlySet<string>): string {
	if (names.size === 0) return code
	const file = ts.createSourceFile('component.ts', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const candidates = new Map<string, ts.ImportDeclaration>()
	for (const statement of file.statements) {
		if (!ts.isImportDeclaration(statement)) continue
		const bindings = statement.importClause?.namedBindings
		if (statement.importClause?.isTypeOnly || statement.importClause?.name || !bindings || !ts.isNamespaceImport(bindings)) continue
		if (names.has(bindings.name.text)) candidates.set(bindings.name.text, statement)
	}
	if (candidates.size === 0) return code
	const visit = (node: ts.Node): void => {
		if (candidates.size === 0 || ts.isImportDeclaration(node)) return
		if (ts.isIdentifier(node) && candidates.has(node.text) && referencesModuleBinding(node)) candidates.delete(node.text)
		ts.forEachChild(node, visit)
	}
	ts.forEachChild(file, visit)
	// From the end, so the positions of the earlier imports still hold.
	const removed = [...candidates.values()].sort((left, right) => right.getStart(file) - left.getStart(file))
	let result = code
	for (const statement of removed) {
		const start = statement.getStart(file)
		const end = statement.getEnd()
		const lineStart = result.lastIndexOf('\n', start - 1) + 1
		const newline = result.indexOf('\n', end)
		const lineEnd = newline === -1 ? result.length : newline + 1
		// Only the statement and its marks: anything else on the line stays, with the import.
		if (!onlyComments(result.slice(lineStart, start)) || !onlyComments(result.slice(end, lineEnd))) continue
		result = result.slice(0, lineStart) + result.slice(lineEnd)
	}
	return result
}

/** Whitespace and block comments only, such as the marks around a statement. */
function onlyComments(text: string): boolean {
	return /^(?:\s|\/\*[\s\S]*?\*\/)*$/.test(text)
}

/**
 * Whether `identifier` may read the module binding of its name: it is not a property name or a
 * label, nor the parameter that shadows it or a read inside a function with that parameter. Any
 * other declaration of the same name counts as a read, so the import stays when in doubt.
 */
function referencesModuleBinding(identifier: ts.Identifier): boolean {
	const parent = identifier.parent
	if ((ts.isPropertyAccessExpression(parent) || ts.isQualifiedName(parent)) && (ts.isPropertyAccessExpression(parent) ? parent.name : parent.right) === identifier) return false
	if ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent) || ts.isMethodSignature(parent) || ts.isGetAccessorDeclaration(parent) || ts.isSetAccessorDeclaration(parent) || ts.isEnumMember(parent)) && parent.name === identifier) return false
	if (ts.isBindingElement(parent) && parent.propertyName === identifier) return false
	if ((ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) && parent.label === identifier) return false
	if (ts.isParameter(parent) && parent.name === identifier) return false
	for (let current: ts.Node = parent; !ts.isSourceFile(current); current = current.parent) {
		if (ts.isFunctionLike(current) && current.parameters.some((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === identifier.text)) return false
	}
	return true
}
