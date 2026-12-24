import type { FormattingOptions, Range, TextEdit } from 'vscode-languageserver/node'

import ts from '@typescript/typescript6'
import postcss from 'postcss'
import { TextDocument } from 'vscode-languageserver-textdocument'

import type { TemplateNode } from '../compiler/parser/template'
import type { FeatureContext, FormattingEnvironment, MeekoFormatSettings } from './features'

import { scanInterpolations } from '../compiler/parser/interpolation'
import { attributeValueStart, isCustomElementTag, parseTemplate, templateElements } from '../compiler/parser/template'
import { formatting, sections } from './features'

// El formato de una selección: Prettier formatea el documento entero y de ese resultado sólo se
// aplican los cambios de línea que caen dentro de la selección. Los dos textos se alinean por su
// contenido (lo que el formateador conserva), no por líneas, y cada cambio quita y añade lo mismo.
// Si el archivo sangra de otra forma, las líneas formateadas toman antes la sangría de su entorno.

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
	// La `/` de `<br />` la pone el formateador; las comillas, sean cuales sean y con o sin escape, son la misma.
	const unified = text
		.replace(/\/(?=\s*>)/g, ' ')
		.replace(/\\[\s\S]/g, (escape) => (/['"`]/.test(escape) ? '"' : escape))
		.replace(/['`]|&(?:quot|apos);/g, '"')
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
function cutPoints(before: Outline, after: Outline, positions: Int32Array): Array<readonly [number, number]> {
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

/** La línea de `after` que empieza por el mismo carácter que cada línea de `before`; -1 si no hay ninguna. */
function pairedLines(before: Outline, after: Outline, positions: Int32Array): Int32Array {
	const starts = new Map<number, number>()
	for (let line = 0; line + 1 < after.counts.length; line++) if (after.counts[line + 1]! > after.counts[line]!) starts.set(after.counts[line]!, line)
	return Int32Array.from({ length: before.counts.length - 1 }, (_, line) => {
		const count = before.counts[line]!
		return (before.counts[line + 1]! > count ? starts.get(positions[count]!) : undefined) ?? -1
	})
}

const indentOf = (line: string): string => /^[ \t]*/.exec(line)![0]

/** Lo hondo que queda una sangría; la alineación con espacios tras los tabuladores no llega a un nivel más. */
const depthOf = (indent: string): number => indent.length + 1000 * (indent.lastIndexOf('\t') + 1)

/** `[inicio, fin)` de un texto cuyos espacios significan algo: una línea que empieza dentro no se mueve. */
type Verbatim = readonly [start: number, end: number]

/** Las cadenas de varias líneas y los comentarios de un código TypeScript que empieza en `offset`. */
function verbatimCode(code: string, offset: number): Verbatim[] {
	if (!/[`\\]|\/\*|prettier-ignore/.test(code)) return []
	const file = ts.createSourceFile('code.ts', code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS)
	const strings: Verbatim[] = []
	const ignored: Verbatim[] = []
	const visit = (node: ts.Node): void => {
		if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node) || ts.isRegularExpressionLiteral(node)) strings.push([node.getStart(file), node.end])
		else {
			if (code.slice(node.pos, node.getStart(file)).includes('prettier-ignore')) ignored.push([node.getStart(file), node.end])
			ts.forEachChild(node, visit)
		}
	}
	visit(file)
	const comments: Verbatim[] = []
	const pattern = /\/\/.*|\/\*[\s\S]*?\*\//g
	let next = 0
	for (let match = pattern.exec(code); match; match = pattern.exec(code)) {
		while (next < strings.length && strings[next]![1] <= match.index) next++
		const string = strings[next]
		if (string && string[0] <= match.index) pattern.lastIndex = string[1]
		// El formateador sólo alinea los comentarios cuyas líneas empiezan todas por `*`.
		else if (!/^\/\*.*(?:\n[ \t]*\*.*)*$/.test(match[0])) comments.push([match.index, match.index + match[0].length])
	}
	return [...strings, ...ignored, ...comments].map(([start, end]) => [offset + start, offset + end])
}

const preformatted = new Set(['pre', 'listing', 'textarea'])

/** Si el valor de un atributo es una expresión, donde los espacios no cuentan. */
function isExpression({ tagName = '' }: TemplateNode, name: string): boolean {
	return /^(?:bind|on|model):|^(?:if|else-if|if:when|each:of|each:key)$/.test(name) || (/^(?:bind|model|html)$/.test(name) && !isCustomElementTag(tagName))
}

function verbatimTemplate(source: string, root: TemplateNode, contentStart: number): Verbatim[] {
	const found: Verbatim[] = []
	const visit = (node: TemplateNode): void => {
		const children = [...(node.childNodes ?? []), ...(node.content?.childNodes ?? [])]
		for (const [index, child] of children.entries()) {
			if (child.nodeName === '#comment') {
				found.push([child.start, child.end])
				const next = /^<!--\s*prettier-ignore\s*-->/.test(source.slice(child.start, child.end)) ? children.slice(index + 1).find(({ nodeName }) => nodeName !== '#text') : undefined
				if (next) found.push([next.start, next.end])
			} else if (child.nodeName === '#text') {
				for (const { expression, expressionStart } of scanInterpolations(source.slice(child.start, child.end)).segments) if (expression?.includes('\n')) found.push(...verbatimCode(`(${expression}\n)`, child.start + expressionStart - 1))
			}
		}
	}
	visit(root)
	for (const node of templateElements(root)) {
		visit(node)
		const { startTag, endTag } = node.sourceCodeLocation ?? {}
		// La sangría de `</pre>` también es contenido.
		if (preformatted.has(node.tagName ?? '') && startTag && endTag) found.push([contentStart + startTag.endOffset, contentStart + endTag.startOffset + 1])
		for (const attribute of node.attrs ?? []) {
			const start = attribute.value.includes('\n') ? attributeValueStart(source, attribute) : undefined
			if (start === undefined) continue
			if (isExpression(node, attribute.name)) found.push(...verbatimCode(`(${source.slice(start, attribute.end - 1)}\n)`, start - 1))
			else found.push([start, attribute.end])
		}
	}
	return found
}

/** Los comentarios, las cadenas y lo que el formateador ignora de una hoja de estilos. */
function verbatimStyle(css: string, offset: number): Verbatim[] {
	const found = [...css.matchAll(/\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'/g)].map((match): Verbatim => [offset + match.index, offset + match.index + match[0].length])
	if (css.includes('prettier-ignore')) {
		postcss.parse(css).walkComments((comment) => {
			const { start, end } = (comment.text === 'prettier-ignore' && comment.next()?.source) || {}
			if (start && end) found.push([offset + start.offset, offset + end.offset])
		})
	}
	return found
}

/** De cada línea de un `.meeko`, la sección que la contiene (-1 en las etiquetas de sección) y si no se puede mover. */
interface Layout {
	readonly section: Int32Array
	readonly fixed: readonly boolean[]
}

function layoutOf(text: string, written: readonly string[]): Layout {
	const document = sections(text, 'anonymous.meeko')
	const verbatim: Verbatim[] = []
	let end = 0
	for (const section of document) {
		// Entre las secciones sólo hay comentarios; el que ignora una sección la deja como está.
		const between = text.slice(end, section.start)
		verbatim.push([end, section.start])
		end = section.end
		if (between.includes('prettier-ignore')) verbatim.push([section.start, section.end])
		else if (section.name === 'template') verbatim.push(...verbatimTemplate(text, parseTemplate(text, section, 'anonymous.meeko'), section.contentStart))
		else if (section.name === 'style') verbatim.push(...verbatimStyle(section.content, section.contentStart))
		else verbatim.push(...verbatimCode(section.content, section.contentStart))
	}
	verbatim.sort((left, right) => left[0] - right[0])
	const fixed: boolean[] = []
	const section = new Int32Array(written.length).fill(-1)
	let start = 0
	let next = 0
	let covered = 0
	written.forEach((line, index) => {
		while (next < verbatim.length && verbatim[next]![0] < start) covered = Math.max(covered, verbatim[next++]![1])
		fixed.push(covered > start)
		const first = start + indentOf(line).length
		section[index] = document.findIndex(({ contentStart, contentEnd }) => first >= contentStart && first < contentEnd)
		start += line.length
	})
	return { section, fixed }
}

/** Líneas del texto formateado con la misma sangría y el mismo contenedor. */
interface Block {
	readonly indent: string
	readonly parent: Block | undefined
	readonly section: number
	/** Cuántas de sus líneas fuera de la selección tienen cada sangría en el archivo. */
	readonly written: Map<string, number>
	/** La sangría que toman sus líneas. */
	target: string
}

/** Lo que más se repite; en un empate, `preferred` si está y, si no, lo primero. */
function mostCommon(counts: ReadonlyMap<string, number>, preferred?: string): string | undefined {
	let found: string | undefined
	for (const [value, count] of counts) if (found === undefined || count > counts.get(found)! || (count === counts.get(found) && value === preferred)) found = value
	return found
}

const add = <T>(counts: Map<T, number>, value: T, count = 1): void => void counts.set(value, (counts.get(value) ?? 0) + count)

/** El espacio que el formateador pone antes de cada `*` de un comentario. */
const commentAlignment = ' '

/** La sangría que `block` añade a la de su contenedor, según `indent`. */
function step(block: Block, indent: (block: Block) => string | undefined): string | undefined {
	const outer = block.parent && indent(block.parent)
	const inner = indent(block)
	return outer !== undefined && inner?.startsWith(outer) ? inner.slice(outer.length) : undefined
}

/**
 * Las líneas de `after` con la sangría que les corresponde en el archivo. En una sección que sangra
 * como el formateador, la suya. En las demás, un bloque toma la de sus líneas que quedan fuera de la
 * selección; si no hay ninguna, la de su contenedor más los niveles que los separan, con la unidad
 * del archivo (`editorUnit` si ninguna línea la enseña). `pairs` da la línea de `after` de cada una de `before`.
 */
function inSurroundings(before: readonly string[], after: readonly string[], pairs: Int32Array, isSelected: (line: number) => boolean, editorUnit?: string): readonly string[] {
	const outside = [...pairs.keys()].filter((line) => pairs[line]! >= 0 && !isSelected(line))
	if (outside.every((line) => indentOf(before[line]!) === indentOf(after[pairs[line]!]!))) return after
	let layout: Layout
	try {
		layout = layoutOf(after.join(''), after)
	} catch {
		// Sin saber qué no se puede mover, no se mueve nada.
		return after
	}
	const { section, fixed } = layout
	const blocks: Block[] = []
	let current: Block | undefined
	const blockOf = after.map((line, index): Block | undefined => {
		if (fixed[index] || !line.trim()) return undefined
		const indent = indentOf(line)
		let parent = section[index]! < 0 ? undefined : current
		while (parent && parent.section >= 0 && depthOf(parent.indent) > depthOf(indent)) parent = parent.parent
		if (parent && parent.section >= 0 && parent.indent === indent) return (current = parent)
		current = { indent, parent, section: section[index]!, written: new Map(), target: indent }
		blocks.push(current)
		return current
	})
	for (const line of outside) {
		const block = blockOf[pairs[line]!]
		if (block) add(block.written, indentOf(before[line]!))
	}

	const inFile = new Map<Block, string>()
	// Por sección, si sangra como el formateador (cero o más): entonces una línea fuera de sitio no cuenta.
	const agreement = new Map<number, number>()
	for (const block of blocks) {
		const written = mostCommon(block.written, block.indent)
		let parent = block.parent
		while (parent && !parent.written.size) parent = parent.parent
		const outer = parent && parent.section >= 0 ? mostCommon(parent.written, parent.indent) : undefined
		// Lo que no está más adentro que su contenedor no sigue ninguna sangría.
		if (written === undefined || (outer !== undefined && depthOf(written) <= depthOf(outer))) continue
		inFile.set(block, written)
		// Ni la alineación de un comentario ni una línea sin sangría en ninguno de los dos textos dicen nada del nivel.
		if (step(block, ({ indent }) => indent) === commentAlignment) continue
		for (const [indent, count] of block.written) if (indent || block.indent) add(agreement, block.section, indent === block.indent ? count : -count)
	}
	// Un nivel del formateador.
	const steps = new Map<string, number>()
	for (const block of blocks) {
		const added = block.parent && block.parent.section >= 0 ? step(block, ({ indent }) => indent) : undefined
		if (added && added !== commentAlignment) add(steps, added)
	}
	const unit = mostCommon(steps)
	// Y uno del archivo, mejor si es de la misma sección.
	const units = new Map<number | undefined, Map<string, number>>()
	for (const block of blocks) {
		const added = block.parent && block.parent.section >= 0 ? step(block, (each) => inFile.get(each)) : undefined
		if (!added || step(block, ({ indent }) => indent) !== unit) continue
		for (const key of [block.section, undefined]) {
			if (!units.has(key)) units.set(key, new Map())
			add(units.get(key)!, added)
		}
	}
	const translated = (added: string, inSection: number): string => {
		if (!unit) return added
		const own = mostCommon(units.get(inSection) ?? units.get(undefined) ?? new Map(), unit) ?? editorUnit ?? unit
		let levels = 0
		while (added.startsWith(unit, levels * unit.length)) levels++
		return own.repeat(levels) + added.slice(levels * unit.length)
	}
	for (const block of blocks) {
		if ((agreement.get(block.section) ?? -1) >= 0) continue
		const written = inFile.get(block)
		if (written !== undefined) block.target = written
		else if (block.parent) block.target = block.parent.target + translated(step(block, ({ indent }) => indent) ?? '', block.section)
	}
	return after.map((line, index) => {
		const block = blockOf[index]
		return block ? block.target + line.slice(block.indent.length) : line
	})
}

/** Los cambios de líneas, entre los cortes de los dos textos, que se pueden aplicar cada uno por su cuenta. */
function lineChanges(before: readonly string[], after: readonly string[], cuts: ReadonlyArray<readonly [number, number]>): Hunk[] {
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
 * Las ediciones que llevan `document` hacia `formatted` sin salir de las líneas de `range`, con la
 * sangría de las que las rodean. Un cambio que sobrepasa la selección se descarta entero.
 * `editorUnit` es un nivel de sangría según el editor, que lo deduce del archivo.
 */
export function editsWithin(document: TextDocument, formatted: string, range: Range, editorUnit?: string): TextEdit[] {
	const source = document.getText()
	const before = lines(source)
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
	const from = outline(source)
	const to = outline(formatted)
	const positions = correspondence(from.content, to.content)
	const after = inSurroundings(before, lines(formatted), pairedLines(from, to, positions), (line) => line >= first && line <= last, editorUnit)
	return lineChanges(before, after, cutPoints(from, to, positions))
		.filter(selected)
		.map((hunk) => ({ range: { start: document.positionAt(offsets[hunk.oldStart]!), end: document.positionAt(offsets[hunk.oldEnd]!) }, newText: after.slice(hunk.newStart, hunk.newEnd).join('') }))
}

/**
 * `textDocument/rangeFormatting`: el formato del documento (`formatting`), limitado a la selección.
 * Un archivo que no compila no devuelve ediciones.
 */
export async function rangeFormatting(context: FeatureContext, range: Range, options: FormattingOptions, settings: MeekoFormatSettings = {}, environment: FormattingEnvironment = {}): Promise<TextEdit[]> {
	const edits = await formatting(context, options, settings, environment)
	return edits.length ? editsWithin(context.document, TextDocument.applyEdits(context.document, edits), range, options.insertSpaces ? ' '.repeat(options.tabSize) : '\t') : []
}
