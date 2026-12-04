// The look of <UISeparator>: a line of the border of the context, horizontal or vertical. With a label the line
// is drawn twice, before and after the text, with the pseudo-elements of the box, so the label is the only
// content. A separator is not a surface: it reads `--ui-border` and `--ui-foreground-muted` and declares nothing.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UISeparator`: `orientation` (`horizontal` por defecto o `vertical`) y `labeled`, con los slots `base`
 * y `label`. Sin etiqueta, `base` es la propia línea; con ella, una caja flexible con una línea a cada lado.
 *
 * @example
 * ```ts
 * import { separatorTheme } from '@meekojs/ui/theme'
 *
 * const { base } = separatorTheme({ orientation: 'vertical' })
 * ```
 */
export const separatorTheme = defineTheme({
	slots: {
		base: 'meeko-ui-component m-0 shrink-0 border-0 p-0',
		/** The text between the two lines of a separator with a label. */
		label: 'font-sans text-sm leading-snug whitespace-nowrap text-ui-muted',
	},
	variants: {
		orientation: {
			horizontal: { base: 'w-full' },
			vertical: { base: 'self-stretch' },
		},
		labeled: {
			true: {},
			false: { base: 'bg-ui-border' },
		},
	},
	compoundVariants: [
		{ orientation: 'horizontal', labeled: false, class: { base: 'block h-(--ui-border-width)' } },
		{ orientation: 'vertical', labeled: false, class: { base: 'inline-block min-h-4 w-(--ui-border-width)' } },
		{
			orientation: 'horizontal',
			labeled: true,
			class: {
				base: [
					'flex items-center gap-3',
					'before:h-(--ui-border-width) before:flex-1 before:bg-ui-border after:h-(--ui-border-width) after:flex-1 after:bg-ui-border',
				],
			},
		},
		{
			orientation: 'vertical',
			labeled: true,
			class: {
				base: [
					'inline-flex min-h-16 flex-col items-center gap-3',
					'before:w-(--ui-border-width) before:flex-1 before:bg-ui-border after:w-(--ui-border-width) after:flex-1 after:bg-ui-border',
				],
			},
		},
	],
	defaultVariants: { orientation: 'horizontal', labeled: false },
})

/** Variantes de la receta de `UISeparator`, derivadas de `separatorTheme`. */
export type SeparatorThemeProps = ThemeVariants<typeof separatorTheme>

/** Orientación de un separador: `horizontal` o `vertical`. */
export type UISeparatorOrientation = NonNullable<SeparatorThemeProps['orientation']>
