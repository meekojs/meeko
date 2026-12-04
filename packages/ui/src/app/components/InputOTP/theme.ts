// The look of <UIInputOTP>: a code made of boxes. The boxes are only paint (`aria-hidden`): the control is one real
// <input> laid over them, so pasting, the autofill of an SMS and the screen readers work as in any field. Until the
// script hydrates, the boxes wait invisible and the input is a plain field as wide as the boxes; after it, the input is
// transparent and the boxes show the value, the caret and the focus. A box is a field of the context: the strong border
// of the controls, its background and its focus color, and an invalid code turns the borders to the danger color.
import type { ThemeVariants } from '../../utils/theme'

import { fieldDisabled, fieldLook } from '../../theme/base/field'
import { defineTheme } from '../../utils/theme'

/** The ring of a box with the caret: the line and the halo of the focus ring, drawn by the `data-active` of the box. */
const activeRing = [
	'z-10 data-[active=true]:border-ui-focus data-[active=true]:outline-(length:--ui-focus-ring-width) data-[active=true]:outline-solid data-[active=true]:outline-ui-focus',
	'data-[active=true]:outline-offset-(--ui-focus-ring-offset) data-[active=true]:ring-(length:--ui-focus-halo-spread) data-[active=true]:ring-ui-focus/25',
	'data-[selected=true]:border-ui-focus data-[selected=true]:bg-ui-selected',
]

/**
 * Receta de `UIInputOTP`, con los slots `base`, `groups`, `group`, `separator`, `slot`, `caret` e `input`. `size`
 * (`sm`, `md` o `lg`) da el lado de cada casilla, que es un cuadrado de la altura de un control (`--ui-control-height-*`);
 * `invalid` pinta sus bordes del color de peligro. `ready` es interna: antes de hidratar, las casillas esperan
 * invisibles y el `<input>` se ve como un campo normal del mismo ancho.
 *
 * @example
 * ```ts
 * import { inputOtpTheme } from '@meekojs/ui/theme'
 *
 * const { slot } = inputOtpTheme({ size: 'lg' })
 * ```
 */
export const inputOtpTheme = defineTheme({
	slots: {
		base: 'meeko-ui-component relative inline-flex w-fit max-w-full items-center has-disabled:cursor-not-allowed has-disabled:opacity-(--ui-opacity-disabled)',
		groups: 'flex items-center gap-2',
		group: 'flex items-center gap-2',
		/** The line between two groups of boxes. */
		separator: 'h-(--ui-border-width) w-3 shrink-0 bg-ui-border-strong',
		slot: [
			'relative box-border inline-flex shrink-0 items-center justify-center rounded-md',
			'border-(length:--ui-border-width) border-solid border-ui-border-strong bg-ui-control',
			'font-sans leading-none font-regular text-ui-foreground [font-variant-numeric:tabular-nums]',
			'transition-[border-color,background-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
			activeRing,
		],
		/** The blinking line of the box that has the caret, which the real caret of the transparent input cannot show. */
		caret: [
			'pointer-events-none absolute inset-0 flex items-center justify-center',
			'after:h-5 after:w-(--ui-border-width) after:bg-ui-foreground after:content-[""]',
			'after:animate-[ui-input-otp-caret_var(--ui-input-otp-caret-duration)_linear_infinite] motion-reduce:after:animate-none',
		],
		input: ['absolute inset-0 z-20 m-0 size-full cursor-text', fieldDisabled],
	},
	variants: {
		size: {
			sm: { slot: 'size-(--ui-control-height-sm) text-(length:--ui-input-font-size-sm)' },
			md: { slot: 'size-(--ui-control-height-md) text-(length:--ui-input-font-size)' },
			lg: { slot: 'size-(--ui-control-height-lg) text-(length:--ui-input-font-size)' },
		},
		invalid: {
			true: { slot: 'border-ui-invalid data-[active=true]:border-ui-invalid data-[selected=true]:border-ui-invalid' },
			false: {},
		},
		ready: {
			false: { groups: 'invisible', input: [...fieldLook, 'text-center tracking-widest'] },
			true: { input: 'bg-transparent opacity-0' },
		},
	},
	defaultVariants: { size: 'md', invalid: false, ready: false },
})

/** Variantes de la receta de `UIInputOTP`, derivadas de `inputOtpTheme`. */
export type InputOtpThemeProps = ThemeVariants<typeof inputOtpTheme>

/** Tamaño de las casillas de un código: `sm`, `md` o `lg`. */
export type UIInputOTPSize = NonNullable<InputOtpThemeProps['size']>
