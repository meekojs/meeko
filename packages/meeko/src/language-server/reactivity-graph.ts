import type { Position, Range, TextDocumentIdentifier } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import { RequestType } from 'vscode-languageserver/node'

import type { FeatureContext } from './features'
import type { SourceSpan, VirtualComponent } from './model'
import type { ReactivityAnalysis } from './reactivity'

import { analyzeReactivity, assignment, isSignalExpression, isSignalValue, templateBinding, templateSection, unwrap } from './reactivity'

/**
 * Respuesta de {@link ReactivityDependenciesRequest}: de qué depende lo que está bajo el cursor y
 * qué depende de ello, también de forma indirecta, en el orden del archivo.
 */
export interface ReactivityDependencies {
	/** Declaraciones de las señales, valores derivados y recursos que se leen. */
	readonly dependencies: Range[]
	/** Declaraciones de valores derivados y recursos, llamadas `effect` y expresiones de la plantilla. */
	readonly dependents: Range[]
}

/**
 * `meeko/reactivityDependencies`: el grafo reactivo alrededor de una señal, un valor derivado, un
 * recurso o un `effect` del `<script>`, calculado sin ejecutar la aplicación. `null` si el cursor no
 * está en ninguno de ellos.
 */
export const ReactivityDependenciesRequest = new RequestType<{ textDocument: TextDocumentIdentifier; position: Position }, ReactivityDependencies | null, void>('meeko/reactivityDependencies')

/** A reactive value, an `effect` or a template expression, with its source range. */
interface GraphNode {
	readonly start: number
	readonly end: number
	readonly dependencies: Set<GraphNode>
	readonly dependents: Set<GraphNode>
}

/** A source range where the cursor selects a node. */
interface Target {
	readonly start: number
	readonly end: number
	readonly node: GraphNode
}

interface ReactivityGraph {
	/** Names and uses of values, and names of effects and of their stop functions. */
	readonly targets: readonly Target[]
	/** Whole `effect(…)` calls, outer ones first. */
	readonly effects: readonly Target[]
}

