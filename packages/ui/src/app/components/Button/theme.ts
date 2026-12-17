// The look of <UIButton> and <UILink>, also used by the components that paint a native <a> or <button> with
// that look (UIMenu, UIPagination, UIDrawer, UILocaleSuggestion, the confirmation of useModal). The color comes
// from the shared catalog (`appearance()`): `color` adds the class of its tone (`tone-primary`, or `tone-auto`, the
// accent of the surface the button is on) and `variant` paints with the steps of that tone. A button consumes the
// context of its surface: it never declares one. This recipe only adds what a button needs whatever its color: the native states (focus,
// disabled), the spinner of `aria-busy`, the pressed state of a toggle (`aria-pressed`) and the square of
// `iconOnly`. `defineTheme` merges the classes with Tailwind Merge, so the `class` of the consumer wins over the
// one of the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { buttonBase, controlBorder, outlineFocusBorder, pressedNeutral, pressedSoft, pressedSolid } from '../../theme/base/button'
import { defineTheme } from '../../utils/theme'

/** Tratamientos que admite un botón: los del catálogo salvo `plain`, que no pinta, y `glass`. */
export const buttonVariants = ['solid', 'soft', 'surface', 'outline', 'subtle', 'ghost', 'link'] as const

/** Ancho de un botón: el de su contenido o el de su contenedor. */
export const buttonWidths = ['auto', 'full'] as const

const selection = appearance({
	variant: buttonVariants,
	color: true,
	size: true,
	radius: true,
	width: buttonWidths,
	elevation: true,
})

/**
 * The line height of every size. A `text-*` of the consumer keeps it, since `themeMergeConfig` does not let a
 * font size drop a `leading-*`, and a `leading-*` of the consumer replaces it.
 */
const lineHeight = { size: ['xs', 'sm', 'md', 'lg', 'xl'], class: 'leading-tight' } as const

/** Every treatment of a button but `solid`, whose pressed state is the one of {@link pressedSoft}. */
const unfilled = buttonVariants.filter((variant) => variant !== 'solid')

/** A button with only an icon: a square as tall as its size, without padding, whose icon hides while busy. */
const iconOnlyBase = '[&>svg]:size-(--ui-icon-size) [&>svg]:flex-none aria-busy:*:hidden'

/** The square of `iconOnly` for each size: after the padding of the size, so it wins. */
const iconOnlySizes = [
	{ iconOnly: true, size: 'xs', class: 'min-w-(--ui-control-height-xs) p-0' },
	{ iconOnly: true, size: 'sm', class: 'min-w-(--ui-control-height-sm) p-0' },
	{ iconOnly: true, size: 'md', class: 'min-w-(--ui-control-height-md) p-0' },
	{ iconOnly: true, size: 'lg', class: 'min-w-(--ui-control-height-lg) p-0' },
	{ iconOnly: true, size: 'xl', class: 'min-w-(--ui-control-height-xl) p-0' },
] as const

/**
 * Receta de `UIButton` y `UILink`: `variant`, `color`, `size`, `radius`, `width`, `elevation` e `iconOnly`.
 * Sin ellas es un botón sólido del color primario, de tamaño `md` y radio `md`. Con `color: 'auto'` toma el acento
 * de la superficie en la que está: el primario en la página, el color de contraste sobre una superficie sólida. Con `aria-pressed` (la prop
 * `pressed` de `UIButton`) tiene el aspecto de activo: un sólido más intenso o el fondo suave de su color.
 * Sirve también para dar el aspecto de un botón a un elemento propio.
 *
 * @example
 * ```ts
 * import { buttonTheme } from '@meekojs/ui/theme'
 *
 * const classes = buttonTheme({ variant: 'outline', color: 'neutral', size: 'sm', class: 'ms-auto' })
 * ```
 */
export const buttonTheme = defineTheme({
	base: buttonBase,
	variants: {
		...selection.variants,
		iconOnly: {
			true: iconOnlyBase,
			false: '',
		},
	},
	compoundVariants: [
		controlBorder,
		outlineFocusBorder,
		lineHeight,
		// A link is text: it does not press (the scale of the base reads this token).
		{ variant: 'link', class: '[--ui-press-scale:1]' },
		...iconOnlySizes,
		{ variant: 'solid', class: pressedSolid },
		{ variant: unfilled, class: pressedSoft },
		{ variant: unfilled, color: 'neutral', class: pressedNeutral },
	],
	defaultVariants: { variant: 'solid', color: 'primary', size: 'md', radius: 'md', iconOnly: false },
})

/** Variantes de la receta de `UIButton`, derivadas de `buttonTheme`. */
export type ButtonThemeProps = ThemeVariants<typeof buttonTheme>

/** Tratamiento visual de un botón: `solid`, `soft`, `surface`, `outline`, `subtle`, `ghost` o `link`. */
export type UIButtonVariant = NonNullable<ButtonThemeProps['variant']>

/**
 * Color de un botón: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento
 * de la superficie en la que está.
 */
export type UIButtonColor = NonNullable<ButtonThemeProps['color']>

/** Tamaño de un botón, de `xs` a `xl`, sobre los tokens `--ui-control-*`. */
export type UIButtonSize = NonNullable<ButtonThemeProps['size']>

/** Radio del contorno de un botón, de `none` a `full`. */
export type UIButtonRadius = NonNullable<ButtonThemeProps['radius']>

/** Ancho de un botón: `auto` o `full`. */
export type UIButtonWidth = NonNullable<ButtonThemeProps['width']>

/** Sombra de un botón, de `none` a `2xl`. */
export type UIButtonElevation = NonNullable<ButtonThemeProps['elevation']>
