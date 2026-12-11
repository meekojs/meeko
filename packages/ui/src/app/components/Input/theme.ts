// The look of a text field: <UIInput> and, through `inputControlTheme`, the trigger of <UISelect> and <UICombobox>;
// <UITextarea> lives in ../Textarea/theme.ts. A field is a form control: whatever its color, its border is the one of the
// controls of its context, `--ui-border-strong`, with a contrast of 3:1 on its surface, and an invalid field
// (`aria-invalid="true"`) turns it to the danger color. The pair of `variant` and `color` of the catalog
// (`appearance()`) paints the background, the text and the background under the pointer; `color="auto"` is the
// accent of the surface the field is on. A neutral outline, the default, is the field of always: the background and
// the text of the controls of its context, so inside a colored surface it takes that surface's colors. Each property is set
// by one part only: the height and the inline padding live in `size`, and the end padding makes room for the
// button of `reveal`, or for the clear button of a `clearable` trigger. `defineTheme` merges the classes with
// Tailwind Merge, so the `class` of the consumer wins over the one of the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { fieldBox, fieldDisabled, fieldEnd, fieldLine, fieldLook, fieldStart, fieldStructure } from '../../theme/base/field'
import { focusRingInset } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** Tratamientos que admite un campo: con borde (`outline`), con fondo tenue (`surface`, `soft`) o sin caja hasta el puntero o el foco (`ghost`). */
export const inputVariants = ['outline', 'surface', 'soft', 'ghost'] as const

const selection = appearance({ variant: inputVariants, color: true, radius: true })

/**
 * The classes of a treatment of the catalog for a field: without its borders, which are the ones of the controls,
 * nor the pressed background, since a click only places the caret.
 */
const forField = (classes: string): string => {
	const names = classes.split(' ').filter((name) => !name.startsWith('border-') && !name.startsWith('not-disabled:hover:border-') && !name.startsWith('not-disabled:active:'))
	// The catalog gives `outline` and `ghost` no resting background: a field has no preflight to clear the one of the
	// browser, so it is set transparent (a neutral outline takes the one of the controls in `neutralOutline`).
	return (names.some((name) => name.startsWith('bg-')) ? names : [...names, 'bg-transparent']).join(' ')
}

const fieldTreatments = Object.fromEntries(Object.entries(selection.variants.variant).map(([name, classes]) => [name, forField(classes)])) as Record<keyof typeof selection.variants.variant, string>

/** The treatment, color and radius of a text field: the variants that <UIInput> and <UITextarea> (../Textarea/theme.ts) share. */
export const fieldAppearance = { ...selection.variants, variant: fieldTreatments }

/**
 * The height of a control of each size and its inline padding. From `md` up the text keeps the size of a field and its
 * vertical padding; `xs` and `sm` take the text of a button of their size and a thinner padding, so the line, the padding
 * and the border fit in the height of the token and the field is as tall as that button. Their text is
 * `--ui-input-font-size-xs` and `-sm`, which with a coarse pointer match `--ui-input-font-size`, so iOS does not zoom in
 * on focus; the field then grows past the token to fit the line.
 */
export const fieldSizes = {
	xs: 'min-h-(--ui-control-height-xs) ps-1.5 pe-1.5 py-0.5 text-(length:--ui-input-font-size-xs)',
	sm: 'min-h-(--ui-control-height-sm) ps-2 pe-2 py-0.5 text-(length:--ui-input-font-size-sm)',
	md: 'min-h-(--ui-control-height-md) ps-3 pe-3',
	lg: 'min-h-(--ui-control-height-lg) ps-4 pe-4',
	xl: 'min-h-(--ui-control-height-xl) ps-5 pe-5 text-control-xl',
} as const

/** A neutral field writes with the text of its context, not with step 11 of the neutral tone. */
const neutralText = { color: 'neutral', class: 'text-ui-foreground' } as const

/** A neutral outline is the field of always, with the background of the controls. */
const neutralOutline = { variant: 'outline', color: 'neutral', class: 'bg-ui-control not-disabled:hover:bg-ui-control-hover' } as const

/**
 * A ghost field has no box at rest: its border is transparent, so it reads as text until the pointer paints its
 * background. The border of the focus and the one of an invalid field still show, since they say something.
 */
const ghostField = { variant: 'ghost', class: 'border-transparent' } as const

/** What a neutral field and a ghost one add to the variants that <UIInput> and <UITextarea> share. */
export const fieldCompoundVariants = [neutralText, neutralOutline, ghostField] as const

/** The button of `reveal` at the end of the field, a square as tall as its size. */
const revealSizes = [
	{ reveal: true, size: 'xs', class: 'pe-(--ui-control-height-xs)' },
	{ reveal: true, size: 'sm', class: 'pe-(--ui-control-height-sm)' },
	{ reveal: true, size: 'md', class: 'pe-(--ui-control-height-md)' },
	{ reveal: true, size: 'lg', class: 'pe-(--ui-control-height-lg)' },
	{ reveal: true, size: 'xl', class: 'pe-(--ui-control-height-xl)' },
] as const

