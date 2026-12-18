// The look of <UIColorInput>: a row of round swatches (native radios) and, after them, the box of the native color field
// with its value written in hex and, with `clearable`, a button that empties it. The box is painted like a field of
// <UIInput> (the border of the controls, the background of the context, the danger color when its picker is invalid); the
// picker is a square of the color itself, and with no color it draws the stroke of «nothing» in its place, since the
// browser cannot show an empty color field. A swatch is the radio itself, without the browser's circle: it is painted with
// `--color-input-swatch-color` (the color of the item, which is user data) and the chosen one is told by a line around it
// that does not depend on the color inside. Every measure comes from the height of a control of the size.
import type { ThemeVariants } from '../../utils/theme'

import { fieldDisabled } from '../../theme/base/field'
import { focusRing, focusRingInset } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * What the picker and the text look like with no color: a stroke across the box of the picker and no color (the browser
 * would show black), and the quiet text of «no color». They are classes of their own, not a variant, so that the state does
 * not become a prop of the component.
 */
export const colorInputEmpty = {
	picker: [
		'bg-[linear-gradient(to_top_right,transparent_calc(50%-var(--ui-border-width)),var(--ui-foreground-muted)_calc(50%-var(--ui-border-width)),var(--ui-foreground-muted)_calc(50%+var(--ui-border-width)),transparent_calc(50%+var(--ui-border-width)))]',
		'[&::-webkit-color-swatch]:bg-transparent! [&::-moz-color-swatch]:bg-transparent!',
	],
	value: 'text-ui-muted',
} as const

/**
 * Receta de `UIColorInput`, con los slots `base` (la fila), `swatches` (el grupo de muestras), `swatch` (cada muestra, un
 * `<input type="radio">`), `custom` (la caja del campo nativo), `pick` (la etiqueta que contiene el selector y el
 * valor), `picker` (el `<input type="color">`), `value` (el valor en hexadecimal, o «sin color») y `clear` (el botón
 * que lo vacía), y la variante `size` (de `xs` a `xl`, sobre los tokens `--ui-control-*`).
 *
 * @example
 * ```ts
 * import { colorInputTheme } from '@meekojs/ui/theme'
 *
 * const { base, swatch } = colorInputTheme({ size: 'lg' })
 * ```
 */
export const colorInputTheme = defineTheme({
	slots: {
		base: ['flex flex-wrap items-center gap-2 font-sans text-ui-foreground', '[--color-input-swatch:calc(var(--color-input-height)_-_var(--ui-space-1))] [--color-input-picker:calc(var(--color-input-height)_-_var(--ui-space-3))]', 'has-disabled:cursor-not-allowed has-disabled:opacity-(--ui-opacity-disabled)'],
		swatches: 'flex flex-wrap items-center gap-2',
		// The chosen one has a line around it, apart from its edge, on the surface and not on the color; it keeps the
		// color of the focus while it has the focus. `forced-color-adjust` leaves the color of the swatch, which is its content.
		swatch: [
			'm-0 box-border size-(--color-input-swatch) flex-none cursor-pointer appearance-none rounded-full p-0',
			'border-(length:--ui-border-width) border-solid border-ui-border-strong bg-(--color-input-swatch-color) [forced-color-adjust:none]',
			'checked:outline-(length:--ui-focus-ring-width) checked:outline-solid checked:outline-ui-foreground checked:outline-offset-(--ui-focus-ring-offset) checked:focus-visible:outline-ui-focus',
			'transition-[outline-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			'disabled:cursor-[inherit]',
			focusRing,
		],
		custom: [
			'box-border inline-flex min-h-(--color-input-height) max-w-full items-center rounded-md ps-1.5',
			'border-(length:--ui-border-width) border-solid border-ui-border-strong bg-ui-control',
			'has-[input[aria-invalid=true]]:border-ui-invalid',
			'not-has-disabled:hover:bg-ui-control-hover transition-[background-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
		],
		pick: 'flex min-w-0 cursor-pointer items-center gap-2 not-last:pe-1.5 last:pe-2.5 has-disabled:cursor-[inherit]',
		picker: [
			'm-0 size-(--color-input-picker) flex-none cursor-pointer appearance-none rounded-sm [border:0] bg-transparent p-0',
			'[&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-[inherit] [&::-webkit-color-swatch]:[border:0] [&::-moz-color-swatch]:rounded-[inherit] [&::-moz-color-swatch]:[border:0]',
			'outline-(length:--ui-border-width) -outline-offset-(--ui-border-width) outline-solid outline-ui-border-strong disabled:cursor-[inherit]',
			focusRing,
		],
		value: 'min-w-0 truncate text-(length:--ui-input-font-size) leading-[normal] font-regular tabular-nums',
		clear: [
			'inline-flex aspect-square cursor-pointer items-center justify-center self-stretch rounded-md [border:0] bg-transparent p-0 text-ui-muted',
			'transition-[color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			'not-disabled:hover:text-ui-foreground',
			focusRingInset,
			fieldDisabled,
		],
	},
	variants: {
		/**
		 * The height of the box of the picker and the sizes of what it holds: the swatches are a little smaller than a
		 * control, the picker leaves room for the border and the text is the one of a field of the size.
		 */
		size: {
			xs: { base: '[--color-input-height:var(--ui-control-height-xs)]', value: 'text-(length:--ui-input-font-size-xs)' },
			sm: { base: '[--color-input-height:var(--ui-control-height-sm)]', value: 'text-(length:--ui-input-font-size-sm)' },
			md: { base: '[--color-input-height:var(--ui-control-height-md)]' },
			lg: { base: '[--color-input-height:var(--ui-control-height-lg)]' },
			xl: { base: '[--color-input-height:var(--ui-control-height-xl)]', value: 'text-control-xl' },
		},
	},
	defaultVariants: { size: 'md' },
})

/** Variantes de la receta de `UIColorInput`, derivadas de `colorInputTheme`. */
export type ColorInputThemeProps = ThemeVariants<typeof colorInputTheme>
