import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** A plain link of the footer: its text color until the pointer is on it. */
const footerLink = [
	'text-inherit no-underline decoration-current hover:text-ui-foreground hover:underline hover:underline-offset-(--ui-underline-offset)',
	'transition-[color] duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none motion-reduce:duration-0',
	focusRing,
]

/** A link of the footer that carries its main action (`strong`): the weight of the title of its column. */
export const footerStrongLink = 'font-medium'

/** The look of <UIFooter>: about, columns of links and a legal row, in one column below a tablet. */
export const footerTheme = defineTheme({
	slots: {
		base: [
			'border-t-(length:--ui-border-width) border-t-ui-border font-sans text-sm leading-normal text-ui-muted',
			// The links an application writes in the snippets, without a class of their own, look like the footer's.
			'[&_a:not([class])]:text-inherit [&_a:not([class])]:no-underline [&_a:not([class])]:decoration-current [&_a:not([class]):hover]:text-ui-foreground [&_a:not([class]):hover]:underline [&_a:not([class]):hover]:underline-offset-(--ui-underline-offset)',
			'[&_a:not([class])]:transition-[color] [&_a:not([class])]:duration-(--ui-duration-fast) [&_a:not([class])]:ease-[ease] motion-reduce:[&_a:not([class])]:transition-none motion-reduce:[&_a:not([class])]:duration-0',
			'[&_a:not([class]):focus-visible]:outline-(length:--ui-focus-ring-width) [&_a:not([class]):focus-visible]:outline-solid [&_a:not([class]):focus-visible]:outline-ui-focus [&_a:not([class]):focus-visible]:outline-offset-(--ui-focus-ring-offset) [&_a:not([class]):focus-visible]:ring-(length:--ui-focus-halo-spread) [&_a:not([class]):focus-visible]:ring-ui-focus/25',
		],
		// The inner row shares its element with a <UIContainer>, which sets its width.
		inner: 'grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-8 gap-y-10 py-10 max-tablet:grid-cols-[minmax(0,1fr)]',
		// Its paragraphs, the description or those of the `about` snippet, keep a measure.
		about: 'grid [align-content:start] justify-items-start gap-3 [&_p]:m-0 [&_p]:max-w-(--ui-prose-measure)',
		actions: 'flex flex-wrap items-center gap-2',
		groups: 'grid grid-cols-[repeat(auto-fit,minmax(var(--ui-table-column-min),1fr))] gap-8',
		title: 'mx-0 mt-0 mb-3 font-medium text-ui-foreground',
		// The text of a column, between its title and its links.
		groupDescription: 'mx-0 mt-0 mb-3 max-w-(--ui-prose-measure)',
		list: 'm-0 grid list-none gap-2 p-0',
		link: footerLink,
		// The icon after the text of a link, as tall as its text and on its baseline.
		icon: 'ms-1 inline-flex align-(--ui-icon-text-align)',
		// Alone, the legal row needs no line above it.
		legal: [
			'col-span-full flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-sm/[inherit]',
			'[border-top:var(--ui-border-width)_solid_var(--ui-border)] pt-5 only:[border-top:0] only:pt-0',
		],
		// What the `legal` snippet writes; a flex-1 here spreads it over the row.
		legalText: '',
		legalNav: 'flex flex-wrap gap-x-4 gap-y-2',
	},
})

/** Variantes de la receta `footerTheme`, derivadas de ella. */
export type FooterThemeProps = ThemeVariants<typeof footerTheme>
