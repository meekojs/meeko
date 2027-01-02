import ts from '@typescript/typescript6'

import { bindingNames, isValueReference, shadowedBelow } from '../../app/definitions/scope'
import { unwrapExpression as unwrap } from './server-script'

/**
 * MEEK154: a read of a top-level `const` or `let` that runs during the setup before its declaration,
 * so it throws `ReferenceError`. `computed` and `effect` run their callback when they are declared,
 * and a local function runs when something calls it. TypeScript only reports a read outside every
 * function, because it takes the rest as deferred.
 *
 * The analysis follows the code that runs at once and nothing else: a handler, `onMounted`, a timer,
 * a promise callback or what comes after an `await` runs later, when the declaration exists. In
 * `x = await …` only the write comes after: Safari checks `x` before it evaluates the value. A branch
 * whose condition the first run cannot meet (`if (!element.value) return`, a `signal([])` without
 * items) does not run either. A condition that depends on data does count.
 */
export interface EarlyRead {
	/** Offset in the script content: the read, or the call that leads to it from the statement. */
	readonly start: number
	readonly name: string
	/** Offset in the script content of the declaration that comes later. */
	readonly declaration: number
	/** Local functions between the statement and the read, in call order. */
	readonly through: readonly string[]
	/** The declaration holds a function, which a `function` declaration would hoist. */
	readonly callable: boolean
	/** An assignment whose value has the `await`: only Safari fails, before it evaluates the value. */
	readonly awaited: boolean
}

type LocalFunction = ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration
type LocalDeclaration = ts.FunctionDeclaration | ts.VariableDeclaration | ts.BindingElement

/** The code being followed: a top-level statement or the body of a function that runs now. */
interface Frame {
	/** Inside a function: TypeScript already reports a read outside every function (TS2448). */
	readonly nested: boolean
	/** End of the code that runs before the first `await` of an async function. */
	readonly limit: number
	/** Where the statement calls a function declared elsewhere in the script. */
	readonly origin: ts.Identifier | undefined
	readonly through: readonly string[]
}

/** A value that the source fixes for the first run; `opaque` is any object. */
interface Known {
	readonly value: unknown
}

/** Functions of `@meekojs/meeko` that run their first argument before they return. */
const immediateApis: ReadonlySet<string> = new Set(['computed', 'effect', 'untrack', 'batch', 'createRoot'])

/** Composables whose `data` and `error` are `null` until the component mounts, unless awaited. */
const resourceComposables: ReadonlySet<string> = new Set(['useApi', 'useRpcQuery', 'useRpcMutation'])

/** Methods of arrays, strings, `Map` and `Set` that run their callback before they return. */
export const callbackMethods: ReadonlySet<string> = new Set(['every', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'flatMap', 'forEach', 'map', 'reduce', 'reduceRight', 'replace', 'replaceAll', 'some', 'sort', 'toSorted'])

/** The ones that an iterator (`map.values()`) runs lazily, when something consumes it. */
const iteratorMethods: ReadonlySet<string> = new Set(['entries', 'keys', 'values', 'matchAll', 'drop', 'take'])
const lazyMethods: ReadonlySet<string> = new Set(['filter', 'flatMap', 'map'])

/** What the methods of an empty array return. */
const emptyArrayResults: Readonly<Record<string, Known>> = {
	...Object.fromEntries(['concat', 'filter', 'flat', 'flatMap', 'map', 'reverse', 'slice', 'sort', 'toReversed', 'toSorted'].map((name) => [name, { value: [] }])),
	every: { value: true },
	some: { value: false },
	includes: { value: false },
	find: { value: undefined },
	findLast: { value: undefined },
	at: { value: undefined },
	join: { value: '' },
}

const logicalOperators: ReadonlySet<ts.SyntaxKind> = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken])
const isAssignment = (operator: ts.SyntaxKind): boolean => operator >= ts.SyntaxKind.FirstAssignment && operator <= ts.SyntaxKind.LastAssignment

const opaque: Known = { value: {} }
/** Nested expressions that the known values follow at most: a guard against cycles. */
const maxDepth = 20

