// The look of <UIItemGroup>: the list of <UIItem> rows, divided by lines, inside a card or apart, in one column or in a
// grid. The lines are the borders of the rows, which are transparent in every row (../theme.ts): the selectors of the
// group win over them. In one column each row but the last draws its bottom line; in a grid every cell opens with its
// top line, so the last row does not depend on how many cells it has. Rows that touch each other lose their corners
// through `--ui-item-radius`, and a `flush` group takes their side padding through `--ui-item-padding-x`: each row
// reads both.
import type { ThemeVariants } from '../../../utils/theme'

import { defineTheme } from '../../../utils/theme'

/** The line between two rows of one column, never after the last one. */
const lineBetween = '[&>:not(:last-child)]:border-b-ui-border'

/**
 * Receta de `UIItemGroup`: `layout` (`divided`, `card` o `spaced`), `columns` (`1`, `2` o `3`), `bordered` y `flush`,
 * con el slot `base`. Sin ellas es `divided` en una columna: filas separadas por líneas. `card` las mete en una caja con
 * borde y `spaced` las separa con un hueco, cada una con su `variant`. `columns` las reparte en una rejilla desde `md`
 * (y en tres desde `lg`), `bordered` añade una línea arriba y otra abajo de la lista y `flush` quita el relleno lateral
 * de sus filas. Sus filas son `<UIItem as="li">`.
 *
 * @example
 * ```ts
 * import { itemGroupTheme } from '@meekojs/ui/theme'
 *
 * const base = itemGroupTheme({ layout: 'card' })
 * const editorial = itemGroupTheme({ columns: 3, bordered: true, flush: true })
 * ```
 */
export const itemGroupTheme = defineTheme({
	base: 'm-0 flex min-w-0 list-none flex-col p-0',
	variants: {
		layout: {
			divided: '[--ui-item-radius:0]',
			card: 'ui-surface-neutral overflow-hidden rounded-lg border-(length:--ui-border-width) border-solid border-ui-border bg-ui-surface [--ui-item-radius:0]',
			spaced: 'gap-2',
		},
		columns: {
			1: '',
			2: 'md:grid md:grid-cols-2 md:gap-x-8',
			3: 'md:grid md:grid-cols-2 md:gap-x-8 lg:grid-cols-3',
		},
		bordered: {
			false: '',
			true: 'border-x-0 border-y-(length:--ui-border-width) border-solid border-ui-border',
		},
		flush: {
			false: '',
			true: '[--ui-item-padding-x:0]',
		},
	},
	compoundVariants: [
		{ layout: 'divided', columns: 1, class: lineBetween },
		{ layout: 'card', class: lineBetween },
		// A grid: every cell opens with its line; with `bordered` the first one is the line of the list.
		{ layout: 'divided', columns: [2, 3], class: '[&>*]:border-t-ui-border' },
		{ layout: 'divided', columns: [2, 3], bordered: true, class: 'border-t-0' },
	],
	defaultVariants: { layout: 'divided', columns: 1, bordered: false, flush: false },
})

/** Variantes de la receta de `UIItemGroup`, derivadas de `itemGroupTheme`. */
export type ItemGroupThemeProps = ThemeVariants<typeof itemGroupTheme>
