import ts from '@typescript/typescript6'
import { dirname, isAbsolute, relative, resolve } from 'node:path'

import type { FeatureContext } from './features'

import { nameUse } from './generate-fields'
import { sourceRange } from './locations'
import { pathKey } from './project'

/** A type or a name that another file cannot write: it depends on a value or a type parameter of the script. */
export class UnportableName extends Error {}

/** An import that the new file needs, as its clause (`* as Card`, `{ format }`) or one name of it. */
interface PortableImport {
	readonly specifier: string
	readonly typeOnly: boolean
	/** `* as Card` or a default import; `undefined` for a named one. */
	readonly clause?: string
	/** `format` or `format as formatPrice`. */
	readonly named?: string
}

/** How the script that the names come from writes its strings and its statements. */
export interface ScriptStyle {
	readonly quote: '"' | "'"
	readonly semicolon: '' | ';'
}

/** The whole type, whatever its length; `[]` is not an error. */
const typeFlags = ts.NodeBuilderFlags.NoTruncation | ts.NodeBuilderFlags.AllowEmptyTuple

/** Entries of `@meekojs/meeko` that may export a type of its internal modules. */
const meekoEntries = ['@meekojs/meeko', '@meekojs/meeko/framework', '@meekojs/meeko/server']

/**
 * Writes types and names of a component's script in another file of the project: it collects the
 * imports and the local types that they need there. A name the project autoimports needs none.
 */
export class PortableNames {
	private imports = new Map<string, PortableImport>()
	private types = new Set<ts.Statement>()
	/** Top-level statements of the script and of its autoimports, by the names they declare. */
	private readonly declared = new Map<string, ts.Node[]>()
	private readonly printer = ts.createPrinter({ removeComments: true })
	/** Types and namespaces that the script sees: its own and the global ones. */
	private scope?: ReadonlySet<string>

