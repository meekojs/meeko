import type { Doc } from 'prettier'

/** Nodo ESTree con lo que necesita la regla: posiciones, subnodos y tipos de argumentos. */
interface ExpressionNode {
	readonly type: string
	readonly range?: readonly [number, number]
	readonly start?: number
	readonly end?: number
	readonly test?: ExpressionNode
	readonly callee?: ExpressionNode
	readonly object?: ExpressionNode
	readonly expression?: ExpressionNode
	readonly arguments?: readonly ExpressionNode[]
	readonly typeArguments?: ExpressionNode
	readonly typeParameters?: ExpressionNode
}

type GroupDoc = Extract<Doc, { type: 'group' }>

const endOf = (node: ExpressionNode): number | undefined => node.range?.[1] ?? node.end

/**
 * Si entre `from` y el primer carácter que no es espacio, comentario ni uno de `skipped` hay un
 * salto de línea. Un comentario de línea cuenta como salto, porque acaba en uno.
 */
function hasBreakBefore(text: string, from: number, skipped: string): boolean {
	let index = from
	while (index < text.length) {
		const char = text[index]!
		if (char === '\n' || char === '\r') return true
		if (/\s/.test(char) || skipped.includes(char)) index += 1
		else if (text.startsWith('//', index)) return true
		else if (text.startsWith('/*', index)) {
			const close = text.indexOf('*/', index + 2)
			if (close < 0) return false
			if (text.slice(index, close).includes('\n')) return true
			index = close + 2
		} else return false
	}
	return false
}

/** Posición siguiente al primer `(` tras `from`, saltando espacios, comentarios, `)` y el `?.` de una llamada opcional. */
function afterOpeningParenthesis(text: string, from: number): number | undefined {
	let index = from
	while (index < text.length) {
		const char = text[index]!
		if (char === '(') return index + 1
		if (/\s/.test(char) || char === ')' || char === '?' || char === '.') index += 1
		else if (text.startsWith('//', index)) {
			const newline = text.indexOf('\n', index)
			index = newline < 0 ? text.length : newline + 1
		} else if (text.startsWith('/*', index)) {
			const close = text.indexOf('*/', index + 2)
			if (close < 0) return undefined
			index = close + 2
		} else return undefined
	}
	return undefined
}

/** Cabeza de una cadena `a.b().c`: baja por `callee`, `object` y los operadores `!` y `as` hasta el primer elemento. */
function chainHead(node: ExpressionNode): ExpressionNode {
	let current = node
	for (;;) {
		const next = current.type === 'CallExpression' ? current.callee : current.type === 'MemberExpression' ? current.object : current.type === 'TSNonNullExpression' ? current.expression : undefined
		if (!next) return current
		current = next
	}
}

/** Si el código parte la línea antes del primer `.` (o `?.`) de la cadena de métodos. */
function breaksBeforeFirstDot(node: ExpressionNode, text: string): boolean {
	const head = chainHead(node)
	const end = endOf(head)
	return head !== node && end !== undefined && hasBreakBefore(text, end, ')!')
}

/** Si el código parte la línea entre el `(` de la llamada y su primer argumento. */
function breaksBeforeFirstArgument(node: ExpressionNode, text: string): boolean {
	const callee = node.callee
	if (!callee || !node.arguments?.length) return false
	const from = endOf(node.typeArguments ?? node.typeParameters ?? callee)
	const open = from === undefined ? undefined : afterOpeningParenthesis(text, from)
	return open !== undefined && hasBreakBefore(text, open, '')
}

/** Si el código parte la línea entre el test del ternario y su `?`. */
function breaksBeforeQuestionMark(node: ExpressionNode, text: string): boolean {
	const end = node.test ? endOf(node.test) : undefined
	return end !== undefined && hasBreakBefore(text, end, ')')
}

const isMemberChainLabel = (label: unknown): boolean => label === 'member-chain' || (typeof label === 'object' && label !== null && (label as { memberChain?: unknown }).memberChain === true)

