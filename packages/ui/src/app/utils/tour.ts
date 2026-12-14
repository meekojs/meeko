// The rules of <UITour>: which steps can be shown, where the panel of a step goes and what the browser remembers. The
// panel is placed by script and not with CSS anchor positioning: a target can be as large as the window, and then no
// side has room and the panel has to go over it, inside the window, which `position-try-fallbacks` cannot express.
import type { PopoverPlacement } from '../components/Popover/types'
import type { UITourItem } from '../components/Tour/types'

/** A rectangle of the window, in CSS pixels. */
export interface TourBox {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

type TourSize = Pick<TourBox, 'width' | 'height'>
type TourSide = 'top' | 'bottom' | 'left' | 'right'

/** Between the target and its highlight, and between the highlight and the panel. */
const highlightPadding = 6
const panelGap = 10
/** The panel never gets closer than this to the edge of the window. */
const windowMargin = 12

const oppositeSide: Readonly<Record<TourSide, TourSide>> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }
const allSides: readonly TourSide[] = ['bottom', 'top', 'right', 'left']

/** The element of a step when it is on the page and takes up room: one inside a collapsed menu does not count. */
export function tourTarget(item: UITourItem | undefined): HTMLElement | undefined {
	if (!item?.target) return undefined
	const element = document.querySelector<HTMLElement>(item.target)
	if (!element || element.checkVisibility?.({ visibilityProperty: true }) === false) return undefined
	const { width, height } = element.getBoundingClientRect()
	return width > 0 && height > 0 ? element : undefined
}

/** The positions of the steps that can be shown now: the ones without a target and the ones whose target is visible. */
export function tourSteps(items: readonly UITourItem[]): number[] {
	return items.flatMap((item, index) => (!item.target || tourTarget(item) ? [index] : []))
}

/** Where `step` is among the steps that can be shown: itself, or else the next one, or the last. */
export function tourPosition(steps: readonly number[], step: number): number {
	const position = steps.findIndex((index) => index >= step)
	return position < 0 ? Math.max(steps.length - 1, 0) : position
}

/** The highlight around a target or, without one, an empty box in the middle of the window. */
export function tourHighlight(target: TourBox | undefined, view: TourSize): TourBox {
	if (!target) return { x: view.width / 2, y: view.height / 2, width: 0, height: 0 }
	return { x: target.x - highlightPadding, y: target.y - highlightPadding, width: target.width + 2 * highlightPadding, height: target.height + 2 * highlightPadding }
}

const clamp = (value: number, size: number, limit: number): number => Math.max(windowMargin, Math.min(value, limit - size - windowMargin))

/**
 * The corner of the panel: on the side of `placement`, on the opposite one or on any other where it fits whole; when it
 * fits on none, over the highlight at the bottom of the window. An empty highlight (a step without target) centers it.
 */
export function tourPanel(highlight: TourBox, panel: TourSize, view: TourSize, placement: PopoverPlacement = 'bottom'): Pick<TourBox, 'x' | 'y'> {
	if (highlight.width === 0 && highlight.height === 0) return { x: clamp((view.width - panel.width) / 2, panel.width, view.width), y: clamp((view.height - panel.height) / 2, panel.height, view.height) }
	const [wanted, align] = placement.split('-') as [TourSide, ('start' | 'end')?]
	const right = highlight.x + highlight.width
	const bottom = highlight.y + highlight.height
	const room: Readonly<Record<TourSide, number>> = {
		top: highlight.y - panel.height,
		bottom: view.height - bottom - panel.height,
		left: highlight.x - panel.width,
		right: view.width - right - panel.width,
	}
	const side = [wanted, oppositeSide[wanted], ...allSides].find((candidate) => room[candidate] >= panelGap + windowMargin)
	const along = (start: number, size: number, own: number): number => (align === 'start' ? start : align === 'end' ? start + size - own : start + (size - own) / 2)
	const x = clamp(along(highlight.x, highlight.width, panel.width), panel.width, view.width)
	const y = clamp(along(highlight.y, highlight.height, panel.height), panel.height, view.height)
	switch (side) {
		case 'top':
			return { x, y: highlight.y - panelGap - panel.height }
		case 'bottom':
			return { x, y: bottom + panelGap }
		case 'left':
			return { x: highlight.x - panelGap - panel.width, y }
		case 'right':
			return { x: right + panelGap, y }
		default:
			return { x, y: clamp(view.height, panel.height, view.height) }
	}
}

/** Whether this browser already showed the tour of `key`. With the storage blocked it says yes: better none than one on every visit. */
export function tourSeen(key: string): boolean {
	try {
		return globalThis.localStorage.getItem(key) !== null
	} catch {
		return true
	}
}

export function rememberTour(key: string): void {
	try {
		globalThis.localStorage.setItem(key, '1')
	} catch {
		// Storage can be full or blocked: the tour just closes.
	}
}
