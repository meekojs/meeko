// The look of <UIDatePicker>: a <UIDateField> with a button at its end that opens a <UICalendar> in a popover. The field is
// painted by `inputTheme` (../Input/theme.ts) through <UIDateField> and the button by `inputRevealTheme`, the same square
// at the end of the field as the one of a password with `reveal`; this recipe only decides where the pieces make room for
// each other. The button is there with every pointer, a phone included, and waits invisible until the script arrives,
// since before that it could do nothing (`datePickerWaiting`).
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'
import { calendarPopoverHeight } from '../Calendar/theme'

/**
 * Receta de `UIDatePicker`, con los slots `base` (la caja que contiene el campo y su mensaje), `input` (el campo de
 * `UIDateField`), `trigger` (el botón que abre el calendario) y `popover` (el contenido, tan ancho como el calendario), y
 * la variante `size`, de `xs` a `xl`, que deja al final del campo el sitio del botón. El aspecto del campo (`variant`,
 * `color`, `size` y `radius`) es el de `inputTheme`.
 *
 * @example
 * ```ts
 * import { datePickerTheme } from '@meekojs/ui/theme'
 *
 * const { base, popover } = datePickerTheme({ size: 'lg' })
 * ```
 */
export const datePickerTheme = defineTheme({
	slots: {
		base: 'relative block w-full',
		input: '',
		trigger: '',
		popover: ['w-auto', calendarPopoverHeight],
	},
	variants: {
		size: {
			xs: { input: 'pe-(--ui-control-height-xs)' },
			sm: { input: 'pe-(--ui-control-height-sm)' },
			md: { input: 'pe-(--ui-control-height-md)' },
			lg: { input: 'pe-(--ui-control-height-lg)' },
			xl: { input: 'pe-(--ui-control-height-xl)' },
		},
	},
	defaultVariants: { size: 'md' },
})

/** Variantes de la receta de `UIDatePicker`, derivadas de `datePickerTheme`. */
export type DatePickerThemeProps = ThemeVariants<typeof datePickerTheme>

/** The button waits invisible until the script arrives: before that it could do nothing. */
export const datePickerWaiting = 'invisible'