function isFunctionValue(node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression {
	return ts.isArrowFunction(node) || ts.isFunctionExpression(node)
}

function isConst(node: ts.VariableDeclaration): boolean {
	return (ts.getCombinedNodeFlags(node) & ts.NodeFlags.Const) !== 0
}

const isEmptyArray = (known: Known | undefined): boolean => Array.isArray(known?.value) && known.value.length === 0
const isNullish = (known: Known | undefined): boolean => known !== undefined && (known.value === null || known.value === undefined)
const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null

/** End of what an async function runs before it yields: the operand of its first `await`. */
function synchronousEnd(fn: LocalFunction): number {
	if (!(ts.getCombinedModifierFlags(fn) & ts.ModifierFlags.Async)) return Infinity
	let end = Infinity
	const visit = (node: ts.Node): void => {
		if (ts.isFunctionLike(node) || ts.isClassLike(node)) return
		if (ts.isAwaitExpression(node) || (ts.isForOfStatement(node) && node.awaitModifier)) end = Math.min(end, node.expression.end)
		ts.forEachChild(node, visit)
	}
	ts.forEachChild(fn.body!, visit)
	return end
}

/** Reads of `statements`, a run of top-level statements of `file`, that happen before the declaration. */
export function earlyReads(file: ts.SourceFile, statements: readonly ts.Statement[]): EarlyRead[] {
	/** Names without a value until their statement runs. */
	const declared = new Map<string, { readonly index: number; readonly declaration: ts.VariableDeclaration }>()
	for (const [index, statement] of statements.entries()) {
		if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.BlockScoped) || ts.getCombinedModifierFlags(statement.declarationList.declarations[0]!) & ts.ModifierFlags.Ambient) continue
		for (const declaration of statement.declarationList.declarations) {
			for (const name of bindingNames(declaration.name)) declared.set(name, { index, declaration })
		}
	}
	if (declared.size === 0) return []

	const meekoImports = new Map<string, string | undefined>()
	for (const statement of file.statements) {
		const bindings = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : undefined
		if (!bindings || !ts.isNamedImports(bindings)) continue
		const own = ts.isStringLiteral((statement as ts.ImportDeclaration).moduleSpecifier) && ((statement as ts.ImportDeclaration).moduleSpecifier as ts.StringLiteral).text === '@meekojs/meeko'
		for (const element of bindings.elements) meekoImports.set(element.name.text, own ? (element.propertyName ?? element.name).text : undefined)
	}

	const scopes = new Map<ts.Node, ReadonlyMap<string, LocalDeclaration>>()
	const declarationsIn = (scope: ts.Node, list: readonly ts.Statement[]): ReadonlyMap<string, LocalDeclaration> => {
		const cached = scopes.get(scope)
		if (cached) return cached
		const found = new Map<string, LocalDeclaration>()
		const collect = (node: ts.VariableDeclaration | ts.BindingElement): void => {
			if (ts.isIdentifier(node.name)) found.set(node.name.text, node)
			else for (const element of node.name.elements) if (!ts.isOmittedExpression(element)) collect(element)
		}
		for (const statement of list) {
			if (ts.isFunctionDeclaration(statement) && statement.name && statement.body) found.set(statement.name.text, statement)
			else if (ts.isVariableStatement(statement)) statement.declarationList.declarations.forEach(collect)
		}
		scopes.set(scope, found)
		return found
	}
	/** The declaration that an identifier names, unless it is a parameter, an import or unknown. */
	const declarationOf = (node: ts.Identifier): LocalDeclaration | undefined => {
		for (let scope: ts.Node | undefined = node.parent; scope; scope = scope.parent) {
			if (ts.isBlock(scope) || ts.isSourceFile(scope)) {
				const found = declarationsIn(scope, scope.statements).get(node.text)
				if (found) return found
			}
			if (!ts.isSourceFile(scope) && shadowedBelow(node, scope)) return undefined
		}
		return undefined
	}
	/** The name in `@meekojs/meeko` of a function, imported or left to its autoimport. */
	const meekoName = (node: ts.Expression): string | undefined => {
		if (!ts.isIdentifier(node) || shadowedBelow(node, file) || declarationOf(node)) return undefined
		return meekoImports.has(node.text) ? meekoImports.get(node.text) : node.text
	}
	/** The function that an expression is, or that the name of a `function` or a `const` holds. */
	const functionOf = (node: ts.Expression): LocalFunction | undefined => {
		const expression = unwrap(node)
		if (isFunctionValue(expression)) return expression
		const declaration = ts.isIdentifier(expression) ? declarationOf(expression) : undefined
		if (!declaration || ts.isFunctionDeclaration(declaration)) return declaration
		if (!ts.isVariableDeclaration(declaration) || !isConst(declaration) || !declaration.initializer || !ts.isIdentifier(declaration.name)) return undefined
		const value = unwrap(declaration.initializer)
		return isFunctionValue(value) ? value : undefined
	}

	/** Names that the setup itself writes: their initial value says nothing about a later statement. */
	const written = new Set<string>()
	const collectWrites = (node: ts.Node): void => {
		if (ts.isFunctionLike(node)) return
		if (ts.isBinaryExpression(node) && isAssignment(node.operatorToken.kind)) {
			let target = unwrap(node.left)
			while (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) target = unwrap(target.expression)
			if (ts.isIdentifier(target)) written.add(target.text)
		}
		ts.forEachChild(node, collectWrites)
	}
	statements.forEach(collectWrites)

	/** The value that a function returns, when it is only an expression. */
	const resultOf = (fn: LocalFunction | undefined, depth: number): Known | undefined => {
		if (!fn?.body || fn.asteriskToken || synchronousEnd(fn) !== Infinity) return undefined
		if (!ts.isBlock(fn.body)) return knownValue(fn.body, depth)
		const only = fn.body.statements.length === 1 ? fn.body.statements[0]! : undefined
		return only && ts.isReturnStatement(only) && only.expression ? knownValue(only.expression, depth) : undefined
	}
	const isResource = (node: ts.Expression | undefined): boolean => {
		const call = node && unwrap(node)
		return call !== undefined && ts.isCallExpression(call) && ts.isIdentifier(call.expression) && resourceComposables.has(call.expression.text)
	}
	/** The `.value` that a signal has on the first run of the setup. */
	const signalValue = (node: ts.Expression, depth: number): Known | undefined => {
		const expression = unwrap(node)
		const named = ts.isPropertyAccessExpression(expression) ? unwrap(expression.expression) : expression
		if (!ts.isIdentifier(named) || written.has(named.text)) return undefined
		const declaration = declarationOf(named)
		if (!declaration || ts.isFunctionDeclaration(declaration)) return undefined
		const resourceValue = (property: string): Known | undefined => (property === 'data' || property === 'error' ? { value: null } : undefined)
		if (ts.isBindingElement(declaration)) {
			const source = declaration.parent.parent
			if (named !== expression || !ts.isObjectBindingPattern(declaration.parent) || !ts.isVariableDeclaration(source) || !isResource(source.initializer)) return undefined
			return resourceValue((declaration.propertyName ?? declaration.name).getText(file))
		}
		if (!declaration.initializer || !isConst(declaration)) return undefined
		if (ts.isPropertyAccessExpression(expression)) return isResource(declaration.initializer) ? resourceValue(expression.name.text) : undefined
		const call = unwrap(declaration.initializer)
		if (!ts.isCallExpression(call)) return undefined
		const [argument] = call.arguments
		switch (meekoName(call.expression)) {
			case 'signal':
				return argument ? knownValue(argument, depth) : { value: undefined }
			case 'computed':
				return argument && resultOf(functionOf(argument), depth)
			case 'useElementRef':
				return { value: null }
			default:
				return undefined
		}
	}
	const compare = (operator: ts.SyntaxKind, left: unknown, right: unknown): Known | undefined => {
		const loose = operator === ts.SyntaxKind.EqualsEqualsToken || operator === ts.SyntaxKind.ExclamationEqualsToken
		const strict = operator === ts.SyntaxKind.EqualsEqualsEqualsToken || operator === ts.SyntaxKind.ExclamationEqualsEqualsToken
		if (loose || strict) {
			const nullish = [left, right].some((value) => value === null || value === undefined)
			if ((isObject(left) && isObject(right)) || (loose && !nullish && typeof left !== typeof right)) return undefined
			const equal = loose && nullish ? (left ?? null) === (right ?? null) : left === right
			return { value: equal === (operator === ts.SyntaxKind.EqualsEqualsToken || operator === ts.SyntaxKind.EqualsEqualsEqualsToken) }
		}
		if (typeof left !== 'number' || typeof right !== 'number') return undefined
		if (operator === ts.SyntaxKind.GreaterThanToken) return { value: left > right }
		if (operator === ts.SyntaxKind.GreaterThanEqualsToken) return { value: left >= right }
		if (operator === ts.SyntaxKind.LessThanToken) return { value: left < right }
		return operator === ts.SyntaxKind.LessThanEqualsToken ? { value: left <= right } : undefined
	}
	/** The value of an expression on the first run, when the source fixes it. */
	const knownValue = (node: ts.Expression, level: number): Known | undefined => {
		if (level > maxDepth) return undefined
		const depth = level + 1
		const expression = unwrap(node)
		if (ts.isStringLiteralLike(expression)) return { value: expression.text }
		if (ts.isNumericLiteral(expression)) return { value: Number(expression.text) }
		if (ts.isArrayLiteralExpression(expression)) return expression.elements.some(ts.isSpreadElement) ? opaque : { value: expression.elements.map(() => opaque) }
		if (ts.isObjectLiteralExpression(expression) || ts.isNewExpression(expression) || isFunctionValue(expression)) return opaque
		if (ts.isIdentifier(expression)) {
			const declaration = declarationOf(expression)
			if (!declaration) return expression.text === 'undefined' ? { value: undefined } : undefined
			if (!ts.isVariableDeclaration(declaration)) return undefined
			// A `let` of the script changes later (`let first = true`); one of a function, at any point.
			const initial = isConst(declaration) || (ts.isSourceFile(declaration.parent.parent.parent) && !written.has(expression.text))
			if (!initial) return undefined
			return declaration.initializer ? knownValue(declaration.initializer, depth) : { value: undefined }
		}
		if (ts.isPrefixUnaryExpression(expression) && expression.operator === ts.SyntaxKind.ExclamationToken) {
			const truth = truthiness(expression.operand, depth)
			return truth === undefined ? undefined : { value: !truth }
		}
		if (ts.isConditionalExpression(expression)) {
			const truth = truthiness(expression.condition, depth)
			return truth === undefined ? undefined : knownValue(truth ? expression.whenTrue : expression.whenFalse, depth)
		}
		if (ts.isBinaryExpression(expression)) {
			const left = knownValue(expression.left, depth)
			if (!left) return undefined
			const operator = expression.operatorToken.kind
			if (logicalOperators.has(operator)) return skipsRight(operator, left) ? left : knownValue(expression.right, depth)
			const right = knownValue(expression.right, depth)
			return right && compare(operator, left.value, right.value)
		}
		if (ts.isPropertyAccessExpression(expression)) {
			if (expression.name.text === 'value') {
				const value = signalValue(expression.expression, depth)
				if (value) return value
			}
			const receiver = knownValue(expression.expression, depth)
			if (isNullish(receiver)) return { value: undefined }
			return expression.name.text === 'length' && (Array.isArray(receiver?.value) || typeof receiver?.value === 'string') ? { value: receiver.value.length } : undefined
		}
		if (ts.isElementAccessExpression(expression)) {
			const receiver = knownValue(expression.expression, depth)
			return isNullish(receiver) || isEmptyArray(receiver) ? { value: undefined } : undefined
		}
		if (ts.isCallExpression(expression)) {
			const callee = unwrap(expression.expression)
			if (ts.isPropertyAccessExpression(callee)) {
				const receiver = knownValue(callee.expression, depth)
				if (isNullish(receiver)) return { value: undefined }
				return isEmptyArray(receiver) && Object.hasOwn(emptyArrayResults, callee.name.text) ? emptyArrayResults[callee.name.text] : undefined
			}
			return resultOf(functionOf(meekoName(callee) === 'untrack' && expression.arguments[0] ? expression.arguments[0] : callee), depth)
		}
		if (expression.kind === ts.SyntaxKind.NullKeyword) return { value: null }
		if (expression.kind === ts.SyntaxKind.TrueKeyword) return { value: true }
		return expression.kind === ts.SyntaxKind.FalseKeyword ? { value: false } : undefined
	}
	const truthiness = (node: ts.Expression, depth = 0): boolean | undefined => {
		const expression = unwrap(node)
		// `props.open && element.value` is false without knowing `props.open`.
		if (depth <= maxDepth && ts.isBinaryExpression(expression) && (expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || expression.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
			const decisive = expression.operatorToken.kind === ts.SyntaxKind.BarBarToken
			const sides = [truthiness(expression.left, depth + 1), truthiness(expression.right, depth + 1)]
			return sides.includes(decisive) ? decisive : sides.includes(undefined) ? undefined : !decisive
		}
		const known = knownValue(expression, depth)
		return known && Boolean(known.value)
	}

	const found: EarlyRead[] = []
	for (const [current, statement] of statements.entries()) {
		const reported = new Set<string>()
		const entered = new Set<LocalFunction>()
		const read = (node: ts.Identifier, frame: Frame, awaited = false): void => {
			if (!frame.nested || node.end > frame.limit || reported.has(node.text) || !isValueReference(node) || shadowedBelow(node, file)) return
			const target = declared.get(node.text)
			if (!target || target.index <= current) return
			reported.add(node.text)
			const { name, initializer } = target.declaration
			found.push({ start: (frame.origin ?? node).getStart(file), name: node.text, declaration: target.declaration.getStart(file), through: frame.through, callable: ts.isIdentifier(name) && initializer !== undefined && isFunctionValue(unwrap(initializer)), awaited })
		}
		/** Follows a function that runs now: one literal, or the one that a name of the script holds. */
		const run = (callee: ts.Expression, frame: Frame, nested = true): void => {
			const fn = functionOf(callee)
			if (!fn?.body || fn.asteriskToken || entered.has(fn)) return
			const site = unwrap(callee)
			const named = ts.isIdentifier(site)
			// A `const` below has no function yet: the read of its name is the one to report.
			if (named && !shadowedBelow(site, file) && (declared.get(site.text)?.index ?? -1) > current) return
			entered.add(fn)
			// A function of another statement is reported where this one reaches it.
			const outside = named && (fn.pos < statement.pos || fn.end > statement.end)
			evaluate(fn.body, { nested, limit: synchronousEnd(fn), origin: frame.origin ?? (outside ? site : undefined), through: outside ? [...frame.through, site.text] : frame.through })
		}
		const call = (node: ts.CallExpression, frame: Frame): void => {
			if (node.end > frame.limit) return
			const callee = unwrap(node.expression)
			if (ts.isPropertyAccessExpression(callee)) {
				const method = callee.name.text
				if (method === 'from' && ts.isIdentifier(callee.expression) && callee.expression.text === 'Array') {
					if (node.arguments[1] && !isEmptyArray(knownValue(node.arguments[0]!, 0))) run(node.arguments[1], frame)
					return
				}
				if (!callbackMethods.has(method) || (lazyMethods.has(method) && isIterator(callee.expression))) return
				const receiver = knownValue(callee.expression, 0)
				if (!isNullish(receiver) && !isEmptyArray(receiver)) for (const argument of node.arguments) run(argument, frame)
				return
			}
			if (immediateApis.has(meekoName(callee) ?? '')) {
				if (node.arguments[0]) run(node.arguments[0], frame)
			} else run(callee, frame, frame.nested || !isFunctionValue(callee))
		}
		/** Follows what runs of `node`, in order; true when the code after it in its block does not run. */
		const evaluate = (node: ts.Node, frame: Frame): boolean => {
			const all = (nodes: readonly ts.Node[]): boolean => nodes.some((child) => evaluate(child, frame))
			const branch = (condition: ts.Expression, whenTrue: ts.Node, whenFalse: ts.Node | undefined): boolean => {
				evaluate(condition, frame)
				const truth = truthiness(condition)
				const stops = truth !== false && evaluate(whenTrue, frame)
				const otherwise = truth !== true && whenFalse !== undefined && evaluate(whenFalse, frame)
				return truth === undefined ? stops && otherwise : stops || otherwise
			}
			if (ts.isIdentifier(node)) {
				read(node, frame)
				return false
			}
			// A function runs when it is called; a default value, only without one of its own.
			if (ts.isFunctionLike(node) || ts.isClassLike(node) || ts.isTypeNode(node) || ts.isBindingElement(node)) return false
			if (ts.isBlock(node)) return all(node.statements)
			if (ts.isIfStatement(node)) return branch(node.expression, node.thenStatement, node.elseStatement)
			if (ts.isConditionalExpression(node)) return branch(node.condition, node.whenTrue, node.whenFalse) && false
			if (ts.isReturnStatement(node) || ts.isThrowStatement(node)) {
				if (node.expression) evaluate(node.expression, frame)
				return true
			}
			if (ts.isBreakOrContinueStatement(node)) return true
			if (ts.isTryStatement(node)) {
				// The `catch` runs only after a failure, and so does what follows a `return` of the `try`.
				const stops = evaluate(node.tryBlock, frame)
				return (node.finallyBlock !== undefined && evaluate(node.finallyBlock, frame)) || stops
			}
			if (ts.isWhileStatement(node)) return branch(node.expression, node.statement, undefined) && false
			if (ts.isForStatement(node)) {
				if (node.initializer) evaluate(node.initializer, frame)
				if (node.condition) branch(node.condition, node.statement, undefined)
				else evaluate(node.statement, frame)
				return false
			}
			if (ts.isForOfStatement(node) || ts.isForInStatement(node)) {
				evaluate(node.expression, frame)
				if (!isEmptyArray(knownValue(node.expression, 0))) evaluate(node.statement, frame)
				return false
			}
			if (ts.isCaseOrDefaultClause(node)) {
				if (ts.isCaseClause(node)) evaluate(node.expression, frame)
				all(node.statements)
				return false
			}
			if (ts.isBinaryExpression(node)) {
				const operator = node.operatorToken.kind
				if (logicalOperators.has(operator)) {
					evaluate(node.left, frame)
					const known = operator === ts.SyntaxKind.QuestionQuestionToken ? knownValue(node.left, 0) : knownTruth(truthiness(node.left))
					if (!known || !skipsRight(operator, known)) evaluate(node.right, frame)
					return false
				}
				if (operator === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left)) {
					evaluate(node.right, frame)
					// A value with the `await` ends where its operand does, or later.
					read(node.left, frame, node.end >= frame.limit)
					return false
				}
			}
			const absent = ts.isOptionalChain(node) ? absentReceiver(node) : undefined
			if (absent) {
				evaluate(absent, frame)
				return false
			}
			ts.forEachChild(node, (child) => void evaluate(child, frame))
			if (ts.isCallExpression(node)) call(node, frame)
			return false
		}
		/** The receiver of a `?.` known to be nullish, which skips the rest of its chain. */
		const absentReceiver = (chain: ts.OptionalChain): ts.Expression | undefined => {
			for (let link: ts.Expression = chain; ts.isOptionalChain(link); link = link.expression) {
				if (!ts.isNonNullExpression(link) && link.questionDotToken && isNullish(knownValue(link.expression, 0))) return link.expression
			}
			return undefined
		}
		evaluate(statement, { nested: false, limit: Infinity, origin: undefined, through: [] })
	}
	return found
}

const knownTruth = (truth: boolean | undefined): Known | undefined => (truth === undefined ? undefined : { value: truth })

/** Whether a logical operator returns its left side without running the right one. */
function skipsRight(operator: ts.SyntaxKind, left: Known): boolean {
	if (operator === ts.SyntaxKind.QuestionQuestionToken) return !isNullish(left)
	return Boolean(left.value) === (operator === ts.SyntaxKind.BarBarToken)
}

/** Whether a chain of calls starts in an iterator: `map.values().filter(…)`, not `Object.values(map)`. */
function isIterator(node: ts.Expression): boolean {
	const call = unwrap(node)
	if (!ts.isCallExpression(call)) return false
	const callee = unwrap(call.expression)
	if (!ts.isPropertyAccessExpression(callee)) return false
	const method = callee.name.text
	if (iteratorMethods.has(method)) return !(ts.isIdentifier(callee.expression) && callee.expression.text === 'Object')
	return lazyMethods.has(method) && isIterator(callee.expression)
}
