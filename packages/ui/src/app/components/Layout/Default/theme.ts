// The look of <UILayoutDefault>: the shell of a site, as wide as the window, whose page decides the width of its own
// content. Where the header sits lives in `sticky` and `overlay`, and their combinations in the compound variants.
import type { ThemeVariants } from '../../../utils/theme'

import { clearOfHeader } from '../../../theme/base/page-scroll'
import { skipLink } from '../../../theme/base/skip-link'
import { defineTheme } from '../../../utils/theme'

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
	'group-not-data-scrolled/site:[&>*]:border-b-transparent group-not-data-scrolled/site:[&>*]:bg-transparent',
	'[&>*]:transition-[background-color,border-color] [&>*]:duration-(--ui-duration-fast) [&>*]:ease-[ease] motion-reduce:[&>*]:transition-none motion-reduce:[&>*]:duration-0',
]

/**
 * The look of <UILayoutDefault>. The column takes at least the height of the window, so the footer stays at the
 * bottom of a short page; `main`, the zone of the page, takes the rest, beside the sidebar if there is one (`body`). With
 * `overlay` the header takes no room and floats over the top of the content: `absolute` and gone with the page, or `fixed`
 * (with `sticky`) and transparent until the page scrolls.
 */
export const layoutDefaultTheme = defineTheme({
	slots: {
		base: 'group/site relative flex min-h-(--ui-viewport-height) w-full flex-col font-sans text-ui-foreground',
		skip: skipLink,
		header: 'z-(--ui-z-sticky) w-full shrink-0',
		// With a sidebar, the row of the sidebar and the page: the sidebar sticks under the header and a narrow screen stacks them.
		body: 'flex w-full min-w-0 flex-1 max-sidebar:flex-col',
		main: 'flex w-full min-w-0 flex-1 flex-col',
		footer: 'w-full shrink-0',
	},
	variants: {
		sticky: { true: '', false: '' },
		// The header floats over the page, so the first <UISection> reserves its height by itself (`--ui-header-offset`): only the band
		// that opens the page, the first child of the zone or of the <main> of <UIPage>, never one nested in another box.
		overlay: { true: { main: ['[&>:first-child:is(main,section)]:[--ui-header-offset:var(--ui-header-height)]', '[&>main:first-child>:not(section)]:[--ui-header-offset:calc(var(--ui-space-1)*0)]'] }, false: '' },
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

/** With a sticky header, the sidebar of the body starts where it ends: the header of <UIHeader> is as tall as `--ui-header-height`. */
export const belowHeader = '[--ui-sidebar-top:var(--ui-header-height)]'

/** Variantes de la receta `layoutDefaultTheme`, derivadas de ella. */
export type LayoutDefaultThemeProps = ThemeVariants<typeof layoutDefaultTheme>
