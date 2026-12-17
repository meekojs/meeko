/** Milliseconds that a toast stays when it has no `duration`. */
export const toastDefaultDuration = 5000

/** What a toast with `actions` or `color="danger"` stays when it has no `duration`: time to reach the action, or to read an error. */
export const toastLongDuration = 10_000

/** What decides how long a toast stays. */
interface ToastDurationSource {
	readonly duration?: number | undefined
	readonly color?: string | undefined
	/** Whether it has actions, whether as a prop (`useToast().add`) or as the `actions` snippet. */
	readonly actions?: unknown
}

/** The milliseconds until a toast closes: its own `duration` always wins, even zero (which keeps it). */
export function toastDuration({ duration, color, actions }: ToastDurationSource): number {
	if (duration !== undefined) return Math.max(0, duration)
	return actions || color === 'danger' ? toastLongDuration : toastDefaultDuration
}

/** The reasons for which a toast holds its timer, besides the page being hidden. */
export type ToastHold = 'pointer' | 'focus' | 'swipe'

export interface ToastTimer {
	/** Holds or releases the timer for a reason: it runs only when nothing holds it and the page is visible. */
	hold(reason: ToastHold, held: boolean): void
	/** Stops the timer and releases the listener of the page; it does not start again. */
	dispose(): void
}

/**
 * The auto-dismiss timer of a toast. It runs for `duration` ms in all, and pauses (keeping what is left) while the pointer is on
 * the toast, while it has the focus, and while the page is hidden: a reader who is in another tab does not find
 * the message gone. `duration` of zero or less never expires. `expire` runs once.
 */
export function createToastTimer(duration: number, expire: () => void, page: Pick<Document, 'addEventListener' | 'hidden' | 'removeEventListener'> = document): ToastTimer {
	const holds = new Set<ToastHold>()
	let remaining = Math.max(0, duration)
	let timer: ReturnType<typeof setTimeout> | undefined
	let started = 0
	let disposed = false
	const pause = (): void => {
		if (timer === undefined) return
		clearTimeout(timer)
		timer = undefined
		remaining = Math.max(0, remaining - (Date.now() - started))
	}
	const sync = (): void => {
		if (disposed) return
		if (holds.size > 0 || page.hidden) return pause()
		if (timer !== undefined || duration <= 0) return
		started = Date.now()
		timer = setTimeout(() => {
			timer = undefined
			disposed = true
			page.removeEventListener('visibilitychange', sync)
			expire()
		}, remaining)
	}
	page.addEventListener('visibilitychange', sync)
	sync()
	return {
		hold(reason, held) {
			if (held) holds.add(reason)
			else holds.delete(reason)
			sync()
		},
		dispose() {
			disposed = true
			clearTimeout(timer)
			timer = undefined
			page.removeEventListener('visibilitychange', sync)
		},
	}
}
