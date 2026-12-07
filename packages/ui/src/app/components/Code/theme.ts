// The look of <UICode>, a fragment of code inside a text (a file name, an identifier, a token). By default it has the
// colors of the code of UI, the cyan of the inline code of UIProse and of the title of a landing UIPageHeader
// (`--ui-color-code-*`), so a literal does not read as a link. With a `color` of the catalog it paints with that tone
// instead: `soft` with its step 3 and `outline` with its step 7, the text with its step 11 (the neutral one with the
// text of the context, as a paragraph). `plain` only gives the monospaced family. A fragment is not a control: it drops
// the pointer states of the catalog.
//
// With `size` `inherit` it is `--ui-prose-code-size` of the text around it, so a fragment inside a heading follows
// its scale. The border is always there (transparent but in `outline`) so that the three treatments measure the same,
// and `box-decoration-clone` keeps the padding where the line breaks. It ends the scope of UIProse
// (`meeko-ui-component`): the prose does not paint it again. `defineTheme` merges with Tailwind Merge, so the `class`
// of the consumer wins over the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { stillSelection } from '../../theme/base/still'
import { defineTheme } from '../../utils/theme'

/** The treatments of the catalog with a background or a border, without their pointer states, and every color. */
const selection = stillSelection(appearance({ variant: ['soft', 'outline'], color: true }).variants)

/**
 * Receta de `UICode`: `variant` (`soft`, `outline` o `plain`), `color` (`code`, los colores del código de UI, o un tono
 * del catálogo) y `size` (`inherit`, `xs`, `sm` o `md`). Sin ellas es un fragmento `soft` con los colores del código,
 * al `--ui-prose-code-size` del texto que lo rodea.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * import { codeTheme } from '@meekojs/ui/theme'
 *
 * const classes = codeTheme({ variant: 'outline', color: 'primary', class: 'whitespace-nowrap' })
 * ```
 */
export const codeTheme = defineTheme({
	base: [
		'meeko-ui-component rounded-sm border-(length:--ui-border-width) border-solid border-transparent',
		'box-decoration-clone p-(--ui-prose-code-padding) font-mono [font-variant-ligatures:none] [overflow-wrap:anywhere]',
	],
	variants: {
		variant: {
			...selection.variant,
			plain: 'border-0 bg-transparent p-0',
		},
		color: {
			code: '',
			...selection.color,
		},
		size: {
			inherit: 'text-(length:--ui-prose-code-size)',
			xs: 'text-xs/[inherit]',
			sm: 'text-sm/[inherit]',
			md: 'text-md/[inherit]',
		},
	},
	compoundVariants: [
		{ color: 'code', variant: 'soft', class: 'bg-code-soft text-code-text' },
		{ color: 'code', variant: 'outline', class: 'border-code-border text-code-text' },
		{ color: 'neutral', variant: ['soft', 'outline'], class: 'text-ui-foreground' },
	],
	defaultVariants: { variant: 'soft', color: 'code', size: 'inherit' },
})

/** Variantes de la receta de `UICode`, derivadas de `codeTheme`. */
export type CodeThemeProps = ThemeVariants<typeof codeTheme>

/** Tratamiento del código en línea: `soft`, `outline` o `plain`. */
export type UICodeVariant = NonNullable<CodeThemeProps['variant']>

/**
 * Color del código en línea: `code` (los colores del código de UI), `primary`, `secondary`, `neutral`, `success`,
 * `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está.
 */
export type UICodeColor = NonNullable<CodeThemeProps['color']>

/** Tamaño del código en línea: `inherit` (relativo al texto que lo rodea), `xs`, `sm` o `md`. */
export type UICodeSize = NonNullable<CodeThemeProps['size']>
