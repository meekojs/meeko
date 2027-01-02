import ts from '@typescript/typescript6'

import type { PropsReadOnce } from './props-reactivity'

import { definePropsInitializer } from '../../app/definitions/define-props'
import { bindingNames, rootReferences } from '../../app/definitions/scope'
import { unwrapExpression as unwrap } from './server-script'
import { callbackMethods } from './setup-order'

/** Names of the props in a script. */
export interface PropNames {
	/** Names of the whole object: `props`, and the `...rest` of a destructuring. */
	readonly objects: ReadonlySet<string>
	/** Names of a destructured `defineProps`, each one a prop. */
	readonly aliases: ReadonlySet<string>
	/** Names of the `defineModel` signals: the parent gives their value as a prop. */
	readonly models: ReadonlySet<string>
}

const takes = (props: PropNames, name: string): boolean => props.objects.has(name) || props.aliases.has(name) || props.models.has(name)

/** Names that neither hold state of the application nor change what they receive. */
const pureNames: ReadonlySet<string> = new Set([
	...['computed', 'effect', 'untrack', 'signal', 'batch', 'onMounted', 'onCleanup', 'useApi', 'useRpcQuery', 'defineModel', 'defineEmits', 'defineSnippets', 'defineExpose'],
	...['undefined', 'NaN', 'Infinity', 'Promise', 'String', 'Number', 'Boolean', 'BigInt', 'Array', 'Object', 'JSON', 'Math', 'Map', 'Set', 'URL', 'URLSearchParams', 'Date', 'Intl', 'RegExp', 'Symbol', 'encodeURIComponent', 'encodeURI', 'parseInt', 'parseFloat', 'isNaN'],
])

/** Functions of Meeko that read again what they receive, keep it for later or take it as an intended first value. */
const followingNames: ReadonlySet<string> = new Set([
	...['computed', 'effect', 'untrack', 'signal', 'provide', 'onCleanup', 'defineModel', 'defineEmits', 'defineSnippets', 'defineExpose'],
	...['useApi', 'useRpcQuery', 'useApiMutation', 'useRpcMutation', 'useForm', 'useField', 'useFieldArray', 'useHead', 'useSeoMeta', 'useLeaveGuard', 'useRelativeTime', 'useSocket', 'useSocketClient', 'useStorage', 'useState'],
])

/** Functions whose result follows what they receive: the ones of Meeko and, by convention, any composable. */
const followsInput = (name: string | undefined): boolean => name !== undefined && (followingNames.has(name) || /^use[A-Z]/.test(name))

/** Composables of Meeko whose state does not come from the code of the project. */
const meekoState: ReadonlySet<string> = new Set(['useRoute', 'useNavigation', 'useSearchParam', 'useAuth', 'useTheme', 'useI18n', 'useId', 'useLayout', 'useLinkHref', 'useBoundary', 'useElementRef'])

