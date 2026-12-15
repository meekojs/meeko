/**
 * MEEK155: una señal (o un campo de `useForm`, que también lo es) se escribe sin `.value` donde la
 * plantilla espera el valor: `bind:value="name"` en un elemento HTML, que pinta `[object Object]`, o
 * `if="flag"` (o `else-if`, `if:when`), que es siempre verdadero porque la señal es un objeto.
 *
 * Sólo avisa con certeza sintáctica: la expresión es exactamente `name` o `form.fields.x`, y `name`
 * o `form` es una `const` de primer nivel del `<script>` con `signal(…)`, `computed(…)`,
 * `writableComputed(…)` o `useForm(…)`, sin otra declaración del mismo nombre. Se calla si una fila de
 * `each:of` o los parámetros de un `<snippet>` ocultan ese nombre. No mira el `bind:` de los componentes
 * ni de los elementos personalizados: sus props pueden recibir la señal tal cual (`bind:model`).
 */
import ts from '@typescript/typescript6'

import type { CompileDiagnostic } from '../parser/sfc'
import type { TemplateAttribute, TemplateNode } from '../parser/template'

import { bindingNames } from '../../app/definitions/scope'
import { locate } from '../parser/sfc'
import { attributeValueStart, isCustomElementTag } from '../parser/template'

/** Funciones de `@meekojs/meeko` que devuelven una señal. */
const signalFactories: ReadonlySet<string> = new Set(['signal', 'computed', 'writableComputed'])

interface SignalDeclaration {
	readonly kind: 'signal' | 'form'
	/** Posición de la declaración en el contenido del script. */
	readonly offset: number
}

/** Quita paréntesis, aserciones de tipo y `!` que no cambian el valor. */
function unwrap(expression: ts.Expression): ts.Expression {
	let current = expression
	while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isNonNullExpression(current) || ts.isTypeAssertionExpression(current)) current = current.expression
	return current
}

/** Nombres de primer nivel que declara una sentencia, con cuántas veces. */
function topLevelNames(statement: ts.Statement): string[] {
	if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.flatMap((declaration) => bindingNames(declaration.name))
	if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement)) && statement.name && ts.isIdentifier(statement.name)) return [statement.name.text]
	if (ts.isImportDeclaration(statement) && statement.importClause) {
		const clause = statement.importClause
		const names: string[] = []
		if (clause.name) names.push(clause.name.text)
		const bindings = clause.namedBindings
		if (bindings && ts.isNamespaceImport(bindings)) names.push(bindings.name.text)
		else if (bindings) for (const element of bindings.elements) names.push(element.name.text)
		return names
	}
	if (ts.isImportEqualsDeclaration(statement)) return [statement.name.text]
	return []
}

/** Los nombres que importa el script de `@meekojs/meeko` o de una de sus subrutas. */
function importedFromMeeko(file: ts.SourceFile): ReadonlySet<string> {
	const names = new Set<string>()
	for (const statement of file.statements) {
		if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && /^@meekojs\/meeko(?:\/|$)/.test(statement.moduleSpecifier.text)) for (const name of topLevelNames(statement)) names.add(name)
	}
	return names
}

/** `const x = signal(…)` y compañía en el primer nivel del script, sin nombres repetidos. */
function declaredSignals(script: string): Map<string, SignalDeclaration> {
	const file = ts.createSourceFile('script.ts', script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const counts = new Map<string, number>()
	for (const statement of file.statements) for (const name of topLevelNames(statement)) counts.set(name, (counts.get(name) ?? 0) + 1)
	const meekoImports = importedFromMeeko(file)
	const found = new Map<string, SignalDeclaration>()
	for (const statement of file.statements) {
		if (!ts.isVariableStatement(statement) || (statement.declarationList.flags & ts.NodeFlags.Const) === 0) continue
		if (statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DeclareKeyword)) continue
		for (const declaration of statement.declarationList.declarations) {
			if (!ts.isIdentifier(declaration.name) || !declaration.initializer || counts.get(declaration.name.text) !== 1) continue
			const call = unwrap(declaration.initializer)
			if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) continue
			const callee = call.expression.text
			const kind = signalFactories.has(callee) ? 'signal' : callee === 'useForm' ? 'form' : undefined
			// Un `signal` declarado en el propio script no es el de Meeko (el importado de Meeko no cuenta aquí).
			if (kind === undefined || (counts.has(callee) && !meekoImports.has(callee))) continue
			found.set(declaration.name.text, { kind, offset: declaration.name.getStart(file) })
		}
	}
	return found
}

