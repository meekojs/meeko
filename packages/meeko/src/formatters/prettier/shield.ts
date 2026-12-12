import ts from '@typescript/typescript6'

/** Private characters that stand for the ASCII character at the same distance from the first one. */
const shieldedBase = 0xe100
const shielded = /[\uE100-\uE17F]/g

function shield(text: string): string {
	return String.fromCharCode(...Array.from(text, (char) => shieldedBase + char.charCodeAt(0)))
}

/** The source text that {@link shieldExpression} hid. */
export function unshield(code: string): string {
	return code.replace(shielded, (char) => String.fromCharCode(char.charCodeAt(0) - shieldedBase))
}

function isStringPiece(node: ts.Node): boolean {
	return ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)
}

/**
 * The code of a `bind:*` as another plugin can rewrite its strings without breaking it; `undefined`
 * if it has none. {@link unshield} restores what is hidden:
 *
 * - No `"` is left, so the code fits between `"` in an attribute: strings use `'`, and any other `"` is hidden.
 * - The whitespace of a string that touches other text (`'p-4 p-' + size`, `p-${on ? 'a b' : 'c'}`) is
 *   hidden: it may hold a part of a class, and moving it would change the classes. The plugin sees one word.
 */
export function shieldExpression(code: string): string | undefined {
	if (!/["'`]/.test(code) || code.search(shielded) !== -1) return undefined
	const source = ts.createSourceFile('expression.ts', `(${code}\n)`, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
	let result = ''
	let copied = 0
	const visit = (node: ts.Node, joined: boolean): void => {
		if (isStringPiece(node)) {
			// Offsets in `code`, without the opening parenthesis.
			const start = node.getStart(source) - 1
			const end = node.end - 1
			let text = code.slice(start, end)
			if (text.startsWith('"')) text = `'${text.slice(1, -1).replace(/\\[\s\S]|'/g, (match) => (match === "'" ? "\\'" : match))}'`
			result += code.slice(copied, start) + (joined ? text.replace(/[\t\n\f\r ]/g, shield) : text)
			copied = end
			return
		}
		if (ts.isTemplateExpression(node)) {
			visit(node.head, joined)
			let before = node.head.text
			for (const [index, span] of node.templateSpans.entries()) {
				const after = span.literal.text
				const isLast = index === node.templateSpans.length - 1
				const touchesBefore = before ? !/\s$/.test(before) : index > 0
				const touchesAfter = after ? !/^\s/.test(after) : !isLast
				visit(span.expression, joined || touchesBefore || touchesAfter)
				visit(span.literal, joined)
				before = after
			}
			return
		}
		const isConcatenation = ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken
		ts.forEachChild(node, (child) => visit(child, joined || isConcatenation))
	}
	visit(source, false)
	return (result + code.slice(copied)).replaceAll('"', shield)
}
