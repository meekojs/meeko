// The look of <UILayoutBlog>: the zones of the reading page inside the <main> of <UILayoutLanding>, which paints the
// shell (the header, the footer and the skip link). Each property is set by one part only: the width and the gutter
// live in their variants, and where each zone sits in the grid in one compound variant per set of columns. The
// classes are written whole: the stylesheet finds them by scanning the source, not by evaluating it.
import type { ThemeVariants } from '../../../utils/theme'

import { sideColumn } from '../../../theme/base/side-column'
import { defineTheme } from '../../../utils/theme'

/**
 * The look of <UILayoutBlog>. The body is a centered grid of one or two columns (the reading one and the aside, of
 * `--ui-page-aside-width`) with three rows: the heading, the content and what comes after. The `<article>` spans the
 * first two with a subgrid, so the heading can take the width of both columns while the aside, which is not part of
 * the article, starts beside the content; it spans the rows of the content and of `after`, so its sticky column
 * lasts as long as the page. Below `desktop` the aside leaves and there is one column. `base`, `skip`, `header`,
 * `main` and `footer` are the slots of <UILayoutLanding>, which paints them: they are here only for `ui`.
 */
export const layoutBlogTheme = defineTheme({
	slots: {
		base: '',
		skip: '',
		header: '',
		main: '',
		footer: '',
		body: 'mx-auto box-border grid w-full justify-center gap-x-12 pt-10 pb-20 max-sidebar:pt-6 max-desktop:gap-x-0',
		article: 'col-span-full row-span-2 row-start-1 grid min-w-0 grid-cols-subgrid grid-rows-subgrid',
		heading: 'row-start-1 mb-10 min-w-0',
		content: 'row-start-2 min-w-0',
		aside: [sideColumn, 'row-span-2 row-start-2 max-desktop:hidden'],
		after: 'row-start-3 mt-16 min-w-0',
	},
	variants: {
		width: {
			xs: { body: '[--ui-layout-blog-width:var(--ui-container-max-width,var(--ui-container-xs))]' },
			sm: { body: '[--ui-layout-blog-width:var(--ui-container-max-width,var(--ui-container-sm))]' },
			md: { body: '[--ui-layout-blog-width:var(--ui-container-max-width,var(--ui-container-md))]' },
			lg: { body: '[--ui-layout-blog-width:var(--ui-container-max-width,var(--ui-container-lg))]' },
			'6xl': { body: '[--ui-layout-blog-width:var(--ui-container-max-width,var(--ui-container-6xl))]' },
			xl: { body: '[--ui-layout-blog-width:var(--ui-container-max-width,var(--ui-container-xl))]' },
			'2xl': { body: '[--ui-layout-blog-width:var(--ui-container-max-width,var(--ui-container-2xl))]' },
			'3xl': { body: '[--ui-layout-blog-width:var(--ui-container-max-width,var(--ui-container-3xl))]' },
			'4k': { body: '[--ui-layout-blog-width:var(--ui-container-max-width,var(--ui-container-4k))]' },
			full: { body: '[--ui-layout-blog-width:var(--ui-container-max-width,100%)]' },
		},
		gutter: {
			none: { body: 'px-[var(--ui-container-gutter,0)]' },
			sm: { body: 'px-[var(--ui-container-gutter,var(--ui-container-gutter-sm))]' },
			md: { body: 'px-[var(--ui-container-gutter,var(--ui-container-gutter-md))]' },
			lg: { body: 'px-[var(--ui-container-gutter,var(--ui-container-gutter-lg))]' },
		},
		// Not props of the component: the snippets and `asideSide` decide them, as the columns of <UIPage>.
		aside: { true: '', false: '' },
		asideSide: { start: '', end: '' },
		headingSpan: {
			content: '',
			full: { heading: 'col-span-full' },
		},
	},
	compoundVariants: [
		{ aside: false, class: { body: 'grid-cols-[minmax(0,var(--ui-layout-blog-width))]' } },
		{
			aside: true,
			asideSide: 'end',
			class: { body: 'grid-cols-[minmax(0,var(--ui-layout-blog-width))_var(--ui-page-aside-width)] max-desktop:grid-cols-[minmax(0,var(--ui-layout-blog-width))]', aside: 'desktop:col-start-2' },
		},
		{
			aside: true,
			asideSide: 'start',
			class: {
				body: 'grid-cols-[var(--ui-page-aside-width)_minmax(0,var(--ui-layout-blog-width))] max-desktop:grid-cols-[minmax(0,var(--ui-layout-blog-width))]',
				aside: 'desktop:col-start-1',
				content: 'desktop:col-start-2',
				after: 'desktop:col-start-2',
			},
		},
		{ aside: true, asideSide: 'start', headingSpan: 'content', class: { heading: 'desktop:col-start-2' } },
	],
	defaultVariants: {
		width: 'md',
		gutter: 'md',
		aside: false,
		asideSide: 'end',
		headingSpan: 'content',
	},
})

/** Variantes de la receta `layoutBlogTheme`, derivadas de ella. */
export type LayoutBlogThemeProps = ThemeVariants<typeof layoutBlogTheme>
