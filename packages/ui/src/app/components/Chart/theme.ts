// The look of <UIChart>: a <figure> with the plot and its axes in a grid, the legend under them and the table of the
// data in a <UIDisclosure>. The plot is an <svg> without a viewBox, so the bars and the lines of the grid are drawn
// in percentages without stretching, with an inner <svg> of 100 by 100 that stretches to it for the lines and the
// areas (their strokes do not scale). The labels of the axes are HTML placed with the same percentages. The color of
// each series is `--ui-chart-series`, which the component sets on its group from the palette `--ui-chart-1…8`.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/** Right to left: the drawing of the plot is flipped, without touching its text. */
const mirror = 'rtl:[scale:-1_1]'

/** The label of an axis: small muted text that never wraps. Its direction is its own: a «-50» keeps its sign at the left inside an RTL page. */
const tick = 'text-xs leading-none whitespace-nowrap text-ui-muted tabular-nums [unicode-bidi:plaintext]'

/**
 * Receta de `UIChart`: `size` (la altura del área del gráfico) y `orientation`, con los slots `base` (el
 * `<figure>`), `frame` (el área y sus ejes, la imagen accesible), `yAxis`, `xAxis`, `tick`, `plot`,
 * `svg`, `grid`, `baseline`, `band`, `bar`, `area`, `line`, `marker`, `cursor`, `slice`, `tooltip`,
 * `tooltipTitle`, `tooltipRow`, `swatch`, `legend`, `legendItem`, `empty` (sin datos), `loading` (el esqueleto) y `table`.
 *
 * @example
 * ```ts
 * import { chartTheme } from '@meekojs/ui/theme'
 *
 * const { plot, legend } = chartTheme({ size: 'lg' })
 * ```
 */
export const chartTheme = defineTheme({
	slots: {
		base: 'm-0 grid min-w-0 gap-3 font-sans text-ui-foreground',
		frame: ['grid min-w-0 gap-x-2 gap-y-1.5 rounded-sm pt-1.5 outline-none', focusRing],
		/** The axis beside the plot (the values, or the categories of a horizontal chart): labels in one cell, each at its height. */
		yAxis: 'col-start-1 row-start-1 grid grid-cols-1 grid-rows-1 justify-items-end',
		/** The axis under the plot (the categories, or the values of a horizontal chart): labels placed along it. */
		xAxis: 'relative col-start-2 row-start-2 h-lh text-xs leading-none',
		tick,
		plot: 'relative col-start-2 row-start-1 min-w-0 touch-pan-y',
		svg: ['absolute inset-0 size-full overflow-visible', 'animate-[ui-sparkline-draw_var(--ui-chart-duration)_var(--ui-ease-out)_backwards] motion-reduce:animate-none'],
		grid: 'fill-none stroke-ui-border [stroke-width:var(--ui-border-width)] [shape-rendering:crispEdges]',
		baseline: 'fill-none stroke-ui-border-strong [stroke-width:var(--ui-border-width)] [shape-rendering:crispEdges]',
		/** The band of the category under the cursor, behind the bars. */
		band: 'fill-ui-hover',
		bar: 'fill-(--ui-chart-series) [rx:var(--ui-chart-bar-radius)] transition-opacity duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none',
		area: 'fill-(--ui-chart-series) [fill-opacity:var(--ui-chart-area-opacity)] stroke-none transition-opacity duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none',
		line: 'fill-none stroke-(--ui-chart-series) [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:var(--ui-chart-stroke-width)] [vector-effect:non-scaling-stroke] transition-opacity duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none',
		/** A dot at each point: a stroke of no length whose cap is the dot, with a ring of the surface under it. */
		marker: 'fill-none [vector-effect:non-scaling-stroke] transition-opacity duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none',
		cursor: 'fill-none stroke-ui-border-strong [stroke-width:var(--ui-border-width)] [vector-effect:non-scaling-stroke]',
		slice: 'fill-(--ui-chart-series) stroke-ui-surface [stroke-width:var(--ui-chart-gap)] [stroke-linejoin:round] [vector-effect:non-scaling-stroke] transition-opacity duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none',
		/** The values of the category under the cursor, beside it; the pointer goes through it. */
		tooltip: 'pointer-events-none absolute z-10 grid w-max max-w-(--ui-tooltip-max-width) gap-1 rounded-md ui-surface-raised border-(length:--ui-border-width) border-solid border-ui-border bg-ui-surface px-2 py-1.5 text-sm leading-snug text-ui-foreground [box-shadow:var(--ui-shadow-sm)]',
		tooltipTitle: 'm-0 font-medium',
		tooltipRow: 'flex items-center gap-2 [&>:last-child]:ms-auto [&>:last-child]:ps-2 [&>:last-child]:font-medium [&>:last-child]:tabular-nums [&>:last-child]:[unicode-bidi:plaintext]',
		/** The mark of a series beside its name: a square of its color, or a short line with its dash and marker. */
		swatch: 'inline-block size-2.5 shrink-0 rounded-xs bg-(--ui-chart-series)',
		legend: 'm-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm leading-snug text-ui-muted',
		legendItem: 'flex items-center gap-1.5 transition-opacity duration-(--ui-duration-fast) ease-[ease] motion-reduce:transition-none',
		/** What takes the place of the plot without data: the text or the `empty` snippet, centered. */
		empty: 'absolute inset-0 grid place-items-center p-4 text-center text-sm leading-snug text-ui-muted',
		/** The skeleton that takes the place of the plot while it loads: the bars of <UISkeleton>, over the whole plot. */
		loading: 'absolute inset-0 rounded-sm bg-ui-control-active animate-[ui-skeleton-pulse_var(--ui-skeleton-duration)_var(--ui-ease-in-out)_infinite_alternate] motion-reduce:animate-none',
		table: '',
	},
	variants: {
		/** The height of the plot, from the tokens `--ui-chart-height-*`. */
		size: {
			sm: { plot: 'h-(--ui-chart-height-sm)' },
			md: { plot: 'h-(--ui-chart-height-md)' },
			lg: { plot: 'h-(--ui-chart-height-lg)' },
		},
		/**
		 * `vertical` puts the values on the left axis; `horizontal` puts the categories there (cut at
		 * `--ui-chart-category-width`) and the values under the plot. `radial` is a pie: the plot alone, square.
		 */
		orientation: {
			// As wide as its container, which is also the container of the queries that thin out the labels of the
			// categories (@max-chart-*). The width is explicit: the size containment of a query container would otherwise
			// measure its height at no width at all inside a column flexbox.
			// Right to left: the grid puts the axis of the values on the right by itself, and the <svg>, which has no
			// logical coordinates, is mirrored (it holds no text) so that the first category and the base of the bars are there.
			vertical: { base: '@container w-full', frame: 'grid-cols-[auto_minmax(0,1fr)]', svg: mirror },
			horizontal: { base: '@container w-full', frame: 'grid-cols-[auto_minmax(0,1fr)]', svg: mirror },
			// A pie is as wide as its square and its legend.
			radial: { base: 'w-fit max-w-full', frame: 'grid-cols-1 justify-items-center', plot: 'col-start-1 aspect-square max-w-full' },
		},
	},
	defaultVariants: {
		size: 'md',
		orientation: 'vertical',
	},
})

