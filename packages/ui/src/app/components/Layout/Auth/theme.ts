// The look of <UILayoutAuth>: the shell of the access screens (sign in, sign up, recover a password). Each property is
// set by one part only: the width of the form lives in `width`, the side margin in `gutter`, the alignment of the
// brand, the heading and the footer in `align`, the surface of the form in `variant` and the columns of the page in
// the compound variants of `layout` and `asideSide`. The classes are written whole: the stylesheet finds them by
// scanning the source, not by evaluating it.
import type { ThemeVariants } from '../../../utils/theme'

import { skipLink } from '../../../theme/base/skip-link'
import { defineTheme } from '../../../utils/theme'
import { cardTheme } from '../../Card/theme'

/**
 * The surface of the form with `variant="card"`: the recipe of <UICard> (its root, with its `padding` as the variable
 * `--card-padding`), not a copy of its classes. `ui-surface-raised` lifts it over the muted page, which would
 * otherwise be the same color as the neutral card; it comes last because Tailwind Merge keeps the last surface.
 */
const cardPanel = [cardTheme({ padding: 'lg' }).base(), 'ui-surface-raised p-(--card-padding)']

/**
 * The look of <UILayoutAuth>. The page is a column at least as tall as the window; `body` holds the form column and, in
 * `split` from `desktop`, the aside in two halves. The column keeps the page clear of the edges (and of the safe area
 * of a phone) and `main` centers the form in it, vertically too: it grows with the form, so a short window scrolls
 * instead of cutting it. The width is the token `--ui-layout-auth-width` (tokens.css) without `width`: the smallest
 * `--ui-container-*` is too wide for a form. `base`, `skip` and `main` are those of <UILayoutLanding>.
 */
export const layoutAuthTheme = defineTheme({
	slots: {
		base: 'relative flex min-h-dvh w-full flex-col font-sans text-ui-foreground',
		skip: skipLink,
		body: 'flex w-full min-w-0 flex-1 flex-col',
		column: 'box-border flex min-w-0 flex-1 flex-col pt-[max(var(--ui-space-8),env(safe-area-inset-top))] pb-[max(var(--ui-space-8),env(safe-area-inset-bottom))]',
		header: 'flex w-full shrink-0 items-center justify-between gap-(--ui-space-4) pb-(--ui-space-6)',
		// It takes the focus from the skip link only to move the reading position: a ring around it says nothing.
		main: 'm-auto box-border flex w-full max-w-(--ui-layout-auth-width) min-w-0 flex-col gap-(--ui-space-6) focus:outline-none',
		panel: 'flex min-w-0 flex-col gap-(--ui-space-6)',
		brand: 'flex min-w-0 items-center',
		heading: 'min-w-0',
		content: 'min-w-0',
		footer: 'text-sm/normal text-ui-muted',
		aside: 'flex min-w-0 flex-col overflow-y-auto self-start max-desktop:hidden desktop:sticky desktop:top-0 desktop:h-dvh [&>*]:flex-1',
	},
	variants: {
		width: {
			xs: { main: '[--ui-layout-auth-width:var(--ui-container-xs)]' },
			sm: { main: '[--ui-layout-auth-width:var(--ui-container-sm)]' },
			md: { main: '[--ui-layout-auth-width:var(--ui-container-md)]' },
			lg: { main: '[--ui-layout-auth-width:var(--ui-container-lg)]' },
			'6xl': { main: '[--ui-layout-auth-width:var(--ui-container-6xl)]' },
			xl: { main: '[--ui-layout-auth-width:var(--ui-container-xl)]' },
			'2xl': { main: '[--ui-layout-auth-width:var(--ui-container-2xl)]' },
			'3xl': { main: '[--ui-layout-auth-width:var(--ui-container-3xl)]' },
			'4k': { main: '[--ui-layout-auth-width:var(--ui-container-4k)]' },
			full: { main: '[--ui-layout-auth-width:100%]' },
		},
		gutter: {
			none: { column: 'px-[var(--ui-container-gutter,0)]' },
			sm: { column: 'px-[var(--ui-container-gutter,var(--ui-container-gutter-sm))]' },
			md: { column: 'px-[var(--ui-container-gutter,var(--ui-container-gutter-md))]' },
			lg: { column: 'px-[var(--ui-container-gutter,var(--ui-container-gutter-lg))]' },
		},
		align: {
			start: { brand: 'justify-start text-start', heading: 'text-start', footer: 'text-start' },
			center: { brand: 'justify-center text-center', heading: 'text-center', footer: 'text-center' },
		},
		variant: {
			plain: '',
			card: { base: 'ui-surface-neutral', panel: cardPanel },
		},
		// Not props of the component: `layout` and the aside snippet decide them, as the columns of <UILayoutBlog>.
		split: { true: { body: 'desktop:grid desktop:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]' }, false: '' },
		asideSide: { start: '', end: '' },
	},
	compoundVariants: [
		{ split: true, asideSide: 'end', class: { column: 'desktop:col-start-1 desktop:row-start-1', aside: 'desktop:col-start-2 desktop:row-start-1' } },
		{ split: true, asideSide: 'start', class: { column: 'desktop:col-start-2 desktop:row-start-1', aside: 'desktop:col-start-1 desktop:row-start-1' } },
	],
	defaultVariants: {
		gutter: 'md',
		align: 'center',
		variant: 'plain',
		split: false,
		asideSide: 'end',
	},
})

/** Variantes de la receta `layoutAuthTheme`, derivadas de ella. */
export type LayoutAuthThemeProps = ThemeVariants<typeof layoutAuthTheme>
