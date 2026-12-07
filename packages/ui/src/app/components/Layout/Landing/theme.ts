// The look of <UILayoutLanding>: the shell of a landing or marketing site, as wide as the window, whose sections
// decide their own width. Each property is set by one part only: where the header sits lives in `sticky` and
// `overlay`, and their combinations in the compound variants.
import type { ThemeVariants } from '../../../utils/theme'

import { skipLink } from '../../../theme/base/skip-link'
import { defineTheme } from '../../../utils/theme'

/** A header that sticks or floats leaves a heading reached by an anchor clear of it, as <UIHeader> does. */
const clearOfHeader = '[:root:has(&)]:[scroll-padding-block-start:calc(var(--ui-header-height)+var(--ui-space-4))]'

/**
 * The bar is the direct child of the zone, whatever it is (a <UIHeader> or an own <header>), so the recipe reaches it
 * with a child selector. Transparent, and without the border that would draw a line over the hero.
 */
const transparentBar = '[&>*]:border-b-transparent [&>*]:bg-transparent'

/**
 * The same bar while the page is at the top, with a color transition (the bar fills in as the page scrolls). The
 * state is `data-scrolled` on the root, which the component sets only for `overlay` with `sticky`.
 */
const transparentAtTop = [
	'group-not-data-scrolled/landing:[&>*]:border-b-transparent group-not-data-scrolled/landing:[&>*]:bg-transparent',
	'[&>*]:transition-[background-color,border-color] [&>*]:duration-(--ui-duration-fast) [&>*]:ease-[ease] motion-reduce:[&>*]:transition-none motion-reduce:[&>*]:duration-0',
]

/**
 * The look of <UILayoutLanding>. The root is a column at least as tall as the window, so the footer stays at the
 * bottom of a short page; `<main>` takes the rest and has neither maximum width nor padding. With `overlay` the
 * header takes no room and floats over the top of the content: `absolute` and gone with the page, or `fixed` (with
 * `sticky`) and transparent until the page scrolls.
 */
export const layoutLandingTheme = defineTheme({
	slots: {
		base: 'group/landing relative flex min-h-dvh w-full flex-col font-sans text-ui-foreground',
		skip: skipLink,
		header: 'z-(--ui-z-sticky) shrink-0',
		// It takes the focus from the skip link only to move the reading position: a ring around it says nothing.
		main: 'w-full min-w-0 flex-1 focus:outline-none',
		footer: 'w-full shrink-0',
	},
	variants: {
		sticky: { true: '', false: '' },
		overlay: { true: '', false: '' },
	},
	compoundVariants: [
		{ sticky: true, overlay: false, class: { header: ['sticky top-0', clearOfHeader] } },
		{ sticky: false, overlay: true, class: { header: ['absolute inset-x-0 top-0', transparentBar] } },
		{ sticky: true, overlay: true, class: { header: ['fixed inset-x-0 top-0', clearOfHeader, transparentAtTop] } },
	],
	defaultVariants: {
		sticky: true,
		overlay: false,
	},
})

/** The sentinel of the header over the page: a pixel at the top of the root, whose leaving the window means the page scrolled. */
export const scrollSentinel = 'pointer-events-none absolute inset-x-0 top-0 h-px'

/** Variantes de la receta `layoutLandingTheme`, derivadas de ella. */
export type LayoutLandingThemeProps = ThemeVariants<typeof layoutLandingTheme>