/** Globals of the browser that an effect may change without changing what a request reads. */
const browserNames: ReadonlySet<string> = new Set(['window', 'document', 'console', 'localStorage', 'sessionStorage', 'location', 'history', 'navigator', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame'])

const isType = (statement: ts.Statement): boolean => ts.isImportDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)

/** Name that `call` calls directly, as in `computed(...)`. */
function calleeName(call: ts.CallExpression | ts.NewExpression | undefined): string | undefined {
	const callee = call && unwrap(call.expression)
	return callee && ts.isIdentifier(callee) ? callee.text : undefined
}

/** The value of an initializer, without `await`, assertions or parentheses. */
function valueOf(expression: ts.Expression): ts.Expression {
	const value = unwrap(expression)
	return ts.isAwaitExpression(value) ? unwrap(value.expression) : value
}

/** `child` seen from the first ancestor that is not a parenthesis or an assertion around it. */
function outermost(node: ts.Node): ts.Node {
	let current = node
	while (ts.isParenthesizedExpression(current.parent) || ts.isNonNullExpression(current.parent) || ts.isAsExpression(current.parent) || ts.isSatisfiesExpression(current.parent)) current = current.parent
	return current
}

/** The call that receives `node` as an argument, or the constructor. */
function receiver(node: ts.Node): ts.CallExpression | ts.NewExpression | undefined {
	const value = outermost(node)
	const call = value.parent
	return (ts.isCallExpression(call) || ts.isNewExpression(call)) && call.arguments?.includes(value as ts.Expression) ? call : undefined
}

/** The value that carries `node`: the object, the array or the condition that it is a part of, or itself. */
function carrier(node: ts.Node): ts.Node {
	const value = outermost(node)
	const { parent } = value
	// A method or a getter is a member of the object itself; any other value, of its property.
	if (ts.isObjectLiteralElementLike(value)) return carrier(parent)
	if ((ts.isPropertyAssignment(parent) && parent.initializer === value) || ts.isShorthandPropertyAssignment(parent)) return carrier(parent.parent)
	if (ts.isArrayLiteralExpression(parent) || (ts.isConditionalExpression(parent) && parent.condition !== value)) return carrier(parent)
	if (ts.isBinaryExpression(parent) && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(parent.operatorToken.kind)) return carrier(parent)
	return value
}

/** Whether `node` is what an assignment writes. */
const isWritten = (node: ts.Node): boolean => ts.isBinaryExpression(node.parent) && node.parent.left === node && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken

/** Names that a statement declares at the top level. */
function declaredNames(statement: ts.Statement): readonly string[] {
	if (ts.isFunctionDeclaration(statement)) return statement.name ? [statement.name.text] : []
	return ts.isVariableStatement(statement) ? statement.declarationList.declarations.flatMap((declaration) => bindingNames(declaration.name)) : []
}

/** Functions that the script declares at the top level, by name. */
function localFunctions(file: ts.SourceFile): ReadonlyMap<string, ts.SignatureDeclaration> {
	const functions = new Map<string, ts.SignatureDeclaration>()
	for (const statement of file.statements) {
		if (ts.isFunctionDeclaration(statement) && statement.name) functions.set(statement.name.text, statement)
		else if (ts.isVariableStatement(statement)) {
			for (const { name, initializer } of statement.declarationList.declarations) {
				const value = initializer && unwrap(initializer)
				if (ts.isIdentifier(name) && value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value))) functions.set(name.text, value)
			}
		}
	}
	return functions
}

/** Accesses that follow a name, as `.a.value` in `x.a.value`, and whether the result is called. */
function accessesOf(node: ts.Identifier): { readonly names: readonly string[]; readonly end: ts.Node; readonly called: boolean } {
	const names: string[] = []
	let end = outermost(node)
	while ((ts.isPropertyAccessExpression(end.parent) || ts.isElementAccessExpression(end.parent)) && end.parent.expression === end) {
		names.push(ts.isPropertyAccessExpression(end.parent) ? end.parent.name.text : '')
		end = outermost(end.parent)
	}
	return { names, end, called: ts.isCallExpression(end.parent) && end.parent.expression === end }
}

/** Whether `call` is a method that runs its callback before it returns, such as `ids.map(...)`. */
function runsAtOnce(call: ts.CallExpression | ts.NewExpression): boolean {
	const callee = unwrap(call.expression)
	return ts.isCallExpression(call) && ts.isPropertyAccessExpression(callee) && callbackMethods.has(callee.name.text)
}

/**
 * What a top-level name that depends on a prop holds, which decides the reads of it that run once:
 * a function to call, signals to read with `.value`, the props themselves, an object around any of
 * them, or something the compiler cannot see, such as the result of a composable of the project.
 */
type DerivedKind = 'function' | 'signals' | 'props' | 'getters' | 'object' | 'opaque'

/** `node` is inside a function below `root`, so reading it there does not copy it. */
function insideFunction(node: ts.Node, root: ts.Node): boolean {
	for (let current = node; current !== root.parent; current = current.parent) if (ts.isFunctionLike(current)) return true
	return false
}

