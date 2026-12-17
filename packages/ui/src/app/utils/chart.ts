// The geometry of <UIChart>, pure so that the server and the browser draw the same chart. Everything is laid out in
// percentages of the plot: the bars are <rect> with percentages in an <svg> without a viewBox (their rounded end and
// their width cap come from CSS, in pixels that do not stretch), and the lines and areas are paths on a box of 100 by
// 100 that the <svg> stretches to the plot (preserveAspectRatio="none") with a stroke that does not scale. The labels
// of the axes are HTML placed with the same percentages, so the text never stretches with the plot. Right to left is
// not in the geometry: the same <svg> is mirrored by CSS (the recipe), and the labels use logical insets.

/** Tipo de gráfico de `UIChart`: barras, líneas, áreas o circular (`pie`, anillo con `donut`). */
export type ChartType = 'bar' | 'line' | 'area' | 'pie'

/** Orientación de las barras: columnas verticales (`vertical`) o barras horizontales (`horizontal`). */
export type ChartOrientation = 'vertical' | 'horizontal'

/** The number of colors of the categorical palette, `--ui-chart-1` to `--ui-chart-8` in tokens.css. */
export const chartPaletteSize = 8

/** The scale of the value axis: its ends and its ticks, from the lowest to the highest. */
export interface ChartScale {
	readonly min: number
	readonly max: number
	readonly ticks: readonly number[]
}

/** The decimals that a nice step needs (1, 2 or 5 times a power of ten), so that 0.1 + 0.2 is written 0.3. */
const decimals = (step: number): number => Math.max(0, -Math.floor(Math.log10(step)))

const fixed = (value: number, places: number): number => {
	const result = Number(value.toFixed(Math.min(places, 20)))
	return Object.is(result, -0) ? 0 : result
}

/**
 * The step of a «nice» axis for a span and a number of ticks: 1, 2 or 5 times a power of ten, the one closest to the
 * span divided by the count (the thresholds are the geometric means, √2, √10 and √50).
 */
export function niceStep(span: number, count: number): number {
	if (!(span > 0) || !Number.isFinite(span)) return 1
	const raw = span / Math.max(1, count)
	const power = 10 ** Math.floor(Math.log10(raw))
	const error = raw / power
	return power * (error >= Math.sqrt(50) ? 10 : error >= Math.sqrt(10) ? 5 : error >= Math.sqrt(2) ? 2 : 1)
}

/** What the value axis must hold: the values, zero if asked, and the ends that the author fixes. */
export interface ChartScaleOptions {
	/** Includes 0, as the bars and the areas need: they grow from it. */
	readonly zero?: boolean
	/** About how many intervals; 5 by default. */
	readonly count?: number | undefined
	readonly min?: number | undefined
	readonly max?: number | undefined
}

/**
 * The scale of the value axis: its ends rounded outward to a nice step and the ticks between them. A fixed `min` or
 * `max` stays as it is (its ticks are the nice ones inside it). Without values it is 0 to 1; with one value, or all
 * the same, the axis opens around it.
 */
export function chartScale(values: readonly number[], options: ChartScaleOptions = {}): ChartScale {
	const finite = values.filter((value) => Number.isFinite(value))
	let low = finite.length ? Math.min(...finite) : 0
	let high = finite.length ? Math.max(...finite) : 1
	if (options.zero) {
		low = Math.min(low, 0)
		high = Math.max(high, 0)
	}
	const fixedMin = Number.isFinite(options.min) ? options.min! : undefined
	const fixedMax = Number.isFinite(options.max) ? options.max! : undefined
	if (fixedMin !== undefined) low = fixedMin
	if (fixedMax !== undefined) high = fixedMax
	if (high < low) [low, high] = [high, low]
	if (high === low) {
		if (low === 0) high = 1
		else if (low > 0 && fixedMin === undefined) low = 0
		else if (low < 0 && fixedMax === undefined) high = 0
		else high = low + 1
	}
	const step = niceStep(high - low, options.count ?? 5)
	const places = decimals(step)
	const min = fixedMin ?? fixed(Math.floor(low / step) * step, places)
	const max = fixedMax ?? fixed(Math.ceil(high / step) * step, places)
	const ticks: number[] = []
	for (let tick = Math.ceil(min / step - 1e-9) * step; tick <= max + step * 1e-9; tick += step) ticks.push(fixed(tick, places))
	return { min, max, ticks }
}

