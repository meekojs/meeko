import ts from '@typescript/typescript6'

import type { PropNames } from './props-syntax'

import { definePropsInitializer } from '../../app/definitions/define-props'
import { bindingNames, rootReferences } from '../../app/definitions/scope'
import { accessesOf, browserNames, calleeName, carrier, declaredNames, followingNames, isType, isWritten, localFunctions, meekoState, outermost, pureNames, receiver, takes, valueOf } from './props-syntax'
import { unwrapExpression as unwrap } from './server-script'

/**
 * Whether a component with a top-level data `await` may keep something of an old prop if it takes
 * the new ones in place. The answer is `false` only when every use of a prop in the script is one of
 * these, and the state that its requests read does not come from one:
 *
 * - a `computed` that changes nothing out of itself;
 * - a function that the setup does not run: a handler, or a callback that Meeko runs later;
 * - a `computed`, a model or a function given to something of Meeko that follows it.
 *
 * Anything else mounts the component again: a copy in the setup (`signal(props.x)`), an `effect`,
 * `onMounted`, or code of the project that receives a prop.
 */
export function mayKeepOldProps(file: ts.SourceFile, requests: ReadonlyMap<ts.Statement, ts.AwaitExpression>, props: PropNames): boolean {
	const functions = localFunctions(file)
	const following = followingNamesOf(file, props)
	return usesPropsOnce(file, props, following, functions) || requestMayReadProps(file, requests, props, following, functions)
}

type Functions = ReadonlyMap<string, ts.SignatureDeclaration>
type References = (name: string) => boolean

/** Composables of Meeko that run later the callbacks that they receive, or follow them. */
const callbackTakers: ReadonlySet<string> = new Set(['useApi', 'useRpcQuery', 'useApiMutation', 'useRpcMutation', 'useForm', 'useField', 'useFieldArray', 'useHead', 'useSeoMeta', 'useLeaveGuard', 'useRelativeTime', 'useSocket', 'useSocketClient', 'writableComputed', 'provide', 'onCleanup', 'defineExpose'])

/** The ones that follow a signal too. */
const signalTakers: ReadonlySet<string> = new Set(['useApi', 'useRpcQuery', 'useHead', 'useSeoMeta', 'useRelativeTime', 'provide', 'defineExpose'])

/** Composables of Meeko whose result has signals that follow what they receive. */
const resources: ReadonlySet<string> = new Set(['useApi', 'useRpcQuery', 'useApiMutation', 'useRpcMutation', 'useForm', 'useField', 'useFieldArray', 'useSocket', 'useSocketClient', 'useRelativeTime'])

/** Results that hold no data of the application, whoever uses them. */
const inertCallees: ReadonlySet<string> = new Set(['defineEmits', 'defineSnippets', 'useElementRef', 'useId'])

/** Methods that change the object they belong to. */
const mutatingMethods: ReadonlySet<string> = new Set(['add', 'append', 'assign', 'clear', 'copyWithin', 'defineProperties', 'defineProperty', 'delete', 'fill', 'pop', 'push', 'reverse', 'set', 'setPrototypeOf', 'shift', 'sort', 'splice', 'unshift'])

const isAssignment = (node: ts.Node): node is ts.BinaryExpression => ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment

/** Whether the code assigns with a pattern, as in `[a, b] = pair`. */
function assignsPattern(node: ts.Node): boolean {
	if (isAssignment(node) && (ts.isArrayLiteralExpression(node.left) || ts.isObjectLiteralExpression(unwrap(node.left)))) return true
	return ts.forEachChild(node, (child) => assignsPattern(child) || undefined) ?? false
}

/** Whether a use of a name changes what it holds: an assignment, `x.push(...)`, `Object.assign(x, ...)`. */
function changes(reference: ts.Identifier): boolean {
	const { names, end, called } = accessesOf(reference)
	const { parent } = end
	if (isAssignment(parent) && parent.left === end) return true
	if ((ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) && (parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken)) return true
	if (ts.isDeleteExpression(parent) || ((ts.isForOfStatement(parent) || ts.isForInStatement(parent)) && parent.initializer === end)) return true
	if (called) return names.length > 0 && !pureNames.has(reference.text) && mutatingMethods.has(names.at(-1)!)
	const callee = unwrap(receiver(end)?.expression ?? reference)
	return ts.isPropertyAccessExpression(callee) && mutatingMethods.has(callee.name.text) && /^(?:Object|Reflect)$/.test(callee.expression.getText()) && receiver(end)!.arguments![0] === outermost(end)
}

/**
 * Whether a function changes nothing declared out of it, also through the functions of the script
 * that it calls. An imported function is taken as one that only calculates, unless it is a `setX`.
 */
function isPure(fn: ts.Node, functions: Functions, visited = new Set<ts.Node>()): boolean {
	if (visited.has(fn)) return true
	visited.add(fn)
	if (assignsPattern(fn)) return false
	return rootReferences(fn, () => true).every((reference) => {
		const body = functions.get(reference.text)
		const { names, called } = accessesOf(reference)
		if (body) return !changes(reference) && isPure(body, functions, visited)
		return !changes(reference) && !(called && /^set[A-Z]/.test(names.at(-1) ?? reference.text))
	})
}

