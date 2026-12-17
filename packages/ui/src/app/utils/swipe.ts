// The horizontal drag that dismisses <UIToast> and <UIDrawer>. The decisions (which way, how far, how fast) are pure
// functions; `trackSwipe` reads the pointer and writes the position of the element, in the properties its recipe
// lets it: `translate`, `--ui-swipe` (how far it has gone, 0 to 1) and `transition: none` while the finger is down.

/** The edge of the line an element leaves through. */
export type SwipeEdge = 'start' | 'end'

/** A sample of the pointer: where it was along the line, and when. */
export interface SwipePoint {
	readonly x: number
	readonly t: number
}

/** Pixels the pointer moves before it is clear which way it goes. */
export const swipeSlop = 8

/** What fraction of its own width an element has to cross to be dismissed when it is let go. */
export const swipeDistanceRatio = 0.4

/** The speed, in px/ms toward the edge, of a flick that dismisses without crossing that distance. */
export const swipeFlickSpeed = 0.5

/** The least a flick has to travel, in px: a tremor of the hand is not a dismissal. */
export const swipeFlickDistance = 24

/** How far back, in ms, the speed of the release is measured. */
const speedWindow = 100

/** The samples kept to measure the speed: the window holds a handful at the rate of the screen. */
const maxSamples = 16

/** The horizontal sign of the screen axis that points to an `edge` of the line: `end` is the right in LTR and the left in RTL. */
export function swipeSign(edge: SwipeEdge, rtl: boolean): 1 | -1 {
	return (edge === 'end') !== rtl ? 1 : -1
}

/** Which way a drag goes after moving `dx`, `dy` from where it started: `pending` until it has moved `slop`, then the dominant axis (a tie is vertical, which belongs to the browser). */
export function swipeAxis(dx: number, dy: number, slop: number = swipeSlop): 'pending' | 'horizontal' | 'vertical' {
	if (Math.hypot(dx, dy) < slop) return 'pending'
	return Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical'
}

/** How far a movement of `dx` goes toward the edge (the direction of `sign`); the way back to where it started is nothing. */
export function swipeOffset(dx: number, sign: 1 | -1): number {
	return Math.max(0, dx * sign) || 0
}

/** The speed, in px/ms toward the edge, over the last moments of `points` (oldest first); negative if it goes the other way. */
export function swipeSpeed(points: readonly SwipePoint[], sign: 1 | -1): number {
	const last = points.at(-1)
	if (!last) return 0
	const first = points.find((point) => last.t - point.t <= speedWindow)!
	return last.t > first.t ? ((last.x - first.x) * sign) / (last.t - first.t) : 0
}

/** Whether letting go after `distance` px toward the edge, of an element `size` px wide and at `speed` px/ms, dismisses it. */
export function swipeDismisses(distance: number, size: number, speed: number): boolean {
	if (distance <= 0) return false
	return distance >= size * swipeDistanceRatio || (speed >= swipeFlickSpeed && distance >= swipeFlickDistance)
}

/** What starts no drag: it uses the horizontal movement itself (caret and selection, the thumb of a range, a splitter). */
const usesHorizontalDrag = 'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=slider],[role=separator],[role=scrollbar]'

/** The pointers that drag: with a mouse, dragging selects text, and the close button is there for it. */
const dragPointers: ReadonlySet<string> = new Set(['touch', 'pen'])

/** How long after a drag a click is still the one that ends it, in ms. */
const clickAfterDrag = 400