/** Top-level names whose value follows a prop, without the plain copies that the setup makes of one. */
function derivedNames(file: ts.SourceFile, props: PropNames): ReadonlyMap<string, DerivedKind> {
	const derived = new Map<string, DerivedKind>([...props.models].map((name) => [name, 'signals']))
	const functions = localFunctions(file)
	const depends = (name: string): boolean => takes(props, name) || derived.has(name)
	/** What `node` takes from the props and still follows them: read in a function, or the object or signal itself. */
	const follows = (node: ts.Node): boolean =>
		rootReferences(node, depends).some((reference) => {
			if (insideFunction(reference, node)) return true
			if (props.aliases.has(reference.text)) return false
			const { names, called } = accessesOf(reference)
			const call = receiver(reference)
			if (names.length === 0) return !called && (!call || ts.isNewExpression(call) || followsInput(calleeName(call)))
			return !called && derived.has(reference.text) && !names.includes('value')
		})
	const kindOf = (value: ts.Expression): DerivedKind => {
		if (ts.isFunctionLike(value)) return 'function'
		if (ts.isIdentifier(value)) return props.objects.has(value.text) ? 'props' : (derived.get(value.text) ?? 'opaque')
		if (ts.isObjectLiteralExpression(value)) return value.properties.some(ts.isGetAccessorDeclaration) ? 'getters' : 'object'
		if (ts.isCallExpression(value) && /^(?:computed|useApi|useRpcQuery)$/.test(calleeName(value) ?? '')) return 'signals'
		return 'opaque'
	}
	const add = (names: readonly string[], kind: DerivedKind): boolean => {
		const added = names.filter((name) => !derived.has(name))
		for (const name of added) derived.set(name, kind)
		return added.length > 0
	}
	/** Whether a value takes something that follows a prop, or one of the `parameters` that received it. */
	const mentions = (value: ts.Expression, parameters: ReadonlySet<string>): boolean => {
		const accepts = (name: string): boolean => depends(name) || parameters.has(name)
		// A name alone has no scope of its own for `rootReferences` to stop at.
		return ts.isIdentifier(value) ? accepts(value.text) : rootReferences(value, accepts).length > 0
	}
	/** Signals that the callback of an `effect`, or a function of the script that it calls, writes from a prop. */
	const addWritten = (callback: ts.Node): boolean => {
		let added = false
		const visited = new Set<ts.Node>()
		const visit = (node: ts.Node, parameters: ReadonlySet<string>): void => {
			if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && ts.isIdentifier(node.left.expression) && mentions(node.right, parameters)) {
				added = add([node.left.expression.text], 'signals') || added
			}
			const body = ts.isIdentifier(node) ? functions.get(node.text) : undefined
			if (body && !visited.has(body)) {
				visited.add(body)
				const call = node.parent
				const given = ts.isCallExpression(call) && call.expression === node && call.arguments.some((argument) => mentions(argument, parameters))
				visit(body, new Set(given ? body.parameters.flatMap((parameter) => bindingNames(parameter.name)) : []))
			}
			ts.forEachChild(node, (child) => visit(child, parameters))
		}
		visit(callback, new Set())
		return added
	}
	// A function may mention a name that is declared after it: repeat until nothing new follows a prop.
	for (let changed = true; changed;) {
		changed = false
		for (const statement of file.statements) {
			if (ts.isFunctionDeclaration(statement) && statement.name) {
				if (!derived.has(statement.name.text) && rootReferences(statement, depends).length > 0) changed = add([statement.name.text], 'function') || changed
			} else if (ts.isVariableStatement(statement)) {
				for (const declaration of statement.declarationList.declarations) {
					if (!declaration.initializer || definePropsInitializer(declaration) || !follows(declaration.initializer)) continue
					const kind = ts.isIdentifier(declaration.name) ? kindOf(valueOf(declaration.initializer)) : 'signals'
					changed = add(bindingNames(declaration.name), kind) || changed
				}
			} else if (ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression) && calleeName(statement.expression) === 'effect' && statement.expression.arguments[0]) {
				changed = addWritten(statement.expression.arguments[0]) || changed
			}
		}
	}
	return derived
}

/** Where a node runs: the setup or `onMounted`, and how the code gets there. */
interface Scope {
	readonly when: 'setup' | 'mounted'
	/** Inside a callback that runs at once, where `propsReadsOnce` does not look. */
	readonly callback: boolean
	/** Whether that callback surely runs at once. */
	readonly sure: boolean
	/** Inside the operand of a data `await`. */
	readonly request: boolean
}

