// The look of <UITextarea>: the field of always (../Input/theme.ts) as a box of text that the user can make taller. It takes
// the treatment, color and radius of <UIInput> as they are, and its sizes without the height: a box of text is as tall as its
// `rows` or `min-h-24` say, but an `sm` one pads and writes like an `sm` input.
import type { ThemeVariants } from '../../utils/theme'

import { fieldBox, fieldDisabled, fieldLook } from '../../theme/base/field'
import { defineTheme } from '../../utils/theme'
import { fieldAppearance, fieldCompoundVariants, fieldSizes } from '../Input/theme'

/**
 * The vertical padding of a size, which the maximum height of `maxRows` adds to its lines: `py-0.5` for the sizes that
 * set it, the `py-1.5` of every field for the rest.
 */
const padding = { xs: 'var(--ui-space-0-5)', sm: 'var(--ui-space-0-5)' } as Partial<Record<keyof typeof fieldSizes, string>>

/** The padding and the text of each size of a field, without its height, and with its vertical padding as a variable. */
const textareaSizes = Object.fromEntries(
	Object.entries(fieldSizes).map(([size, classes]) => [
		size,
		[...classes.split(' ').filter((name) => !name.startsWith('min-h-') && !name.startsWith('py-')), `[--ui-textarea-pad-y:${padding[size as keyof typeof fieldSizes] ?? 'var(--ui-space-1-5)'}]`].join(' '),
	]),
) as { [Size in keyof typeof fieldSizes]: string }

/**
 * Receta de `UITextarea`: el campo de `UIInput` como una caja de texto que el usuario puede alargar, con sus
 * `variant` (`outline`, `surface`, `soft` o `ghost`), `color`, `size` (de `xs` a `xl`, con el relleno y el texto de un
 * campo de ese tamaño, pero no su alto) y `radius`. Sin ellas es el campo de siempre: `outline` y `neutral`, con el
 * fondo y el borde de los controles, de tamaño `md` y radio `md`. Con `autoGrow` crece con su texto
 * (`field-sizing: content`) y no se alarga a mano; con `maxRows` deja de crecer a esas líneas
 * (`--ui-textarea-max-rows`, que pone el componente).
 *
 * @example
 * ```ts
 * import { textareaTheme } from '@meekojs/ui/theme'
 *
 * const classes = textareaTheme({ variant: 'soft', size: 'sm', class: 'min-h-40' })
 * ```
 */
export const textareaTheme = defineTheme({
	base: [...fieldLook, fieldBox, fieldDisabled, 'py-(--ui-textarea-pad-y)'],
	variants: { ...fieldAppearance, size: textareaSizes, autoGrow: { true: 'field-sizing-content resize-none', false: '' }, maxRows: { true: 'max-h-[calc(var(--ui-textarea-max-rows)*1lh_+_var(--ui-textarea-pad-y)*2_+_var(--ui-border-width)*2)]', false: '' } },
	compoundVariants: fieldCompoundVariants,
	defaultVariants: { variant: 'outline', color: 'neutral', size: 'md', radius: 'md', autoGrow: false, maxRows: false },
})

/** Variantes de la receta de `UITextarea`, derivadas de `textareaTheme`. */
export type TextareaThemeProps = ThemeVariants<typeof textareaTheme>
