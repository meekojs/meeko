/**
 * Convierte un importe decimal en céntimos enteros, redondeando al más cercano (la mitad se aleja de
 * cero) y absorbiendo el error de coma flotante.
 *
 * @throws {RangeError} Si `value` no es un número finito.
 *
 * @example
 * ```ts
 * toCents(0.1 + 0.2) // 30
 * toCents(19.99) // 1999
 * ```
 */
export function toCents(value: number): number {
	if (!Number.isFinite(value)) throw new RangeError(`Invalid amount ${value}: expected a finite number.`)
	// `toPrecision(15)` descarta el ruido de coma flotante (`1.005 * 100 === 100.49999999999999`).
	const cents = Math.round(Number((Math.abs(value) * 100).toPrecision(15)))
	return value < 0 ? -cents : cents
}

/**
 * Convierte céntimos enteros en un importe decimal.
 *
 * @throws {RangeError} Si `cents` no es un entero.
 *
 * @example
 * ```ts
 * fromCents(1999) // 19.99
 * ```
 */
export function fromCents(cents: number): number {
	if (!Number.isInteger(cents)) throw new RangeError(`Invalid cents ${cents}: expected an integer.`)
	return cents / 100
}

/**
 * Reparte un importe entero (en céntimos) según unos pesos con el método del mayor resto: cada parte
 * recibe su porción entera y los céntimos sobrantes van a las partes con mayor resto; en un empate,
 * a la de menor índice. La suma del resultado siempre es `totalCents`.
 *
 * @param totalCents Importe entero a repartir (puede ser negativo).
 * @param weights Pesos no negativos; al menos uno mayor que cero.
 * @throws {RangeError} Si `totalCents` no es un entero, si no hay pesos, si algún peso es negativo o no
 * es finito, o si todos son cero.
 *
 * @example
 * ```ts
 * splitAmount(1000, [1, 1, 1]) // [334, 333, 333]
 * splitAmount(100, [0, 1]) // [0, 100]
 * ```
 */
export function splitAmount(totalCents: number, weights: readonly number[]): number[] {
	if (!Number.isInteger(totalCents)) throw new RangeError(`Invalid total ${totalCents}: expected an integer number of cents.`)
	if (weights.length === 0) throw new RangeError('Cannot split an amount without weights.')
	if (weights.some((weight) => !Number.isFinite(weight) || weight < 0)) {
		throw new RangeError('Weights must be finite and not negative.')
	}
	const weightSum = weights.reduce((total, weight) => total + weight, 0)
	if (weightSum === 0) throw new RangeError('At least one weight must be greater than zero.')

	const sign = totalCents < 0 ? -1 : 1
	const total = Math.abs(totalCents)
	const exact = weights.map((weight) => (total * weight) / weightSum)
	const parts = exact.map(Math.floor)
	const order = exact
		.map((share, index) => ({ index, remainder: share - parts[index]! }))
		.sort((a, b) => b.remainder - a.remainder || a.index - b.index)
	const leftover = total - parts.reduce((sumOfParts, part) => sumOfParts + part, 0)
	for (let step = 0; step < leftover; step++) parts[order[step % order.length]!.index]!++
	return parts.map((part) => sign * part)
}

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/

/** Lee un mes `YYYY-MM` como `[año, mes (1-12)]`. */
function parseMonth(month: string): [number, number] {
	const match = MONTH_PATTERN.exec(month)
	const monthNumber = Number(match?.[2])
	if (!match || monthNumber < 1 || monthNumber > 12) {
		throw new RangeError(`Invalid month "${month}": expected YYYY-MM.`)
	}
	return [Number(match[1]), monthNumber]
}

/** Escribe `[año, mes (1-12)]` como `YYYY-MM`. */
function formatMonth(year: number, month: number): string {
	return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`
}

/**
 * Desplaza un mes `YYYY-MM` una cantidad de meses (negativa hacia atrás), cruzando años.
 *
 * @throws {RangeError} Si `month` no es un mes válido o `delta` no es un entero.
 *
 * @example
 * ```ts
 * shiftMonth('2026-12', 1) // '2027-01'
 * shiftMonth('2026-01', -1) // '2025-12'
 * ```
 */
export function shiftMonth(month: string, delta: number): string {
	if (!Number.isInteger(delta)) throw new RangeError(`Invalid delta ${delta}: expected an integer.`)
	const [year, monthNumber] = parseMonth(month)
	const index = year * 12 + (monthNumber - 1) + delta
	return formatMonth(Math.floor(index / 12), (((index % 12) + 12) % 12) + 1)
}

/**
 * Devuelve el primer y el último día (ambos incluidos) de un mes `YYYY-MM`, como `YYYY-MM-DD`.
 *
 * @throws {RangeError} Si `month` no es un mes válido.
 *
 * @example
 * ```ts
 * monthRange('2028-02') // { from: '2028-02-01', to: '2028-02-29' }
 * ```
 */
export function monthRange(month: string): { from: string; to: string } {
	const [year, monthNumber] = parseMonth(month)
	const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
	return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` }
}
