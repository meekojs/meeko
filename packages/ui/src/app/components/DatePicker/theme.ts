// The look of <UIDatePicker>: a native date field with a button at its end that opens a <UICalendar> in a popover. The
// field is painted by `inputTheme` (../Input/theme.ts) and the button by `inputRevealTheme`, the same square at the end of
// the field as the one of a password with `reveal`; this recipe only decides where the pieces make room for each other.
// With a coarse pointer (a phone) there is no button and the field keeps the picker of the system, which is the best one
// there; with any other, the button is the way in, and the indicator of the browser's own picker gives way to it once the
// script has arrived (`datePickerNativePicker`), so that without JavaScript the native one still works.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIDatePicker`, con los slots `base` (la caja que contiene el campo y el botón), `input`, `trigger` (el
 * botón que abre el calendario) y `popover` (el contenido, tan ancho como el calendario), y la variante `size`, de `xs` a
 * `xl`, que deja al final del campo el sitio del botón. El aspecto del campo (`variant`, `color`, `size` y `radius`) es el
 * de `inputTheme`.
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
		// With a coarse pointer the field keeps the picker of the system and there is no button.
		trigger: 'pointer-coarse:hidden',
		popover: 'w-auto',
	},
	variants: {
		size: {
			xs: { input: 'not-pointer-coarse:pe-(--ui-control-height-xs)' },
			sm: { input: 'not-pointer-coarse:pe-(--ui-control-height-sm)' },
			md: { input: 'not-pointer-coarse:pe-(--ui-control-height-md)' },
			lg: { input: 'not-pointer-coarse:pe-(--ui-control-height-lg)' },
			xl: { input: 'not-pointer-coarse:pe-(--ui-control-height-xl)' },
		},
	},
	defaultVariants: { size: 'md' },
})

/** Variantes de la receta de `UIDatePicker`, derivadas de `datePickerTheme`. */
export type DatePickerThemeProps = ThemeVariants<typeof datePickerTheme>

/**
 * Hides the indicator of the browser's own picker, which the button of the component replaces. It is added once the script
 * is running, so before that (or without JavaScript) the native picker is still there.
 */
export const datePickerNativePicker = 'not-pointer-coarse:[&::-webkit-calendar-picker-indicator]:hidden'

/** The button waits invisible until the script arrives: before that it could do nothing. */
export const datePickerWaiting = 'invisible'
