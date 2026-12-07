// The look of <UIProgress>: a track and the bar that fills it. The color comes from the shared catalog
// (`appearance()`), aimed at the `base` slot: `color` adds the class of its tone and the track and the bar paint with
// steps of its scale (`solid`: 4 and 9; `soft`: 3 and 8), so the recipe names no color. The height is
// `--ui-progress-height` (the one of the native <progress>), halved by `sm` and by a half more by `lg`. A determinate
// bar grows with a transition; an indeterminate one slides a bar of `--ui-progress-indeterminate-width` across the
// track in `--ui-progress-duration` (the keyframes `ui-progress-slide` are in styles/feedback.css). With
// `prefers-reduced-motion` neither moves: the first one jumps and the second one is a half-faded bar that fills the
// track. `defineTheme` merges the classes with Tailwind Merge, so the `class` of the consumer wins over the one of
// the recipe.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { defineTheme } from '../../utils/theme'

const { color } = appearance({ color: true }, { slot: 'base' }).variants

/**
 * Receta de `UIProgress`: `color`, `size`, `variant` e `indeterminate`, con los slots `base` (la pista) e `indicator`
 * (la barra). Sin ellas es una barra `solid` `primary` de tamaño `md`, determinada. `indeterminate` no es una prop de
 * `UIProgress`: el componente lo decide por la falta de `value`.
 *
 * @example
 * ```ts
 * import { progressTheme } from '@meekojs/ui/theme'
 *
 * const { base, indicator } = progressTheme({ color: 'success', variant: 'soft', indeterminate: true })
 * ```
 */
export const progressTheme = defineTheme({
	slots: {
		base: 'meeko-ui-component relative block w-full overflow-hidden rounded-full',
		indicator: 'h-full rounded-full',
	},
	variants: {
		color,
		size: {
			sm: { base: 'h-[calc(var(--ui-progress-height)/2)]' },
			md: { base: 'h-(--ui-progress-height)' },
			lg: { base: 'h-[calc(var(--ui-progress-height)*1.5)]' },
		},
		variant: {
			solid: { base: 'bg-tone-4', indicator: 'bg-tone-9' },
			soft: { base: 'bg-tone-3', indicator: 'bg-tone-8' },
		},
		indeterminate: {
			false: {
				indicator: 'transition-[width] duration-(--ui-duration-base) ease-(--ui-ease-out) motion-reduce:transition-none',
			},
			true: {
				indicator: [
					'w-(--ui-progress-indeterminate-width) animate-[ui-progress-slide_var(--ui-progress-duration)_var(--ui-ease-in-out)_infinite]',
					'motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-50',
				],
			},
		},
	},
	defaultVariants: { color: 'primary', size: 'md', variant: 'solid', indeterminate: false },
})

/** Variantes de la receta de `UIProgress`, derivadas de `progressTheme`. */
export type ProgressThemeProps = ThemeVariants<typeof progressTheme>

/** Color de una barra de progreso: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está. */
export type UIProgressColor = NonNullable<ProgressThemeProps['color']>
/** Altura de una barra de progreso: `sm`, `md` o `lg`. */
export type UIProgressSize = NonNullable<ProgressThemeProps['size']>
/** Tratamiento de una barra de progreso: `solid` o `soft`. */
export type UIProgressVariant = NonNullable<ProgressThemeProps['variant']>