/** The value of `const x = computed(...)`. */
function computedCall(statement: ts.Statement): ts.CallExpression | undefined {
	const declarations = ts.isVariableStatement(statement) ? statement.declarationList.declarations : []
	const value = declarations.length === 1 && declarations[0]!.initializer && ts.isIdentifier(declarations[0]!.name) ? valueOf(declarations[0]!.initializer) : undefined
	return value && ts.isCallExpression(value) && calleeName(value) === 'computed' ? value : undefined
}

const declaresProps = (statement: ts.Statement): boolean => ts.isVariableStatement(statement) && statement.declarationList.declarations.some((declaration) => definePropsInitializer(declaration))

/**
 * What a name of the script that mentions a prop holds: something that always gives the current value
 * (a `computed`, a model, a function), a resource or a form of Meeko, or anything else.
 */
type Following = 'signal' | 'function' | 'resource' | 'other'

/** Top-level names that mention a prop, directly or through another one. */
function followingNamesOf(file: ts.SourceFile, props: PropNames): ReadonlyMap<string, Following> {
	const following = new Map<string, Following>([...props.models].map((name) => [name, 'signal']))
	const accepts: References = (name) => takes(props, name) || following.has(name)
	const kindOf = (initializer: ts.Expression | undefined): Following => {
		if (!initializer) return 'other'
		const value = valueOf(initializer)
		if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return 'function'
		if (ts.isCallExpression(value)) return /^(?:computed|writableComputed)$/.test(calleeName(value) ?? '') ? 'signal' : resources.has(calleeName(value) ?? '') ? 'resource' : 'other'
		let root: ts.Expression = value
		while (ts.isPropertyAccessExpression(root)) root = unwrap(root.expression)
		return root !== value && ts.isIdentifier(root) && following.get(root.text) === 'resource' ? 'resource' : 'other'
	}
	for (let size = -1; size !== following.size;) {
		size = following.size
		for (const statement of file.statements) {
			if (isType(statement) || declaresProps(statement)) continue
			if (ts.isFunctionDeclaration(statement)) {
				if (statement.name && !following.has(statement.name.text) && rootReferences(statement, accepts).length > 0) following.set(statement.name.text, 'function')
			} else if (ts.isVariableStatement(statement) && rootReferences(statement, accepts).length > 0) {
				for (const declaration of statement.declarationList.declarations) {
					const kind = ts.isIdentifier(declaration.name) ? kindOf(declaration.initializer) : 'other'
					for (const name of bindingNames(declaration.name)) if (!following.has(name)) following.set(name, kind)
				}
			}
		}
	}
	return following
}

/** Whether the setup, an `effect` or `onMounted` uses a prop, or what follows one, in a way that may keep its value. */
function usesPropsOnce(file: ts.SourceFile, props: PropNames, following: ReadonlyMap<string, Following>, functions: Functions): boolean {
	const accepts: References = (name) => takes(props, name) || following.has(name)
	const references = new Set<ts.Node>(rootReferences(file, accepts))
	/** `value` is what a declaration of the script gives to its name. */
	const isDeclared = (value: ts.Node): boolean => ts.isVariableDeclaration(value.parent) && value.parent.initializer === value && ts.isIdentifier(value.parent.name) && value.parent.parent.parent.parent === file
	/** `open.value = false` takes nothing from the model. */
	const onlyWrites = (node: ts.Identifier): boolean => accessesOf(node).names.length > 0 && isWritten(accessesOf(node).end)
	const safeReference = (node: ts.Identifier): boolean => {
		const { names, end, called } = accessesOf(node)
		if (onlyWrites(node)) return true
		if (called || props.aliases.has(node.text)) return false
		const container = carrier(end)
		const taker = calleeName(receiver(container)) ?? ''
		const kind = props.objects.has(node.text) ? 'other' : following.get(node.text)
		if (kind === 'resource') return !names.includes('value') && !names.includes('') && (receiver(container) ? /^use(?:Field|FieldArray)$/.test(taker) : ts.isVariableDeclaration(container.parent) && container.parent.parent.parent.parent === file)
		if (names.length > 0) return false
		if (!receiver(container)) return isDeclared(container)
		return (kind === 'signal' && signalTakers.has(taker)) || (kind === 'function' && callbackTakers.has(taker))
	}
	/** Whether code that runs in the setup, or that nobody can tell when it runs, keeps a prop. */
	const keeps = (node: ts.Node): boolean => rootReferences(node, accepts).some((reference) => references.has(reference) && !onlyWrites(reference))
	const visit = (node: ts.Node): boolean => {
		if (ts.isTypeNode(node) || (ts.isVariableDeclaration(node) && definePropsInitializer(node))) return false
		if (ts.isIdentifier(node)) return references.has(node) && !safeReference(node)
		if (ts.isFunctionLike(node)) {
			const container = carrier(node)
			const call = receiver(container)
			if (!call) return !(isDeclared(container) || (ts.isFunctionDeclaration(node) && node.parent === file)) && keeps(node)
			const taker = calleeName(call) ?? ''
			if (taker === 'computed' ? isPure(node, functions) : callbackTakers.has(taker)) return false
			return keeps(node)
		}
		return ts.forEachChild(node, (child) => visit(child) || undefined) ?? false
	}
	return file.statements.some((statement) => !isType(statement) && visit(statement))
}

