import ts from '@typescript/typescript6'

import { isValueReference, shadowedBelow } from '../../app/definitions/scope'

/** The registry of components that load on demand, from `@meekojs/meeko/framework`. */
const factory = 'defineLazyComponents'
const factoryModule = '@meekojs/meeko/framework'

/** One `const HOMES = defineLazyComponents({ … })` of a module: the specifier that each key imports. */
export interface LazyComponentRegistry {
	readonly name: string
	readonly specifiers: Readonly<Record<string, string>>
}

/** Whether a top-level statement binds `name` to something else than an import. */
function declares(statement: ts.Statement, name: string): boolean {
	if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.some((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === name)
	return (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name?.text === name
}

/**
 * The name by which a module calls Meeko's `defineLazyComponents`: that of its import or, if `free`, its
 * own, unless the module gives that name to something else. `undefined` when it does not have it.
 */
export function lazyFactory(file: ts.SourceFile, free: boolean): string | undefined {
	let taken = false
	for (const statement of file.statements) {
		if (!ts.isImportDeclaration(statement)) {
			taken ||= declares(statement, factory)
			continue
		}
		const { name, namedBindings } = statement.importClause ?? {}
		const elements = namedBindings && ts.isNamedImports(namedBindings) ? namedBindings.elements : []
		if (ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === factoryModule) {
			const own = elements.find((element) => (element.propertyName ?? element.name).text === factory)
			if (own) return own.name.text
		}
		taken ||= name?.text === factory || elements.some((element) => element.name.text === factory)
	}
	return free && !taken ? factory : undefined
}

/** The specifier of `() => import('./Home.meeko')`. */
function importedSpecifier(node: ts.Expression): string | undefined {
	if (!ts.isArrowFunction(node) || node.parameters.length) return undefined
	const body = node.body
	if (!ts.isCallExpression(body) || body.expression.kind !== ts.SyntaxKind.ImportKeyword) return undefined
	const specifier = body.arguments[0]
	return specifier && ts.isStringLiteralLike(specifier) ? specifier.text : undefined
}

/** The registry of a top-level `const NAME = defineLazyComponents({ key: () => import('…') })`, if the statement is one. */
function lazyRegistry(statement: ts.Statement, callee: string | undefined): (LazyComponentRegistry & { readonly call: ts.CallExpression }) | undefined {
	if (callee === undefined || !ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const) || statement.declarationList.declarations.length !== 1) return undefined
	const { name, initializer: call } = statement.declarationList.declarations[0]!
	if (!ts.isIdentifier(name) || !call || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression) || call.expression.text !== callee) return undefined
	const loaders = call.arguments[0]
	if (!loaders || !ts.isObjectLiteralExpression(loaders)) return undefined
	const specifiers: Record<string, string> = {}
	for (const property of loaders.properties) {
		if (!ts.isPropertyAssignment(property) || ts.isComputedPropertyName(property.name)) return undefined
		const specifier = importedSpecifier(property.initializer)
		if (specifier === undefined) return undefined
		specifiers[property.name.text] = specifier
	}
	return { name: name.text, specifiers, call }
}

/**
 * Whether a statement of a `.meeko` script declares a registry that goes to module level, where the
 * browser finds it before hydrating: it only holds `import()` of literal paths, so nothing of the
 * setup is missing there. Any other form stays in the setup, and the Vite plugin rejects it. `callee` is
 * the name of {@link lazyFactory}.
 */
export function isLazyRegistryStatement(statement: ts.Statement, callee: string | undefined): statement is ts.VariableStatement {
	return lazyRegistry(statement, callee) !== undefined
}

/**
 * Where that statement takes its type, and the type: the declaration of a component whose props use
 * `keyof typeof HOMES` is generated file by file, which cannot infer it from the call. `undefined` if
 * the script writes its own.
 */
export function lazyRegistryType(statement: ts.VariableStatement, callee: string | undefined): { readonly at: number; readonly text: string } | undefined {
	const { name, type } = statement.declarationList.declarations[0]!
	const registry = type ? undefined : lazyRegistry(statement, callee)
	if (!registry) return undefined
	const keys = Object.entries(registry.specifiers).map(([key, specifier]) => `readonly ${JSON.stringify(key)}: typeof import(${JSON.stringify(specifier)})`)
	return { at: name.getEnd(), text: `: { ${keys.join('; ')} }` }
}

/**
 * The registries that a module declares with Meeko's `defineLazyComponents`. Throws if it uses it in any
 * other way, also through another name: the build has to know each file, and the browser, the registry
 * before it hydrates.
 */
export function lazyRegistries(code: string, filename: string): LazyComponentRegistry[] {
	if (!code.includes(factory)) return []
	const file = ts.createSourceFile(filename, code, ts.ScriptTarget.Latest, true, /\.[cm]?[jt]sx$/.test(filename) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
	const callee = lazyFactory(file, false)
	const ofMeeko = (specifier: ts.Expression | undefined): boolean => specifier !== undefined && ts.isStringLiteral(specifier) && specifier.text === factoryModule
	const namespaces = new Set<string>()
	for (const statement of file.statements) {
		if (!ts.isImportDeclaration(statement) || !ofMeeko(statement.moduleSpecifier)) continue
		const bindings = statement.importClause?.namedBindings
		if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text)
	}
	const found: LazyComponentRegistry[] = []
	const declared = new Set<ts.Node>()
	for (const statement of file.statements) {
		const registry = lazyRegistry(statement, callee)
		if (!registry) continue
		declared.add(registry.call)
		found.push({ name: registry.name, specifiers: registry.specifiers })
	}
	const reject = (): never => {
		throw new Error(`${filename}: declara defineLazyComponents en una constante del primer nivel del script o del módulo, con su nombre importado y un import() literal por clave: const HOMES = defineLazyComponents({ a: () => import('./a/Home.meeko') })`)
	}
	const isNamespace = (node: ts.Node | undefined): boolean => node !== undefined && ts.isIdentifier(node) && namespaces.has(node.text) && !shadowedBelow(node, file)
	const visit = (node: ts.Node): void => {
		if (ts.isTypeNode(node) || ts.isImportDeclaration(node) || declared.has(node)) return
		if (ts.isExportDeclaration(node)) {
			const exported = node.moduleSpecifier ? (ofMeeko(node.moduleSpecifier) ? factory : undefined) : callee
			if (!node.isTypeOnly && exported !== undefined && node.exportClause && ts.isNamedExports(node.exportClause) && node.exportClause.elements.some((element) => !element.isTypeOnly && (element.propertyName ?? element.name).text === exported)) reject()
			return
		}
		if (ts.isPropertyAccessExpression(node)) {
			if (node.name.text === factory && isNamespace(node.expression)) reject()
			return visit(node.expression)
		}
		if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === factory && isNamespace(node.expression)) reject()
		if (ts.isVariableDeclaration(node) && isNamespace(node.initializer) && ts.isObjectBindingPattern(node.name) && node.name.elements.some((element) => (element.propertyName ?? element.name).getText(file) === factory)) reject()
		if (ts.isIdentifier(node) && node.text === callee && isValueReference(node) && !shadowedBelow(node, file)) reject()
		ts.forEachChild(node, visit)
	}
	visit(file)
	return found
}
