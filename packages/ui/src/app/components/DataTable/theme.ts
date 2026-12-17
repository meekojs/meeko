// The look of <UIDataTable>: the toolbar over a <UITable>, and the footer with the selection and the pages. The table, the
// pages (./Pagination/theme.ts) and the menu of columns keep their own recipes; these slots only place them and style what
// a data table adds: the sort button of a header and the checkbox of a row. Each property is set by one part only.
import type { ThemeVariants } from '../../utils/theme'

import { choiceBox, choiceBoxBorder, choiceInput, choiceLabelLayout, choiceLabelState } from '../../theme/base/choice'
import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'
import { dash, tick } from '../Checkbox/theme'

/**
 * Receta de `UIDataTable`, con los slots `base`, `toolbar`, `filter`, `tools`, `table` (el contenedor de la tabla), `bodyRow` (cada fila del cuerpo), `rowButton` (el botón de una fila que se pulsa),
 * `sortButton`, `sortIcon`, `selectLabel`, `select` (la casilla de una fila), `columns` (las casillas del menú de
 * columnas), `column`, `footer`, `selection` y `pagination`. Sin variantes: la densidad y la distribución son las de
 * `UITable`.
 *
 * @example
 * ```ts
 * import { dataTableTheme } from '@meekojs/ui/theme'
 *
 * const { toolbar, footer } = dataTableTheme()
 * ```
 */
export const dataTableTheme = defineTheme({
	slots: {
		// While `data-loading` is on, the rows are dimmed (opacity does not move the layout) until the new ones arrive.
		base: [
			'grid min-w-0 gap-3 font-sans text-ui-foreground',
			'[&_tbody]:transition-opacity [&_tbody]:duration-(--ui-duration-fast) [&_tbody]:ease-[ease] motion-reduce:[&_tbody]:transition-none [&[data-loading]_tbody]:opacity-(--ui-opacity-disabled)',
		],
		toolbar: 'flex flex-wrap items-center gap-2',
		filter: 'w-full min-w-40 flex-1 sm:max-w-xs',
		// What the app adds with the `toolbar` snippet, and the menu of columns, at the end of the row.
		tools: 'ms-auto flex flex-wrap items-center gap-2',
		// The frame of the table: its container clips what scrolls, and it brings the radius and the border.
		// The classes of the rows of the body of the table (`ui.bodyRow` of <UITable>) and of the button of a pressable row.
		// While the table sorts (`data-ui-table-sorting`, during its View Transition) each row is an element of its own that moves to its new place.
		// Without `match-element` nothing is named and the change is immediate. The rest of the page does not animate (view-transitions.css).
		bodyRow: 'supports-[view-transition-name:match-element]:[html:active-view-transition-type(ui-table-sort)_[data-ui-table-sorting]_&]:[view-transition-class:ui-table-row] supports-[view-transition-name:match-element]:[html:active-view-transition-type(ui-table-sort)_[data-ui-table-sorting]_&]:[view-transition-name:match-element]',
		rowButton: '',
		table: 'rounded-lg border-(length:--ui-border-width) border-solid border-ui-border',
		// The header of a sortable column is a button that looks like its text: the arrow says the state, the `aria-sort` of the <th> tells it, and `data-sort` of the button styles it.
		sortButton: [
			'm-0 -ms-1.5 inline-flex cursor-pointer items-center gap-1 rounded-sm border-0 bg-transparent px-1.5 py-0.5 font-[inherit] text-inherit [text-align:inherit]',
			'group/sort hover:text-ui-foreground data-sort:text-ui-foreground',
			'transition-colors duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none',
			focusRing,
		],
		sortIcon: 'size-4 shrink-0 opacity-50 group-data-sort/sort:opacity-100',
		// The label around the box makes the target larger than the box, as in a coarse pointer.
		// The header's is the label of a <UICheckbox>, whose own height as a row of a form gives way: only the box and its margin count.
		selectLabel: [choiceLabelLayout, choiceLabelState, '-m-2 p-2 min-h-0 pointer-coarse:min-h-0'],
		select: [...choiceInput, choiceBox, choiceBoxBorder, tick, dash],
		columns: 'm-0 grid min-w-0 gap-1 border-0 p-0',
		column: [choiceLabelLayout, choiceLabelState, 'min-h-(--ui-control-height-md) rounded-sm px-2 text-md hover:bg-ui-hover has-disabled:hover:bg-transparent pointer-coarse:min-h-(--ui-control-height-lg)'],
		footer: 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2',
		selection: 'm-0 text-sm/[inherit] text-ui-muted [font-variant-numeric:tabular-nums]',
		pagination: 'ms-auto',
	},
})

/** Variantes de la receta de `UIDataTable`, derivadas de `dataTableTheme`: ninguna. */
export type DataTableThemeProps = ThemeVariants<typeof dataTableTheme>
