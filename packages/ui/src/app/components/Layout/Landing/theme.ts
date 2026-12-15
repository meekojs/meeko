// The look of <UILayoutLanding>: the shell of a sales page, as wide as the window, whose sections decide their own width.
// It has no header: what stays at hand is the action of the page, at the bottom of the window.
import type { ThemeVariants } from '../../../utils/theme'

import { skipLink } from '../../../theme/base/skip-link'
import { defineTheme } from '../../../utils/theme'

/**
 * The look of <UILayoutLanding>. The root is a column at least as tall as the window, so the footer stays at the
 * bottom of a short page; `main`, the zone of the page, takes the rest and has neither maximum width nor padding. The bar
 * of the `action` sticks to the bottom of the window and rests over the footer at the end of the page; what the focus or an
 * anchor reaches stays clear of it.
 */
export const layoutLandingTheme = defineTheme({
	slots: {
		base: 'relative flex min-h-(--ui-viewport-height) w-full flex-col font-sans text-ui-foreground',
		skip: skipLink,
		main: 'flex w-full min-w-0 flex-1 flex-col',
		action: [
			'sticky bottom-0 z-(--ui-z-sticky) box-border flex min-h-(--ui-header-height) w-full shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-2',
			'border-t-(length:--ui-border-width) border-t-ui-border bg-ui-surface px-(--ui-container-gutter-md) pt-2 pb-[max(var(--ui-space-2),env(safe-area-inset-bottom))]',
			'[:root:has(&)]:[scroll-padding-block-end:calc(var(--ui-header-height)+var(--ui-space-4))]',
		],
		footer: 'w-full shrink-0',
	},
})

/** Variantes de la receta `layoutLandingTheme`, derivadas de ella. */
export type LayoutLandingThemeProps = ThemeVariants<typeof layoutLandingTheme>