/** El `group(["(", indent([...]), softline, ")"])` que imprime `printCallArguments` de Prettier. */
function isArgumentsGroup(doc: GroupDoc): boolean {
	const { contents } = doc
	return Array.isArray(contents) && contents[0] === '(' && contents.at(-1) === ')'
}

/**
 * Devuelve el doc con roto el primer grupo que cumple `matches`, o `undefined` si no hay. Recorre sólo
 * concatenaciones y etiquetas; con `fromEnd` mira los elementos desde el último. Con `entering`
 * entra también en los grupos que no cumplen (el envoltorio de una cadena de métodos).
 */
function breakGroup(doc: Doc, matches: (group: GroupDoc) => boolean, fromEnd: boolean, entering: boolean): Doc | undefined {
	if (Array.isArray(doc)) {
		const indexes = [...doc.keys()]
		for (const index of fromEnd ? indexes.reverse() : indexes) {
			const item = doc[index] as Doc
			const broken = breakGroup(item, matches, fromEnd, entering)
			if (broken === undefined) continue
			const copy = [...doc]
			copy[index] = broken
			return copy
		}
		return undefined
	}
	if (typeof doc !== 'object' || doc === null) return undefined
	if (doc.type === 'label') {
		const broken = breakGroup(doc.contents, matches, fromEnd, entering)
		return broken === undefined ? undefined : { ...doc, contents: broken }
	}
	if (doc.type !== 'group') return undefined
	if (matches(doc)) return doc.break === true ? doc : { ...doc, break: true }
	if (!entering || doc.expandedStates) return undefined
	const broken = breakGroup(doc.contents, matches, fromEnd, entering)
	return broken === undefined ? undefined : { ...doc, contents: broken }
}

/** La cadena de métodos de Prettier: la etiqueta `member-chain` o el grupo con estados expandidos que contiene. */
function breakMemberChain(doc: Doc): Doc | undefined {
	if (Array.isArray(doc)) {
		for (const [index, item] of doc.entries()) {
			const broken = breakMemberChain(item as Doc)
			if (broken === undefined) continue
			const copy = [...doc]
			copy[index] = broken
			return copy
		}
		return undefined
	}
	if (typeof doc !== 'object' || doc === null || doc.type !== 'label') return undefined
	if (!isMemberChainLabel(doc.label)) return breakMemberChain(doc.contents)
	// `printMemberChain` returns `[breakParent?, conditionalGroup([oneLine, expanded])]`: breaking that group prints the expanded form.
	const broken = breakGroup(doc.contents, (group) => group.expandedStates !== undefined, false, false)
	return broken === undefined ? undefined : { ...doc, contents: broken }
}

/**
 * Regla de `meekoPreserveExpressionBreaks`: conserva partida una expresión que el autor partió. Un
 * ternario con salto antes de su `?`, una cadena de métodos con salto antes de su primer `.` y una
 * llamada con salto antes de su primer argumento se imprimen partidos, como el resto de la
 * expresión aunque quepa en una línea. Devuelve el mismo doc si no hay nada que conservar o si
 * Prettier no ofrece una forma partida (una cadena corta que sólo admite una línea).
 */
export function preserveExpressionBreaks(node: ExpressionNode, doc: Doc, text: string): Doc {
	if (node.type === 'ConditionalExpression') return breaksBeforeQuestionMark(node, text) ? (breakGroup(doc, () => true, false, false) ?? doc) : doc
	if (node.type !== 'CallExpression' && node.type !== 'NewExpression') return doc
	if (node.type === 'CallExpression' && node.callee?.type === 'MemberExpression' && breaksBeforeFirstDot(node, text)) {
		const chain = breakMemberChain(doc)
		if (chain) return chain
	}
	return breaksBeforeFirstArgument(node, text) ? (breakGroup(doc, isArgumentsGroup, true, true) ?? doc) : doc
}
