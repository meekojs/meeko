/** Opciones de {@link textDiff}. */
export interface TextDiffOptions {
	/** Líneas sin cambios que rodean cada bloque. Por defecto 3, como `git diff`. */
	context?: number
}

/**
 * Máximo de celdas (líneas distintas de un texto por las del otro) que {@link textDiff} calcula con la
 * subsecuencia común más larga: unos 8 MB y pocos milisegundos. Por encima, las líneas que difieren se
 * dan por quitadas y vueltas a añadir: el diff sigue siendo correcto, pero menos fino.
 */
export const TEXT_DIFF_MAX_CELLS = 4_000_000

const DEFAULT_CONTEXT = 3

/** La nota de `git diff` para una última línea sin salto de línea. */
const NO_NEWLINE_NOTE = '\\ No newline at end of file'

type DiffKind = ' ' | '+' | '-'

/** Una línea del guion de cambios; conserva su salto de línea, que forma parte de lo que se compara. */
type DiffOp = readonly [kind: DiffKind, line: string]

/** Parte un texto en líneas que conservan su salto (`\n`), y deja con él también el `\r` de un CRLF. */
function splitLines(text: string): string[] {
	return text.match(/[^\n]*\n|[^\n]+$/g) ?? []
}

/** Guion de cambios de `before` a `after`: las líneas comunes, las quitadas y las añadidas, en orden. */
function diffOps(before: string[], after: string[]): DiffOp[] {
	let head = 0
	const shortest = Math.min(before.length, after.length)
	while (head < shortest && before[head] === after[head]) head++
	let tail = 0
	while (tail < shortest - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++

	const ops: DiffOp[] = before.slice(0, head).map((line) => [' ', line])
	const a = before.slice(head, before.length - tail)
	const b = after.slice(head, after.length - tail)
	const width = b.length + 1
	if (a.length * b.length > TEXT_DIFF_MAX_CELLS) {
		for (const line of a) ops.push(['-', line])
		for (const line of b) ops.push(['+', line])
	} else {
		// common[i * width + j]: lines in common of a[i..] and b[j..]; at most min(a, b) <= 2000, which fits 16 bits.
		const common = new Uint16Array((a.length + 1) * width)
		for (let i = a.length - 1; i >= 0; i--) {
			for (let j = b.length - 1; j >= 0; j--) {
				common[i * width + j] = a[i] === b[j] ? common[(i + 1) * width + j + 1]! + 1 : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!)
			}
		}
		let i = 0
		let j = 0
		while (i < a.length || j < b.length) {
			if (i < a.length && j < b.length && a[i] === b[j]) {
				ops.push([' ', a[i++]!])
				j++
			} else if (j === b.length || (i < a.length && common[(i + 1) * width + j]! >= common[i * width + j + 1]!)) ops.push(['-', a[i++]!])
			else ops.push(['+', b[j++]!])
		}
	}
	for (const line of before.slice(before.length - tail)) ops.push([' ', line])
	return ops
}

/** El rango de un lado de la cabecera: `3,2`, o `3` si es una sola línea; sin líneas, la anterior a donde irían. */
function hunkRange(linesBefore: number, count: number): string {
	const start = count === 0 ? linesBefore : linesBefore + 1
	return count === 1 ? `${start}` : `${start},${count}`
}

/**
 * Crea el diff unificado de dos textos. Compara por líneas: quita el principio y el final comunes y calcula
 * la subsecuencia común más larga del resto. Devuelve `''` si son iguales. Para mostrar en pantalla qué cambia
 * no hace falta: `<UIDiff>`, desde `@meekojs/ui` 5, recibe los dos textos.
 *
 * Cada bloque lleva su cabecera `@@ -a,b +c,d @@` con el número de líneas de cada lado. No escribe las
 * cabeceras de archivo (`---` y `+++`). El resultado acaba en salto de línea y lo acepta `patch`. Un `\r` antes del salto es parte de la línea, como en git: un
 * texto en CRLF contra otro en LF cambia en todas las líneas. Una última línea sin salto lleva la nota
 * `\ No newline at end of file`.
 *
 * El coste es cuadrático en las líneas que difieren: por encima de {@link TEXT_DIFF_MAX_CELLS} esas líneas
 * se muestran quitadas y añadidas enteras, un diff correcto pero menos fino.
 *
 * @param before Texto anterior.
 * @param after Texto nuevo.
 * @throws {RangeError} Si `options.context` no es un entero no negativo.
 *
 * @example
 * ```ts
 * textDiff('a\nb\n', 'a\nc\n')
 * // '@@ -1,2 +1,2 @@\n a\n-b\n+c\n'
 * ```
 */
export function textDiff(before: string, after: string, options: TextDiffOptions = {}): string {
	const context = options.context ?? DEFAULT_CONTEXT
	if (!Number.isSafeInteger(context) || context < 0) throw new RangeError(`Invalid context ${context}: expected a non-negative integer.`)
	if (before === after) return ''

	const ops = diffOps(splitLines(before), splitLines(after))
	// The lines of each side before every op, for the numbers of the headers.
	const oldBefore: number[] = []
	const newBefore: number[] = []
	const blocks: { end: number; start: number }[] = []
	let [oldLines, newLines] = [0, 0]
	ops.forEach(([kind], index) => {
		oldBefore.push(oldLines)
		newBefore.push(newLines)
		if (kind !== '+') oldLines++
		if (kind !== '-') newLines++
		if (kind === ' ') return
		const start = Math.max(0, index - context)
		const last = blocks.at(-1)
		// Blocks whose context overlaps or touches are one block, as in git.
		if (last && start <= last.end) last.end = index + context + 1
		else blocks.push({ start, end: index + context + 1 })
	})

	let diff = ''
	for (const { start, end } of blocks) {
		const block = ops.slice(start, Math.min(end, ops.length))
		const oldCount = block.filter(([kind]) => kind !== '+').length
		const newCount = block.filter(([kind]) => kind !== '-').length
		diff += `@@ -${hunkRange(oldBefore[start]!, oldCount)} +${hunkRange(newBefore[start]!, newCount)} @@\n`
		for (const [kind, line] of block) diff += line.endsWith('\n') ? `${kind}${line}` : `${kind}${line}\n${NO_NEWLINE_NOTE}\n`
	}
	return diff
}
