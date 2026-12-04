// The look of <UIItemGroup>: the list of <UIItem> rows, divided by lines, inside a card or apart. The lines are the
// bottom border of each row but the last, which is transparent in every row (../theme.ts): the selector wins over it.
// Rows that touch each other lose their corners through `--ui-item-radius`, which each row reads.
import type { ThemeVariants } from '../../../utils/theme'

import { defineTheme } from '../../../utils/theme'

/**
 * Receta de `UIItemGroup`: `layout` (`divided`, `card` o `spaced`), con el slot `base`. Sin ella es `divided`: filas
 * separadas por líneas. `card` las mete en una caja con borde y `spaced` las separa con un hueco, cada una con su
 * `variant`. Sus filas son `<UIItem as="li">`.
 *
 * @example
 * ```ts
 * import { itemGroupTheme } from '@meekojs/ui/theme'
 *
 * const base = itemGroupTheme({ layout: 'card' })
 * ```
 */
export const itemGroupTheme = defineTheme({
	base: 'm-0 flex min-w-0 list-none flex-col p-0',
	variants: {
		layout: {
			divided: '[--ui-item-radius:0] [&>:not(:last-child)]:border-b-ui-border',
			card: 'ui-surface-neutral overflow-hidden rounded-lg border-(length:--ui-border-width) border-solid border-ui-border bg-ui-surface [--ui-item-radius:0] [&>:not(:last-child)]:border-b-ui-border',
			spaced: 'gap-2',
		},
	},
	defaultVariants: { layout: 'divided' },
})

/** Variantes de la receta de `UIItemGroup`, derivadas de `itemGroupTheme`. */
export type ItemGroupThemeProps = ThemeVariants<typeof itemGroupTheme>
