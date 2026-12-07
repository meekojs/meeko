// The look of <UIStatusDot>: the dot of status of a window bar, a header or a signal. It fills with step 9 of the
// tone of `color` (`tone-<color>` on the root, `bg-tone-9`), so the recipe names no color. `glow` adds a halo with
// step 8 of the same tone and `pulse` a ring that spreads, only under `motion-safe`: with `prefers-reduced-motion`
// the dot stands still. A dot is not a control: it has no pointer states. It is decorative, or, with a `label`, a
// text for screen readers. `defineTheme` merges the classes with Tailwind Merge, so the `class` of the consumer
// wins over the one of the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { defineTheme } from '../../utils/theme'

const { color } = appearance({ color: true }, { slot: 'base' }).variants

/**
 * Receta de `UIStatusDot`: `color`, `size`, `glow` y `pulse`, con los slots `base` (el punto) y `ping` (el anillo de
 * `pulse`). Sin ellas es un punto `success` de tamaño `md`, sin halo ni animación.
 *
 * @example
 * ```ts
 * import { statusDotTheme } from '@meekojs/ui/theme'
 *
 * const { base, ping } = statusDotTheme({ color: 'primary', pulse: true })
 * ```
 */
export const statusDotTheme = defineTheme({
	slots: {
		base: 'meeko-ui-component relative inline-flex shrink-0 rounded-full bg-tone-9',
		/** The ring of `pulse`: a copy of the dot that spreads and fades. */
		ping: 'absolute inset-0 rounded-full bg-tone-9 opacity-75 motion-safe:animate-ping',
	},
	variants: {
		color,
		size: {
			sm: { base: 'size-1.5' },
			md: { base: 'size-2' },
			lg: { base: 'size-2.5' },
		},
		glow: {
			true: { base: 'shadow-[0_0_0.75rem_var(--ui-tone-8)]' },
			false: {},
		},
		pulse: {
			true: {},
			false: {},
		},
	},
	defaultVariants: { color: 'success', size: 'md', glow: false, pulse: false },
})

/** Variantes de la receta de `UIStatusDot`, derivadas de `statusDotTheme`. */
export type StatusDotThemeProps = ThemeVariants<typeof statusDotTheme>

/** Color de un punto de estado: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está. */
export type UIStatusDotColor = NonNullable<StatusDotThemeProps['color']>
/** Tamaño de un punto de estado: `sm`, `md` o `lg`. */
export type UIStatusDotSize = NonNullable<StatusDotThemeProps['size']>