/** Whether a drag that starts on `target` can be ours: not on a control that drags itself, nor inside a box that scrolls sideways. */
function startsHere(target: Element, root: HTMLElement): boolean {
	const control = target.closest(usesHorizontalDrag)
	if (control && root.contains(control)) return false
	for (let node: Element | null = target; node && node !== root; node = node.parentElement) {
		if (node.scrollWidth - node.clientWidth > 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return false
	}
	return true
}

export interface SwipeOptions {
	/** The edge it leaves through. Read when a drag starts, so it can follow a prop. */
	edge(): SwipeEdge
	/** Whether a drag may start now. */
	enabled?(): boolean
	/** Whether a pointerdown starts nothing (it is on something that is not the element). */
	ignore?(event: PointerEvent): boolean
	/** The direction is horizontal and the element follows the pointer from here. */
	start?(): void
	/**
	 * The pointer is up, or the drag was cut short (`dismissed` is then false). If it is `false` the element is already
	 * going back to its place; if `true` it stays where it was let go, and whoever dismisses it calls `reset()` if it stays.
	 */
	end(dismissed: boolean): void
}

export interface Swipe {
	/** Gives back the place of the element, with its own transition: the drag leaves nothing in line. */
	reset(): void
	/** Stops listening and leaves the element as it was. */
	dispose(): void
}

/** What a drag knows from the pointerdown to the end. */
interface Session {
	readonly id: number
	readonly x: number
	readonly y: number
	readonly sign: 1 | -1
	/** The pointer is still up to the browser until the direction is confirmed. */
	confirmed: boolean
	/** Where the pointer was when the direction was confirmed: the element starts from there, with no jump. */
	origin: number
	size: number
	offset: number
	readonly samples: SwipePoint[]
}

/**
 * Makes `element` leave by dragging it sideways toward an edge, with a finger or a pen. Where the drag goes the browser
 * does not scroll (`touch-action: pan-y` in the recipe), and a drag that turns out vertical is left to it. Reading the
 * layout happens once, when the direction is confirmed; the pointer is captured then and not before.
 */
export function trackSwipe(element: HTMLElement, options: SwipeOptions): Swipe {
	const page = element.ownerDocument
	let session: Session | undefined
	let styled = false
	let releasedAt = Number.NEGATIVE_INFINITY

	const apply = (offset: number, size: number, sign: 1 | -1): void => {
		styled = true
		element.style.setProperty('translate', `${offset * sign}px 0`)
		element.style.setProperty('--ui-swipe', String(Math.min(1, offset / size)))
	}

	const reset = (): void => {
		if (!styled) return
		styled = false
		for (const property of ['transition', 'translate', '--ui-swipe']) element.style.removeProperty(property)
		if (!element.getAttribute('style')) element.removeAttribute('style')
	}

	/** Aborted to stop listening to the page, which only a drag in progress does. */
	let listening: AbortController | undefined
	const listen = (): void => {
		listening = new AbortController()
		const { signal } = listening
		page.addEventListener('pointermove', move, { signal })
		page.addEventListener('pointerup', up, { signal })
		page.addEventListener('pointercancel', cancel, { signal })
		page.addEventListener('pointerdown', another, { signal, capture: true })
	}

	/** Ends the drag in progress, leaving the page listening to nothing and the pointer free. */
	const stop = (): Session | undefined => {
		const current = session
		session = undefined
		listening?.abort()
		if (current?.confirmed && element.hasPointerCapture?.(current.id)) element.releasePointerCapture(current.id)
		return current
	}

	function finish(event: PointerEvent | undefined): void {
		const current = stop()
		if (!current?.confirmed) return
		const lifted = event?.type === 'pointerup'
		if (event && lifted) {
			// The click that follows a drag is not a press on whatever is under the finger.
			releasedAt = event.timeStamp
			current.samples.push({ x: event.clientX, t: event.timeStamp })
		}
		const dismissed = lifted && swipeDismisses(current.offset, current.size, swipeSpeed(current.samples, current.sign))
		if (!dismissed) reset()
		options.end(dismissed)
	}

	function up(event: PointerEvent): void {
		if (event.pointerId === session?.id) finish(event)
	}

	function cancel(event: PointerEvent): void {
		if (event.pointerId === session?.id) finish(event)
	}

	/** A second finger: the drag is abandoned, since a pinch is not a swipe. */
	function another(event: PointerEvent): void {
		if (event.pointerId !== session?.id) finish(undefined)
	}

	function confirm(current: Session, event: PointerEvent): void {
		current.confirmed = true
		current.origin = event.clientX
		current.size = Math.max(1, element.getBoundingClientRect().width)
		try {
			element.setPointerCapture(event.pointerId)
		} catch {
			// The pointer is already gone: the events that follow end the drag.
		}
		// The entrance transition would drag behind the finger.
		element.style.setProperty('transition', 'none')
		styled = true
		options.start?.()
	}

	function move(event: PointerEvent): void {
		const current = session
		if (!current || event.pointerId !== current.id) return
		if (!current.confirmed) {
			const axis = swipeAxis(event.clientX - current.x, event.clientY - current.y)
			if (axis === 'pending') return
			// Vertical is the browser's: it scrolls, and this drag is over.
			if (axis === 'vertical') return void stop()
			confirm(current, event)
		}
		current.samples.push({ x: event.clientX, t: event.timeStamp })
		if (current.samples.length > maxSamples) current.samples.shift()
		current.offset = swipeOffset(event.clientX - current.origin, current.sign)
		apply(current.offset, current.size, current.sign)
	}

	function down(event: PointerEvent): void {
		// Any press is a new one: the click of the last drag is already gone.
		releasedAt = Number.NEGATIVE_INFINITY
		if (session || !event.isPrimary || event.button !== 0 || !dragPointers.has(event.pointerType) || !(event.target instanceof Element)) return
		if (options.enabled?.() === false || options.ignore?.(event) || !startsHere(event.target, element)) return
		session = { id: event.pointerId, x: event.clientX, y: event.clientY, sign: swipeSign(options.edge(), getComputedStyle(element).direction === 'rtl'), confirmed: false, origin: 0, size: 1, offset: 0, samples: [] }
		listen()
	}

	/** The capture is gone without the pointer going up (the element left the page): the drag ends. */
	function lost(event: PointerEvent): void {
		// Only the element's own: the implicit capture of the touch lets go of the target of the pointerdown, and that bubbles.
		if (event.target === element && event.pointerId === session?.id && session.confirmed) finish(undefined)
	}

	function click(event: MouseEvent): void {
		// A keyboard click has no position: it is never the end of a drag. The click that ends one comes just after the pointerup.
		const since = event.timeStamp - releasedAt
		if (event.detail === 0 || since < 0 || since > clickAfterDrag) return
		event.preventDefault()
		event.stopPropagation()
	}

	element.addEventListener('pointerdown', down)
	element.addEventListener('lostpointercapture', lost)
	element.addEventListener('click', click, true)
	return {
		reset,
		dispose() {
			stop()
			element.removeEventListener('pointerdown', down)
			element.removeEventListener('lostpointercapture', lost)
			element.removeEventListener('click', click, true)
			reset()
		},
	}
}
