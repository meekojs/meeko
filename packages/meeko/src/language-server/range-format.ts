import type { FormattingOptions, Range, TextEdit } from 'vscode-languageserver/node'

import { TextDocument } from 'vscode-languageserver-textdocument'

import type { FeatureContext, FormattingEnvironment, MeekoFormatSettings } from './features'

import { formatting } from './features'

// El formato de una selección: Prettier formatea el documento entero y de ese resultado sólo se
// aplican los cambios de línea que caen dentro de la selección. Los dos textos se alinean por su
// contenido (lo que el formateador conserva), no por líneas, y cada cambio quita y añade lo mismo.

/** Cambio entre dos textos: las líneas `[oldStart, oldEnd)` pasan a ser las `[newStart, newEnd)`. */
interface Hunk {
	oldStart: number
	oldEnd: number
	newStart: number
	newEnd: number
}

const lines = (text: string): string[] => text.split(/(?<=\n)/)

/** La puntuación que el formateador puede añadir o quitar: `;`, comas, paréntesis, `|` y comillas. */
const punctuation = /[;,()|"]/g

/** Un texto reducido a lo que el formateador no cambia, con sus líneas como referencia. */
interface Outline {
	/** Los caracteres que ni son espacios ni puntuación, seguidos. */
	readonly content: string
	/** Cuántos de ellos hay antes de cada línea. */
	readonly counts: readonly number[]
	/** La puntuación que va desde el principio de cada línea hasta el siguiente carácter de `content`. */
	readonly leading: readonly string[]
}

function outline(text: string): Outline {
	// La `/` de `<br />` la pone el formateador; las comillas, sean cuales sean, son la misma.
	const unified = text.replace(/\/(?=\s*>)/g, ' ').replace(/['`]/g, '"')
	// Y los números los escribe a su manera: `.5` pasa a `0.5` y `1.50` a `1.5`.
	const numbers = unified
		.replace(/(?<![\w.])0+(?=\.\d)/g, '')
		.replace(/(\.\d*?)0+(?!\d)/g, '$1')
		.replace(/(\d)\.(?!\d)/g, '$1')
	const written = lines(numbers).map((line) => line.replace(/\s+/g, ''))
	const parts = written.map((line) => line.replace(punctuation, ''))
	const counts = [0]
	for (const part of parts) counts.push(counts.at(-1)! + part.length)
	const leading = new Array<string>(written.length + 1).fill('')
	for (let index = written.length - 1; index >= 0; index--) {
		const first = parts[index]![0]
		leading[index] = first === undefined ? written[index]! + leading[index + 1]! : written[index]!.slice(0, written[index]!.indexOf(first))
	}
	return { content: parts.join(''), counts, leading }
}

/** Caracteres que se comparan para volver a emparejar dos textos tras una diferencia. */
const anchorLength = 8
/** Lo más lejos que se busca ese punto. */
const resyncDistance = 512

/** La posición en `after` de cada carácter de `before`; -1 en los que no tienen pareja. */
function correspondence(before: string, after: string): Int32Array {
	const found = new Int32Array(before.length).fill(-1)
	let left = 0
	let right = 0
	const resync = (): boolean => {
		for (let distance = 1; distance <= resyncDistance; distance++) {
			for (let skipped = 0; skipped <= distance; skipped++) {
				const anchor = before.slice(left + skipped, left + skipped + anchorLength)
				if (anchor && after.startsWith(anchor, right + distance - skipped)) {
					left += skipped
					right += distance - skipped
					return true
				}
			}
		}
		return false
	}
	while (left < before.length && right < after.length) {
		if (before[left] === after[right]) found[left++] = right++
		else if (!resync()) break
	}
	return found
}

/**
 * Los puntos, como parejas de líneas, por los que se pueden partir los dos textos: antes de ambas
 * hay el mismo contenido y la puntuación no ha pasado de un lado al otro (el `;` que protege una
 * línea, una coma que sube a la anterior).
 */
function cutPoints(before: Outline, after: Outline): Array<readonly [number, number]> {
	const positions = correspondence(before.content, after.content)
	const targets = new Map<number, { first: number; last: number }>()
	after.counts.forEach((count, line) => {
		const run = targets.get(count)
		if (run) run.last = line
		else targets.set(count, { first: line, last: line })
	})
	const cuts: Array<readonly [number, number]> = [[0, 0]]
	const add = (oldLine: number, newLine: number): void => {
		const [lastOld, lastNew] = cuts.at(-1)!
		if (oldLine >= lastOld && newLine >= lastNew && (oldLine > lastOld || newLine > lastNew)) cuts.push([oldLine, newLine])
	}
	for (let first = 0, line = 0; line < before.counts.length; line++) {
		const count = before.counts[line]!
		if (before.counts[line + 1] === count) continue
		const position = count === 0 ? 0 : positions[count - 1]! + 1
		const target = count === 0 || position > 0 ? targets.get(position) : undefined
		if (target) {
			// Las líneas sin contenido (en blanco, `);`) quedan entre los dos cortes.
			if (before.leading[first] === after.leading[target.first]) add(first, target.first)
			if (before.leading[line] === after.leading[target.last]) add(line, target.last)
		}
		first = line + 1
	}
	add(before.counts.length - 1, after.counts.length - 1)
	return cuts
}

/**
 * Lo que un cambio añade (positivo) o quita (negativo) de cada carácter del contenido y, en `(`,
 * de los paréntesis que quedan abiertos.
 */
type Difference = ReadonlyMap<string, number>

function difference(removed: string, added: string): Difference {
	const found = new Map<string, number>()
	const count = (character: string, sign: number): void => void found.set(character, (found.get(character) ?? 0) + sign)
	for (const [text, sign] of [
		[removed, -1],
		[added, 1],
	] as const) {
		for (const character of outline(text).content) count(character, sign)
		for (const parenthesis of text.match(/[()]/g) ?? []) count('(', parenthesis === '(' ? sign : -sign)
	}
	return found
}

/** Para cada punto entre cambios, el siguiente en el que el balance acumulado vuelve a ser el mismo. */
function nextBalanced(differences: readonly Difference[]): Array<number | undefined> {
	const total = new Map<string, number>()
	const balance = (): string => JSON.stringify([...total].sort())
	const balances = [balance()]
	for (const changes of differences) {
		for (const [character, count] of changes) {
			const sum = (total.get(character) ?? 0) + count
			if (sum) total.set(character, sum)
			else total.delete(character)
		}
		balances.push(balance())
	}
	const seen = new Map<string, number>()
	const next = new Array<number | undefined>(balances.length)
	for (let index = balances.length - 1; index >= 0; index--) {
		next[index] = seen.get(balances[index]!)
		seen.set(balances[index]!, index)
	}
	return next
}

/**
 * Une cada cambio con los siguientes hasta que lo quitado y lo añadido coinciden (el contenido y los
 * paréntesis: `return (` … `);` o una línea que cambia de sitio). Lo que no cuadra se descarta, así
 * que aplicar cualquiera de los grupos no pierde ni duplica texto.
 */
function balancedGroups(hunks: readonly Hunk[], differences: readonly Difference[]): Hunk[] {
	const next = nextBalanced(differences)
	const groups: Hunk[] = []
	for (let first = 0; first < hunks.length; first++) {
		const end = next[first]
		// Un cambio que cierra más paréntesis de los que abre es la cola de otro: no empieza un grupo.
		if (end === undefined || (differences[first]!.get('(') ?? 0) < 0) continue
		groups.push({ oldStart: hunks[first]!.oldStart, oldEnd: hunks[end - 1]!.oldEnd, newStart: hunks[first]!.newStart, newEnd: hunks[end - 1]!.newEnd })
		first = end - 1
	}
	return groups
}

/** Los cambios de líneas que se pueden aplicar cada uno por su cuenta. */
function lineChanges(source: string, formatted: string): Hunk[] {
	const before = lines(source)
	const after = lines(formatted)
	const cuts = cutPoints(outline(source), outline(formatted))
	const hunks: Hunk[] = []
	const differences: Difference[] = []
	for (let index = 1; index < cuts.length; index++) {
		const [oldStart, newStart] = cuts[index - 1]!
		const [oldEnd, newEnd] = cuts[index]!
		const removed = before.slice(oldStart, oldEnd).join('')
		const added = after.slice(newStart, newEnd).join('')
		if (removed === added) continue
		hunks.push({ oldStart, oldEnd, newStart, newEnd })
		differences.push(difference(removed, added))
	}
	return balancedGroups(hunks, differences)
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
	return lineChanges(source, formatted)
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
