// The look of <UICheckbox>, and what it shares with <UISwitch> (../Switch/theme.ts), <UIRadioGroup> (../RadioGroup/theme.ts) and
// <UISegmentedControl> (../SegmentedControl/theme.ts): a label that holds a native input and its text. The browser's own
// box has a border of its own colour, and only --ui-color-control-border reaches 3:1 in both themes: the inputs
// drop their appearance and draw the box, except in forced colours, where the native control keeps every state
// visible. Each property is set by one part only.
import type { ThemeVariants } from '../../utils/theme'

import { choiceBox, choiceBoxBorder, choiceInput, choiceLabel, choiceRow, choiceText } from '../../theme/base/choice'
import { defineTheme } from '../../utils/theme'

/** The tick of a checkbox. */
const tick = 'rounded-xs checked:before:size-3 checked:before:[clip-path:polygon(14%_52%,0_66%,38%_100%,100%_20%,85%_6%,36%_72%)]'

/**
 * Receta de `UICheckbox`, con los slots `base` (el `<label>`), `input`, `content` y `description`. No tiene
 * variantes: la casilla marcada lleva el color primario y una inválida, el borde de peligro.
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
		base: [...choiceLabel, choiceRow],
		input: [...choiceInput, choiceBox, choiceBoxBorder, tick],
		...choiceText,
	},
})

/** Variantes de la receta de `UICheckbox`, derivadas de `checkboxTheme`: ninguna. */
export type CheckboxThemeProps = ThemeVariants<typeof checkboxTheme>
