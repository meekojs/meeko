// The look of <UISparkline>: an <svg> as wide as its container and as tall as --ui-sparkline-height, whose paths
// stretch to it while the stroke keeps its width (vector-effect). The series uncovers itself once from its start,
// when it is inserted, except with reduced motion: a clip of the whole <svg>, because a dash of a stroke that does
// not scale is measured on the screen, not on the path. The clip only lasts the animation (`backwards`), so it never
// cuts the round caps at the edges. A line has no treatment: `color` is the step 11 of its tone, the one of text.
// With `interactive` the box is a <span> that holds the <svg> and, over it, a dot and a tooltip of HTML: the <svg> stretches,
// so a circle inside it would stretch too. Both are placed in percent of the box.
import type { ThemeVariants } from '../../utils/theme'

import { appearance } from '../../theme/base/appearance'
import { focusRing } from '../../theme/base/focus'
import { markTooltip } from '../../theme/base/mark-tooltip'
import { defineTheme } from '../../utils/theme'

const selection = appearance({ color: true }, { slot: 'base' })

/** The line is step 11 of the tone of its color (`tone-auto` is the accent of the surface it is on): the one of text. */
const lines = Object.fromEntries(Object.entries(selection.variants.color).map(([name, { base }]) => [name, { base: `${base} text-tone-11` }])) as { [K in keyof typeof selection.variants.color]: { base: string } }

/**
 * Receta de `UISparkline`: `color`, con los slots `base`, `area` y `line` y, con `interactive`, `frame` (la zona que recibe el puntero y el foco),
 * `svg`, `dot` (el punto marcado) y `tooltip` (su valor). Sin `color`, la línea toma el color del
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
		// With `interactive`: the area that takes the pointer and the focus, the <svg> inside it, the marked point and its tooltip, which stays inside the box
		// by moving its own width in step with the position (`left` and `translate` take the same percent): at the start it is flush left, in the middle centered.
		frame: ['relative block size-full touch-pan-y rounded-sm outline-none', focusRing],
		svg: 'block size-full overflow-visible',
		dot: [
			'pointer-events-none absolute size-(--ui-sparkline-dot-size) -translate-1/2 rounded-full bg-current',
			'border-(length:--ui-sparkline-dot-ring) border-solid border-ui-surface',
			'transition-[left,top] duration-(--ui-duration-fast) ease-(--ui-ease-out) motion-reduce:transition-none',
		],
		tooltip: [
			markTooltip,
			'bottom-full mb-1.5 flex items-baseline gap-2 py-1 whitespace-nowrap [&>:last-child]:font-medium [&>:last-child]:tabular-nums',
			'transition-[left,translate] duration-(--ui-duration-fast) ease-(--ui-ease-out) motion-reduce:transition-none',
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
