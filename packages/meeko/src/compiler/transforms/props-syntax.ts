import ts from '@typescript/typescript6'

import { bindingNames } from '../../app/definitions/scope'
import { unwrapExpression as unwrap } from './server-script'
import { callbackMethods } from './setup-order'

/** What the analysis of the props in a script with a data `await` shares: names, and the shape of their uses. */

/** Names of the props in a script. */
export interface PropNames {
	/** Names of the whole object: `props`, and the `...rest` of a destructuring. */
	readonly objects: ReadonlySet<string>
	/** Names of a destructured `defineProps`, each one a prop. */
	readonly aliases: ReadonlySet<string>
	/** Names of the `defineModel` signals: the parent gives their value as a prop. */
	readonly models: ReadonlySet<string>
}

export const takes = (props: PropNames, name: string): boolean => props.objects.has(name) || props.aliases.has(name) || props.models.has(name)

/** Names that neither hold state of the application nor change what they receive. */
export const pureNames: ReadonlySet<string> = new Set([
	...['computed', 'effect', 'untrack', 'signal', 'batch', 'onMounted', 'onCleanup', 'useApi', 'useRpcQuery', 'defineModel', 'defineEmits', 'defineSnippets', 'defineExpose'],
	...['undefined', 'NaN', 'Infinity', 'Promise', 'String', 'Number', 'Boolean', 'BigInt', 'Array', 'Object', 'JSON', 'Math', 'Map', 'Set', 'URL', 'URLSearchParams', 'Date', 'Intl', 'RegExp', 'Symbol', 'encodeURIComponent', 'encodeURI', 'parseInt', 'parseFloat', 'isNaN'],
])

/** Functions of Meeko that read again what they receive, keep it for later or take it as an intended first value. */
export const followingNames: ReadonlySet<string> = new Set([
	...['computed', 'effect', 'untrack', 'signal', 'provide', 'onCleanup', 'defineModel', 'defineEmits', 'defineSnippets', 'defineExpose'],
	...['useApi', 'useRpcQuery', 'useApiMutation', 'useRpcMutation', 'useForm', 'useField', 'useFieldArray', 'useHead', 'useSeoMeta', 'useLeaveGuard', 'useRelativeTime', 'useSocket', 'useSocketClient', 'useStorage', 'useState'],
])

/** Functions whose result follows what they receive: the ones of Meeko and, by convention, any composable. */
export const followsInput = (name: string | undefined): boolean => name !== undefined && (followingNames.has(name) || /^use[A-Z]/.test(name))

/** Composables of Meeko whose state does not come from the code of the project. */
export const meekoState: ReadonlySet<string> = new Set(['useRoute', 'useNavigation', 'useSearchParam', 'useAuth', 'useTheme', 'useI18n', 'useId', 'useLayout', 'useLinkHref', 'useBoundary', 'useElementRef'])

/** Globals of the browser that an effect may change without changing what a request reads. */
export const browserNames: ReadonlySet<string> = new Set(['window', 'document', 'console', 'localStorage', 'sessionStorage', 'location', 'history', 'navigator', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame'])

export const isType = (statement: ts.Statement): boolean => ts.isImportDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)

/** Name that `call` calls directly, as in `computed(...)`. */
export function calleeName(call: ts.CallExpression | ts.NewExpression | undefined): string | undefined {
	const callee = call && unwrap(call.expression)
	return callee && ts.isIdentifier(callee) ? callee.text : undefined
}

/** The value of an initializer, without `await`, assertions or parentheses. */
export function valueOf(expression: ts.Expression): ts.Expression {
	const value = unwrap(expression)
	return ts.isAwaitExpression(value) ? unwrap(value.expression) : value
}

/** `child` seen from the first ancestor that is not a parenthesis or an assertion around it. */
export function outermost(node: ts.Node): ts.Node {
	let current = node
	while (ts.isParenthesizedExpression(current.parent) || ts.isNonNullExpression(current.parent) || ts.isAsExpression(current.parent) || ts.isSatisfiesExpression(current.parent)) current = current.parent
	return current
}

/** The call that receives `node` as an argument, or the constructor. */
export function receiver(node: ts.Node): ts.CallExpression | ts.NewExpression | undefined {
	const value = outermost(node)
	const call = value.parent
	return (ts.isCallExpression(call) || ts.isNewExpression(call)) && call.arguments?.includes(value as ts.Expression) ? call : undefined
}

/** The value that carries `node`: the object, the array or the condition that it is a part of, or itself. */
export function carrier(node: ts.Node): ts.Node {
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
export const isWritten = (node: ts.Node): boolean => ts.isBinaryExpression(node.parent) && node.parent.left === node && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken

/** Names that a statement declares at the top level. */
export function declaredNames(statement: ts.Statement): readonly string[] {
	if (ts.isFunctionDeclaration(statement)) return statement.name ? [statement.name.text] : []
	return ts.isVariableStatement(statement) ? statement.declarationList.declarations.flatMap((declaration) => bindingNames(declaration.name)) : []
}

/** Functions that the script declares at the top level, by name. */
export function localFunctions(file: ts.SourceFile): ReadonlyMap<string, ts.SignatureDeclaration> {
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
export function accessesOf(node: ts.Identifier): { readonly names: readonly string[]; readonly end: ts.Node; readonly called: boolean } {
	const names: string[] = []
	let end = outermost(node)
	while ((ts.isPropertyAccessExpression(end.parent) || ts.isElementAccessExpression(end.parent)) && end.parent.expression === end) {
		names.push(ts.isPropertyAccessExpression(end.parent) ? end.parent.name.text : '')
		end = outermost(end.parent)
	}
	return { names, end, called: ts.isCallExpression(end.parent) && end.parent.expression === end }
}

/** Whether `call` is a method that runs its callback before it returns, such as `ids.map(...)`. */
export function runsAtOnce(call: ts.CallExpression | ts.NewExpression): boolean {
	const callee = unwrap(call.expression)
	return ts.isCallExpression(call) && ts.isPropertyAccessExpression(callee) && callbackMethods.has(callee.name.text)
}
