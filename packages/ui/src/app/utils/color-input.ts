import type { UIColorSwatch } from '../components/ColorInput/types'

/** A color written as `#rgb` or `#rrggbb`, with no alpha: what a swatch or the model of <UIColorInput> may say. */
const hexColor = /^#(?:[\da-f]{3}|[\da-f]{6})$/i

/**
 * The `#rrggbb` of a color, in lower case as `<input type="color">` writes it, or `undefined` when it is not a `#rgb` or
 * `#rrggbb` color. Nothing else reaches the `style` of a swatch, so a value of the app cannot add declarations to it.
 *
 * @example
 * ```ts
 * normalizeHex('#EDE') // '#eeddee'
 * normalizeHex('red') // undefined
 * ```
 */
export function normalizeHex(value: string | null | undefined): string | undefined {
	const text = value?.trim()
	if (text === undefined || !hexColor.test(text)) return undefined
	const digits = text.slice(1).toLowerCase()
	return '#' + (digits.length === 3 ? [...digits].map((digit) => digit + digit).join('') : digits)
}

/** A swatch of <UIColorInput> ready to paint: its color normalized, and the name that a person hears. */
export interface ColorSwatch {
	/** The name of the swatch: its `label`, or its hex when it has none. */
	readonly name: string
	/** Its label, if it has one; the tooltip of the swatch. */
	readonly label: string | undefined
	/** Its `#rrggbb`. */
	readonly value: string
}

/**
 * The swatches that <UIColorInput> paints: each color normalized to `#rrggbb`, without the ones that are not a `#rgb` or
 * `#rrggbb` color and without repeating a color, since two radios of the same value could not both be chosen.
 *
 * @example
 * ```ts
 * colorSwatches([{ value: '#EDE6CF', label: 'Crema' }, { value: '#ede6cf' }, { value: 'blue' }])
 * // [{ name: 'Crema', label: 'Crema', value: '#ede6cf' }]
 * ```
 */
export function colorSwatches(swatches: readonly UIColorSwatch[] | undefined): readonly ColorSwatch[] {
	const seen = new Set<string>()
	const result: ColorSwatch[] = []
	for (const swatch of swatches ?? []) {
		const value = normalizeHex(swatch.value)
		if (value === undefined || seen.has(value)) continue
		seen.add(value)
		result.push({ name: swatch.label || value, label: swatch.label || undefined, value })
	}
	return result
}