/** A top-level statement as the analysis of the requests sees it. */
interface Unit {
	readonly declares: ReadonlySet<string>
	readonly reads: ReadonlySet<string>
	/** `const x = computed(...)` that changes nothing. */
	readonly computed: boolean
	/** What that `computed` reads and cannot change: names it only uses as `name.value`. */
	readonly observes: ReadonlySet<string>
	readonly awaited: boolean
}

/**
 * Whether a request, or a call of the setup, may read a state that the script writes from a prop,
 * such as a signal that a handler changes. It follows every name that the request mentions through
 * the statements that mention it too, since any of them may write it. What is not declared in the
 * script (an import, a composable of the project) may share state with the rest of it, so there it
 * is enough that the script uses a prop, or what follows one, outside a `computed`.
 */
function requestMayReadProps(file: ts.SourceFile, requests: ReadonlyMap<ts.Statement, ts.AwaitExpression>, props: PropNames, following: ReadonlyMap<string, Following>, functions: Functions): boolean {
	const referencesOf = (node: ts.Node): ReadonlySet<string> => new Set(rootReferences(node, () => true).map((reference) => reference.text))
	const isFollowing = (name: string): boolean => takes(props, name) || following.has(name)
	const units: Unit[] = []
	const inert = new Set<string>()
	for (const statement of file.statements) {
		if (isType(statement) || declaresProps(statement)) continue
		const request = requests.get(statement)
		const value = computedCall(statement)
		const computed = value !== undefined && isPure(value, functions)
		const references = computed ? rootReferences(value, () => true) : []
		const handed = new Set(references.filter((reference) => accessesOf(reference).names.length === 0).map((reference) => reference.text))
		units.push({
			declares: new Set(declaredNames(statement)),
			// The resource of an await is not another name of what its request reads.
			reads: referencesOf(request ?? statement),
			computed,
			observes: new Set(references.map((reference) => reference.text).filter((name) => !handed.has(name))),
			awaited: request !== undefined,
		})
		if (!ts.isVariableStatement(statement)) continue
		for (const { name, initializer } of statement.declarationList.declarations) {
			const call = initializer && valueOf(initializer)
			if (call && ts.isCallExpression(call) && inertCallees.has(calleeName(call) ?? '') && ts.isIdentifier(name)) inert.add(name.text)
		}
	}
	const declared = new Set(units.flatMap((unit) => [...unit.declares]))
	const pending = [...requests.values()].flatMap((request) => [...referencesOf(request)])
	let external = false
	// The uses of a prop in the other calls are already safe: what matters is the rest that they read.
	for (const call of setupCalls(file, new Set<ts.Node>(requests.values()))) {
		for (const reference of rootReferences(call, () => true)) {
			const { text } = reference
			if (isFollowing(text) || inert.has(text)) continue
			if (declared.has(text)) pending.push(text)
			else if (!pureNames.has(text) && !browserNames.has(text) && !followingNames.has(text) && !meekoState.has(text) && accessesOf(reference).names.length > 0) external = true
		}
	}
	const followed = new Set<string>()
	for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
		if (takes(props, name)) return true
		if (followed.has(name) || inert.has(name)) continue
		followed.add(name)
		if (!declared.has(name)) {
			if (!pureNames.has(name)) external = true
			continue
		}
		for (const unit of units) {
			if (unit.declares.has(name)) pending.push(...unit.reads)
			else if (unit.reads.has(name) && !unit.observes.has(name)) pending.push(...unit.reads, ...(unit.awaited ? [] : unit.declares))
		}
	}
	return external && units.some((unit) => !unit.computed && [...unit.reads].some(isFollowing))
}

/**
 * Calls that the setup or `onMounted` run once and that may ask for data: a request without `await`,
 * a composable or a function of the project. The ones that only follow what they receive stay out.
 */
function setupCalls(file: ts.SourceFile, awaited: ReadonlySet<ts.Node>): readonly (ts.CallExpression | ts.NewExpression)[] {
	const calls: (ts.CallExpression | ts.NewExpression)[] = []
	const visit = (node: ts.Node): void => {
		if (ts.isTypeNode(node) || awaited.has(node)) return
		if (ts.isFunctionLike(node)) {
			const value = outermost(node)
			const immediate = ts.isCallExpression(value.parent) && value.parent.expression === value
			if (!immediate && calleeName(receiver(node)) !== 'onMounted') return
		} else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
			const name = calleeName(node)
			const asks = name === 'useApi' || name === 'useRpcQuery' || !(name !== undefined && (pureNames.has(name) || followingNames.has(name) || meekoState.has(name)))
			if (asks) calls.push(node)
		}
		ts.forEachChild(node, visit)
	}
	for (const statement of file.statements) if (!isType(statement) && !declaresProps(statement)) visit(statement)
	return calls
}
