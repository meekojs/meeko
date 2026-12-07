// The arithmetic of <UIMessageScroller>, apart from the DOM so that it can be tested: how far a scroll box is from its
// end, whether that counts as «at the end», which message is the first one in view, how many arrived after one, and
// how much to scroll to keep a message where the reader had it. The scroll box can be read in two layouts: the normal one
// (`flex-direction: column`, the start is `scrollTop` 0) and the reversed one (`column-reverse`, where the browser makes
// the end the origin of the scroll: `scrollTop` 0 is the end and it goes negative upwards).

/** How many pixels from the end the reader still counts as being at the end: a pixel of rounding, a bubble that grows. */
export const messageScrollerEndTolerance = 48

/** How many pixels before the top the sentinel that asks for older messages sees the reader coming. */
export const messageScrollerTopMargin = 160

/** How long, in milliseconds, a message that was jumped to stays highlighted. */
export const messageScrollerHighlightTime = 1600

/** How far, in pixels, the end of the content is from the end of the scroll box: `0` at the end. */
export function messageScrollerDistance(box: { readonly scrollTop: number; readonly scrollHeight: number; readonly clientHeight: number }, reversed: boolean): number {
	const distance = reversed ? -box.scrollTop : box.scrollHeight - box.clientHeight - box.scrollTop
	return Math.max(0, distance)
}

/** Whether a distance from the end counts as being at it. */
export function messageScrollerAtEnd(distance: number, tolerance: number = messageScrollerEndTolerance): boolean {
	return distance <= tolerance
}

/** The `scrollTop` that shows the end of the content. */
export function messageScrollerEnd(box: { readonly scrollHeight: number; readonly clientHeight: number }, reversed: boolean): number {
	return reversed ? 0 : Math.max(0, box.scrollHeight - box.clientHeight)
}

/** The `scrollTop` that shows the start of the content. */
export function messageScrollerStart(box: { readonly scrollHeight: number; readonly clientHeight: number }, reversed: boolean): number {
	return reversed ? -Math.max(0, box.scrollHeight - box.clientHeight) : 0
}

/**
 * The index of the first message that reaches into view: the first whose bottom is below `top`, found by bisection
 * (the messages are in order, so their bottoms grow). `undefined` when there is none or every one is above.
 */
export function messageScrollerFirstVisible(count: number, bottomOf: (index: number) => number, top: number): number | undefined {
	let low = 0
	let high = count
	while (low < high) {
		const middle = (low + high) >> 1
		if (bottomOf(middle) > top) high = middle
		else low = middle + 1
	}
	return low < count ? low : undefined
}

/**
 * How much to scroll so that a message stays where the reader had it: `recorded` is the distance from the top of the box to
 * the message when it was last seen, and `current` is how far it is now. Under a pixel is rounding, and nothing moves.
 */
export function messageScrollerShift(recorded: number, current: number): number {
	const delta = current - recorded
	return Math.abs(delta) < 1 ? 0 : delta
}

/**
 * Whether the sentinel at the top is looked at again when a load of older messages ends: only if the list grew. A load that
 * added nothing failed (or had nothing left), and the reader is still at the top, so asking again by itself would never stop.
 */
export function messageScrollerRearm(before: number, after: number): boolean {
	return after > before
}

/**
 * How many messages arrived: the entries of `entries` that were not in `previous` and come after the last one that was.
 * The last message may be replaced (a «typing…» indicator for the answer, an optimistic message with its final id) and
 * still counts, because an older entry stays before it; messages added at the top do not count. `0` if none of
 * `previous` is left (another conversation took its place) or if there was nothing before (a first load is not news).
 */
export function messageScrollerArrived<Entry>(entries: readonly Entry[], previous: readonly Entry[]): number {
	if (previous.length === 0) return 0
	const stayed = new Set(previous)
	const last = entries.findLastIndex((entry) => stayed.has(entry))
	return last < 0 ? 0 : entries.length - 1 - last
}