/** Los nombres que importa el script desde algo que no es `@meekojs/meeko`. */
function foreignImports(script: string): ReadonlySet<string> {
	const file = ts.createSourceFile('script.ts', script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const names = new Set<string>()
	for (const statement of file.statements) {
		if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
		if (/^@meekojs\/meeko(?:\/|$)/.test(statement.moduleSpecifier.text)) continue
		for (const name of topLevelNames(statement)) names.add(name)
	}
	return names
}

const identifier = /^[A-Za-z_$][\w$]*$/
const fieldPath = /^([A-Za-z_$][\w$]*)\s*\.\s*fields\s*\.\s*([A-Za-z_$][\w$]*)$/

/** La señal a la que se refiere toda la expresión, si es exactamente `name` o `form.fields.x`. */
function signalReference(expression: string, signals: ReadonlyMap<string, SignalDeclaration>, locals: ReadonlySet<string>): { text: string; declaration: SignalDeclaration; field: boolean } | undefined {
	const text = expression.trim()
	if (identifier.test(text)) {
		const declaration = signals.get(text)
		return declaration?.kind === 'signal' && !locals.has(text) ? { text, declaration, field: false } : undefined
	}
	const path = fieldPath.exec(text)
	if (!path) return undefined
	const declaration = signals.get(path[1]!)
	return declaration?.kind === 'form' && !locals.has(path[1]!) ? { text: `${path[1]}.fields.${path[2]}`, declaration, field: true } : undefined
}

/** Un elemento HTML, no un componente, una etiqueta propia de Meeko ni un elemento personalizado. */
function isHtmlElement(node: TemplateNode): boolean {
	const tag = node.tagName
	return tag !== undefined && node.componentName === undefined && tag !== 'component' && tag !== 'render' && tag !== 'snippet' && !isCustomElementTag(tag)
}

/** Los avisos `MEEK155` de un componente. `script` es el contenido de `<script>` y `scriptStart` su posición en `source`. */
export function signalWithoutValueHints(source: string, filename: string, script: string, scriptStart: number, root: TemplateNode): CompileDiagnostic[] {
	if (!/\b(?:signal|computed|writableComputed|useForm)\b/.test(script)) return []
	const foreign = foreignImports(script)
	// Un `signal`, `computed` o `useForm` importado de otro módulo no es el de Meeko.
	if ([...signalFactories, 'useForm'].some((name) => foreign.has(name))) return []
	const signals = declaredSignals(script)
	if (!signals.size) return []
	const diagnostics: CompileDiagnostic[] = []
	const seen = new Set<TemplateNode>()
	const report = (attribute: TemplateAttribute, reference: NonNullable<ReturnType<typeof signalReference>>): void => {
		const valueStart = attributeValueStart(source, attribute)
		const name = attribute.originalName ?? attribute.name
		const written = `${name}="${attribute.value.trim()}"`
		const line = locate(source, scriptStart + reference.declaration.offset).line
		const declared = reference.field ? `${reference.text} es una señal: un campo de ${reference.text.split('.')[0]}, el useForm de la línea ${line}` : `${reference.text} es una señal (línea ${line})`
		const effect = attribute.name === 'if:when' ? 'un objeto, siempre verdadero: el bloque se muestra siempre' : 'un objeto: el atributo vale "[object Object]"'
		diagnostics.push({
			code: 'MEEK155',
			message: `${written}: ${declared} (declarada en la línea ${line}) y se lee sin .value, que da ${effect}. Escribe ${name}="${reference.text}.value"`,
			filename,
			location: locate(source, valueStart ?? attribute.start),
			severity: 'warning',
		})
	}
	const visit = (node: TemplateNode, locals: ReadonlySet<string>): void => {
		if (seen.has(node)) return
		seen.add(node)
		let inner = locals
		if (node.tagName !== undefined) {
			const attributes = node.attrs ?? []
			const value = (name: string): string | undefined => attributes.find((attribute) => attribute.name === name)?.value
			// La condición y la lista se evalúan fuera del alcance que abren la fila o los parámetros.
			const condition = attributes.find((attribute) => attribute.name === 'if:when')
			if (condition) {
				const reference = signalReference(condition.value, signals, locals)
				if (reference) report(condition, reference)
			}
			const item = value('each:as')?.trim()
			if (item !== undefined || attributes.some((attribute) => attribute.name === 'each:of')) {
				inner = new Set([...locals, ...(item ? [item] : []), value('each:index')?.trim() || 'index'])
			} else if (node.tagName === 'snippet') {
				const params = (value('params') ?? '')
					.split(',')
					.map((param) => param.trim())
					.filter(Boolean)
				if (params.length) inner = new Set([...locals, ...params])
			}
			if (isHtmlElement(node)) {
				for (const attribute of attributes) {
					if (!attribute.name.startsWith('bind:')) continue
					const reference = signalReference(attribute.value, signals, inner)
					if (reference) report(attribute, reference)
				}
			}
		}
		for (const child of node.childNodes ?? []) visit(child, inner)
		for (const child of node.content?.childNodes ?? []) visit(child, inner)
		if (node.conditionalElse) visit(node.conditionalElse, locals)
	}
	visit(root, new Set())
	return diagnostics
}
