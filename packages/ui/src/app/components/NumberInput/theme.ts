// The look of <UINumberInput>: a native number field with two buttons at its end, one to decrease and one to increase. The
// field is painted by `inputTheme` (../Input/theme.ts), so every `variant`, `color`, `size` and `radius` of <UIInput> is
// here too, and so it is inside a <UIInputGroup>, which takes its border and its ring from the box and leaves the field
// without them. This recipe only decides how the field makes room for the buttons and how they look. The buttons are
// squares laid over the end of the field, as the one of `reveal` in a password: each is the control height of the size minus
// `--ui-space-2` (`--number-input-step`), so they sit inside the border, and the field keeps the room of both at its end. Until the
// script arrives the buttons wait invisible without moving anything, since without JavaScript they could do nothing, and
// the field is still the native one with its own keys. The spinner of the browser gives way to the buttons.
import type { ThemeVariants } from '../../utils/theme'

import { fieldDisabled } from '../../theme/base/field'
import { focusRingInset } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** The buttons wait invisible until the script arrives: before that they could do nothing. */
export const numberInputWaiting = 'invisible'

/** The size of the icon of the buttons for each size of the field: a small one in the two smallest. */
export const numberInputIconSizes = { xs: 'sm', sm: 'sm', md: 'md', lg: 'md', xl: 'md' } as const

/**
 * Receta de `UINumberInput`, con los slots `base` (la caja que contiene el campo y los botones), `input`, `stepper` (la
 * pareja de botones) y `button`, y las variantes `buttons` (`end`, juntos al final del campo, o `split`, uno a cada lado del
 * número) y `size`, de `xs` a `xl`, que da el lado de los botones y deja en el campo el sitio de los dos. El aspecto del campo (`variant`, `color`, `size` y `radius`) es el de `inputTheme`.
 *
 * @example
 * ```ts
 * import { numberInputTheme } from '@meekojs/ui/theme'
 *
 * const { base, button } = numberInputTheme({ size: 'lg' })
 * ```
 */
export const numberInputTheme = defineTheme({
	slots: {
		base: 'relative block w-full',
		// The buttons replace the spinner of the browser.
		input: '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
		stepper: 'absolute inset-y-0 end-1 flex items-center gap-0.5',
		button: [
			'inline-flex size-(--number-input-step) flex-none cursor-pointer items-center justify-center rounded-sm [border:0] bg-transparent p-0 text-ui-muted',
			'transition-[background-color,color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			'not-disabled:hover:bg-ui-control-active not-disabled:hover:text-ui-foreground',
			focusRingInset,
			fieldDisabled,
		],
	},
	variants: {
		/**
		 * Where the buttons go: together at the end of the field (`end`), which leaves the room of both there, or one at each side of
		 * the number (`split`), which is centered between them. The stepper then spans the field and lets the pointer through,
		 * so that only the buttons catch it.
		 */
		buttons: {
			end: { input: 'pe-[calc(var(--number-input-step)*2_+_var(--ui-space-2)_+_var(--ui-space-0-5))]' },
			split: { input: 'px-[calc(var(--number-input-step)+var(--ui-space-2))] text-center', stepper: 'pointer-events-none inset-x-1 justify-between', button: 'pointer-events-auto' },
		},
		size: {
			xs: { base: '[--number-input-step:calc(var(--ui-control-height-xs)_-_var(--ui-space-2))]' },
			sm: { base: '[--number-input-step:calc(var(--ui-control-height-sm)_-_var(--ui-space-2))]' },
			md: { base: '[--number-input-step:calc(var(--ui-control-height-md)_-_var(--ui-space-2))]' },
			lg: { base: '[--number-input-step:calc(var(--ui-control-height-lg)_-_var(--ui-space-2))]' },
			xl: { base: '[--number-input-step:calc(var(--ui-control-height-xl)_-_var(--ui-space-2))]' },
		},
	},
	defaultVariants: { buttons: 'end', size: 'md' },
})

/** Variantes de la receta de `UINumberInput`, derivadas de `numberInputTheme`. */
export type NumberInputThemeProps = ThemeVariants<typeof numberInputTheme>
