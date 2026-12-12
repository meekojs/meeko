import type { ThemeVariants } from '../../utils/theme'

import { chevron } from '../../theme/base/chevron'
import { focusRingInset } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** No transition when the reader asks for less motion. */
const still = 'motion-reduce:transition-none motion-reduce:duration-0'

/** The look of <UITableOfContents>: a column of links, or a <details> that holds them. */
export const tableOfContentsTheme = defineTheme({
	slots: {
		base: 'font-sans text-md leading-normal text-ui-muted',
		title: 'mx-0 mt-0 mb-2 font-medium text-ui-foreground',
		list: 'm-0 list-none p-0',
		// The collapsible view: inside <UILayoutDocs> (its `group/page`), only below `desktop`, where Layout/Docs/theme
		// hides the aside with the same breakpoint.
		collapsible: [
			'rounded-lg border-(length:--ui-border-width) border-ui-border font-sans text-md',
			'group-[&]/page:mb-8 group-[&]/page:hidden max-desktop:group-[&]/page:block',
		],
		summary: [
			'flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-2 font-medium text-ui-foreground',
			'[&::-webkit-details-marker]:hidden',
			focusRingInset,
		],
		chevron,
		panel: 'max-h-(--ui-toc-max-height) overflow-y-auto border-t-(length:--ui-border-width) border-t-ui-border px-3 pt-2 pb-3',
		link: [
			'block border-s-(length:--ui-border-width) border-s-ui-border py-1 text-inherit no-underline decoration-current hover:text-ui-foreground',
			'transition-[color,border-color] duration-(--ui-duration-fast) ease-[ease]',
			still,
			focusRingInset,
		],
	},
})

/**
 * What a link of <UITableOfContents> adds by its place: the indent of a nested entry, and the accent on the
 * edge of the active one, from its `aria-current`, which the observer of the component keeps in every browser.
 * `:target-current` would paint it with no script where `scroll-target-group` exists, but lightningcss, the
 * minifier of Vite, warns about that pseudo-class in the build of every app; the accent waits for hydration.
 */
export const tableOfContentsLinkTheme = defineTheme({
	variants: {
		nested: {
			0: 'ps-3',
			1: 'ps-6',
			2: 'ps-8',
		},
		tracking: {
			auto: 'aria-[current=location]:border-s-ui-accent aria-[current=location]:text-ui-foreground',
			manual: 'aria-[current=location]:border-s-ui-accent aria-[current=location]:text-ui-foreground',
		},
	},
	defaultVariants: {
		nested: 0,
		tracking: 'auto',
	},
})

/** The list of <UITableOfContents> in `tracking: auto`, the group whose current target the browser follows. */
export const tableOfContentsTracking = 'supports-[scroll-target-group:auto]:[scroll-target-group:auto]'

/** Variantes de la receta `tableOfContentsTheme`, derivadas de ella. */
export type TableOfContentsThemeProps = ThemeVariants<typeof tableOfContentsTheme>

/** Variantes de la receta `tableOfContentsLinkTheme`, derivadas de ella. */
export type TableOfContentsLinkThemeProps = ThemeVariants<typeof tableOfContentsLinkTheme>
