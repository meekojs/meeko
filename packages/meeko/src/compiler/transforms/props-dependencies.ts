import ts from '@typescript/typescript6'

import type { PropsReadOnce } from './props-reactivity'

import { definePropsInitializer } from '../../app/definitions/define-props'
import { bindingNames, rootReferences } from '../../app/definitions/scope'
import { unwrapExpression as unwrap } from './server-script'
import { callbackMethods } from './setup-order'

/**
 * What a script with a top-level data `await` does with the props beyond naming them where it awaits:
 * a request may take them through a `computed`, a function, an object or a signal. A component only
 * takes new props in place when none of its requests can depend on one, so every rule here that
 * cannot tell answers that it does.
 */

/** Names of the props in a script. */
export interface PropNames {
	/** Names of the whole object: `props`, and the `...rest` of a destructuring. */
	readonly objects: ReadonlySet<string>
	/** Names of a destructured `defineProps`, each one a prop. */
	readonly aliases: ReadonlySet<string>
}

/** Names that neither hold state of the application nor change what they receive. */
const pureNames: ReadonlySet<string> = new Set([
	...['computed', 'effect', 'untrack', 'signal', 'batch', 'onMounted', 'onCleanup', 'useApi', 'useRpcQuery', 'defineModel', 'defineEmits', 'defineSnippets', 'defineExpose'],
	...['undefined', 'NaN', 'Infinity', 'Promise', 'String', 'Number', 'Boolean', 'BigInt', 'Array', 'Object', 'JSON', 'Math', 'Map', 'Set', 'URLSearchParams', 'encodeURIComponent', 'encodeURI', 'parseInt', 'parseFloat', 'isNaN'],
])

/** Functions that keep a callback, or read what they receive as an intended first value. */
const deferringCallee = /^(?:computed|effect|untrack|signal|provide|on[A-Z]\w*|use[A-Z]\w*|define[A-Z]\w*)$/

const isType = (statement: ts.Statement): boolean => ts.isImportDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)

/** Name that `call` calls directly, as in `computed(...)`. */
function calleeName(call: ts.CallExpression): string | undefined {
	const callee = unwrap(call.expression)
	return ts.isIdentifier(callee) ? callee.text : undefined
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

/** The call that receives `node` as an argument. */
function receiver(node: ts.Node): ts.CallExpression | undefined {
	const value = outermost(node)
	const call = value.parent
	return ts.isCallExpression(call) && call.arguments.includes(value as ts.Expression) ? call : undefined
}

/** Whether the code assigns something, at any depth. */
function assigns(node: ts.Node): boolean {
	if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) return true
	if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)) return true
	return ts.forEachChild(node, (child) => assigns(child) || undefined) ?? false
}

/** A top-level statement as the analysis of the requests sees it. */
interface Unit {
	readonly declares: ReadonlySet<string>
	readonly reads: ReadonlySet<string>
	/** `const x = computed(...)` without assignments. */
	readonly computed: boolean
	/** What that `computed` reads and cannot change: names it only uses as `name.value`. */
	readonly observes: ReadonlySet<string>
	readonly awaited: boolean
}

/**
 * Whether the request of a top-level data `await` may depend on a prop. It follows every name that
 * the request mentions through the statements that mention it too, since any of them may write it.
 * What is not declared in the script (an import, a composable of the project) may share state with
 * the rest of it, so there it is enough that the script uses a prop outside a `computed`.
 */
