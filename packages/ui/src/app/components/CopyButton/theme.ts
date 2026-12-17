import type { AppearanceColor, AppearanceRadius, AppearanceSize } from '../../theme/base/types'
// What <UICopyButton> adds to the look of <UIButton> or of <UIIconButton>, which it paints: the color of the
// result of the last copy, read from `data-copy-state`, only where the text is not on a solid; and the announcement
// for screen readers, which takes no room. The component gives the button the tone of the result (`tone-success` or
// `tone-danger`, which takes the colors of the nearest colored surface: tones.css), so the text, the border and the fill are of one
// color; the class below only makes the text follow that tone where the variant paints none (`plain`) and lets
// `--ui-copy-button-copied-color` and `-failed-color`, which an app sets on any element, replace it. Its variants are
// those of <UIIconButton>, without classes of their own, so that `ui.defaults.copyButton` accepts the same values:
// the component passes them on to the button it paints.
import type { ThemeVariants } from '../../utils/theme'

import { variants } from '../../theme/base/variants'
import { defineTheme } from '../../utils/theme'
import { iconButtonVariants } from '../IconButton/theme'

/** The values of a variant that only chooses: the button it reaches paints them. */
const blank = <K extends string>(keys: readonly K[]): Record<K, ''> => Object.fromEntries(keys.map((key) => [key, ''])) as Record<K, ''>

/**
 * Receta de `UICopyButton`: los slots `base` (el botón) y `status` (el aviso para lectores de pantalla), y los
 * colores del resultado de la copia. Sin `variant` es `surface` con texto y `ghost` con `iconOnly`.
 */
export const copyButtonTheme = defineTheme({
	slots: {
		// The icon pops in when a copy changes it (`ui-pop`, components.css): the animation exists only while the state is
		// not `idle`, so a page that loads does not play it, and the size of the button never changes.
		base: [
			'[&[data-copy-state=copied]>svg]:animate-[ui-pop_var(--ui-duration-base)_var(--ui-ease-out)] [&[data-copy-state=failed]>svg]:animate-[ui-pop_var(--ui-duration-base)_var(--ui-ease-out)]',
			'motion-reduce:[&[data-copy-state=copied]>svg]:animate-none motion-reduce:[&[data-copy-state=failed]>svg]:animate-none',
		],
		status: 'sr-only',
	},
	variants: {
		variant: blank(iconButtonVariants),
		color: blank(Object.keys(variants.color) as AppearanceColor[]),
		size: blank(Object.keys(variants.size) as AppearanceSize[]),
		radius: blank(Object.keys(variants.radius) as AppearanceRadius[]),
	},
	compoundVariants: [
		{
			variant: iconButtonVariants.filter((variant) => variant !== 'solid'),
			class: { base: 'data-[copy-state=copied]:[color:var(--ui-copy-button-copied-color,var(--ui-tone-11))] data-[copy-state=failed]:[color:var(--ui-copy-button-failed-color,var(--ui-tone-11))]' },
		},
	],
})

/** Variantes de la receta de `UICopyButton`, derivadas de `copyButtonTheme`. */
export type CopyButtonThemeProps = ThemeVariants<typeof copyButtonTheme>

/** A copy button that needs the script waits for it hidden, keeping its place: without JavaScript it could not copy. */
export const copyButtonWaiting = 'invisible'