/** Callees whose function argument does not run as part of the caller: another observer, or later. */
const observerCalls: ReadonlySet<string> = new Set(['untrack', 'effect', 'computed', 'writableComputed'])
const deferredCalls: ReadonlySet<string> = new Set(['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'requestAnimationFrame', 'requestIdleCallback', 'addEventListener', 'removeEventListener', 'addListener', 'on', 'once', 'subscribe', 'then', 'catch', 'finally', 'onMounted', 'onCleanup'])
/** Callees that run a function passed by name while they run. */
const synchronousCalls: ReadonlySet<string> = new Set(['map', 'filter', 'reduce', 'reduceRight', 'forEach', 'flatMap', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex', 'sort', 'toSorted', 'from', 'batch', 'createRoot'])
/** The runtime module that declares `computed`, `effect` and `untrack`, from sources or from `dist`. */
const reactivityModule = /\/core\/reactivity(?:\.d)?\.ts$/

const createNode = (start: number, end: number): GraphNode => ({ start, end, dependencies: new Set(), dependents: new Set() })

/** `observer` reads `value`. */
function link(observer: GraphNode, value: GraphNode): void {
	if (observer === value) return
	observer.dependencies.add(value)
	value.dependents.add(observer)
}

/** The name node of a callee: `effect` or `meeko.effect`. */
function calleeName(call: ts.CallExpression | ts.NewExpression): ts.MemberName | undefined {
	const callee = unwrap(call.expression)
	if (ts.isIdentifier(callee)) return callee
	return ts.isPropertyAccessExpression(callee) ? callee.name : undefined
}

/** Where `body` suspends for the first time: what it reads afterwards is not tracked. */
function firstSuspension(body: ts.Node): number {
	let suspension = Number.POSITIVE_INFINITY
	const visit = (node: ts.Node): void => {
		if (ts.isFunctionLike(node)) return
		if (ts.isAwaitExpression(node)) suspension = Math.min(suspension, node.getEnd())
		if (ts.isForOfStatement(node) && node.awaitModifier) suspension = Math.min(suspension, node.expression.getEnd())
		ts.forEachChild(node, visit)
	}
	visit(body)
	return suspension
}

/**
 * The template expression that contains a generated range, among the spans of the template in
 * generated order.
 */
function spanAround(spans: readonly SourceSpan[], start: number, end: number): SourceSpan | undefined {
	let low = 0
	let high = spans.length
	while (low < high) {
		const middle = (low + high) >> 1
		if (spans[middle]!.generatedStart <= start) low = middle + 1
		else high = middle
	}
	const span = spans[low - 1]
	return span && end <= span.generatedEnd ? span : undefined
}

/**
 * The reactive graph of a component. It follows what the runtime tracks: the `.value` of a signal
 * read while a `computed`, a resource input, an `effect` or a template binding runs, also inside the
 * functions of the script that they call, up to their first `await`. Writes, `untrack`, event
 * handlers, `onMounted` and other deferred callbacks do not count.
 */
function buildGraph(service: ts.LanguageService, component: VirtualComponent, analysis: ReactivityAnalysis): ReactivityGraph {
	const targets: Target[] = []
	const effects: Target[] = []
	const program = service.getProgram()
	const file = program?.getSourceFile(component.virtualFilename)
	const script = component.spans[0]
	if (!program || !file || !script) return { targets, effects }
	const checker = program.getTypeChecker()

	const inScript = (node: ts.Node): boolean => {
		const start = node.getStart(file)
		return start >= script.generatedStart && start < script.generatedEnd
	}
	const symbolOf = (name: ts.MemberName): ts.Symbol | undefined => (ts.isShorthandPropertyAssignment(name.parent) && name.parent.name === name ? checker.getShorthandAssignmentValueSymbol(name.parent) : checker.getSymbolAtLocation(name))

	/** Nodes that an identifier selects: reactive values, and the stop functions of effects. */
	const values = new Map<ts.Symbol, GraphNode>()
	const stops = new Map<ts.Symbol, GraphNode>()
	const names = new Set<string>()
	const select = (map: Map<ts.Symbol, GraphNode>, name: ts.Identifier, node: GraphNode): void => {
		const symbol = symbolOf(name)
		if (!symbol) return
		map.set(symbol, node)
		names.add(name.text)
	}

	/** The export of the reactivity runtime that `call` calls, also through an alias. */
	const runtimeCall = (call: ts.CallExpression): string | undefined => {
		const name = calleeName(call)
		let symbol = name && checker.getSymbolAtLocation(name)
		if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
		const declaration = symbol?.declarations?.[0]
		return declaration && ts.isFunctionDeclaration(declaration) && reactivityModule.test(declaration.getSourceFile().fileName) ? declaration.name?.text : undefined
	}

	/** The function that `expression` is, or names among those of the script. */
	const functionOf = (expression: ts.Expression): ts.FunctionLikeDeclaration | undefined => {
		const target = unwrap(expression)
		if (ts.isArrowFunction(target) || ts.isFunctionExpression(target)) return target
		const name = ts.isIdentifier(target) ? target : ts.isPropertyAccessExpression(target) ? target.name : undefined
		for (const declaration of (name && symbolOf(name)?.declarations) ?? []) {
			if (declaration.getSourceFile() !== file || !inScript(declaration)) continue
			if ((ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration)) && declaration.body) return declaration
			if ((ts.isVariableDeclaration(declaration) || ts.isPropertyAssignment(declaration)) && declaration.initializer) {
				const initializer = unwrap(declaration.initializer)
				if (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) return initializer
			}
		}
		return undefined
	}

	/** The member chain of `identifier` up to the first `.value` of a signal, such as `items.data.value`. */
	const accessOf = (identifier: ts.Identifier): { readonly last: ts.Expression; readonly value?: ts.PropertyAccessExpression } => {
		let last: ts.Expression = identifier
		for (;;) {
			const parent: ts.Node = last.parent
			if (ts.isPropertyAccessExpression(parent) && parent.expression === last) {
				if (isSignalValue(checker, parent, component)) return { last: parent, value: parent }
				last = parent
			} else if ((ts.isElementAccessExpression(parent) || ts.isCallExpression(parent) || ts.isParenthesizedExpression(parent) || ts.isNonNullExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent)) && parent.expression === last) {
				last = parent
			} else return { last }
		}
	}

	/** `identifier` leads to a read of a signal's value: `count.value`, or `const { value } = count`. */
	const readsValue = (identifier: ts.Identifier): boolean => {
		const { last, value } = accessOf(identifier)
		if (value) return assignment(value)?.read ?? true
		const parent = last.parent
		return ts.isVariableDeclaration(parent) && parent.initializer === last && ts.isObjectBindingPattern(parent.name) && parent.name.elements.some((element) => (element.propertyName ?? element.name).getText(file) === 'value') && isSignalExpression(checker, last, component)
	}

	/**
	 * What one observer reads while it runs. `bare` also counts a signal or resource passed as such,
	 * which `model` and `<MeekoAwait for>` read.
	 */
	const reader = (observer: GraphNode, bare = false) => {
		const visited = new Set<ts.Node>()
		const add = (identifier: ts.Identifier): void => {
			const symbol = names.has(identifier.text) ? symbolOf(identifier) : undefined
			const value = symbol && values.get(symbol)
			if (value && (bare || readsValue(identifier))) link(observer, value)
		}
		const walk = (node: ts.Node, until: number): void => {
			if (node.getStart(file) >= until || ts.isFunctionLike(node) || ts.isClassLike(node) || ts.isTypeNode(node)) return
			if (ts.isIdentifier(node)) add(node)
			else if (ts.isCallExpression(node) || ts.isNewExpression(node)) call(node, until)
			else ts.forEachChild(node, (child) => walk(child, until))
		}
		const run = (fn: ts.FunctionLikeDeclaration | undefined): void => {
			if (!fn?.body || visited.has(fn)) return
			visited.add(fn)
			walk(fn.body, firstSuspension(fn.body))
		}
		const call = (node: ts.CallExpression | ts.NewExpression, until: number): void => {
			const runtime = ts.isCallExpression(node) ? runtimeCall(node) : undefined
			const separate = runtime !== undefined && observerCalls.has(runtime)
			const name = runtime ?? calleeName(node)?.text ?? ''
			const constructed = ts.isNewExpression(node)
			if (!separate) {
				if (!constructed) run(functionOf(node.expression))
				walk(node.expression, until)
			}
			for (const argument of node.arguments ?? []) {
				const target = unwrap(argument)
				const inline = ts.isArrowFunction(target) || ts.isFunctionExpression(target)
				// Callbacks of constructors, such as observers, run later; a promise executor does not.
				const runs = !separate && (constructed ? name === 'Promise' : inline ? !deferredCalls.has(name) && !/^on[A-Z]/.test(name) : synchronousCalls.has(name))
				if (runs) run(functionOf(argument))
				if (!inline) walk(argument, until)
			}
		}
		/** Signals inside a plain value that a resource unwraps, such as `{ query: { tab } }`. */
		const unwrapped = (expression: ts.Expression): void => {
			const target = unwrap(expression)
			if (ts.isObjectLiteralExpression(target)) {
				for (const property of target.properties) {
					if (ts.isPropertyAssignment(property)) unwrapped(property.initializer)
					else if (ts.isShorthandPropertyAssignment(property)) unwrapped(property.name)
					else if (ts.isSpreadAssignment(property)) unwrapped(property.expression)
				}
			} else if (ts.isArrayLiteralExpression(target)) {
				for (const element of target.elements) unwrapped(ts.isSpreadElement(element) ? element.expression : element)
			} else if (isSignalExpression(checker, target, component)) {
				let root: ts.Expression = target
				while (ts.isPropertyAccessExpression(root)) root = unwrap(root.expression)
				const symbol = ts.isIdentifier(root) ? symbolOf(root) : undefined
				const value = symbol && values.get(symbol)
				if (value) link(observer, value)
			}
		}
		/** A reactive option of a resource: a function that reads signals, or a value that holds them. */
		const input = (expression: ts.Expression): void => {
			const fn = functionOf(expression)
			if (fn) run(fn)
			else unwrapped(expression)
		}
		return { walk, run, input }
	}

	// Values first, so that every observer can name any of them.
	const declared: Array<{ node: GraphNode; call: ts.CallExpression; origin: string }> = []
	const declarations = new Map(analysis.declarations.map((declaration) => [declaration.start, declaration]))
	for (const statement of file.statements) {
		if (!inScript(statement) || !ts.isVariableStatement(statement)) continue
		for (const declaration of statement.declarationList.declarations) {
			let initializer = declaration.initializer && unwrap(declaration.initializer)
			if (initializer && ts.isAwaitExpression(initializer)) initializer = unwrap(initializer.expression)
			const call = initializer && ts.isCallExpression(initializer) ? initializer : undefined
			// `const { data } = useApi(…)`: each destructured signal is a value of its own.
			const bindings = ts.isIdentifier(declaration.name) ? [declaration.name] : declaration.name.elements.flatMap((element) => (!ts.isOmittedExpression(element) && ts.isIdentifier(element.name) && isSignalExpression(checker, element.name, component) ? [element.name] : []))
			for (const name of bindings) {
				const start = component.toSource(name.getStart(file))
				const found = start === undefined ? undefined : declarations.get(start)
				if (start === undefined || (!found && name === declaration.name)) continue
				const node = createNode(start, start + name.text.length)
				select(values, name, node)
				if (call) declared.push({ node, call, origin: found?.origin ?? calleeName(call)?.text ?? '' })
			}
		}
	}

	for (const { node, call, origin } of declared) {
		const reads = reader(node)
		const runtime = runtimeCall(call)
		const [first, second, third] = call.arguments
		if (runtime === 'computed' || runtime === 'writableComputed') {
			if (first) reads.run(functionOf(first))
		} else if (origin === 'useApi' || origin === 'useRpcQuery') {
			if (second) reads.input(second)
			const options = third && unwrap(third)
			if (options && ts.isObjectLiteralExpression(options)) {
				for (const property of options.properties) {
					if (property.name?.getText(file) !== 'enabled') continue
					if (ts.isPropertyAssignment(property)) reads.input(property.initializer)
					else if (ts.isShorthandPropertyAssignment(property)) reads.input(property.name)
					else if (ts.isMethodDeclaration(property)) reads.run(property)
				}
			}
		}
	}

	const template = templateSection(component)
	const spans = component.spans.filter((span) => template && span.sourceStart >= template.contentStart && span.sourceStart < template.contentEnd && span.generatedEnd > span.generatedStart).sort((left, right) => left.generatedStart - right.generatedStart)
	const expressions = new Map<string, GraphNode>()
	/** The template binding of one expression: `on:*` handlers run on events, not while rendering. */
	const bind = (expression: ts.Node, span: SourceSpan): void => {
		const binding = templateBinding(component.source, span.sourceStart)
		const start = component.toSource(expression.getStart(file))
		if (binding.startsWith('on:') || start === undefined) return
		const end = start + expression.getWidth(file)
		const key = `${start}:${end}`
		const node = expressions.get(key) ?? createNode(start, end)
		expressions.set(key, node)
		reader(node, binding === 'for' || binding === 'model' || binding.startsWith('model:')).walk(expression, Number.POSITIVE_INFINITY)
	}

	const identifiers: ts.Identifier[] = []
	const visit = (node: ts.Node, bound: boolean): void => {
		if (!bound) {
			const span = spanAround(spans, node.getStart(file), node.getEnd())
			if (span) {
				bind(node, span)
				bound = true
			}
		}
		if (ts.isIdentifier(node)) identifiers.push(node)
		else if (ts.isCallExpression(node) && inScript(node) && runtimeCall(node) === 'effect') {
			const name = calleeName(node)!
			const start = component.toSource(name.getStart(file))
			const callStart = component.toSource(node.getStart(file))
			if (start !== undefined && callStart !== undefined) {
				const effect = createNode(start, start + name.text.length)
				targets.push({ start: effect.start, end: effect.end, node: effect })
				effects.push({ start: callStart, end: callStart + node.getWidth(file), node: effect })
				if (ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) select(stops, node.parent.name, effect)
				const callback = node.arguments[0]
				if (callback) reader(effect).run(functionOf(callback))
			}
		}
		ts.forEachChild(node, (child) => visit(child, bound))
	}
	ts.forEachChild(file, (child) => visit(child, false))

	for (const identifier of identifiers) {
		if (!names.has(identifier.text)) continue
		const symbol = symbolOf(identifier)
		const node = symbol && (values.get(symbol) ?? stops.get(symbol))
		const start = node && component.toSource(identifier.getStart(file))
		if (node && start !== undefined) targets.push({ start, end: start + accessOf(identifier).last.getEnd() - identifier.getStart(file), node })
	}
	return { targets, effects }
}

/** One graph per analysis, so per component text and project state: the request follows the cursor. */
const graphs = new WeakMap<ReactivityAnalysis, ReactivityGraph>()

function graphOf({ component, project }: FeatureContext): ReactivityGraph {
	const analysis = analyzeReactivity(project.service, component)
	let graph = graphs.get(analysis)
	if (!graph) {
		graph = buildGraph(project.service, component, analysis)
		graphs.set(analysis, graph)
	}
	return graph
}

/** Every node reachable from `origin` in one direction, without it; a cycle is walked once. */
function reachable(origin: GraphNode, direction: 'dependencies' | 'dependents'): GraphNode[] {
	const found = new Set([origin])
	// A set also visits what is added while it is walked.
	for (const node of found) for (const next of node[direction]) found.add(next)
	found.delete(origin)
	return [...found].sort((left, right) => left.start - right.start || left.end - right.end)
}

/** `meeko/reactivityDependencies` at `position` of an open component. */
export function reactivityDependencies(context: FeatureContext, position: Position): ReactivityDependencies | null {
	const offset = context.document.offsetAt(position)
	const contains = (target: Target): boolean => offset >= target.start && offset <= target.end
	const graph = graphOf(context)
	// A value or an effect under the cursor; else the innermost effect around it.
	const node = (graph.targets.find(contains) ?? graph.effects.filter(contains).at(-1))?.node
	if (!node) return null
	const range = (found: GraphNode): Range => ({ start: context.document.positionAt(found.start), end: context.document.positionAt(found.end) })
	return { dependencies: reachable(node, 'dependencies').map(range), dependents: reachable(node, 'dependents').map(range) }
}
