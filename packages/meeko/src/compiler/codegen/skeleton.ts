import ts from '@typescript/typescript6'

import { REGION_END_HTML, regionStart } from '../../shared/hydration-markers'

/**
 * What a skeleton needs to know of the bindings of a block (a branch of `if:when` or a row of
 * `each:of`): only the bindings that can write their initial value into a skeleton qualify.
 */
export interface SkeletonBindings {
	readonly texts: readonly unknown[]
	readonly contents: ReadonlyArray<{ readonly element?: number; readonly whole?: true }>
	readonly htmls: readonly unknown[]
	readonly refs: readonly unknown[]
	readonly components: readonly unknown[]
	readonly models: readonly unknown[]
	readonly renders: readonly unknown[]
	readonly regions: ReadonlyArray<{ readonly kind: string }>
	readonly spreads: readonly unknown[]
	readonly tags: readonly unknown[]
	readonly dynamics: readonly unknown[]
}

/** Elements whose parsing or content differs from the text a binding would write into them. */
const excludedElements = /<(?:pre|listing|textarea|title|script|style|xmp|iframe|noembed|noframes|noscript|plaintext|template|select|option|selectedcontent)[\s/>]/i

/** Stands for a dynamic text while folding; never part of a template's HTML. */
const hole = '\u0000'

function escapeHtml(value: string): string {
	return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function runtimeCall(node: ts.CallExpression): string | undefined {
	const callee = node.expression
	if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression) || callee.expression.text !== '__meeko') return undefined
	return callee.name.text
}

function literalText(node: ts.Expression): string | undefined {
	return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : undefined
}

function regionId(node: ts.CallExpression): number | undefined {
	const first = node.arguments[0]
	return first && ts.isNumericLiteral(first) ? Number(first.text) : undefined
}

/** The HTML of `node` with every dynamic text as {@link hole}, or `undefined` if it has other dynamic parts. */
function fold(node: ts.Expression): string | undefined {
	while (ts.isParenthesizedExpression(node)) node = node.expression
	const literal = literalText(node)
	if (literal !== undefined) return literal
	if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
		const left = fold(node.left)
		const right = left === undefined ? undefined : fold(node.right)
		return right === undefined ? undefined : left! + right
	}
	if (!ts.isCallExpression(node)) return undefined
	const name = runtimeCall(node)
	if (name === 'escapeHtml' && node.arguments.length === 1) {
		const text = literalText(node.arguments[0]!)
		return text === undefined ? hole : escapeHtml(text)
	}
	// A bound attribute: its binding writes it.
	if (name === 'renderAttribute') return ''
	// A nested condition or list: an empty region, which its own binding fills.
	if (name === 'renderIf' || name === 'renderFor') {
		const id = regionId(node)
		return id === undefined ? undefined : `<!--${regionStart(name === 'renderIf' ? 'if' : 'for', id)}-->${REGION_END_HTML}`
	}
	return undefined
}

/**
 * The skeleton of a block for a mount in the browser (since 1.16): its HTML without values, which
 * the runtime parses once and clones on every mount instead of rendering and parsing the HTML of
 * each one. Each dynamic text keeps a one-space text node, which its binding overwrites; bound
 * attributes and nested regions are left out, and their bindings write or fill them.
 *
 * `undefined` when the block needs its rendered HTML: a component, a snippet, `html`, a ref, a
 * model, a spread, a dynamic tag, a teleport, `load:lazy`, or an element that parses its text differently.
 */
export function blockSkeleton(render: string, bindings: SkeletonBindings): string | undefined {
	if (bindings.htmls.length || bindings.refs.length || bindings.components.length || bindings.models.length || bindings.renders.length || bindings.spreads.length || bindings.tags.length || bindings.dynamics.length) return undefined
	if (bindings.contents.some((content) => content.element === undefined || !content.whole)) return undefined
	if (bindings.regions.some((region) => region.kind !== 'condition' && region.kind !== 'list')) return undefined
	const file = ts.createSourceFile('skeleton.ts', `(${render})`, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
	const statement = file.statements[0]
	if (file.statements.length !== 1 || !statement || !ts.isExpressionStatement(statement)) return undefined
	const html = fold(statement.expression)
	if (html === undefined || excludedElements.test(html)) return undefined
	const parts = html.split(hole)
	// A dynamic text is the whole content of a text region or of its element, between two tags.
	for (let index = 1; index < parts.length; index++) {
		if (!parts[index - 1]!.endsWith('>') || !parts[index]!.startsWith('<')) return undefined
	}
	return parts.join(' ')
}