/** Where a value falls on the axis, in percent from its start (the bottom, or the left of a horizontal chart), clamped to it. */
export function scalePercent(value: number, scale: Pick<ChartScale, 'min' | 'max'>): number {
	if (scale.max <= scale.min) return 0
	return round(Math.min(Math.max(((value - scale.min) / (scale.max - scale.min)) * 100, 0), 100))
}

const round = (value: number): number => Math.round(value * 1000) / 1000

/** A number of a series, or `undefined` for one that is missing or not a finite number: a gap in a line. */
export function chartValue(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** The bottom and the top of each value of each series, stacked: positives upward from 0, negatives downward. */
export type ChartStack = readonly (readonly (readonly [number, number] | undefined)[])[]

/**
 * Stacks the series, `values[series][index]`: each value starts where the previous series of its sign ended at that
 * index, so the positive ones pile up from 0 and the negative ones down from it. A missing value is `undefined` and
 * takes no room.
 */
export function stackSeries(values: readonly (readonly (number | undefined)[])[]): ChartStack {
	const length = Math.max(0, ...values.map((series) => series.length))
	const up = Array.from({ length }, () => 0)
	const down = Array.from({ length }, () => 0)
	return values.map((series) =>
		Array.from({ length }, (_, index) => {
			const value = series[index]
			if (value === undefined) return undefined
			const ends = value >= 0 ? up : down
			const start = ends[index]!
			ends[index] = start + value
			return [start, start + value] as const
		}),
	)
}

/** The band of a category on the axis of the categories, in percent: its start, its width and its center. */
export interface ChartBand {
	readonly start: number
	readonly size: number
	readonly center: number
}

/** The bands of `count` categories over the whole axis, each with the same width; `padding` is the share between bars. */
export function chartBands(count: number, padding = 0.25): readonly ChartBand[] {
	if (count <= 0) return []
	const step = 100 / count
	const size = step * (1 - padding)
	return Array.from({ length: count }, (_, index) => ({ start: round(index * step + (step - size) / 2), size: round(size), center: round((index + 0.5) * step) }))
}

/** The position of each point of a line, in percent: from one edge to the other, or the middle for a single point. */
export function chartPoints(count: number): readonly number[] {
	if (count <= 0) return []
	if (count === 1) return [50]
	return Array.from({ length: count }, (_, index) => round((index / (count - 1)) * 100))
}

/** One point of a line or of the top of an area, on the box of 100 by 100: `x` from the left, `y` from the top. */
export interface ChartPoint {
	readonly x: number
	readonly y: number
}

/** The `d` of a line through the points; a missing point breaks it in two. */
export function linePath(points: readonly (ChartPoint | undefined)[]): string {
	let d = ''
	let open = false
	for (const point of points) {
		if (!point) {
			open = false
			continue
		}
		d += `${open ? 'L' : 'M'}${point.x},${point.y}`
		open = true
	}
	return d
}

/**
 * The `d` of an area between a top line and a bottom one (the baseline, or the top of the series below in a stack): each
 * run of present points closes on itself, so a missing point leaves a gap.
 */
export function areaPath(top: readonly (ChartPoint | undefined)[], bottom: readonly (ChartPoint | undefined)[]): string {
	let d = ''
	let run: number[] = []
	const close = (): void => {
		if (run.length)
			d += `M${run.map((index) => `${top[index]!.x},${top[index]!.y}`).join('L')}L${[...run]
				.reverse()
				.map((index) => `${bottom[index]!.x},${bottom[index]!.y}`)
				.join('L')}Z`
		run = []
	}
	for (const [index, point] of top.entries()) {
		if (point && bottom[index]) run.push(index)
		else close()
	}
	close()
	return d
}

/** The `d` of the markers of a line: a stroke of no length at each point, which a round or a square cap turns into a dot that does not stretch. */
export function markerPath(points: readonly (ChartPoint | undefined)[]): string {
	return points.map((point) => (point ? `M${point.x},${point.y}h0` : '')).join('')
}

/** Which end of a bar is the rounded one, the end of its value; `undefined` inside a stack. */
export type ChartBarEnd = 'top' | 'bottom' | 'start' | 'end'

/**
 * A bar, in percent of the plot: `band` is where its category is on the axis of the categories (its center) and the
 * width each bar of the group may take there, `offset` its place in the group (0 in the middle; -0.5 and 0.5 for a
 * pair), and `from` and `to` its ends along the axis of the values (from the bottom, or from the left in a horizontal
 * chart).
 */
export interface ChartBar {
	readonly series: number
	readonly index: number
	readonly value: number
	readonly band: { readonly center: number; readonly size: number }
	readonly offset: number
	readonly from: number
	readonly to: number
	/** The rounded end, where the value ends: the outermost bar of a stack, or a lone bar. */
	readonly end: ChartBarEnd | undefined
	/** Inside a stack, the side that touches the next segment, which leaves the gap of the surface. */
	readonly gap: boolean
}

/** What `chartBars` needs: the values per series, the scale and the arrangement. */
export interface ChartBarsOptions {
	readonly scale: Pick<ChartScale, 'min' | 'max'>
	readonly stacked?: boolean
	readonly orientation?: ChartOrientation
}

/**
 * The bars of the series, `values[series][index]`. Side by side in a group per category, or stacked in one bar per
 * category; a missing value has no bar. Each bar grows from 0, or from the edge of the axis when 0 is outside it.
 */
export function chartBars(values: readonly (readonly (number | undefined)[])[], options: ChartBarsOptions): readonly ChartBar[] {
	const count = Math.max(0, ...values.map((series) => series.length))
	const bands = chartBands(count)
	const horizontal = options.orientation === 'horizontal'
	const base = scalePercent(0, options.scale)
	const bars: ChartBar[] = []
	if (options.stacked) {
		const stack = stackSeries(values)
		// The outermost segment of each sign at each index takes the rounded end.
		const outer = Array.from({ length: count }, (_, index) => {
			let up = -1
			let down = -1
			for (const [series, ends] of stack.entries()) {
				const entry = ends[index]
				if (!entry || entry[0] === entry[1]) continue
				if (entry[1] > entry[0]) up = series
				else down = series
			}
			return { up, down }
		})
		for (const [series, ends] of stack.entries())
			for (const [index, entry] of ends.entries()) {
				if (!entry) continue
				const band = bands[index]!
				const positive = entry[1] >= entry[0]
				const last = positive ? outer[index]!.up === series : outer[index]!.down === series
				bars.push({
					series,
					index,
					value: entry[1] - entry[0],
					band: { center: band.center, size: band.size },
					offset: 0,
					from: scalePercent(entry[0], options.scale),
					to: scalePercent(entry[1], options.scale),
					end: last ? barEnd(positive, horizontal) : undefined,
					gap: !last,
				})
			}
		return bars
	}
	const groups = values.length
	for (const [series, list] of values.entries())
		for (const [index, value] of list.entries()) {
			if (value === undefined) continue
			const band = bands[index]!
			bars.push({
				series,
				index,
				value,
				band: { center: band.center, size: round(band.size / groups) },
				offset: series - (groups - 1) / 2,
				from: base,
				to: scalePercent(value, options.scale),
				end: value === 0 ? undefined : barEnd(value > 0, horizontal),
				gap: false,
			})
		}
	return bars
}

const barEnd = (positive: boolean, horizontal: boolean): ChartBarEnd => (horizontal ? (positive ? 'end' : 'start') : positive ? 'top' : 'bottom')

const percent = (value: number): string => `${round(value)}%`

/**
 * The geometry of a bar as attributes (percentages, what any browser draws) and as a style that refines it in pixels
 * that do not stretch: the width of the bar is capped at `--ui-chart-bar-max-width` and the bars of a group stay
 * together around the center of their category, `--ui-chart-gap` apart; the rounded end goes past the base by
 * `--ui-chart-bar-radius` and a clip cuts that part, so only the end of the value is round; inside a stack the side
 * towards the next segment gives up `--ui-chart-gap` for the gap of the surface.
 */
export function barGeometry(bar: ChartBar, orientation: ChartOrientation = 'vertical'): { readonly x: string; readonly y: string; readonly width: string; readonly height: string; readonly style: string } {
	const low = Math.min(bar.from, bar.to)
	const length = Math.abs(bar.to - bar.from)
	const thickness = `min(${percent(bar.band.size)}, var(--ui-chart-bar-max-width))`
	const radius = 'var(--ui-chart-bar-radius)'
	const gap = 'var(--ui-chart-gap)'
	const across = bar.offset === 0 ? `calc(${percent(bar.band.center)} - ${thickness} / 2)` : `calc(${percent(bar.band.center)} + ${bar.offset} * (${thickness} + ${gap}) - ${thickness} / 2)`
	const start = percent(bar.band.center + (bar.offset - 0.5) * bar.band.size)
	if (orientation === 'horizontal') {
		const x = percent(low)
		const width = percent(length)
		const y = start
		const height = percent(bar.band.size)
		const style = [`y: ${across}`, `height: ${thickness}`]
		if (bar.end === 'end') style.push(`x: calc(${x} - ${radius})`, `width: calc(${width} + ${radius})`, `clip-path: inset(0 0 0 ${radius})`)
		else if (bar.end === 'start') style.push(`width: calc(${width} + ${radius})`, `clip-path: inset(0 ${radius} 0 0)`)
		else if (bar.gap) style.push(...(bar.to >= bar.from ? [] : [`x: calc(${x} + ${gap})`]), `width: max(0%, ${width} - ${gap})`)
		return { x, y, width, height, style: style.join('; ') }
	}
	const y = percent(100 - Math.max(bar.from, bar.to))
	const height = percent(length)
	const x = start
	const width = percent(bar.band.size)
	const style = [`x: ${across}`, `width: ${thickness}`]
	if (bar.end === 'top') style.push(`height: calc(${height} + ${radius})`, `clip-path: inset(0 0 ${radius} 0)`)
	else if (bar.end === 'bottom') style.push(`y: calc(${y} - ${radius})`, `height: calc(${height} + ${radius})`, `clip-path: inset(${radius} 0 0 0)`)
	else if (bar.gap) style.push(...(bar.to >= bar.from ? [`y: calc(${y} + ${gap})`] : []), `height: max(0%, ${height} - ${gap})`)
	return { x, y, width, height, style: style.join('; ') }
}

/** A slice of a pie: its index, value, share of the total, the `d` of its sector and its middle, where the tooltip goes. */
export interface ChartSlice {
	readonly index: number
	readonly value: number
	readonly share: number
	readonly path: string
	/** The middle of the slice on the box of 100 by 100, at the middle of its ring. */
	readonly center: ChartPoint
	/** Its angles, in degrees clockwise from the top. */
	readonly start: number
	readonly end: number
}

/** The box of a pie: 100 by 100, the radius of the circle and of the hole of a donut. */
export const pieBox = { size: 100, radius: 50, hole: 30 } as const

const polar = (angle: number, radius: number): ChartPoint => {
	const radians = ((angle - 90) * Math.PI) / 180
	return { x: round(pieBox.size / 2 + radius * Math.cos(radians)), y: round(pieBox.size / 2 + radius * Math.sin(radians)) }
}

/** The `d` of a sector between two angles (degrees from the top, clockwise), with a hole of `inner` if it is a donut. */
export function sectorPath(start: number, end: number, outer: number, inner = 0): string {
	// A whole circle is two halves: an arc cannot start and end at the same point.
	if (end - start >= 360) return sectorPath(start, start + 180, outer, inner) + sectorPath(start + 180, start + 360, outer, inner)
	const large = end - start > 180 ? 1 : 0
	const [a, b] = [polar(start, outer), polar(end, outer)]
	const center = pieBox.size / 2
	if (inner <= 0) return `M${center},${center}L${a.x},${a.y}A${outer},${outer} 0 ${large} 1 ${b.x},${b.y}Z`
	const [c, d] = [polar(end, inner), polar(start, inner)]
	return `M${a.x},${a.y}A${outer},${outer} 0 ${large} 1 ${b.x},${b.y}L${c.x},${c.y}A${inner},${inner} 0 ${large} 0 ${d.x},${d.y}Z`
}

/**
 * The slices of a pie, clockwise from the top in the order of the values. Only the positive values take a slice: a
 * share of a whole has no negative part.
 */
export function pieSlices(values: readonly (number | undefined)[], donut = false): readonly ChartSlice[] {
	const total = values.reduce<number>((sum, value) => sum + (value !== undefined && value > 0 ? value : 0), 0)
	if (!(total > 0)) return []
	const inner = donut ? pieBox.hole : 0
	const slices: ChartSlice[] = []
	let angle = 0
	for (const [index, value] of values.entries()) {
		if (value === undefined || !(value > 0)) continue
		const sweep = (value / total) * 360
		const middle = angle + sweep / 2
		slices.push({ index, value, share: value / total, path: sectorPath(angle, angle + sweep, pieBox.radius, inner), center: polar(middle, (pieBox.radius + inner) / 2 + (donut ? 0 : pieBox.radius / 6)), start: round(angle), end: round(angle + sweep) })
		angle += sweep
	}
	return slices
}

/** The slice under an angle (degrees from the top, clockwise), or `undefined`. */
export function sliceAt(slices: readonly ChartSlice[], angle: number): ChartSlice | undefined {
	const turn = ((angle % 360) + 360) % 360
	return slices.find((slice) => turn >= slice.start && turn < slice.end) ?? slices.at(-1)
}

/**
 * The widths of the chart at which the labels of the categories thin out, the container queries of its recipe: below
 * each one, at most that many labels fit. Above the widest one, `wide` labels.
 */
export const chartLabelTiers = [
	{ below: 'chart-narrow', max: 4 },
	{ below: 'chart-medium', max: 6 },
	{ below: 'chart-wide', max: 9 },
] as const

/** How many labels fit above the widest tier. */
const wideLabels = 13

/** Where the label of a category hides: always (`all`), or below the width of one of the tiers and every narrower one. */
export type ChartLabelHidden = 'all' | (typeof chartLabelTiers)[number]['below']

/**
 * Where the label of a category hides when the axis is too narrow for every label: it shows one of every `2^k` (so
 * that a label that stays at a narrow width also stays at a wider one), as many as fit at each width. `undefined`
 * for a label that always shows.
 */
export function labelHidden(index: number, count: number): ChartLabelHidden | undefined {
	const stride = (max: number): number => 2 ** Math.max(0, Math.ceil(Math.log2(Math.ceil(count / max))))
	if (index % stride(wideLabels) !== 0) return 'all'
	for (const tier of [...chartLabelTiers].reverse()) if (index % stride(tier.max) !== 0) return tier.below
	return undefined
}

/** Formats the values and the categories of a chart with the locale of the document. */
export interface ChartFormat {
	readonly value: (value: number) => string
	readonly x: (value: unknown) => string
	readonly share: (value: number) => string
}

/**
 * The formats of a chart: the numbers with `Intl.NumberFormat` and `valueFormat`; a category that is a `Date` with
 * `Intl.DateTimeFormat` in UTC (so the server and the browser write the same day) and `xFormat`, a number with
 * `Intl.NumberFormat` and `xFormat`, and anything else as text.
 */
export function chartFormat(locale: string, valueFormat?: Intl.NumberFormatOptions, xFormat?: Intl.DateTimeFormatOptions | Intl.NumberFormatOptions): ChartFormat {
	const number = new Intl.NumberFormat(locale, valueFormat)
	const share = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 })
	let date: Intl.DateTimeFormat | undefined
	let numeric: Intl.NumberFormat | undefined
	return {
		value: (value) => number.format(value),
		share: (value) => share.format(value),
		x: (value) => {
			if (value instanceof Date) {
				if (Number.isNaN(value.getTime())) return ''
				date ??= new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...((xFormat as Intl.DateTimeFormatOptions | undefined) ?? { dateStyle: 'medium' }) })
				return date.format(value)
			}
			if (typeof value === 'number') {
				numeric ??= new Intl.NumberFormat(locale, xFormat as Intl.NumberFormatOptions | undefined)
				return numeric.format(value)
			}
			return value === undefined || value === null ? '' : String(value)
		},
	}
}

