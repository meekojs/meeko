// The logic of <UICarousel>: from where its slides sit along the scroll axis, which positions the carousel can rest at
// (its stops), which stop it is on and whether it can go back or forward, and where a button takes it. The browser does
// the scrolling and the snapping (CSS scroll-snap); the component only measures and calls these.

/** How many pixels away from a position still count as being on it: the browser rounds scroll positions. */
export const carouselTolerance = 2

/** What the carousel shows of its scroll position. */
export interface CarouselState {
	/** The slides it can rest at, in order: those that start no further than the end of the scroll. */
	readonly stops: readonly number[]
	/** The slide of the stop it is closest to. */
	readonly current: number
	/** Whether it can go back. */
	readonly previous: boolean
	/** Whether it can go forward. */
	readonly next: boolean
}

/**
 * The state for a carousel scrolled `scrolled` pixels of `max`, whose slides start at `positions` (pixels from the
 * start of the scroll, without the scroll). The last slides cannot start at the edge of the viewport, so they are not stops:
 * a carousel of eight slides that shows three has six.
 */
export function carouselState(positions: readonly number[], scrolled: number, max: number, tolerance = carouselTolerance): CarouselState {
	const stops = positions.flatMap((position, slide) => (position <= max + tolerance ? [slide] : []))
	let current = stops[0] ?? 0
	let distance = Number.POSITIVE_INFINITY
	for (const slide of stops) {
		const gap = Math.abs(positions[slide]! - scrolled)
		if (gap < distance) {
			distance = gap
			current = slide
		}
	}
	return { stops, current, previous: scrolled > tolerance, next: scrolled < max - tolerance }
}

/**
 * What the controls show of a state: whether there is anything to navigate (more than one stop, or a slide that is longer
 * than the viewport) and which buttons can be pressed. With `loop` both can be pressed whenever it can move at all, because
 * going back from the start goes to the end; a loop with nowhere to go has both disabled, and the controls are not shown.
 */
export function carouselControls(state: Pick<CarouselState, 'stops' | 'previous' | 'next'>, loop: boolean): { readonly visible: boolean; readonly previous: boolean; readonly next: boolean } {
	const movable = state.previous || state.next
	return { visible: state.stops.length > 1 || movable, previous: loop ? movable : state.previous, next: loop ? movable : state.next }
}

/**
 * Where a button takes the carousel, a position of the scroll: the next stop after `from` (or the end of the scroll
 * if the slides left do not make another stop) or the previous one. At the end of the line it is `undefined`, unless
 * `loop` goes back to the other end.
 */
export function carouselTarget(positions: readonly number[], from: number, max: number, direction: 1 | -1, loop: boolean, tolerance = carouselTolerance): number | undefined {
	const stops = positions.filter((position) => position <= max + tolerance).map((position) => Math.min(position, max))
	if (stops.at(-1) === undefined || max - stops.at(-1)! > tolerance) stops.push(max)
	if (direction > 0) return stops.find((stop) => stop > from + tolerance) ?? (loop && from > tolerance ? 0 : undefined)
	return stops.findLast((stop) => stop < from - tolerance) ?? (loop && from < max - tolerance ? max : undefined)
}

/** The position of the scroll that puts slide `slide` at the start of the viewport, or as close as the end of the scroll lets. */
export const carouselPosition = (positions: readonly number[], slide: number, max: number): number => Math.min(positions[slide] ?? 0, max)

/**
 * What a key does to the viewport of a carousel: the arrows of its axis move one slide (in a right-to-left document
 * the horizontal ones go the other way), `Home` and `End` go to the ends.
 */
export function carouselKeyAction(key: string, orientation: 'horizontal' | 'vertical', rtl = false): 'previous' | 'next' | 'first' | 'last' | undefined {
	if (key === 'Home') return 'first'
	if (key === 'End') return 'last'
	const [previous, next] = orientation === 'vertical' ? ['ArrowUp', 'ArrowDown'] : rtl ? ['ArrowRight', 'ArrowLeft'] : ['ArrowLeft', 'ArrowRight']
	return key === previous ? 'previous' : key === next ? 'next' : undefined
}