export function requestMayReadProps(file: ts.SourceFile, requests: ReadonlyMap<ts.Statement, ts.AwaitExpression>, props: PropNames): boolean {
	const isProp = (name: string): boolean => props.objects.has(name) || props.aliases.has(name)
	const referencesOf = (node: ts.Node): ReadonlySet<string> => new Set(rootReferences(node, () => true).map((reference) => reference.text))
	const units: Unit[] = []
	for (const statement of file.statements) {
		if (isType(statement)) continue
		const declarations = ts.isVariableStatement(statement) ? statement.declarationList.declarations : []
		if (declarations.some(definePropsInitializer)) continue
		const request = requests.get(statement)
		const value = declarations.length === 1 && declarations[0]!.initializer && ts.isIdentifier(declarations[0]!.name) ? valueOf(declarations[0]!.initializer) : undefined
		const computed = value !== undefined && ts.isCallExpression(value) && calleeName(value) === 'computed' && !assigns(value)
		const references = computed ? rootReferences(value, () => true) : []
		const handed = new Set(references.filter((reference) => accessesOf(reference).names.length === 0).map((reference) => reference.text))
		units.push({
			declares: new Set(ts.isFunctionDeclaration(statement) && statement.name ? [statement.name.text] : declarations.flatMap((declaration) => bindingNames(declaration.name))),
			// The resource of an await is not another name of what its request reads.
			reads: referencesOf(request ?? statement),
			computed,
			observes: new Set(references.map((reference) => reference.text).filter((name) => !handed.has(name))),
			awaited: request !== undefined,
		})
	}
	const declared = new Set(units.flatMap((unit) => [...unit.declares]))
	const pending = [...new Set([...requests.values()].flatMap((request) => [...referencesOf(request)]))]
	const followed = new Set<string>()
	let external = false
	for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
		if (isProp(name)) return true
		if (followed.has(name)) continue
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
	return external && units.some((unit) => !unit.computed && [...unit.reads].some(isProp))
}

/**
 * What a top-level name that depends on a prop holds, which decides the reads of it that run once:
 * a function to call, signals to read with `.value`, the props themselves, an object around any of
 * them, or something the compiler cannot see, such as the result of a composable of the project.
 */
type DerivedKind = 'function' | 'signals' | 'props' | 'getters' | 'object' | 'opaque'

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

/** `node` is inside a function below `root`, so reading it there does not copy it. */
function insideFunction(node: ts.Node, root: ts.Node): boolean {
	for (let current = node; current !== root.parent; current = current.parent) if (ts.isFunctionLike(current)) return true
	return false
}