/**
 * Reads of a prop that run once and that `propsReadsOnce` and `propAliasReadsOnce` do not see: of a
 * name that depends on a prop (`q.value`, `query()`), of a prop inside a callback that runs at once
 * (`ids.map(() => props.x)`), of a function given to what calls it once (`onMounted(init)`), and the
 * props given whole to a function (`pick(props)`). A request also reads once the state that it does
 * not declare (`filter.value`, imported), when the script gives a prop to code that may write it.
 * They are the reads for `MEEK101`, so what it cannot tell stays out.
 */
export function indirectPropsReads(file: ts.SourceFile, requests: ReadonlyMap<ts.Statement, ts.AwaitExpression>, props: PropNames): readonly PropsReadOnce[] {
	const derived = derivedNames(file, props)
	const operands = new Set<ts.Node>(requests.values())
	const isDerived = (name: string): boolean => takes(props, name) || derived.has(name)
	const functions = localFunctions(file)
	const reads: PropsReadOnce[] = []
	/** Whether code out of the script receives a prop, and the reads of a request that it may change. */
	let shared = false
	const sharedReads: PropsReadOnce[] = []
	const report = (node: ts.Identifier, scope: Scope, text: string, depends = 'depende'): PropsReadOnce => {
		const when = scope.when === 'mounted' ? 'onMounted se ejecuta una sola vez' : 'el setup se ejecuta una sola vez'
		const initial = scope.when === 'setup' ? `. Si sólo quieres el valor inicial, usa untrack(() => ${text})` : ''
		return { start: node.getStart(file), message: `${text} ${depends} de las props y se lee una sola vez porque ${when}: no se actualizará cuando el padre cambie una prop; léelo dentro de una función: computed(() => …), effect(() => …) o la entrada de la petición, useApi(ruta, () => ({ … }))${initial}` }
	}
	const found = (node: ts.Identifier, scope: Scope, text: string): void => {
		if (scope.sure) reads.push(report(node, scope, text))
		else shared = true
	}
	const declared = new Set(file.statements.flatMap(declaredNames))
	/** Names whose state other code may write: what the script imports, and the state that a composable returns. */
	const isShared = (name: string): boolean => !isDerived(name) && !pureNames.has(name) && (!declared.has(name) || sharedStates.has(name))
	const sharedStates = new Set(
		file.statements.flatMap((statement) =>
			(ts.isVariableStatement(statement) ? statement.declarationList.declarations : []).flatMap(({ name, initializer }) => {
				const value = initializer && valueOf(initializer)
				const callee = value && ts.isCallExpression(value) ? calleeName(value) : undefined
				return callee === 'useState' || (callee && /^use[A-Z]/.test(callee) && !meekoState.has(callee) && !followingNames.has(callee)) ? bindingNames(name) : []
			}),
		),
	)
	/** Whether an effect takes a prop and calls or writes something out of the script, also through its functions. */
	const effectShares = (callback: ts.Node): boolean => {
		const pending = [callback]
		const visited = new Set<ts.Node>()
		let taken = false
		let writes = false
		for (let node = pending.pop(); node; node = pending.pop()) {
			if (visited.has(node)) continue
			visited.add(node)
			for (const reference of rootReferences(node, () => true)) {
				const body = functions.get(reference.text)
				if (body) pending.push(body)
				const { end, called } = accessesOf(reference)
				taken ||= isDerived(reference.text)
				writes ||= isShared(reference.text) && !browserNames.has(reference.text) && (called || isWritten(end))
			}
		}
		return taken && writes
	}
	const visitReference = (node: ts.Identifier, scope: Scope): void => {
		const { names, end, called } = accessesOf(node)
		if (initialValue(node) || isWritten(end)) return
		const whole = names.length === 0 && !called
		// In `q.value.trim()` the value is read before the call; `props.save()` only calls the prop.
		const read = called ? names.slice(0, -1) : names
		if (isShared(node.text)) {
			if (scope.request && scope.sure && read.includes('value')) sharedReads.push(report(node, scope, end.getText(file), 'puede depender'))
			return
		}
		const call = receiver(end)
		const callee = call && calleeName(call)
		const container = carrier(end)
		const taker = receiver(container)
		const follows = taker !== undefined && followingNames.has(calleeName(taker) ?? '')
		if (props.aliases.has(node.text)) {
			if (scope.callback && !(called && names.length === 0)) found(node, scope, node.text)
			return
		}
		if (props.objects.has(node.text)) {
			if (!whole) {
				// `propsReadsOnce` reports the rest: it takes neither callbacks nor `(props as Props).x`.
				if ((scope.callback || outermost(node) !== node) && read.length > 0) found(node, scope, end.getText(file))
			} else if (call && !followsInput(callee)) found(node, scope, call.getText(file))
			else if (taker) shared = true
			return
		}
		const kind = derived.get(node.text)
		if (!kind) return
		if (call && !called && !read.includes('value') && (kind === 'function' ? whole : !whole)) {
			// `onMounted(init)` and `ids.map(toKey)` call the function once, like `() => init()`.
			if (callee === 'onMounted') {
				if (scope.when === 'setup') found(node, { ...scope, when: 'mounted' }, end.getText(file))
				return
			}
			if (runsAtOnce(call)) {
				found(node, scope, end.getText(file))
				return
			}
		}
		if (whole) {
			// A signal or a function given away: only who receives it knows when it reads it.
			if (taker && !follows) shared = true
			else if (kind === 'getters' || kind === 'props') {
				// `const { q } = filters` runs the getters and copies the props of the object.
				const parent = outermost(node).parent
				if (ts.isVariableDeclaration(parent) && !ts.isIdentifier(parent.name)) found(node, scope, node.text)
			}
			return
		}
		const text = called ? end.parent.getText(file) : end.getText(file)
		const reading = {
			function: called && names.length === 0,
			signals: read.includes('value'),
			props: read.length > 0,
			getters: names.length > 0,
			object: called || names.length > 1,
			// The result of a composable may have signals of its own: only in a request it counts.
			opaque: scope.request && read.includes('value'),
		}[kind]
		if (reading) found(node, scope, text)
	}
	const nested = (fn: ts.Node, scope: Scope): Scope | undefined => {
		const value = outermost(fn)
		if (ts.isCallExpression(value.parent) && value.parent.expression === value) return { ...scope, callback: true }
		if (ts.isNewExpression(value.parent)) return { ...scope, callback: true, sure: false }
		const call = receiver(carrier(fn))
		if (!call) return undefined
		const name = calleeName(call)
		const given = receiver(fn) === call
		if (name === 'onMounted' && given) return scope.when === 'setup' ? { ...scope, when: 'mounted' } : undefined
		if (name !== undefined && followingNames.has(name)) return undefined
		return { ...scope, callback: true, sure: scope.sure && given && runsAtOnce(call) }
	}
	const references = new Set(rootReferences(file, (name) => isDerived(name) || isShared(name)))
	const visit = (node: ts.Node, scope: Scope): void => {
		if (ts.isTypeNode(node)) return
		if (ts.isVariableDeclaration(node) && definePropsInitializer(node)) return
		if (ts.isIdentifier(node)) {
			if (references.has(node)) visitReference(node, scope)
			return
		}
		if (ts.isCallExpression(node) && calleeName(node) === 'effect' && node.arguments[0]) shared ||= effectShares(node.arguments[0])
		const inner = ts.isFunctionLike(node) ? nested(node, scope) : operands.has(node) ? { ...scope, request: true } : scope
		if (inner) ts.forEachChild(node, (child) => visit(child, inner))
	}
	for (const statement of file.statements) if (!isType(statement)) visit(statement, { when: 'setup', callback: false, sure: true, request: false })
	return shared ? [...reads, ...sharedReads] : reads
}

/** `node` is part of the first value of a `signal(...)` or of the default of a `defineModel(...)`. */
function initialValue(node: ts.Node): boolean {
	for (let current = node.parent; !ts.isFunctionLike(current) && !ts.isStatement(current); current = current.parent) {
		if (ts.isCallExpression(current) && /^(?:signal|defineModel)$/.test(calleeName(current) ?? '')) return true
	}
	return false
}
