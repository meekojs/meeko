// The look of <UIText>: a text with the element its content needs and the type scale of UI. Each prop that is not
// given adds nothing, so the text takes the size, color, weight and family of the text around it. `size` is either a
// step of the scale of the tokens (`xs`… `6xl`, each with the line height and tracking of packages/ui/DESIGN.md) or a
// role (`body`, `lead`, `heading-*`, `display`) that reads its own `--ui-text-<role>-*` tokens, so an application
// gives its brand scale to every text at once. `color` reads the context (`default`, `muted`) or a tone of the catalog,
// whose step 11 reacts to the surface the text is on. A text is not a surface: it declares nothing. `defineTheme`
// merges with Tailwind Merge, so the `class` of the consumer wins over the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * The steps of the scale of UI, each with the line height and the tracking of its row in packages/ui/DESIGN.md.
 * Shared with the recipe of `UITextLink`.
 */
export const textScale = {
	xs: 'text-xs leading-snug tracking-normal',
	sm: 'text-sm leading-normal tracking-normal',
	md: 'text-md leading-snug tracking-snug',
	lg: 'text-lg leading-normal tracking-normal',
	xl: 'text-xl leading-snug tracking-tight',
	'2xl': 'text-2xl leading-snug tracking-tight',
	'3xl': 'text-3xl leading-tight tracking-tight',
	'4xl': 'text-4xl leading-tight tracking-display',
	'5xl': 'text-5xl leading-tight tracking-display',
	'6xl': 'text-6xl leading-tight tracking-display',
} as const

/**
 * The roles of a text, each from its `--ui-text-<role>-size`, `-line-height` and `-tracking` tokens. Shared with the
 * recipe of `UISectionHeader`, whose titles are the `heading-*` and `display` roles.
 */
export const textRoles = {
	body: 'text-(length:--ui-text-body-size) leading-(--ui-text-body-line-height) tracking-(--ui-text-body-tracking)',
	lead: 'text-(length:--ui-text-lead-size) leading-(--ui-text-lead-line-height) tracking-(--ui-text-lead-tracking)',
	'heading-sm': 'text-(length:--ui-text-heading-sm-size) leading-(--ui-text-heading-sm-line-height) tracking-(--ui-text-heading-sm-tracking)',
	'heading-md': 'text-(length:--ui-text-heading-md-size) leading-(--ui-text-heading-md-line-height) tracking-(--ui-text-heading-md-tracking)',
	'heading-lg': 'text-(length:--ui-text-heading-lg-size) leading-(--ui-text-heading-lg-line-height) tracking-(--ui-text-heading-lg-tracking)',
	'heading-xl': 'text-(length:--ui-text-heading-xl-size) leading-(--ui-text-heading-xl-line-height) tracking-(--ui-text-heading-xl-tracking)',
	display: 'text-(length:--ui-text-display-size) leading-(--ui-text-display-line-height) tracking-(--ui-text-display-tracking)',
} as const

/**
 * The colors of a text: the two texts of the context and the step 11 of a tone of the catalog (`tone-auto` is the
 * accent of the surface the text is on). The neutral tone is left out: its step 11 is the muted text.
 */
export const textColors = {
	default: 'text-ui-foreground',
	muted: 'text-ui-muted',
	auto: 'tone-auto text-tone-11',
	primary: 'tone-primary text-tone-11',
	secondary: 'tone-secondary text-tone-11',
	success: 'tone-success text-tone-11',
	info: 'tone-info text-tone-11',
	warning: 'tone-warning text-tone-11',
	danger: 'tone-danger text-tone-11',
} as const

/**
 * Receta de `UIText`: `size`, `color`, `weight`, `font`, `align`, `wrap` y `truncate`. Sin ellas no añade más que
 * `min-w-0`: el texto hereda el tamaño, el color, el peso y la familia del que lo rodea.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * import { textTheme } from '@meekojs/ui/theme'
 *
 * const classes = textTheme({ size: 'heading-md', weight: 'semibold', wrap: 'balance' })
 * ```
 */
export const textTheme = defineTheme({
	base: 'min-w-0',
	variants: {
		size: { ...textScale, ...textRoles },
		color: textColors,
		weight: {
			normal: 'font-normal',
			medium: 'font-medium',
			semibold: 'font-semibold',
			bold: 'font-bold',
		},
		font: {
			sans: 'font-sans',
			mono: 'font-mono',
			display: 'font-(family-name:--ui-font-display)',
		},
		align: {
			start: 'text-start',
			center: 'text-center',
			end: 'text-end',
			justify: 'text-justify',
		},
		wrap: {
			normal: '',
			balance: 'text-balance',
			pretty: 'text-pretty',
		},
		truncate: {
			true: 'truncate',
		},
	},
})

/** Variantes de la receta de `UIText`, derivadas de `textTheme`. */
export type TextThemeProps = ThemeVariants<typeof textTheme>

/**
 * Tamaño de un texto: un paso de la escala (`xs`, `sm`, `md`, `lg`, `xl`, `2xl`, `3xl`, `4xl`, `5xl`, `6xl`) o un
 * papel (`body`, `lead`, `heading-sm`, `heading-md`, `heading-lg`, `heading-xl`, `display`).
 */
export type UITextSize = NonNullable<TextThemeProps['size']>

/** Color de un texto: `default`, `muted`, `auto`, `primary`, `secondary`, `success`, `info`, `warning` o `danger`. */
export type UITextColor = NonNullable<TextThemeProps['color']>

/** Peso de un texto: `normal`, `medium`, `semibold` o `bold`. */
export type UITextWeight = NonNullable<TextThemeProps['weight']>

/** Familia de un texto: `sans`, `mono` o `display` (`--ui-font-display`). */
export type UITextFont = NonNullable<TextThemeProps['font']>

/** Alineación de un texto: `start`, `center`, `end` o `justify`. */
export type UITextAlign = NonNullable<TextThemeProps['align']>

/** Cómo se parten las líneas: `normal`, `balance` o `pretty`. */
export type UITextWrap = NonNullable<TextThemeProps['wrap']>
