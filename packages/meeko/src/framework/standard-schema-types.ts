import ts from '@typescript/typescript6'

export interface StandardSchemaTypes {
	readonly input: ts.Type
	readonly output: ts.Type
}

const unsafeFlags = ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never | ts.TypeFlags.TypeParameter

function isErased(type: ts.Type): boolean {
	return (type.flags & unsafeFlags) !== 0
}

function isNeverIndex(type: ts.Type): boolean {
	return (type.flags & ts.TypeFlags.Never) !== 0
}

/** `Record<string, never>`: its alias argument `never` is the index signature, not an erased type. */
function hasNeverIndex(type: ts.Type, checker: ts.TypeChecker): boolean {
	return [ts.IndexKind.String, ts.IndexKind.Number].some((kind) => {
		const index = checker.getIndexTypeOfType(type, kind)
		return index !== undefined && isNeverIndex(index)
	})
}

/** Where an erased type is in a schema type: the path to it (`""` for the type itself) and what it is. */
interface Erasure {
	readonly path: string
	readonly type: string
}

function erasedName(type: ts.Type, checker: ts.TypeChecker): string {
	if (type.flags & ts.TypeFlags.Any) return 'any'
	if (type.flags & ts.TypeFlags.Unknown) return 'unknown'
	if (type.flags & ts.TypeFlags.Never) return 'never'
	return `el parámetro de tipo ${checker.typeToString(type)}`
}

/** The name of a class of the TypeScript libraries (`Date`, `File`…), whose methods are not part of a payload. */
function libraryClass(type: ts.Type): string | undefined {
	const symbol = type.getSymbol()
	return symbol?.declarations?.some((declaration) => ts.isInterfaceDeclaration(declaration) && /[\\/]lib\.[\w.]+\.d\.ts$/.test(declaration.getSourceFile().fileName)) ? symbol.name : undefined
}

/** Binary classes of a multipart `body`, concrete by their name. */
const binaryClasses: ReadonlySet<string> = new Set(['File', 'Blob'])

const member = (path: string, name: string): string => (path ? `${path}.${name}` : name)

/** The first erased type found in `type`, with the path to it; `undefined` when it is concrete. */
function erasure(type: ts.Type, checker: ts.TypeChecker, location: ts.Node, seen: Set<ts.Type>, path: string): Erasure | undefined {
	if (isErased(type)) return { path, type: erasedName(type, checker) }
	if (seen.has(type)) return undefined
	seen.add(type)

	// `File` and `Blob` travel in a multipart form and are written by their name: their methods
	// (`arrayBuffer(): Promise<ArrayBuffer>`, `then<TResult1>`…) are not part of the schema.
	if (type.flags & ts.TypeFlags.Object && binaryClasses.has(type.getSymbol()?.getName() ?? '')) return undefined

	if (type.isUnionOrIntersection()) {
		for (const part of type.types) {
			const found = erasure(part, checker, location, seen, path)
			if (found) return found
		}
	}

	if (type.flags & ts.TypeFlags.Object) {
		const object = type as ts.ObjectType
		if ((object.objectFlags & ts.ObjectFlags.Reference) !== 0) {
			const tuple = checker.isTupleType(type)
			const array = checker.isArrayType(type)
			const argumentsOf = checker.getTypeArguments(object as ts.TypeReference)
			for (const [index, argument] of argumentsOf.entries()) {
				const found = erasure(argument, checker, location, seen, tuple ? `${path}[${index}]` : array ? `${path}[]` : path)
				if (found) return found
			}
		}

		// `never` in an index signature is concrete: `Record<string, never>` is an object without keys,
		// what Zod infers for `z.object({})`.
		for (const [kind, name] of [
			[ts.IndexKind.Number, 'number'],
			[ts.IndexKind.String, 'string'],
		] as const) {
			const index = checker.getIndexTypeOfType(type, kind)
			const found = index && !isNeverIndex(index) ? erasure(index, checker, location, seen, `${path}[${name}]`) : undefined
			if (found) return found
		}

		// Array and tuple methods contain library-level generics that are not part
		// of the serialized payload. Their element/type arguments above are.
		if (!checker.isArrayLikeType(type)) {
			for (const property of checker.getPropertiesOfType(type)) {
				const found = erasure(checker.getTypeOfSymbolAtLocation(property, location), checker, location, seen, member(path, property.getName()))
				// `toJSON(): any` of a Date says nothing of the schema: what it cannot have is the Date.
				const library = found && libraryClass(type)
				if (found) return library ? { path, type: library } : found
			}
			for (const signature of [...checker.getSignaturesOfType(type, ts.SignatureKind.Call), ...checker.getSignaturesOfType(type, ts.SignatureKind.Construct)]) {
				for (const parameter of signature.getParameters()) {
					const found = erasure(checker.getTypeOfSymbolAtLocation(parameter, location), checker, location, seen, `${path}()`)
					if (found) return found
				}
				const found = erasure(signature.getReturnType(), checker, location, seen, `${path}()`)
				if (found) return found
			}
		}
	}
	// Last, so that the structure names the place first: `Phantom<any>` has no member to point at.
	for (const argument of type.aliasTypeArguments ?? []) {
		if (isNeverIndex(argument) && hasNeverIndex(type, checker)) continue
		const found = erasure(argument, checker, location, seen, path)
		if (found) return found
	}
	return undefined
}

