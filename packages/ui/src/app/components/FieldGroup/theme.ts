// The look of <UIFieldGroup>: a group of fields wrapped in <UIField> (or of rows of settings with <UISwitch>) that paints
// no surface of its own: the box is the one of the <UICard> or of the panel that contains it. `gap` sets the space
// between the header, the fields and the footer; `columns` lays the fields out in one, two or three columns (a child
// takes two with `sm:col-span-2`), and `layout="horizontal"` puts each label beside its control from `sm`. Each line of fields is two rows, the labels and the rest, that <UIField> takes with
// subgrid; `0fr` gives the height of any other child to the second one, so it never pushes a label away, and
// `max-content` takes that height whole from a child with a `min-height` of its own.
// `divided` is for the body of a <UICard> with padding: the group cancels that padding to reach the edges (above and
// below only where it starts or ends the body, and with `!` because the card resets those margins), and each child
// becomes a row with the same padding (`p-(--card-padding)`) separated by a line of `border-ui-border`, like the rows of
// a settings page. The legend takes the text of the page and the description the muted one; with `hideLegend` the legend is only announced. There is no `color`
// or `variant`: a group has no treatment of its own. `defineTheme` merges the classes with Tailwind Merge, so the `class`
// of the consumer and its `ui` per slot win over the ones of the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIFieldGroup`, con los slots `base` (el `<fieldset>` o el `<div>`), `legend`, `description`, `items` (la
 * rejilla de campos) y `footer`, y las variantes `columns` (`1`, `2` o `3`), `layout`
 * (`stacked` u `horizontal`), `gap` (`sm`, `md` o `lg`), `divided` y
 * `hideLegend`. Sin ellas es una columna de campos con separación `md` y la leyenda visible.
 *
 * @example
 * ```ts
 * import { fieldGroupTheme } from '@meekojs/ui/theme'
 *
 * const { base, items } = fieldGroupTheme({ columns: '2', gap: 'lg' })
 * ```
 */
export const fieldGroupTheme = defineTheme({
	slots: {
		base: 'm-0 flex min-w-0 flex-col [border:0] p-0 font-sans text-ui-foreground',
		// A <legend> takes no part in the `gap` of its <fieldset>: its margin is that gap, or less before a description.
		legend: 'p-0 has-[+p]:mb-1 text-base/[inherit] font-semibold text-ui-foreground',
		description: 'm-0 text-sm/[inherit] text-ui-muted',
		// `items-start`: a <UIField> is a grid and, stretched to the height of the row, it would pull its label away from its control.
		items: 'grid min-w-0 grid-cols-1 items-start',
		footer: 'flex flex-wrap items-center gap-3',
	},
	variants: {
		columns: {
			'1': {},
			'2': { items: 'sm:grid-cols-2' },
			'3': { items: 'sm:grid-cols-2 lg:grid-cols-3' },
		},
		layout: {
			stacked: {},
			horizontal: { items: 'meeko-ui-field-beside' },
		},
		gap: {
			sm: { base: 'gap-3', legend: 'mb-3', items: 'gap-3' },
			md: { base: 'gap-4', legend: 'mb-4', items: 'gap-4' },
			lg: { base: 'gap-6', legend: 'mb-6', items: 'gap-6' },
		},
		divided: {
			true: {
				base: '-mx-(--card-padding) first:-mt-(--card-padding)! last:-mb-(--card-padding)!',
				legend: 'mb-0 has-[+p]:mb-0 px-(--card-padding) pt-(--card-padding) pb-1',
				description: 'px-(--card-padding)',
				items: 'divide-y divide-ui-border *:p-(--card-padding)',
				footer: 'border-t border-ui-border p-(--card-padding)',
			},
			false: {},
		},
		hideLegend: {
			true: { legend: 'sr-only' },
			false: {},
		},
	},
	compoundVariants: [
		{ divided: false, layout: 'stacked', class: { items: 'meeko-ui-field-rows auto-rows-[auto_minmax(max-content,0fr)] *:row-span-2' } },
		// Divided rows touch each other: the space between them is their padding and the line.
		{ divided: true, gap: ['sm', 'md', 'lg'], class: { base: 'gap-0', items: 'gap-0' } },
	],
	defaultVariants: { columns: '1', layout: 'stacked', gap: 'md', divided: false, hideLegend: false },
})

/** Variantes de la receta de `UIFieldGroup`, derivadas de `fieldGroupTheme`. */
export type FieldGroupThemeProps = ThemeVariants<typeof fieldGroupTheme>

/** Columnas de la rejilla de campos de un grupo: `1`, `2` desde `sm` o `3` desde `lg` (dos desde `sm`). */
export type UIFieldGroupColumns = NonNullable<FieldGroupThemeProps['columns']>

/** Separación entre la cabecera, los campos y el pie de un grupo: `sm`, `md` o `lg`. */
export type UIFieldGroupGap = NonNullable<FieldGroupThemeProps['gap']>

/** Dónde va la etiqueta de cada campo de un grupo: encima del control (`stacked`) o a su lado (`horizontal`). */
export type UIFieldGroupLayout = NonNullable<FieldGroupThemeProps['layout']>
