import ts from '@typescript/typescript6'

/** The registry of components that load on demand, from `@meekojs/meeko/framework`. */
const factory = 'defineLazyComponents'
const factoryModule = '@meekojs/meeko/framework'

/** One `const HOMES = defineLazyComponents({ … })` of a module: the specifier that each key imports. */
export interface LazyComponentRegistry {
	readonly name: string
	readonly specifiers: Readonly<Record<string, string>>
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
function lazyRegistry(statement: ts.Statement, callee: string): (LazyComponentRegistry & { readonly call: ts.CallExpression }) | undefined {
	if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const) || statement.declarationList.declarations.length !== 1) return undefined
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
 * setup is missing there. Any other form stays in the setup, and the Vite plugin rejects it.
 */
export function isLazyRegistryStatement(statement: ts.Statement): statement is ts.VariableStatement {
	return lazyRegistry(statement, factory) !== undefined
}

/**
 * Where that statement takes its type, and the type: the declaration of a component whose props use
 * `keyof typeof HOMES` is generated file by file, which cannot infer it from the call. `undefined` if
 * the script writes its own.
 */
export function lazyRegistryType(statement: ts.VariableStatement): { readonly at: number; readonly text: string } | undefined {
	const { name, type } = statement.declarationList.declarations[0]!
	const registry = type ? undefined : lazyRegistry(statement, factory)
	if (!registry) return undefined
	const keys = Object.entries(registry.specifiers).map(([key, specifier]) => `readonly ${JSON.stringify(key)}: typeof import(${JSON.stringify(specifier)})`)
	return { at: name.getEnd(), text: `: { ${keys.join('; ')} }` }
}

/**
 * The registries that a module declares with Meeko's `defineLazyComponents`. Throws if it calls it in
 * any other way: the build has to know each file, and the browser, the registry before it hydrates.
 */
export function lazyRegistries(code: string, filename: string): LazyComponentRegistry[] {
	if (!code.includes(factory)) return []
	const file = ts.createSourceFile(filename, code, ts.ScriptTarget.Latest, true, /\.[cm]?[jt]sx$/.test(filename) ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
	let callee: string | undefined
	for (const statement of file.statements) {
		if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== factoryModule) continue
		const bindings = statement.importClause?.namedBindings
		if (bindings && ts.isNamedImports(bindings)) callee ??= bindings.elements.find((element) => (element.propertyName ?? element.name).text === factory)?.name.text
	}
	if (callee === undefined) return []
	const found: LazyComponentRegistry[] = []
	const declared = new Set<ts.Node>()
	for (const statement of file.statements) {
		const registry = lazyRegistry(statement, callee)
		if (!registry) continue
		declared.add(registry.call)
		found.push({ name: registry.name, specifiers: registry.specifiers })
	}
	const visit = (node: ts.Node): void => {
		if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === callee && !declared.has(node)) {
			throw new Error(`${filename}: declara defineLazyComponents en una constante del primer nivel del script o del módulo, con un import() literal por clave: const HOMES = defineLazyComponents({ a: () => import('./a/Home.meeko') })`)
		}
		ts.forEachChild(node, visit)
	}
	visit(file)
	return found
}
