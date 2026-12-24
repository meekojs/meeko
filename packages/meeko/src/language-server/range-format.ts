import type { FormattingOptions, Range, TextEdit } from 'vscode-languageserver/node'

import { TextDocument } from 'vscode-languageserver-textdocument'

import type { FeatureContext, FormattingEnvironment, MeekoFormatSettings } from './features'

import { formatting } from './features'

// El formato de una selección: Prettier formatea el documento entero y de ese resultado sólo se
// aplican los cambios de línea que caen dentro de la selección.

/** Cambio entre dos textos: las líneas `[oldStart, oldEnd)` pasan a ser las `[newStart, newEnd)`. */
interface Hunk {
	oldStart: number
	oldEnd: number
	newStart: number
	newEnd: number
}

const lines = (text: string): string[] => text.split(/(?<=\n)/)

/**
 * Lo que identifica una línea aunque el formateador le cambie la indentación, los espacios, las
 * comillas, los paréntesis o la puntuación final.
 */
function significant(line: string): string {
	return line
		.replace(/\s+/g, '')
		.replaceAll('/>', '>')
		.replace(/['`]/g, '"')
		.replace(/[;,()]/g, '')
}

const lineKey = (line: string): string => significant(line) || line.trim()

/** Las parejas de líneas que se corresponden (subsecuencia común más larga; las idénticas pesan más). */
function matchingLines(before: readonly string[], after: readonly string[]): Array<readonly [number, number]> {
	let head = 0
	while (head < before.length && head < after.length && before[head] === after[head]) head++
	let tail = 0
	while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++
	const rows = before.length - head - tail
	const columns = after.length - head - tail
	const beforeKeys = before.slice(head, head + rows).map(lineKey)
	const afterKeys = after.slice(head, head + columns).map(lineKey)
	const weight = (row: number, column: number): number => (before[head + row] === after[head + column] ? 2 : beforeKeys[row] === afterKeys[column] ? 1 : 0)
	const width = columns + 1
	const best = new Uint32Array((rows + 1) * width)
	for (let row = rows - 1; row >= 0; row--) {
		for (let column = columns - 1; column >= 0; column--) {
			const own = weight(row, column)
			best[row * width + column] = Math.max(own ? own + best[(row + 1) * width + column + 1]! : 0, best[(row + 1) * width + column]!, best[row * width + column + 1]!)
		}
	}
	const pairs: Array<readonly [number, number]> = []
	for (let index = 0; index < head; index++) pairs.push([index, index])
	for (let row = 0, column = 0; row < rows && column < columns;) {
		const own = weight(row, column)
		if (own && best[row * width + column] === own + best[(row + 1) * width + column + 1]!) pairs.push([head + row++, head + column++])
		else if (best[(row + 1) * width + column]! >= best[row * width + column + 1]!) row++
		else column++
	}
	for (let index = tail; index > 0; index--) pairs.push([before.length - index, after.length - index])
	return pairs
}

/**
 * Parte un bloque sin líneas correspondidas donde ambos lados han escrito lo mismo: dos etiquetas
 * seguidas que el formateador reparte en varias líneas son dos cambios, no uno.
 */
function splitHunk(hunk: Hunk, before: readonly string[], after: readonly string[]): Hunk[] {
	const parts: Hunk[] = []
	let { oldStart, newStart } = hunk
	let oldLine = oldStart
	let newLine = newStart
	let removed = ''
	let added = ''
	while (oldLine < hunk.oldEnd && newLine < hunk.newEnd) {
		if (removed.length <= added.length) removed += significant(before[oldLine++]!)
		else added += significant(after[newLine++]!)
		if (removed && removed === added && oldLine < hunk.oldEnd && newLine < hunk.newEnd) {
			parts.push({ oldStart, oldEnd: oldLine, newStart, newEnd: newLine })
			oldStart = oldLine
			newStart = newLine
			removed = added = ''
		}
	}
	return [...parts, { oldStart, oldEnd: hunk.oldEnd, newStart, newEnd: hunk.newEnd }]
}

/** Un cambio por línea correspondida que difiere y los de cada bloque sin correspondencia. */
function lineHunks(before: readonly string[], after: readonly string[]): Hunk[] {
	const hunks: Hunk[] = []
	let oldStart = 0
	let newStart = 0
	for (const [oldLine, newLine] of [...matchingLines(before, after), [before.length, after.length] as const]) {
		if (oldLine > oldStart || newLine > newStart) hunks.push(...splitHunk({ oldStart, oldEnd: oldLine, newStart, newEnd: newLine }, before, after))
		if (oldLine < before.length && before[oldLine] !== after[newLine]) hunks.push({ oldStart: oldLine, oldEnd: oldLine + 1, newStart: newLine, newEnd: newLine + 1 })
		oldStart = oldLine + 1
		newStart = newLine + 1
	}
	return hunks
}

const brackets = ['()', '[]', '{}'] as const

/** Cuántos paréntesis, corchetes y llaves abre de más un texto. */
function openBrackets(text: string): number[] {
	return brackets.map(([open, close]) => text.split(open!).length - text.split(close!).length)
}

/**
 * Une los cambios que no se pueden aplicar por separado: los paréntesis o llaves que el formateador
 * abre en uno y cierra en otro, y el `;` que protege una línea cuando quita el de la anterior.
 */
function inseparableHunks(hunks: readonly Hunk[], before: readonly string[], after: readonly string[]): Hunk[] {
	const groups: Hunk[] = []
	let pending: Hunk | undefined
	let balance = [0, 0, 0]
	for (const hunk of hunks) {
		const added = after.slice(hunk.newStart, hunk.newEnd)
		const guarded = added.some((line) => line.trimStart().startsWith(';'))
		// El `;` sólo protege de la línea anterior: se une al cambio que acaba justo antes.
		const previous = groups.at(-1)
		const follows = previous !== undefined && before.slice(previous.oldEnd, hunk.oldStart).every((line) => !line.trim())
		pending ??= guarded && follows ? groups.pop()! : { ...hunk }
		pending.oldEnd = hunk.oldEnd
		pending.newEnd = hunk.newEnd
		const removed = openBrackets(before.slice(hunk.oldStart, hunk.oldEnd).join(''))
		balance = openBrackets(added.join('')).map((count, index) => balance[index]! + count - removed[index]!)
		if (balance.every((count) => count === 0)) {
			groups.push(pending)
			pending = undefined
		}
	}
	return pending ? [...groups, pending] : groups
}

/**
 * Las ediciones que llevan `document` hacia `formatted` sin salir de las líneas de `range`. Un
 * cambio que sobrepasa la selección se descarta entero.
 */
export function editsWithin(document: TextDocument, formatted: string, range: Range): TextEdit[] {
	const source = document.getText()
	const before = lines(source)
	const after = lines(formatted)
	const offsets = [0]
	for (const line of before) offsets.push(offsets.at(-1)! + line.length)
	const first = range.start.line
	// Una selección que acaba al principio de una línea no la incluye.
	const last = range.end.character === 0 && range.end.line > first ? range.end.line - 1 : range.end.line
	const selected = ({ oldStart, oldEnd }: Hunk): boolean => {
		if (oldEnd > oldStart) return oldStart >= first && oldEnd <= last + 1
		// Líneas nuevas: entre dos seleccionadas, o en el extremo del archivo que la selección alcanza.
		return (oldStart > first || first === 0) && (oldStart <= last || (oldStart === before.length && last >= before.length - 1))
	}
	return inseparableHunks(lineHunks(before, after), before, after)
		.filter(selected)
		.map((hunk) => ({ range: { start: document.positionAt(offsets[hunk.oldStart]!), end: document.positionAt(offsets[hunk.oldEnd]!) }, newText: after.slice(hunk.newStart, hunk.newEnd).join('') }))
}

/**
 * `textDocument/rangeFormatting`: el formato del documento (`formatting`), limitado a la selección.
 * Un archivo que no compila no devuelve ediciones.
 */
export async function rangeFormatting(context: FeatureContext, range: Range, options: FormattingOptions, settings: MeekoFormatSettings = {}, environment: FormattingEnvironment = {}): Promise<TextEdit[]> {
	const edits = await formatting(context, options, settings, environment)
	return edits.length ? editsWithin(context.document, TextDocument.applyEdits(context.document, edits), range) : []
}