/** Variantes de la receta de `UIChart`, derivadas de `chartTheme`. */
export type ChartThemeProps = ThemeVariants<typeof chartTheme>

/** Alto del área de un gráfico: `sm`, `md` o `lg`, de los tokens `--ui-chart-height-*`. */
export type UIChartSize = NonNullable<ChartThemeProps['size']>

/** The position of a label on its axis (placed from its start, the right in RTL): centered on its point, or inside the axis at its ends. */
export const tickAlign = {
	start: '',
	center: '-translate-x-1/2 rtl:translate-x-1/2',
	end: '-translate-x-full rtl:translate-x-full',
} as const

/** The classes that hide a label of a category where the axis is too narrow for it (utils/chart `labelHidden`). */
export const tickHidden = {
	all: 'hidden',
	'chart-wide': '@max-chart-wide:hidden',
	'chart-medium': '@max-chart-medium:hidden',
	'chart-narrow': '@max-chart-narrow:hidden',
} as const

/** The pattern of the line of each series after the first, which tells the lines apart without color. */
export const lineDashes = ['', '[stroke-dasharray:var(--ui-chart-dash-2)]', '[stroke-dasharray:var(--ui-chart-dash-3)]', '[stroke-dasharray:var(--ui-chart-dash-4)]'] as const

/** The shape of the markers of each series: round on the even ones, square on the odd ones. */
export const markerCaps = ['[stroke-linecap:round]', '[stroke-linecap:square]'] as const

/** The dot of a marker and the ring of the surface under it, at rest and on the category under the cursor. */
export const markerStrokes = {
	ring: 'stroke-ui-surface [stroke-width:var(--ui-chart-marker-ring)]',
	dot: 'stroke-(--ui-chart-series) [stroke-width:var(--ui-chart-marker-size)]',
	activeRing: 'stroke-ui-surface [stroke-width:var(--ui-chart-marker-active-ring)]',
	activeDot: 'stroke-(--ui-chart-series) [stroke-width:var(--ui-chart-marker-active-size)]',
} as const

/** A series that is not the one the legend points at. */
export const dimmed = 'opacity-(--ui-chart-dim-opacity)'
