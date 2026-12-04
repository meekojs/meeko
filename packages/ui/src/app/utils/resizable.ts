// The logic of <UIResizable>: sizes in percent, the limits of each pair of panels around a handle, what a drag or a key
// does to them, the grid template that paints them and the text that is stored. Pure functions: the component reads the
// pointer and the keys and only calls these.

/** A panel of <UIResizable>, as the logic reads it. */
export interface ResizableLimits {
	readonly id: string
	/** The size it starts with, in percent of the whole group. */
	readonly defaultSize: number
	/** The smallest size it takes while it is open, in percent. */
	readonly minSize?: number
	/** The largest size it takes, in percent. */
	readonly maxSize?: number
	/** Whether it can fold into nothing: dragging it below half of its `minSize`, or `Enter` on its handle, collapses it. */
	readonly collapsible?: boolean
}

/** The step of the arrows when the component does not say one: a twentieth of the group. */
export const resizableStep = 5

/** A size that is nothing but rounding away from zero is a collapsed panel. */
const collapsedBelow = 0.01

/** Whether a panel with this size is collapsed. */
export const resizableCollapsed = (size: number): boolean => size < collapsedBelow

const round = (value: number): number => Math.round(value * 100) / 100
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** The sizes the group starts with: the `defaultSize` of each panel, scaled so that they add up to 100. */
export function resizableDefaults(panels: readonly ResizableLimits[]): number[] {
	return resizableFit(
		panels.map((panel) => panel.defaultSize),
		panels.length,
	)
}

/** `sizes` scaled to add up to 100; if they cannot be (wrong count, not numbers, all zero) every panel gets the same. */
function resizableFit(sizes: readonly number[], count: number): number[] {
	const valid = sizes.length === count && sizes.every((size) => Number.isFinite(size) && size >= 0)
	const total = valid ? sizes.reduce((sum, size) => sum + size, 0) : 0
	if (!valid || total <= 0) return Array.from({ length: count }, () => round(100 / Math.max(1, count)))
	const scaled = sizes.map((size) => round((size / total) * 100))
	// The rounding can leave the sum a hundredth off: the last panel takes it.
	const last = scaled.length - 1
	scaled[last] = round(Math.max(0, scaled[last]! + 100 - scaled.reduce((sum, size) => sum + size, 0)))
	return scaled
}

/** The sizes of the model if they are a valid list for these panels, otherwise the default ones. */
export function resizableNormalize(model: readonly number[] | null | undefined, panels: readonly ResizableLimits[]): number[] {
	const valid = model !== null && model !== undefined && model.length === panels.length && model.every((size) => Number.isFinite(size) && size >= 0) && model.some((size) => size > 0)
	return valid ? resizableFit(model, panels.length) : resizableDefaults(panels)
}

/**
 * The sizes between which the panel `index` can be moved by its handle (the one between it and the next panel): the
 * limits of both panels, and `total`, what the two have together. `min` and `max` leave a collapsible panel its
 * minimum and maximum while open; `collapses` and `expands` say whether the handle can also take it to nothing, or take the
 * next one to nothing.
 */
export function resizableLimits(sizes: readonly number[], panels: readonly ResizableLimits[], index: number): { readonly min: number; readonly max: number; readonly total: number; readonly collapses: boolean; readonly expands: boolean } {
	const [first, second] = [panels[index]!, panels[index + 1]!]
	const total = sizes[index]! + sizes[index + 1]!
	const min = Math.max(first.minSize ?? 0, total - (second.maxSize ?? 100))
	const max = Math.min(first.maxSize ?? 100, total - (second.minSize ?? 0))
	return {
		min,
		max,
		total,
		collapses: first.collapsible === true && total <= (second.maxSize ?? 100),
		expands: second.collapsible === true && total <= (first.maxSize ?? 100),
	}
}

/**
 * The sizes after asking for panel `index` to be `target` percent, which takes from or gives to the next one. The pair
 * keeps its total and both stay inside their limits; a collapsible panel that would be left under half of its minimum
 * collapses to nothing instead. Everything else is untouched.
 */
export function resizablePair(sizes: readonly number[], panels: readonly ResizableLimits[], index: number, target: number): number[] {
	const next = [...sizes]
	const { min, max, total, collapses, expands } = resizableLimits(sizes, panels, index)
	// Limits that contradict each other (a minimum that does not fit) leave the pair as it is.
	if (min > max + collapsedBelow) return next
	let first = clamp(target, min, max)
	if (collapses && target < (panels[index]!.minSize ?? 0) / 2) first = 0
	else if (expands && total - target < (panels[index + 1]!.minSize ?? 0) / 2) first = total
	first = round(first)
	next[index] = first
	next[index + 1] = round(total - first)
	return next
}

/** What the keyboard asks of a handle. */
export type ResizableAction = 'decrease' | 'increase' | 'min' | 'max' | 'toggle'

/**
 * The action of a key on the handle of a group laid out in `orientation`, as the window splitter of the APG: the arrows
 * of that axis, `Home` and `End` for the smallest and largest size of the first panel, and `Enter` to collapse or
 * expand. In a right-to-left document the horizontal arrows go the other way.
 */