/**
 * The specifier of an import of `expression` that TypeScript could not resolve. Such an import has an
 * error type, which the checker reports as `any`: the cause is the import, not the schema.
 */
function unresolvedImport(expression: ts.Node, checker: ts.TypeChecker): string | undefined {
	if (ts.isIdentifier(expression)) {
		const declaration = checker.getSymbolAtLocation(expression)?.declarations?.[0]
		const statement = declaration && ts.findAncestor(declaration, ts.isImportDeclaration)
		if (statement && ts.isStringLiteral(statement.moduleSpecifier) && !checker.getSymbolAtLocation(statement.moduleSpecifier)) return statement.moduleSpecifier.text
	}
	return ts.forEachChild(expression, (child) => unresolvedImport(child, checker))
}

/**
 * Why a schema has no concrete types: an import TypeScript cannot resolve, or a reason that says
 * which part of the schema fails.
 */
export type SchemaTypesProblem = { readonly unresolvedImport: string } | { readonly reason: string }

/** The error of a schema without concrete types, for `standardSchemaTypes`; `subject` says which schema it is. */
export function schemaTypesError(subject: string): (problem?: SchemaTypesProblem) => Error {
	return (problem) => {
		if (problem && 'unresolvedImport' in problem) return new Error(`${subject} no tiene tipos porque TypeScript no resuelve el import "${problem.unresolvedImport}". Revisa la ruta y moduleResolution en tsconfig.json: con NodeNext un import relativo necesita su extensión ("./schema.js"); con Bundler, no`)
		return new Error(`${subject} debe exponer tipos de entrada y salida de Standard Schema concretos${problem ? `: ${problem.reason}` : ''}`)
	}
}

/** What to declare instead of an erased type; `coerced`, when only the input is erased, as `z.coerce.number()` leaves it. */
function erasureAdvice(type: string, coerced: boolean): string {
	if (type === 'Date') return 'Un Date no viaja en JSON ni en la URL: declara el texto (con Zod, z.iso.datetime()) y conviértelo en el handler'
	if (coerced) return 'Una conversión admite cualquier entrada: declara antes el tipo que llega (con Zod, z.string().pipe(z.coerce.number()) en vez de z.coerce.number())'
	if (type === 'any' || type === 'unknown') return 'Declara su forma; si un body o una respuesta admite cualquier JSON, dilo en el schema (con Zod, z.json())'
	return ''
}

/** The reason of an erased input or output type, with where it is and what to write instead. */
function erasureReason(side: 'entrada' | 'salida', found: Erasure, advice: string): SchemaTypesProblem {
	return { reason: `${found.path ? `el tipo de ${side} tiene ${found.type} en "${found.path}"` : `el tipo de ${side} es ${found.type}`}${advice && `. ${advice}`}` }
}

/** Resolve the public Standard Schema contract without allowing erased client types. */
export function standardSchemaTypes(expression: ts.Expression, checker: ts.TypeChecker, invalid: (problem?: SchemaTypesProblem) => Error): StandardSchemaTypes {
	const schemaType = checker.getTypeAtLocation(expression)
	if (isErased(schemaType)) {
		const specifier = unresolvedImport(expression, checker)
		throw invalid(specifier === undefined ? { reason: `su tipo es ${erasedName(schemaType, checker)}` } : { unresolvedImport: specifier })
	}
	const standard = checker.getPropertyOfType(schemaType, '~standard')
	if (!standard) throw invalid({ reason: 'no es un Standard Schema: le falta "~standard"' })
	const standardType = checker.getTypeOfSymbolAtLocation(standard, expression)
	const noTypes = { reason: 'su "~standard" no declara types con input y output; use una versión de la librería que implemente Standard Schema v1 con tipos' }
	if (isErased(standardType)) throw invalid(noTypes)
	const types = checker.getPropertyOfType(standardType, 'types')
	if (!types) throw invalid(noTypes)
	const typesType = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(types, expression))
	if (isErased(typesType)) throw invalid(noTypes)
	const input = checker.getPropertyOfType(typesType, 'input')
	const output = checker.getPropertyOfType(typesType, 'output')
	if (!input || !output) throw invalid(noTypes)
	const inputType = checker.getTypeOfSymbolAtLocation(input, expression)
	const outputType = checker.getTypeOfSymbolAtLocation(output, expression)
	const inputErasure = erasure(inputType, checker, expression, new Set(), '')
	const outputErasure = erasure(outputType, checker, expression, new Set(), '')
	if (inputErasure) {
		// `z.coerce.number()` takes unknown and gives a number; `z.coerce.date()`, a Date.
		const output = outputErasure?.path === inputErasure.path ? outputErasure.type : undefined
		throw invalid(erasureReason('entrada', inputErasure, erasureAdvice(output ?? inputErasure.type, inputErasure.type === 'unknown' && output === undefined)))
	}
	if (outputErasure) throw invalid(erasureReason('salida', outputErasure, erasureAdvice(outputErasure.type, false)))
	return { input: inputType, output: outputType }
}
