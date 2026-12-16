// The look of <UILayoutDocs>. The columns of the body live in one compound variant per set of zones.
import type { ThemeVariants } from '../../../utils/theme'

import { initialScrollMargin, initialScrollToCurrent } from '../../../theme/base/initial-scroll'
import { sideColumn } from '../../../theme/base/side-column'
import { skipLink } from '../../../theme/base/skip-link'
import { defineTheme } from '../../../utils/theme'

/**
 * The look of <UILayoutDocs>. `group/page` lets what lives inside a page (the collapsible <UITableOfContents>) know
 * it. Below `desktop` the aside leaves, and below `sidebar` the sidebar gives its place to the bar.
 */
export const layoutDocsTheme = defineTheme({
	slots: {
		base: 'group/page flex min-h-(--ui-viewport-height) flex-col font-sans text-ui-foreground',
		skip: skipLink,
		// Notices under the header, on the width of the page; without any, it takes no room.
		notices: 'mx-auto box-border grid w-full max-w-(--ui-page-width) gap-2 px-(--ui-container-gutter-md) pt-3 not-has-[*]:hidden',
		// The bar of the sidebar below `sidebar`: it covers what scrolls under it with the surface of the context, the page's.
		// A class of surface cannot go behind a breakpoint, and the page context already lives on the nearest ancestor.
		bar: [
			'hidden max-sidebar:sticky max-sidebar:top-(--ui-header-height) max-sidebar:z-(--ui-z-sticky) max-sidebar:flex max-sidebar:items-center max-sidebar:gap-3',
			'max-sidebar:min-h-(--ui-control-height-lg) max-sidebar:border-b-(length:--ui-border-width) max-sidebar:border-b-ui-border max-sidebar:bg-ui-surface max-sidebar:px-(--ui-container-gutter-md)',
		],
		body: 'mx-auto box-border grid w-full max-w-(--ui-page-width) flex-1 gap-12 px-(--ui-container-gutter-md) max-desktop:gap-10',
		sidebar: [sideColumn, initialScrollToCurrent, initialScrollMargin, 'max-sidebar:hidden'],
		main: 'min-w-0 pt-10 pb-20 max-sidebar:pt-6',
		aside: [sideColumn, 'max-desktop:hidden'],
	},
})

/**
 * The columns of the body of <UILayoutDocs>, by the zones it has; they are not props, the snippets decide them. The
 * aside comes after the article in the document, and on a slow page it arrives much later: its column is in the
 * opening tag of the body, so the text is not laid out again when it appears.
 */
export const layoutDocsColumnsTheme = defineTheme({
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

/** Variantes de la receta `layoutDocsTheme`, derivadas de ella. */
export type LayoutDocsThemeProps = ThemeVariants<typeof layoutDocsTheme>

/** Variantes de la receta `layoutDocsColumnsTheme`, derivadas de ella. */
export type LayoutDocsColumnsThemeProps = ThemeVariants<typeof layoutDocsColumnsTheme>