	/**
	 * @param context Component that declares the names.
	 * @param file Its virtual module in `program`.
	 * @param target File that will use them.
	 */
	constructor(
		private readonly context: FeatureContext,
		private readonly program: ts.Program,
		private readonly file: ts.SourceFile,
		private readonly target: string,
		private readonly style: ScriptStyle,
	) {
		const add = (name: string, node: ts.Node): void => {
			this.declared.set(name, [...(this.declared.get(name) ?? []), node])
		}
		const bind = (name: ts.BindingName, node: ts.Node): void => {
			if (ts.isIdentifier(name)) add(name.text, node)
			else for (const element of name.elements) if (!ts.isOmittedExpression(element)) bind(element.name, node)
		}
		for (const statement of file.statements) {
			if (ts.isImportDeclaration(statement)) {
				const clause = statement.importClause
				if (clause?.name) add(clause.name.text, clause)
				const bindings = clause?.namedBindings
				if (bindings && ts.isNamespaceImport(bindings)) add(bindings.name.text, bindings)
				else if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) add(element.name.text, element)
			} else if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations) bind(declaration.name, declaration)
			else if ((ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) && statement.name) add(statement.name.text, statement)
		}
	}

	/** Names that the new file gets from these imports and types. */
	names(): Set<string> {
		const names = new Set<string>()
		for (const { clause, named } of this.imports.values()) names.add((clause ?? named!).split(' ').at(-1)!)
		for (const statement of this.types) names.add((statement as ts.InterfaceDeclaration).name.text)
		return names
	}

	/** The import lines and the type declarations of the new file, in the order of the script. */
	lines(): { readonly imports: string[]; readonly types: string[] } {
		const { quote, semicolon } = this.style
		const named = new Map<string, string[]>()
		const imports: string[] = []
		for (const { specifier, typeOnly, clause, named: name } of this.imports.values()) {
			const from = `from ${quote}${specifier}${quote}${semicolon}`
			const keyword = typeOnly ? 'import type' : 'import'
			if (clause !== undefined) imports.push(`${keyword} ${clause} ${from}`)
			else named.set(`${keyword} | ${from}`, [...(named.get(`${keyword} | ${from}`) ?? []), name!])
		}
		for (const [key, names] of named) imports.push(key.replace('|', () => `{ ${names.join(', ')} }`))
		const types = [...this.types].sort((a, b) => a.pos - b.pos).map((statement) => statement.getText(this.file))
		return { imports: imports.sort(), types }
	}

	/** `type` as the new file writes it. Throws {@link UnportableName} when it cannot. */
	print(type: ts.Type): string {
		try {
			return this.attempt(type, typeFlags)
		} catch (error) {
			// An alias that depends on a value of the script (`(typeof tabs)[number]`): what it stands for.
			if (!(error instanceof UnportableName) || !type.aliasSymbol) throw error
			return this.attempt(type, typeFlags | ts.NodeBuilderFlags.InTypeAlias)
		}
	}

	/** Makes a type that {@link attempt} names available; one that its module does not export has no name here. */
	private needType(name: string): void {
		this.scope ??= new Set(
			this.program
				.getTypeChecker()
				.getSymbolsInScope(this.file, ts.SymbolFlags.Type | ts.SymbolFlags.Namespace | ts.SymbolFlags.Alias)
				.map((symbol) => symbol.name),
		)
		if (!this.scope.has(name)) throw new UnportableName(name)
		this.need(name)
	}

	/** Makes a top-level name of the script (an import or a type) available in the new file. */
	need(name: string): void {
		for (const node of this.declared.get(name) ?? []) {
			const own = sourceRange(this.context.component, node.getStart(this.file), 1)
			if (ts.isImportClause(node) || ts.isNamespaceImport(node) || ts.isImportSpecifier(node)) {
				// The import of an autoimport is generated: the new file gets its own.
				if (own) this.addImport(name, node)
			} else if (own && (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))) this.addType(node)
			else throw new UnportableName(name)
		}
	}

	private attempt(type: ts.Type, flags: ts.NodeBuilderFlags): string {
		const saved = [new Map(this.imports), new Set(this.types)] as const
		try {
			const node = this.program.getTypeChecker().typeToTypeNode(type, this.file, flags)
			if (!node) throw new UnportableName()
			return this.printer.printNode(ts.EmitHint.Unspecified, this.portable(node), this.file)
		} catch (error) {
			;[this.imports, this.types] = saved
			throw error
		}
	}

	/** `node` with the types of other modules by their imported names and the quotes of the script. */
	private portable(node: ts.TypeNode): ts.TypeNode {
		const transformed = ts.transform(node, [
			(context) => (root) => {
				const visit = (current: ts.Node): ts.Node => {
					if (ts.isImportTypeNode(current)) {
						const module = ts.isLiteralTypeNode(current.argument) && ts.isStringLiteral(current.argument.literal) ? current.argument.literal.text : undefined
						if (current.isTypeOf || !module || !current.qualifier) throw new UnportableName()
						this.importType(module, leftmost(current.qualifier).text)
						return ts.factory.createTypeReferenceNode(
							current.qualifier,
							current.typeArguments?.map((argument) => ts.visitNode(argument, visit, ts.isTypeNode)!),
						)
					}
					if (ts.isTypeReferenceNode(current)) {
						const name = leftmost(current.typeName).text
						const constraint = this.typeParameter(name)
						if (constraint) return visit(constraint)
						this.needType(name)
					} else if (ts.isTypeQueryNode(current)) throw new UnportableName()
					else if (ts.isStringLiteral(current)) return ts.factory.createStringLiteral(current.text, this.style.quote === "'")
					const visited = ts.visitEachChild(current, visit, context)
					// A constraint comes from the source, with its line breaks.
					return ts.isTypeLiteralNode(visited) ? ts.setEmitFlags(ts.factory.createTypeLiteralNode(visited.members), ts.EmitFlags.SingleLine) : visited
				}
				return visit(root) as ts.TypeNode
			},
		])
		return transformed.transformed[0]!
	}

	/** The constraint of a parameter of `generic`: the virtual module declares it as an alias, and the script sees it as that. */
	private typeParameter(name: string): ts.TypeNode | undefined {
		return this.declared.get(name)?.find((node): node is ts.TypeAliasDeclaration => ts.isTypeAliasDeclaration(node) && !this.isInScript(node))?.type
	}

	private isInScript(statement: ts.Statement): boolean {
		const script = this.context.component.spans[0]!
		return statement.getStart(this.file) >= script.generatedStart && statement.end <= script.generatedEnd
	}

	private addType(statement: ts.InterfaceDeclaration | ts.TypeAliasDeclaration): void {
		if (this.types.has(statement)) return
		// `Props` is the interface of the new component.
		if (statement.name.text === 'Props' || !this.isInScript(statement)) throw new UnportableName(statement.name.text)
		this.types.add(statement)
		const visit = (node: ts.Node): void => {
			if (ts.isIdentifier(node) && nameUse(node) && node !== statement.name) this.need(node.text)
			ts.forEachChild(node, visit)
		}
		visit(statement)
	}

	private addImport(name: string, node: ts.ImportClause | ts.ImportSpecifier | ts.NamespaceImport): void {
		let declaration: ts.Node = node
		while (!ts.isImportDeclaration(declaration)) declaration = declaration.parent
		const written = (declaration.moduleSpecifier as ts.StringLiteral).text
		const specifier = written.startsWith('.') ? this.relativeTo(resolve(dirname(this.context.component.filename), written)) : written
		const clause = ts.isImportClause(node) ? node : ts.isNamespaceImport(node) ? node.parent : node.parent.parent
		const typeOnly = clause.isTypeOnly || (ts.isImportSpecifier(node) && node.isTypeOnly)
		const text = ts.isImportSpecifier(node) ? { named: node.propertyName ? `${node.propertyName.getText(this.file)} as ${name}` : name } : { clause: ts.isNamespaceImport(node) ? `* as ${name}` : name }
		this.imports.set(name, { specifier, typeOnly, ...text })
	}

	/** A type that the script does not name, from the module that declares it. */
	private importType(module: string, name: string): void {
		const entries = this.context.project.autoImports().filter((entry) => entry.name === name)
		if (entries.length === 1 && entries[0]!.imported === name && pathKey(entries[0]!.file) === pathKey(module)) return
		const specifier = isAbsolute(module) ? this.moduleSpecifier(module, name) : module
		const taken = this.declared.has(name) || (this.imports.has(name) && this.imports.get(name)!.specifier !== specifier)
		if (specifier === undefined || taken) throw new UnportableName(name)
		this.imports.set(name, { specifier, typeOnly: true, named: name })
	}

	/** How the new file imports `name` from the module of `path`: by its path in the project, or by a package that exports it. */
	private moduleSpecifier(path: string, name: string): string | undefined {
		const inside = relative(this.context.project.root, path)
		if (!inside.startsWith('..') && !isAbsolute(inside) && !/(?:^|[\\/])(?:node_modules|\.meeko)[\\/]/.test(inside)) {
			const nodeResolution = this.context.project.compilerOptions.moduleResolution
			const extension = nodeResolution === ts.ModuleResolutionKind.Node16 || nodeResolution === ts.ModuleResolutionKind.NodeNext ? '.js' : ''
			return this.relativeTo(path.endsWith('.meeko.ts') ? path.slice(0, -'.ts'.length) : path.replace(/(?:\.d)?\.[cm]?ts$/, extension))
		}
		const checker = this.program.getTypeChecker()
		const installed = /^.*[\\/]node_modules[\\/](?:@types[\\/])?((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(path)?.[1]?.replace('\\', '/')
		const written = this.file.statements.flatMap((statement) => (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && !statement.moduleSpecifier.text.startsWith('.') ? [statement.moduleSpecifier.text] : []))
		return [...new Set([...meekoEntries, ...(installed ? [installed] : []), ...written])].find((specifier) => {
			const resolved = ts.resolveModuleName(specifier, this.target, this.context.project.compilerOptions, ts.sys).resolvedModule?.resolvedFileName
			const source = resolved === undefined ? undefined : this.program.getSourceFile(resolved)
			const symbol = source && checker.getSymbolAtLocation(source)
			const exported = symbol && checker.getExportsOfModule(symbol).find((candidate) => candidate.name === name)
			const origin = exported && exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported
			return origin?.declarations?.some((declaration) => pathKey(declaration.getSourceFile().fileName) === pathKey(path)) === true
		})
	}

	private relativeTo(path: string): string {
		const specifier = relative(dirname(this.target), path).replaceAll('\\', '/')
		return specifier.startsWith('.') ? specifier : `./${specifier}`
	}
}

/** `Color` of `Color.Red`. */
function leftmost(name: ts.EntityName): ts.Identifier {
	return ts.isIdentifier(name) ? name : leftmost(name.left)
}
