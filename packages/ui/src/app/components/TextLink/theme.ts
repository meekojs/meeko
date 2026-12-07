// The look of <UITextLink>, a link inside a text or a link that reads as text: no box, no padding, no height of a
// control. That look is <UILink>, a link with the look of a button. By default it is the link of UIProse: the accent of
// the surface it is on (`tone-auto`, its steps 11 and 7), always underlined, and the underline takes the color of the
// text under the pointer. `color` also takes the text of the context (`default`, `muted`), the color of the text around
// it (`inherit`) or a tone of the catalog; `underline` says when the line is drawn. `size` and `weight` inherit by
// default, so a link inside a paragraph measures and weighs as its text.
//
// The root stays `inline`, so a long link breaks with its paragraph: an icon in the content or in the `start` and `end`
// snippets has the size of the text and sits on its line (`--ui-icon-size-text`, `--ui-icon-text-align`). It ends the
// scope of UIProse and of the links of UITable (`meeko-ui-component`), which do not paint it again. The focus is the
// ring of the context. `defineTheme` merges with Tailwind Merge: the `class` of the consumer and its `ui` win.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'
import { textScale } from '../Text/theme'

/** An icon written in a slot: the size of the text, lowered to sit on its line like a letter. */
const textIcon = '[&>svg]:inline-block [&>svg]:size-(--ui-icon-size-text) [&>svg]:shrink-0 [&>svg]:align-(--ui-icon-text-align)'

/** A tone of the catalog: its step 11 for the text and its step 7 for the underline, which turns the text's on hover. */
const tone = (name: string) => ({ base: `${name} text-tone-11 decoration-tone-7 hover:decoration-current` })

/**
 * Receta de `UITextLink`: `color`, `underline`, `size` y `weight`, con los slots `base`, `start`, `end` e `icon` (el
 * icono de un enlace externo). Sin ellas es el enlace de `UIProse`: el acento de la superficie, siempre subrayado, con
 * el tamaño y el peso del texto que lo rodea.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * import { textLinkTheme } from '@meekojs/ui/theme'
 *
 * const { base, icon } = textLinkTheme({ color: 'muted', underline: 'hover' })
 * const classes = base({ class: 'ms-auto' })
 * ```
 */
export const textLinkTheme = defineTheme({
	slots: {
		base: [
			'meeko-ui-component cursor-pointer rounded-xs decoration-(length:--ui-border-width) underline-offset-(--ui-underline-offset)',
			'transition-[color,text-decoration-color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none',
			focusRing,
			textIcon,
		],
		/** Decorative content before the text. */
		start: ['me-1 inline-flex items-center align-(--ui-icon-text-align)', textIcon],
		/** Decorative content after the text. */
		end: ['ms-1 inline-flex items-center align-(--ui-icon-text-align)', textIcon],
		/** The icon of an external link, after the text. */
		icon: 'ms-1 inline-block align-(--ui-icon-text-align)',
	},
	variants: {
		color: {
			auto: tone('tone-auto'),
			default: { base: 'text-ui-foreground decoration-ui-border-strong hover:decoration-current' },
			muted: { base: 'text-ui-muted decoration-ui-border-strong hover:text-ui-foreground hover:decoration-current' },
			inherit: { base: 'text-inherit decoration-current' },
			primary: tone('tone-primary'),
			secondary: tone('tone-secondary'),
			success: tone('tone-success'),
			info: tone('tone-info'),
			warning: tone('tone-warning'),
			danger: tone('tone-danger'),
		},
		underline: {
			always: { base: 'underline' },
			hover: { base: 'no-underline hover:underline' },
			none: { base: 'no-underline' },
		},
		size: {
			inherit: {},
			xs: { base: textScale.xs },
			sm: { base: textScale.sm },
			md: { base: textScale.md },
			lg: { base: textScale.lg },
		},
		weight: {
			inherit: {},
			medium: { base: 'font-medium' },
			semibold: { base: 'font-semibold' },
		},
	},
	defaultVariants: { color: 'auto', underline: 'always', size: 'inherit', weight: 'inherit' },
})

/** Variantes de la receta de `UITextLink`, derivadas de `textLinkTheme`. */
export type TextLinkThemeProps = ThemeVariants<typeof textLinkTheme>

/**
 * Color de un enlace de texto: `auto` (el acento de la superficie), `default`, `muted`, `inherit`, `primary`,
 * `secondary`, `success`, `info`, `warning` o `danger`.
 */
export type UITextLinkColor = NonNullable<TextLinkThemeProps['color']>

/** Cuándo se subraya un enlace de texto: `always`, `hover` o `none`. */
export type UITextLinkUnderline = NonNullable<TextLinkThemeProps['underline']>

/** Tamaño de un enlace de texto: `inherit` o un paso de la escala, `xs`, `sm`, `md` o `lg`. */
export type UITextLinkSize = NonNullable<TextLinkThemeProps['size']>

/** Peso de un enlace de texto: `inherit`, `medium` o `semibold`. */
export type UITextLinkWeight = NonNullable<TextLinkThemeProps['weight']>