export function resizableKeyAction(key: string, orientation: 'horizontal' | 'vertical', rtl = false): ResizableAction | undefined {
	if (key === 'Home') return 'min'
	if (key === 'End') return 'max'
	if (key === 'Enter') return 'toggle'
	const [decrease, increase] = orientation === 'vertical' ? ['ArrowUp', 'ArrowDown'] : rtl ? ['ArrowRight', 'ArrowLeft'] : ['ArrowLeft', 'ArrowRight']
	return key === decrease ? 'decrease' : key === increase ? 'increase' : undefined
}

/**
 * The sizes after an action on the handle `index`. An arrow moves the handle `step` percent; on a collapsed panel it
 * opens it to its minimum. `Home` and `End` go to the limits of the pair without collapsing. `toggle` collapses the
 * first panel, or the second one if only that can, and opens it back to what it had (`remembered`) or its default.
 */
export function resizableAct(sizes: readonly number[], panels: readonly ResizableLimits[], index: number, action: ResizableAction, step: number, remembered: (panel: number) => number | undefined): number[] {
	const [first, second] = [panels[index]!, panels[index + 1]!]
	const { min, max, total } = resizableLimits(sizes, panels, index)
	const size = sizes[index]!
	if (action === 'min') return resizablePair(sizes, panels, index, min)
	if (action === 'max') return resizablePair(sizes, panels, index, max)
	if (action === 'toggle') {
		if (first.collapsible) return resizablePair(sizes, panels, index, resizableCollapsed(size) ? opened(first, remembered(index)) : 0)
		if (second.collapsible) return resizablePair(sizes, panels, index, resizableCollapsed(sizes[index + 1]!) ? total - opened(second, remembered(index + 1)) : total)
		return [...sizes]
	}
	const sign = action === 'increase' ? 1 : -1
	// A collapsed panel opens to its minimum with the first arrow that grows it, whatever the step.
	if (resizableCollapsed(size) && sign > 0) return resizablePair(sizes, panels, index, Math.max(step, first.minSize ?? 0))
	if (resizableCollapsed(sizes[index + 1]!) && sign < 0) return resizablePair(sizes, panels, index, total - Math.max(step, second.minSize ?? 0))
	return resizablePair(sizes, panels, index, size + sign * step)
}

/** The size a collapsed panel opens to: the one it had, or its `defaultSize`, and never under its `minSize`. */
const opened = (panel: ResizableLimits, remembered: number | undefined): number => Math.max(remembered ?? panel.defaultSize, panel.minSize ?? 0)

/**
 * The `aria-valuenow`, `aria-valuemin` and `aria-valuemax` of the handle `index`: the size of the first panel, and the
 * smallest and largest it can take, counting that a collapsible panel can go to nothing and that the next one, if
 * collapsible, can be taken to nothing (so the first is all the pair).
 */
export function resizableValues(sizes: readonly number[], panels: readonly ResizableLimits[], index: number): { readonly now: number; readonly min: number; readonly max: number } {
	const { min, max, total, collapses, expands } = resizableLimits(sizes, panels, index)
	return { now: Math.round(sizes[index]!), min: Math.round(collapses ? 0 : min), max: Math.round(expands ? total : max) }
}

/**
 * The value of the grid track list that paints the sizes: each panel is a `fr` track that cannot be pushed wider by its
 * content (`minmax(0, …)`), and the handles are the tracks of the line between them.
 */
export function resizableTemplate(sizes: readonly number[]): string {
	return sizes.map((size) => `minmax(0, ${size}fr)`).join(' var(--ui-resizable-handle-size) ')
}

/**
 * The sizes stored as text, if they are a valid list for these panels: as many as panels, between zero and 100, adding
 * up to 100, and each one either collapsed (collapsible panels only) or inside its limits. Anything else is
 * `undefined`, so a stale storage never breaks the layout.
 */
export function resizableParse(text: string | null | undefined, panels: readonly ResizableLimits[]): number[] | undefined {
	if (!text) return undefined
	let value: unknown
	try {
		value = JSON.parse(text)
	} catch {
		return undefined
	}
	if (!Array.isArray(value) || value.length !== panels.length || !value.every((size) => typeof size === 'number' && Number.isFinite(size) && size >= 0 && size <= 100)) return undefined
	const sizes = value as number[]
	if (Math.abs(sizes.reduce((sum, size) => sum + size, 0) - 100) > 1) return undefined
	const fits = sizes.every((size, index) => {
		const panel = panels[index]!
		if (resizableCollapsed(size)) return panel.collapsible === true
		return size >= (panel.minSize ?? 0) - 0.5 && size <= (panel.maxSize ?? 100) + 0.5
	})
	return fits ? resizableFit(sizes, panels.length) : undefined
}

/**
 * The sizes each collapsed panel had before collapsing, from a change of sizes: a panel that was open and is now
 * collapsed remembers its previous size.
 */
export function resizableRemember(before: readonly number[], after: readonly number[], remembered: Map<number, number>): void {
	for (const [index, size] of after.entries()) if (resizableCollapsed(size) && !resizableCollapsed(before[index] ?? 0)) remembered.set(index, before[index]!)
}