/**
 * Receta de `UIInput`: `variant` (`outline`, `surface`, `soft` o `ghost`), `color`, `size` (de `xs` a `xl`, sobre los
 * tokens `--ui-control-*`), `radius` y `reveal`. Sin ellas es el campo de siempre: `outline` y `neutral`, con el
 * fondo y el borde de los controles, de tamaño `md` y radio `md`. El borde es siempre el de los controles, salvo en
 * un campo inválido (`aria-invalid="true"`), que lo pinta del color de peligro. Con `reveal`, el final del texto deja
 * sitio al botón que muestra la contraseña.
 *
 * @example
 * ```ts
 * import { inputTheme } from '@meekojs/ui/theme'
 *
 * const classes = inputTheme({ variant: 'soft', color: 'primary', size: 'lg', class: 'max-w-sm' })
 * ```
 */
export const inputTheme = defineTheme({
	base: [...fieldStructure, fieldLine, fieldDisabled],
	variants: {
		...fieldAppearance,
		size: fieldSizes,
		reveal: {
			true: '',
			false: '',
		},
	},
	compoundVariants: [...fieldCompoundVariants, ...revealSizes],
	defaultVariants: { variant: 'outline', color: 'neutral', size: 'md', radius: 'md', reveal: false },
})

/** Variantes de la receta de `UIInput`, derivadas de `inputTheme`. */
export type InputThemeProps = ThemeVariants<typeof inputTheme>

/** Tratamiento visual de un campo: `outline`, `surface`, `soft` o `ghost`. */
export type UIInputVariant = NonNullable<InputThemeProps['variant']>

/** Color de un campo: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está. */
export type UIInputColor = NonNullable<InputThemeProps['color']>

/** Tamaño de un campo, de `xs` a `xl`, sobre los tokens `--ui-control-*`. */
export type UIInputSize = NonNullable<InputThemeProps['size']>

/** Radio del contorno de un campo, de `none` a `full`. */
export type UIInputRadius = NonNullable<InputThemeProps['radius']>

/**
 * Lo que `<UIInput type="password" reveal>` añade alrededor del campo: una caja que lo contiene (`base`) y el botón
 * que muestra u oculta la contraseña (`toggle`), al final del campo, tan ancho como alto es el campo de su `size` y
 * con el color del texto suave. Antes de hidratar, el botón espera invisible (`inputRevealWaiting`) sin mover nada:
 * sin JavaScript no podría hacer nada.
 */
export const inputRevealTheme = defineTheme({
	slots: {
		base: 'relative block w-full',
		toggle: [
			'absolute inset-y-0 end-0 inline-flex cursor-pointer items-center justify-center',
			'rounded-md [border:0] bg-transparent p-0 text-ui-muted not-disabled:hover:text-ui-foreground',
			focusRingInset,
			fieldDisabled,
		],
	},
	variants: {
		size: {
			xs: { toggle: 'w-(--ui-control-height-xs)' },
			sm: { toggle: 'w-(--ui-control-height-sm)' },
			md: { toggle: 'w-(--ui-control-height-md)' },
			lg: { toggle: 'w-(--ui-control-height-lg)' },
			xl: { toggle: 'w-(--ui-control-height-xl)' },
		},
	},
	defaultVariants: { size: 'md' },
})

/** Variantes de la receta del botón de `reveal`, derivadas de `inputRevealTheme`. */
export type InputRevealThemeProps = ThemeVariants<typeof inputRevealTheme>

/**
 * Lo que `<UIInput>` añade a un campo de números, horas o fechas (`number`, `time`, `month`, `date` y
 * `datetime-local`): cifras del mismo ancho, que no bailan al escribir ni al cambiar con las flechas, y, en
 * WebKit, el valor de una fecha o una hora alineado al principio, como el texto, en lugar de centrado.
 */
export const inputNumeric = '[font-variant-numeric:tabular-nums] [&::-webkit-date-and-time-value]:text-start'

/** El botón de `reveal` espera invisible hasta hidratar, sin mover nada. */
export const inputRevealWaiting = 'invisible'

/** A line of text, as tall as a button, centered in it. */
const line = ['min-h-(--ui-control-height-md)', fieldLine].join(' ')

/**
 * El aspecto de campo sin su estado deshabilitado, para un control que no es un `<input>` ni un `<textarea>`: el
 * disparador de `UISelect` y `UICombobox`, cuyo contenedor ya se atenúa al deshabilitarse. El disparador añade su
 * propio puntero y su alineación con `class`; `clearable` deja sitio al final al botón que lo vacía.
 *
 * @example
 * ```ts
 * const triggerClass = inputControlTheme({ clearable: true, class: 'cursor-pointer text-start' })
 * ```
 */
export const inputControlTheme = defineTheme({
	base: [...fieldLook, fieldStart],
	variants: {
		multiline: {
			false: line,
			true: fieldBox,
		},
		/** The trigger leaves room at its end for the clear button, a square as tall as the control. */
		clearable: {
			false: fieldEnd,
			true: 'pe-(--ui-control-height-md)',
		},
	},
	defaultVariants: { multiline: false, clearable: false },
})

/** Variantes de la receta del disparador de `UISelect` y `UICombobox`, derivadas de `inputControlTheme`. */
export type InputControlThemeProps = ThemeVariants<typeof inputControlTheme>
