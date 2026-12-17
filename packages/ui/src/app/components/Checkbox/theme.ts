// The look of <UICheckbox>, and what it shares with <UISwitch> (../Switch/theme.ts), <UIRadioGroup> (../RadioGroup/theme.ts) and
// <UISegmentedControl> (../SegmentedControl/theme.ts): a label that holds a native input and its text. The browser's own
// box has a border of its own colour, and only the strong border of the context (--ui-border-strong) reaches 3:1
// on its surface: the inputs drop their appearance and draw the box, filled with the accent of the context
// (--ui-accent-*, inverted on a solid colored surface) when checked, except in forced colours, where the native
// control keeps every state visible. Each property is set by one part only.
import type { ThemeVariants } from '../../utils/theme'

import { choiceBox, choiceBoxBorder, choiceFirstLine, choiceInput, choiceLabel, choiceRow, choiceSizes, choiceText } from '../../theme/base/choice'
import { defineTheme } from '../../utils/theme'

/**
 * The tick of a checkbox: the ::before is always sized, hidden and small, and checking pops it in (scale and opacity)
 * rather than drawing it from nothing, as a ::before with no size cannot be transitioned. The first paint of a box
 * that is already checked has no previous state, so nothing moves then.
 */
export const tick = [
	'rounded-xs before:size-3 before:[clip-path:polygon(14%_52%,0_66%,38%_100%,100%_20%,85%_6%,36%_72%)]',
	'before:scale-(--ui-pop-scale) before:opacity-(--ui-opacity-hidden) checked:before:scale-100 checked:before:opacity-100',
	'before:transition-[scale,opacity] before:duration-(--ui-duration-fast) before:ease-out motion-reduce:before:transition-none motion-reduce:before:duration-0',
].join(' ')

/** The dash of an indeterminate checkbox: neither checked nor not, it takes the box and the accent of a checked one, and pops in like the tick. */
export const dash = 'indeterminate:border-ui-accent indeterminate:bg-ui-accent indeterminate:before:scale-100 indeterminate:before:opacity-100 indeterminate:before:bg-ui-accent-foreground indeterminate:before:[clip-path:inset(42%_12%)]'

/**
 * Receta de `UICheckbox`, con los slots `base` (el `<label>`), `input`, `content`, `description` y `error`, y la variante
 * `size` (de `xs` a `xl`; `md` por defecto): la fila mide lo que un control de ese tamaño y la casilla y su marca
 * crecen con ella. La casilla marcada, o con una raya (`indeterminate`), lleva el acento de su superficie (el color primario en la página) y una inválida, el borde de peligro.
 *
 * @example
 * ```ts
 * import { checkboxTheme } from '@meekojs/ui/theme'
 *
 * const { base, input } = checkboxTheme()
 * ```
 */
export const checkboxTheme = defineTheme({
	slots: {
		base: [...choiceLabel, choiceRow, choiceFirstLine.row],
		input: [...choiceInput, choiceFirstLine.input, choiceBox, choiceBoxBorder, tick, dash],
		...choiceText,
	},
	variants: {
		/** The row, the box and its tick (three quarters of the box) of each size. */
		size: {
			xs: { base: choiceSizes.xs, input: 'size-3 before:size-2' },
			sm: { base: choiceSizes.sm, input: 'size-3.5 before:size-2.5' },
			md: { base: choiceSizes.md, input: '' },
			lg: { base: choiceSizes.lg, input: 'size-5 before:size-4' },
			xl: { base: choiceSizes.xl, input: 'size-6 before:size-4.5' },
		},
	},
	defaultVariants: { size: 'md' },
})

/** Variantes de la receta de `UICheckbox`, derivadas de `checkboxTheme`. */
export type CheckboxThemeProps = ThemeVariants<typeof checkboxTheme>

/** Tamaño de una casilla, un interruptor o un rango, de `xs` a `xl`, sobre los tokens `--ui-control-*`. */
export type UIChoiceSize = NonNullable<CheckboxThemeProps['size']>
