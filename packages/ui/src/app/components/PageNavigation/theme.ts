import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** No transition when the reader asks for less motion. */
const still = 'motion-reduce:transition-none motion-reduce:duration-0'

/** The look of <UIPageNavigation>: the previous page and the next one, in one column on a phone. */
export const pageNavigationTheme = defineTheme({
	slots: {
		base: 'grid grid-cols-2 gap-3 font-sans max-phone:grid-cols-1',
		link: [
			'grid gap-1 rounded-lg border-(length:--ui-border-width) border-ui-border px-4 py-3 text-ui-foreground no-underline decoration-current wrap-anywhere',
			'hover:border-ui-border-strong hover:bg-ui-hover',
			'transition-[border-color,background-color] duration-(--ui-duration-fast) ease-[ease]',
			still,
			focusRing,
		],
		hint: 'flex items-center gap-1.5 text-sm/[inherit] text-ui-muted',
		label: 'text-md font-medium',
		// The arrows point the way of the reading.
		icon: 'rtl:[scale:-1_1]',
	},
})

/** What the link to the next page adds: the second column, and its text at the end. */
export const pageNavigationNext = {
	link: 'col-start-2 text-end max-phone:col-start-auto',
	hint: 'justify-end',
}

/** Variantes de la receta `pageNavigationTheme`, derivadas de ella. */
export type PageNavigationThemeProps = ThemeVariants<typeof pageNavigationTheme>
