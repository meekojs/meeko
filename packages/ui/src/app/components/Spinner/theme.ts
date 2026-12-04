// The look of <UISpinner>: the ring of a busy <UIButton> (`spinnerRing`, shared with theme/base/button.ts), in
// three sizes from the tokens `--ui-spinner-size-*`. It takes the color of the text around it (`currentColor`)
// unless `color` gives it a tone, and it stands still with `prefers-reduced-motion`.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { spinnerRing } from '../../theme/base/spinner'
import { defineTheme } from '../../utils/theme'

const { color } = appearance({ color: true }).variants

/** Each tone of the catalog with the step 9 of its scale for the ring, in the `base` slot. */
const tones = Object.fromEntries(Object.entries(color).map(([name, tone]) => [name, { base: `${tone} text-tone-9` }])) as { [Name in keyof typeof color]: { base: string } }

/**
 * Receta de `UISpinner`: `size` (`sm`, `md` por defecto o `lg`) y `color`, con el slot `base`. Sin `color` hereda el
 * del texto (`currentColor`); con él pinta con el paso 9 del tono, y `auto` es el acento de la superficie en la que está.
 *
 * @example
 * ```ts
 * import { spinnerTheme } from '@meekojs/ui/theme'
 *
 * const { base } = spinnerTheme({ size: 'lg', color: 'primary' })
 * ```
 */
export const spinnerTheme = defineTheme({
	slots: {
		base: ['meeko-ui-component inline-block align-middle', ...spinnerRing],
	},
	variants: {
		size: {
			sm: { base: 'size-(--ui-spinner-size-sm)' },
			md: { base: 'size-(--ui-spinner-size-md)' },
			lg: { base: 'size-(--ui-spinner-size-lg)' },
		},
		color: tones,
	},
	defaultVariants: { size: 'md' },
})

/** Variantes de la receta de `UISpinner`, derivadas de `spinnerTheme`. */
export type SpinnerThemeProps = ThemeVariants<typeof spinnerTheme>

/** Tamaño de un spinner: `sm`, `md` o `lg`. */
export type UISpinnerSize = NonNullable<SpinnerThemeProps['size']>
/** Color de un spinner: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está. */
export type UISpinnerColor = NonNullable<SpinnerThemeProps['color']>
