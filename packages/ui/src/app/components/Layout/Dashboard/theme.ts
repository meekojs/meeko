// The look of <UILayoutDashboard>: the standard shell of an admin panel, a sidebar at the full height of the window
// beside a column with the top bar and the single <main>. Each property is set by one part only: how the window
// scrolls lives in `scroll` and the content of a table or a panel at the edges in `flush`.
import type { ThemeVariants } from '../../../utils/theme'

import { skipLink } from '../../../theme/base/skip-link'
import { defineTheme } from '../../../utils/theme'

/**
 * The look of <UILayoutDashboard>. The root is a row (a column below the `sidebar` breakpoint, so the strip of a
 * <UISidebar> with `bar` stays on top); its column holds the top bar and `<main>`. With `scroll: 'page'` the document
 * scrolls and both bars stick; with `'main'` the shell is as tall as the window and only `<main>` scrolls.
 */
export const layoutDashboardTheme = defineTheme({
	slots: {
		base: 'flex w-full font-sans text-ui-foreground max-sidebar:flex-col',
		skip: skipLink,
		column: 'flex min-w-0 flex-1 flex-col',
		// The bar sticks at the top of the window; the sidebar sticks by itself, under `--ui-sidebar-top` (0 here).
		header: [
			'sticky top-0 z-(--ui-z-sticky) flex min-h-(--ui-header-height) flex-none items-center gap-3 px-(--ui-container-gutter-md)',
			'border-b-(length:--ui-border-width) border-b-ui-border bg-ui-surface',
		],
		// The button that opens the drawer of the sidebar: only where the sidebar is not in the row.
		menu: 'sidebar:hidden',
		// It takes the focus from the skip link only to move the reading position: a ring around it says nothing.
		main: 'flex min-w-0 flex-1 flex-col focus:outline-none',
		// Width and gutter are those of <UIContainer> (`containerTheme`), applied by the component.
		content: '',
	},
	variants: {
		scroll: {
			page: { base: 'min-h-dvh' },
			main: { base: 'h-dvh overflow-hidden', column: 'min-h-0', main: 'min-h-0 overflow-y-auto overscroll-contain' },
		},
		// The content takes the whole height of `<main>`, and the page puts no padding around it.
		flush: {
			false: { content: 'pt-8 pb-12' },
			true: { content: 'flex-1' },
		},
	},
	defaultVariants: {
		scroll: 'page',
		flush: false,
	},
})

/** A top bar with only the menu button has nothing to show on a screen wide enough for the sidebar. */
export const menuOnly = 'sidebar:hidden'

/** Variantes de la receta `layoutDashboardTheme`, derivadas de ella. */
export type LayoutDashboardThemeProps = ThemeVariants<typeof layoutDashboardTheme>
