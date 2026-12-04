// The look of <UILayoutDefault>: the shell of an application, as wide as the window, whose page decides the
// width of its own content.
import type { ThemeVariants } from '../../../utils/theme'

import { skipLink } from '../../../theme/base/skip-link'
import { defineTheme } from '../../../utils/theme'

/**
 * The look of <UILayoutDefault>. The column takes at least the height of the window, so the footer stays at the
 * bottom of a short page; `<main>` takes the rest.
 */
export const layoutDefaultTheme = defineTheme({
	slots: {
		base: 'flex min-h-dvh w-full flex-col font-sans text-ui-foreground',
		skip: skipLink,
		header: 'w-full shrink-0',
		// It takes the focus from the skip link only to move the reading position: a ring around it says nothing.
		main: 'w-full min-w-0 flex-1 focus:outline-none',
		footer: 'w-full shrink-0',
	},
})

/** Variantes de la receta `layoutDefaultTheme`, derivadas de ella. */
export type LayoutDefaultThemeProps = ThemeVariants<typeof layoutDefaultTheme>