/** Top-level names whose value follows a prop, without the plain copies that the setup makes of one. */
function derivedNames(file: ts.SourceFile, props: PropNames): ReadonlyMap<string, DerivedKind> {
	const derived = new Map<string, DerivedKind>()
	const depends = (name: string): boolean => props.objects.has(name) || props.aliases.has(name) || derived.has(name)
	/** What `node` takes from the props and still follows them: read in a function, or the object or signal itself. */
	const follows = (node: ts.Node): boolean =>
		rootReferences(node, depends).some((reference) => {
			if (insideFunction(reference, node)) return true
			if (props.aliases.has(reference.text)) return false
			const { names, called } = accessesOf(reference)
			const call = receiver(reference)
			if (names.length === 0) return !called && (!call || deferringCallee.test(calleeName(call) ?? ''))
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
	/** Signals that the callback of an `effect` writes from a prop. */
	const addWritten = (callback: ts.Node): boolean => {
		let added = false
		const visit = (node: ts.Node): void => {
			if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && ts.isIdentifier(node.left.expression) && rootReferences(node.right, depends).length > 0) {
				added = add([node.left.expression.text], 'signals') || added
			}
			ts.forEachChild(node, visit)
		}
		visit(callback)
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

export interface IndirectReads {
	/** Reads that surely run once, for `MEEK101`. */
	readonly reads: readonly PropsReadOnce[]
	/** Other uses in the setup that may copy a prop, such as giving the props to a composable. */
	readonly uncertain: boolean
}

/**
 * Reads of a prop that run once and that `propsReadsOnce` and `propAliasReadsOnce` do not see: of a
 * name that depends on a prop (`q.value`, `query()`), of a prop inside a callback that runs at once
 * (`ids.map(() => props.x)`), and the props given whole to a function (`pick(props)`).
 */
export function indirectPropsReads(file: ts.SourceFile, requests: ReadonlyMap<ts.Statement, ts.AwaitExpression>, props: PropNames): IndirectReads {
	const derived = derivedNames(file, props)
	const operands = new Set<ts.Node>(requests.values())
	const reads: PropsReadOnce[] = []
	let uncertain = false
	const found = (node: ts.Identifier, scope: Scope, text: string): void => {
		if (!scope.sure) {
			uncertain = true
			return
		}
		const when = scope.when === 'mounted' ? 'onMounted se ejecuta una sola vez' : 'el setup se ejecuta una sola vez'
		const initial = scope.when === 'setup' ? `. Si sólo quieres el valor inicial, usa untrack(() => ${text})` : ''
		reads.push({ start: node.getStart(file), message: `${text} depende de las props y se lee una sola vez porque ${when}: no se actualizará cuando el padre cambie una prop; léelo dentro de una función: computed(() => …), effect(() => …) o la entrada de la petición, useApi(ruta, () => ({ … }))${initial}` })
	}
	const visitReference = (node: ts.Identifier, scope: Scope): void => {
		const { names, end, called } = accessesOf(node)
		const call = receiver(node)
		if (initialValue(node)) return
		const whole = names.length === 0 && !called
		// In `q.value.trim()` the value is read before the call; `props.save()` only calls the prop.
		const read = called ? names.slice(0, -1) : names
		if (props.aliases.has(node.text)) {
			if (scope.callback && !(called && names.length === 0)) found(node, scope, node.text)
			return
		}
		if (props.objects.has(node.text)) {
			if (!whole) {
				// `propsReadsOnce` reports the rest: it takes neither callbacks nor `(props as Props).x`.
				if ((scope.callback || outermost(node) !== node) && read.length > 0) found(node, scope, end.getText(file))
			} else if (call && !deferringCallee.test(calleeName(call) ?? '')) found(node, scope, call.getText(file))
			else if (call) uncertain = true
			return
		}
		const kind = derived.get(node.text)
		if (!kind) return
		if (whole) {
			// A signal or a function given away: only who receives it knows when it reads it.
			if (call && !deferringCallee.test(calleeName(call) ?? '')) uncertain = true
			else if (ts.isSpreadAssignment(outermost(node).parent) || ts.isSpreadElement(outermost(node).parent)) uncertain = true
			else if (kind === 'object' || kind === 'getters' || kind === 'props') {
				// `const { q } = filters` runs the getters and copies the props of the object.
				const parent = outermost(node).parent
				if (ts.isVariableDeclaration(parent) && !ts.isIdentifier(parent.name)) {
					if (kind === 'object') uncertain = true
					else found(node, scope, node.text)
				}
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
		else uncertain = true
	}
	const nested = (fn: ts.Node, scope: Scope): Scope | undefined => {
		const value = outermost(fn)
		if (ts.isCallExpression(value.parent) && value.parent.expression === value) return { ...scope, callback: true }
		if (ts.isNewExpression(value.parent)) return { ...scope, callback: true, sure: false }
		const call = receiver(fn)
		if (!call) return undefined
		const name = calleeName(call)
		if (name === 'onMounted') return scope.when === 'setup' ? { ...scope, when: 'mounted' } : undefined
		if (name !== undefined && deferringCallee.test(name)) return undefined
		const callee = unwrap(call.expression)
		return { ...scope, callback: true, sure: scope.sure && ts.isPropertyAccessExpression(callee) && callbackMethods.has(callee.name.text) }
	}
	const references = new Set(rootReferences(file, (name) => props.objects.has(name) || props.aliases.has(name) || derived.has(name)))
	const visit = (node: ts.Node, scope: Scope): void => {
		if (ts.isTypeNode(node)) return
		if (ts.isVariableDeclaration(node) && definePropsInitializer(node)) return
		if (ts.isIdentifier(node)) {
			if (references.has(node)) visitReference(node, scope)
			return
		}
		const inner = ts.isFunctionLike(node) ? nested(node, scope) : operands.has(node) ? { ...scope, request: true } : scope
		if (inner) ts.forEachChild(node, (child) => visit(child, inner))
	}
	for (const statement of file.statements) if (!isType(statement)) visit(statement, { when: 'setup', callback: false, sure: true, request: false })
	return { reads, uncertain }
}

/** `node` is part of the first value of a `signal(...)` or of the default of a `defineModel(...)`. */
function initialValue(node: ts.Node): boolean {
	for (let current = node.parent; !ts.isFunctionLike(current) && !ts.isStatement(current); current = current.parent) {
		if (ts.isCallExpression(current) && /^(?:signal|defineModel)$/.test(calleeName(current) ?? '')) return true
	}
	return false
}
