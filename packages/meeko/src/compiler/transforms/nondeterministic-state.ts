/**
 * MEEK161: el setup lee `.value` de una señal de primer nivel cuyo valor inicial cambia en cada
 * ejecución (`Date.now()`, `Math.random()`, `new Date()`, `crypto.randomUUID()`…). El valor de la
 * señal viaja con el HTML, pero al hidratar se asigna después de ejecutar el `<script>`: lo que el
 * setup lee es el valor que calcula el navegador, no el del servidor, y copiarlo a otra señal o
 * pasarlo a un composable rompe la hidratación según la hora del equipo.
 *
 * Sólo avisa con certeza sintáctica: la señal es una `const` de primer nivel con `signal(…)` de
 * Meeko y sin otra declaración del mismo nombre, y la lectura corre en el propio setup, no dentro de
 * una función (un `computed`, un manejador, `onMounted`), que se ejecuta con el valor ya restaurado.
 * Tampoco avisa de lo que sólo se ejecuta en el navegador, que no tiene un valor del servidor con el
 * que chocar: una página `render: "client"` y lo que sigue a un `await` de navegador.
 */
import ts from '@typescript/typescript6'

import type { CompileDiagnostic } from '../parser/sfc'

import { bindingNames } from '../../app/definitions/scope'
import { analyzeComposables } from '../composables'
import { locate } from '../parser/sfc'
import { isBrowserPage } from './server-script'

/** Llamadas de cuyo resultado no hay dos iguales entre servidor y navegador. */
const volatileCalls: ReadonlySet<string> = new Set(['Date.now', 'Math.random', 'performance.now', 'crypto.randomUUID', 'crypto.getRandomValues'])

interface VolatileSignal {
	/** Qué hace volátil el valor inicial, como `Date.now()`. */
	readonly source: string
}

/** Quita paréntesis y aserciones de tipo que no cambian el valor. */
function unwrap(expression: ts.Expression): ts.Expression {
	let current = expression
	while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isNonNullExpression(current) || ts.isTypeAssertionExpression(current)) current = current.expression
	return current
}

/** El texto de `a.b` o `a`, o `undefined` si la expresión es otra cosa. */
function dottedName(expression: ts.Expression): string | undefined {
	if (ts.isIdentifier(expression)) return expression.text
	if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.name)) {
		const left = dottedName(expression.expression)
		return left === undefined ? undefined : `${left}.${expression.name.text}`
	}
	return undefined
}

/** La primera llamada volátil que ejecuta el valor, sin entrar en funciones: `Date.now()`, `new Date()`. */
function volatileSource(node: ts.Node): string | undefined {
	if (ts.isFunctionLike(node) || ts.isClassLike(node)) return undefined
	if (ts.isCallExpression(node)) {
		const name = dottedName(node.expression)
		if (name !== undefined && volatileCalls.has(name)) return `${name}()`
	}
	if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Date' && (node.arguments?.length ?? 0) === 0) return 'new Date()'
	let found: string | undefined
	ts.forEachChild(node, (child) => {
		found ??= volatileSource(child)
	})
	return found
}

/** Los nombres que declara el primer nivel del script, con cuántas veces. */
function declarationCounts(file: ts.SourceFile): Map<string, number> {
	const counts = new Map<string, number>()
	const add = (name: string): void => void counts.set(name, (counts.get(name) ?? 0) + 1)
	for (const statement of file.statements) {
		if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations) for (const name of bindingNames(declaration.name)) add(name)
		else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) add(statement.name.text)
		else if (ts.isImportDeclaration(statement) && statement.importClause) {
			const clause = statement.importClause
			if (clause.name) add(clause.name.text)
			const bindings = clause.namedBindings
			if (bindings && ts.isNamespaceImport(bindings)) add(bindings.name.text)
			else if (bindings) for (const element of bindings.elements) if (!(ts.isStringLiteral(statement.moduleSpecifier) && /^@meekojs\/meeko(?:\/|$)/.test(statement.moduleSpecifier.text) && (element.propertyName ?? element.name).text === 'signal')) add(element.name.text)
		}
	}
	return counts
}

/** Las `const x = signal(<valor volátil>)` del primer nivel del script. */
function volatileSignals(file: ts.SourceFile): Map<string, VolatileSignal> {
	const counts = declarationCounts(file)
	const found = new Map<string, VolatileSignal>()
	// Un `signal` declarado en el propio script no es el de Meeko.
	if (counts.has('signal')) return found
	for (const statement of file.statements) {
		if (!ts.isVariableStatement(statement) || (statement.declarationList.flags & ts.NodeFlags.Const) === 0) continue
		for (const declaration of statement.declarationList.declarations) {
			if (!ts.isIdentifier(declaration.name) || !declaration.initializer || counts.get(declaration.name.text) !== 1) continue
			const call = unwrap(declaration.initializer)
			if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression) || call.expression.text !== 'signal') continue
			const initial = call.arguments[0]
			const source = initial && volatileSource(initial)
			if (source) found.set(declaration.name.text, { source })
		}
	}
	return found
}

/** Si `node` se escribe (`x.value = …`, `x.value++`) en vez de leerse. */
function isWritten(node: ts.PropertyAccessExpression): boolean {
	const parent = node.parent
	if (ts.isBinaryExpression(parent) && parent.left === node) return parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
	return false
}

/** El nombre de la señal a la que `statement` da otro valor, si ése ya no cambia entre servidor y navegador. */
function settledSignal(statement: ts.Statement): string | undefined {
	if (!ts.isExpressionStatement(statement) || !ts.isBinaryExpression(statement.expression)) return undefined
	const { left, right } = statement.expression
	if (!ts.isPropertyAccessExpression(left) || left.name.text !== 'value' || !ts.isIdentifier(left.expression) || !isWritten(left)) return undefined
	return volatileSource(right) ? undefined : left.expression.text
}

/**
 * Los avisos `MEEK161` de un componente: una lectura de `.value` en el setup por cada señal volátil.
 * `server` es el contenido de su `<script server>`.
 */
export function nondeterministicStateHints(source: string, filename: string, script: string, scriptStart: number, server: string | undefined): CompileDiagnostic[] {
	const file = ts.createSourceFile('script.ts', script, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
	const signals = volatileSignals(file)
	if (signals.size === 0 || (server !== undefined && isBrowserPage(server))) return []
	const diagnostics: CompileDiagnostic[] = []
	const reported = new Set<string>()
	const visit = (node: ts.Node): void => {
		// Una función se ejecuta más tarde, con el valor del servidor ya restaurado.
		if (ts.isFunctionLike(node) || ts.isClassLike(node)) return
		if (ts.isPropertyAccessExpression(node) && node.name.text === 'value' && ts.isIdentifier(node.expression) && !isWritten(node)) {
			const name = node.expression.text
			const volatile = signals.get(name)
			if (volatile && !reported.has(name)) {
				reported.add(name)
				diagnostics.push({
					code: 'MEEK161',
					severity: 'warning',
					filename,
					location: locate(source, scriptStart + node.getStart(file)),
					message: `${name}.value se lee en el setup, pero ${name} empieza con ${volatile.source}: al hidratar vale lo que calcula el navegador, no el valor del servidor, y la hidratación puede fallar según la hora del equipo; lee ${name}.value dentro de un computed o de una función, o crea el valor en el <script server> o con useState`,
				})
			}
		}
		ts.forEachChild(node, visit)
	}
	for (const statement of file.statements.slice(0, analyzeComposables(file).split)) {
		visit(statement)
		const settled = settledSignal(statement)
		if (settled !== undefined) signals.delete(settled)
	}
	return diagnostics
}
