// The look of <UIPage>. Each property is set by one part only: what changes with the
// layout lives in each value of `layout`, and the columns of the body in one compound variant per set of zones.
import type { ThemeVariants } from '../../utils/theme'

import { skipLink } from '../../theme/base/skip-link'
import { defineTheme } from '../../utils/theme'

/**
 * A side column: it stays under the header and scrolls on its own, with a scrollbar only while in use. The thumb is
 * `--ui-color-border-strong` of the page, not the context: the column is the chrome of the page, as the scrollbar of
 * base.css, and both keep the same color.
 */
const sideColumn = [
	'sticky top-(--ui-header-height) [align-self:start] pt-8 pb-10 max-h-[calc(100dvh-var(--ui-header-height))]',
	'overflow-y-auto overscroll-contain [scrollbar-gutter:stable] [scrollbar-width:thin]',
	'[scrollbar-color:transparent_transparent] hover:[scrollbar-color:var(--ui-color-border-strong)_transparent] focus-within:[scrollbar-color:var(--ui-color-border-strong)_transparent]',
]

/**
 * The look of <UIPage>. `group/page` lets what lives inside a page (the collapsible <UITableOfContents>) know
 * it. Below `desktop` the aside leaves, and below `sidebar` the sidebar gives its place to the bar.
 */
export const pageTheme = defineTheme({
	slots: {
		base: 'group/page flex min-h-dvh flex-col font-sans text-ui-foreground',
		skip: skipLink,
		// Notices under the header, on the width of the page; without any, it takes no room.
		notices: 'mx-auto box-border grid w-full max-w-(--ui-page-width) gap-2 px-(--ui-container-gutter-md) pt-3 not-has-[*]:hidden',
		// The bar of the sidebar below `sidebar`: it covers what scrolls under it with the surface of the context, the page's.
		// A class of surface cannot go behind a breakpoint, and the page context already lives on the nearest ancestor.
		bar: [
			'hidden max-sidebar:sticky max-sidebar:top-(--ui-header-height) max-sidebar:z-(--ui-z-sticky) max-sidebar:flex max-sidebar:items-center max-sidebar:gap-3',
			'max-sidebar:min-h-(--ui-control-height-lg) max-sidebar:border-b-(length:--ui-border-width) max-sidebar:border-b-ui-border max-sidebar:bg-ui-surface max-sidebar:px-(--ui-container-gutter-md)',
		],
		body: 'mx-auto box-border w-full flex-1',
		sidebar: [sideColumn, 'max-sidebar:hidden'],
		// It takes the focus from the skip link only to move the reading position: a ring around it says nothing.
		main: 'min-w-0 focus:outline-none',
		aside: [sideColumn, 'max-desktop:hidden'],
	},
	variants: {
		layout: {
			docs: {
				body: 'grid max-w-(--ui-page-width) gap-12 px-(--ui-container-gutter-md) max-desktop:gap-10',
				main: 'pt-10 pb-20 max-sidebar:pt-6',
			},
			dashboard: {
				body: 'grid max-w-(--ui-page-width) gap-8 px-(--ui-container-gutter-md)',
				main: 'pt-8 pb-12',
			},
			// Each section of a landing page sets its own width, with <UIContainer> or a band.
			landing: {
				body: 'block max-w-none gap-12 px-0 max-desktop:gap-10',
				main: 'pt-0 pb-0',
			},
		},
	},
	defaultVariants: {
		layout: 'docs',
	},
})

/**
 * The columns of the body of <UIPage>, by the zones it has; they are not props, the snippets decide them. The
 * aside comes after <main> in the document, and on a slow page it arrives much later: its column is in the
 * opening tag of the body, so the text is not laid out again when it appears.
 */
export const pageColumnsTheme = defineTheme({
	variants: {
		sidebar: {
			true: '',
			false: '',
		},
		aside: {
			true: '',
			false: '',
		},
	},
	compoundVariants: [
		{ sidebar: false, aside: false, class: 'grid-cols-[minmax(0,1fr)]' },
		{ sidebar: true, aside: false, class: 'grid-cols-[var(--ui-page-sidebar-width)_minmax(0,1fr)] max-sidebar:grid-cols-[minmax(0,1fr)]' },
		{ sidebar: false, aside: true, class: 'grid-cols-[minmax(0,1fr)_var(--ui-page-aside-width)] max-desktop:grid-cols-[minmax(0,1fr)]' },
		{
			sidebar: true,
			aside: true,
			class: 'grid-cols-[var(--ui-page-sidebar-width)_minmax(0,1fr)_var(--ui-page-aside-width)] max-desktop:grid-cols-[var(--ui-page-sidebar-width)_minmax(0,1fr)] max-sidebar:grid-cols-[minmax(0,1fr)]',
		},
	],
	defaultVariants: {
		sidebar: false,
		aside: false,
	},
})

/** Variantes de la receta `pageTheme`, derivadas de ella. */
export type PageThemeProps = ThemeVariants<typeof pageTheme>

/** Variantes de la receta `pageColumnsTheme`, derivadas de ella. */
export type PageColumnsThemeProps = ThemeVariants<typeof pageColumnsTheme>
