// The look of <UILayoutDashboard>: the standard shell of an admin panel, a sidebar at the full height of the window
// beside a column with the top bar and the zone of the page. Each property is set by one part only: how the window
// scrolls lives in `scroll` and the content of a table or a panel at the edges in `flush`.
import type { ThemeVariants } from '../../../utils/theme'

import { clearOfHeader, windowShell } from '../../../theme/base/page-scroll'
import { menuOnly, shellBar } from '../../../theme/base/shell-bar'
import { skipLink } from '../../../theme/base/skip-link'
import { defineTheme } from '../../../utils/theme'
import { containerGutters, slotScale } from '../../Container/theme'

/** With a subheader the bar wraps: the title row and the subheader are lines of the same bar, with room around them. */
export const stackedBar = 'flex-wrap content-center gap-y-2 py-2'

/** A content narrower than the page that starts at the start of the column instead of being centered: it is a container without its automatic side margins. */
export const alignStart = 'mx-0'

/** The side margins of the top bar: those of the content, except that `none` keeps the controls of the bar off the edge. */
const barGutters = { ...containerGutters, none: containerGutters.md }

/**
 * The look of <UILayoutDashboard>. The root is a row (a column below the `sidebar` breakpoint, so the strip of a
 * <UISidebar> with `bar` stays on top); its column holds the top bar and the page. With `scroll: 'page'` the document
 * scrolls and both bars stick; with `'main'` the shell is as tall as the window and only the zone of the page (`main`) scrolls.
 */
export const layoutDashboardTheme = defineTheme({
	slots: {
		base: 'flex w-full font-sans text-ui-foreground max-sidebar:flex-col',
		skip: skipLink,
		column: 'flex min-w-0 flex-1 flex-col',
		// The bar sticks at the top of the window; the sidebar sticks by itself, under `--ui-sidebar-top` (0 here).
		header: ['sticky top-0 z-(--ui-z-sticky)', clearOfHeader, shellBar],
		// A second row of the bar, under the title row (tabs, a sub-navigation): it takes the whole width of the bar.
		subheader: 'min-w-0 basis-full',
		// The button that opens the drawer of the sidebar: only where the sidebar is not in the row.
		menu: menuOnly,
		main: 'flex min-w-0 flex-1 flex-col',
		// Width and gutter are those of <UIContainer> (`containerTheme`), applied by the component.
		content: '',
	},
	variants: {
		scroll: {
			page: { base: 'min-h-(--ui-viewport-height)' },
			// `relative`, so that what is positioned in the page scrolls with it.
			main: { base: windowShell, column: 'min-h-0', main: 'relative min-h-0 overflow-y-auto overscroll-contain' },
		},
		// The bar starts and ends where the content does.
		gutter: slotScale('header', barGutters, 'px-(--ui-container-padding)'),
		// A content with a `width` is centered; `start` leaves it at the start of the column, so the title does not move between pages of different width.
		align: {
			center: '',
			start: { content: alignStart },
		},
		// The content takes the whole height of `main`, and the page puts no padding around it.
		flush: {
			false: { content: 'pt-8 pb-12' },
			true: { content: 'flex min-h-0 flex-1 flex-col' },
		},
	},
	compoundVariants: [
		// As the document does: the page is as wide with the scrollbar as without it. A flush content is a box that scrolls by itself.
		{ scroll: 'main', flush: false, class: { main: '[scrollbar-gutter:stable]' } },
	],
	defaultVariants: {
		scroll: 'page',
		align: 'center',
		gutter: 'md',
		flush: false,
	},
})

/** Variantes de la receta `layoutDashboardTheme`, derivadas de ella. */
export type LayoutDashboardThemeProps = ThemeVariants<typeof layoutDashboardTheme>
