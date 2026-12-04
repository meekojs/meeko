// The look of <UISparkline>: an <svg> as wide as its container and as tall as --ui-sparkline-height, whose paths
// stretch to it while the stroke keeps its width (vector-effect). The series uncovers itself once from its start,
// when it is inserted, except with reduced motion: a clip of the whole <svg>, because a dash of a stroke that does
// not scale is measured on the screen, not on the path. The clip only lasts the animation (`backwards`), so it never
// cuts the round caps at the edges. A line has no treatment: `color` is the step 11 of its tone, the one of text.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { defineTheme } from '../../utils/theme'

const selection = appearance({ color: true }, { slot: 'base' })

/** The line is step 11 of the tone of its color (`tone-auto` is the accent of the surface it is on): the one of text. */
const lines = Object.fromEntries(Object.entries(selection.variants.color).map(([name, { base }]) => [name, { base: `${base} text-tone-11` }])) as { [K in keyof typeof selection.variants.color]: { base: string } }

/**
 * Receta de `UISparkline`: `color`, con los slots `base`, `area` y `line`. Sin `color`, la línea toma el color del
 * texto (`currentColor`); `neutral` es el texto suave de su contexto y `auto`, el acento de la superficie en la que está.
 *
 * @example
 * ```ts
 * import { sparklineTheme } from '@meekojs/ui/theme'
 *
 * const { base, line } = sparklineTheme({ color: 'success' })
 * ```
 */
export const sparklineTheme = defineTheme({
	slots: {
		base: [
			'block h-(--ui-sparkline-height) w-full max-w-full overflow-visible',
			'animate-[ui-sparkline-draw_var(--ui-sparkline-duration)_var(--ui-ease-out)_backwards] motion-reduce:animate-none',
		],
		area: 'fill-current [fill-opacity:var(--ui-sparkline-area-opacity)] stroke-none',
		line: 'fill-none stroke-current [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:var(--ui-sparkline-stroke-width)] [vector-effect:non-scaling-stroke]',
	},
	variants: {
		// `neutral` is the muted text of its context, which `ui.tokens.textSoft` sets on the page.
		color: { ...lines, neutral: { base: 'text-ui-muted' } },
	},
})

/** Variantes de la receta de `UISparkline`, derivadas de `sparklineTheme`. */
export type SparklineThemeProps = ThemeVariants<typeof sparklineTheme>

/** Color de un sparkline: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la superficie en la que está. */
export type UISparklineColor = NonNullable<SparklineThemeProps['color']>
