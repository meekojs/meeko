// The geometry of <UISparkline>, pure so the server and the client draw the same path. The series is laid
// on a box of 100 by 32 that the <svg> stretches to its own size (preserveAspectRatio="none"), with a
// stroke that does not scale: its width comes from CSS, never from JavaScript, so nothing moves on hydration.

/** The box of the paths: 100 units wide, whatever the width of the <svg>, and the height of its token. */
export const sparklineBox = { width: 100, height: 32, inset: 2 } as const

/** The lowest, highest and last values of a series, for its accessible summary. */
export interface SparklineSummary {
	readonly min: number
	readonly max: number
	readonly last: number
}

/** The `d` of the line and of the area under it, and the summary; without values, empty paths. */
export interface SparklineShape {
	readonly line: string
	readonly area: string
	readonly summary: SparklineSummary | undefined
}

/** The scale of the vertical axis: by default, from the lowest to the highest value. */
export interface SparklineScale {
	readonly min?: number | undefined
	readonly max?: number | undefined
}

const round = (value: number): number => Math.round(value * 100) / 100

/** A point of the series: where it sits in the original `values`, its value, and its position in percent of the width and of the height of the <svg>. */
export interface SparklinePoint {
	readonly index: number
	readonly value: number
	readonly x: number
	readonly y: number
}

/** The finite values of a series with the place each one has in `values`: the labels of the points follow the original series, not the filtered one. */
const finitePoints = (values: readonly number[]): readonly { readonly index: number; readonly value: number }[] => values.flatMap((value, index) => (Number.isFinite(value) ? [{ index, value }] : []))

/** The height in the box of a value: from `inset` at the top to `height - inset` at the bottom; a flat scale is in the middle. */
function boxY(value: number, low: number, high: number): number {
	const { height, inset } = sparklineBox
	if (high <= low) return height / 2
	const ratio = Math.min(Math.max((high - value) / (high - low), 0), 1)
	return round(inset + ratio * (height - 2 * inset))
}

/** The ends of the vertical axis: the scale where it is given, the lowest and highest value where not. */
function bounds(points: readonly { readonly value: number }[], scale: SparklineScale): readonly [number, number] {
	const values = points.map((point) => point.value)
	return [Number.isFinite(scale.min) ? scale.min! : Math.min(...values), Number.isFinite(scale.max) ? scale.max! : Math.max(...values)]
}

/**
 * The points of a series where the <svg> draws them, in percent so that an element of HTML can sit on one (the <svg>
 * stretches, so a circle inside it would stretch too). A value that is not a finite number is left out; one value
 * sits in the middle of the width, which is where the flat line that stands for it is crossed.
 */
export function sparklinePoints(values: readonly number[], scale: SparklineScale = {}): readonly SparklinePoint[] {
	const points = finitePoints(values)
	if (!points.length) return []
	const [low, high] = bounds(points, scale)
	return points.map(({ index, value }, at) => ({
		index,
		value,
		x: points.length === 1 ? 50 : round((at / (points.length - 1)) * 100),
		y: round((boxY(value, low, high) / sparklineBox.height) * 100),
	}))
}

/**
 * Draws a series on the box. A value that is not a finite number is left out; one value is a flat line
 * across the box, and so is a series whose values are all the same.
 */
export function sparklineShape(values: readonly number[], scale: SparklineScale = {}): SparklineShape {
	const found = finitePoints(values)
	const points = found.map((point) => point.value)
	if (!points.length) return { line: '', area: '', summary: undefined }
	const summary = { min: Math.min(...points), max: Math.max(...points), last: points.at(-1)! }
	const [low, high] = bounds(found, scale)
	const { width, height } = sparklineBox
	const y = (value: number): number => boxY(value, low, high)
	const coordinates = points.length === 1 ? [`0,${y(points[0]!)}`, `${width},${y(points[0]!)}`] : points.map((value, index) => `${round((index / (points.length - 1)) * width)},${y(value)}`)
	const line = `M${coordinates.join('L')}`
	return { line, area: `${line}L${width},${height}L0,${height}Z`, summary }
}