/**
 * The index of the category under a fraction of the axis, measured from its left or its top (0 there, 1 at the other
 * end): the band, or the nearest point of a line. `rtl` is for a horizontal axis that starts at the right, where the
 * first category is.
 */
export function indexAt(fraction: number, count: number, points: boolean, rtl = false): number | undefined {
	if (count <= 0 || !Number.isFinite(fraction)) return undefined
	const clamped = Math.min(Math.max(rtl ? 1 - fraction : fraction, 0), 1)
	const index = points ? Math.round(clamped * (count - 1)) : Math.floor(clamped * count)
	return Math.min(index, count - 1)
}

/**
 * The index that a key moves the cursor to: the arrows go one step and stop at the ends, `Home` and `End` jump;
 * `undefined` for another key. With `rtl` (a horizontal axis whose first category is at the right) the left and right
 * arrows swap, so they follow the visual order.
 */
export function cursorKey(key: string, current: number | undefined, count: number, rtl = false): number | undefined {
	if (count <= 0) return undefined
	const at = current ?? -1
	const arrow = rtl ? ({ ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' } as Record<string, string>)[key] : undefined
	switch (arrow ?? key) {
		case 'ArrowRight':
		case 'ArrowDown':
			return Math.min(at + 1, count - 1)
		case 'ArrowLeft':
		case 'ArrowUp':
			return current === undefined ? count - 1 : Math.max(at - 1, 0)
		case 'Home':
			return 0
		case 'End':
			return count - 1
		default:
			return undefined
	}
}

/**
 * What a touch (or a pen) marks stays after the finger lifts, until a tap outside `area` or Escape: `set(true)` listens
 * on the document and `set(false)` stops. `release` runs when a tap or the key lets go of it.
 */
export function pointerHold(area: () => Element | null | undefined, release: () => void): { readonly set: (next: boolean) => void; readonly held: () => boolean } {
	let held = false
	const letGo = (event: Event): void => {
		if (event.type === 'keydown' ? (event as KeyboardEvent).key !== 'Escape' : area()?.contains(event.target as Node)) return
		set(false)
		release()
	}
	function set(next: boolean): void {
		if (next === held) return
		held = next
		const document = area()?.ownerDocument
		for (const name of ['pointerdown', 'keydown']) {
			if (next) document?.addEventListener(name, letGo)
			else document?.removeEventListener(name, letGo)
		}
	}
	return { set, held: () => held }
}
