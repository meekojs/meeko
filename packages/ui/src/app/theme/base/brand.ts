import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'
import { focusRing } from './focus'

/** The link to the home page: logo, name and product. On a narrow phone the name can give way. */
export const brandTheme = defineTheme({
	slots: {
		base: [
			'inline-flex flex-none items-center gap-2 rounded-md',
			'text-md font-semibold tracking-snug text-ui-foreground no-underline decoration-current',
			focusRing,
		],
		// It grows with the text beside it; the width and height attributes keep its proportion.
		image: 'block h-(--ui-brand-image-height) w-auto',
		name: '',
		product: 'font-semibold text-ui-accent-text',
	},
	variants: {
		/** The name hides on a narrow phone, when a product or the logo still say whose site it is. */
		yields: {
			true: { name: 'max-phone:hidden' },
			false: '',
		},
	},
	defaultVariants: {
		yields: false,
	},
})

/** Variantes de la receta `brandTheme`, derivadas de ella. */
export type BrandThemeProps = ThemeVariants<typeof brandTheme>
