import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'

/** The look of <UIPage>: a box as wide as the zone of the layout, which sets neither a width nor a padding. */
export const pageTheme = defineTheme({
	slots: {
		// It takes the focus from the skip link only to move the reading position: a ring around it says nothing.
		base: 'w-full min-w-0 focus:outline-none',
	},
	variants: {
		// The page takes the height that the layout leaves, and its content can do the same (a chat, a full-height table).
		fill: {
			true: { base: 'flex min-h-0 flex-1 flex-col' },
			false: '',
		},
	},
	defaultVariants: {
		fill: false,
	},
})

/** Variantes de la receta `pageTheme`, derivadas de ella. */
export type PageThemeProps = ThemeVariants<typeof pageTheme>
