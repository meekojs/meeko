import type { ThemeVariants } from '../../utils/theme'

import { disabledBusy } from '../../theme/base/button'
import { defineTheme } from '../../utils/theme'

/**
 * The look of <UIPagination>: the count, and at the end of the row the action that loads more or, in the
 * numbered mode, the list of pages. Pages and controls are buttons of `size: 'sm'` (Button/theme):
 * the current page `solid` and `primary`, the rest `ghost` and `neutral`; these slots only add what the button
 * does not decide.
 */
export const paginationTheme = defineTheme({
	slots: {
		base: 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 font-sans',
		count: 'm-0 text-sm/[inherit] text-text-soft [font-variant-numeric:tabular-nums]',
		// A neutral outline button (Button/theme) at the end of the row, with a spinner while the next page loads.
		action: ['ms-auto', disabledBusy],
		list: 'my-0 me-0 ms-auto flex list-none flex-wrap items-center gap-1 p-0',
		item: 'flex',
		// A number is at least a square, and its figures keep their width from one page to the next.
		page: 'min-w-(--ui-control-height-sm) [font-variant-numeric:tabular-nums] aria-disabled:cursor-progress',
		// Previous, next, first and last: a square with its icon.
		control: 'aria-disabled:cursor-progress',
		// The arrows point the way of the reading.
		icon: 'rtl:[scale:-1_1]',
		ellipsis: 'inline-flex min-w-(--ui-control-height-sm) justify-center text-sm/[inherit] text-text-soft select-none',
	},
})

/** Variantes de la receta `paginationTheme`, derivadas de ella. */
export type PaginationThemeProps = ThemeVariants<typeof paginationTheme>
