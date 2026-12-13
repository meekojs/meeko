// The look of <UILayoutBlog>: the zones of the reading page inside the content of <UILayoutDefault>, which paints the
// shell (the header, the footer and the skip link). Each property is set by one part only: the width and the gutter
// live in their variants, and where each zone sits in the grid in one compound variant per set of columns. The
// classes are written whole: the stylesheet finds them by scanning the source, not by evaluating it.
import type { ThemeVariants } from '../../../utils/theme'

import { sideColumn } from '../../../theme/base/side-column'
import { defineTheme } from '../../../utils/theme'
import { containerGutters, containerSizes, slotScale } from '../../Container/theme'

/**
 * The look of <UILayoutBlog>. The body is a centered grid of one or two columns (the reading one and the aside, of
 * `--ui-page-aside-width`) with two rows: the content and what comes after. The aside spans both, so its sticky column
 * lasts as long as the page. Below `desktop` the aside leaves and there is one column, with the aside in a fold above the content if `asideLabel` is given. `base`, `skip`, `header`,
 * `main` and `footer` are the slots of <UILayoutDefault>, which paints them: they are here only for `ui`.
 */
export const layoutBlogTheme = defineTheme({
	slots: {
		base: '',
		skip: '',
		header: '',
		main: '',
		footer: '',
		body: 'mx-auto box-border grid w-full justify-center gap-x-12 px-(--ui-container-padding) pt-10 pb-20 max-sidebar:pt-6 max-desktop:gap-x-0',
		content: 'row-start-1 min-w-0',
		aside: [sideColumn, 'row-span-2 row-start-1 max-desktop:hidden'],
		after: 'row-start-2 mt-16 min-w-0',
		// The aside as a fold above the reading column, only where the aside column is gone.
		collapsible: 'mb-8 desktop:hidden',
	},
	variants: {
		width: slotScale('body', containerSizes),
		gutter: slotScale('body', containerGutters),
		// Not props of the component: the snippets and `asideSide` decide them, as the columns of <UIPage>.
		aside: { true: '', false: '' },
		asideSide: { start: '', end: '' },
	},
	compoundVariants: [
		{ aside: false, class: { body: 'grid-cols-[minmax(0,var(--ui-container-size))]' } },
		{
			aside: true,
			asideSide: 'end',
			class: { body: 'grid-cols-[minmax(0,var(--ui-container-size))_var(--ui-page-aside-width)] max-desktop:grid-cols-[minmax(0,var(--ui-container-size))]', aside: 'desktop:col-start-2' },
		},
		{
			aside: true,
			asideSide: 'start',
			class: {
				body: 'grid-cols-[var(--ui-page-aside-width)_minmax(0,var(--ui-container-size))] max-desktop:grid-cols-[minmax(0,var(--ui-container-size))]',
				aside: 'desktop:col-start-1',
				content: 'desktop:col-start-2',
				after: 'desktop:col-start-2',
			},
		},
	],
	defaultVariants: {
		width: 'md',
		gutter: 'md',
		aside: false,
		asideSide: 'end',
	},
})

/** Variantes de la receta `layoutBlogTheme`, derivadas de ella. */
export type LayoutBlogThemeProps = ThemeVariants<typeof layoutBlogTheme>
