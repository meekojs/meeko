/** Holds work that would move the page while a press of the pointer may still end in a click. */
export interface PressGate {
	/** Runs `task` at once or, during a press, when it ends. */
	readonly run: (task: () => void) => void
	/** Removes every listener, and forgets what waits. */
	readonly stop: () => void
}

/**
 * Follows the presses of the pointer on `target`. The focus leaves a field when the button goes down, and what a form
 * shows then (an error under the field) makes the page taller: the button under the pointer moves away and never gets its
 * click. What waits runs when the click is captured, before its own handlers, or else when the press is released or
 * cancelled. By keyboard or by program, with no press, nothing waits.
 */
export function watchPresses(target: Window): PressGate {
	let waiting: (() => void)[] = []
	// It takes away the listeners of the press under way, so they are only there during one.
	let press: AbortController | undefined
	let pending: ReturnType<typeof setTimeout> | undefined
	// A touch moves the focus after the finger is up, with its `mousedown`; until then only the program can move it.
	let lifted = false

	const end = (): void => {
		clearTimeout(pending)
		press?.abort()
		press = undefined
	}
	const release = (): void => {
		end()
		const tasks = waiting
		waiting = []
		for (const task of tasks) task()
	}
	// Not a delay: the click, if there is one, comes in the same task as the `mouseup`, and goes first.
	const releaseAfterTask = (): void => {
		clearTimeout(pending)
		pending = setTimeout(release)
	}

	const hold = (): void => {
		lifted = false
		// The press before may not have ended yet: what waits for it now waits for this one.
		clearTimeout(pending)
		if (press) return
		press = new AbortController()
		const { signal } = press
		const options = { capture: true, signal }
		// The click already has its target when it is captured: nothing that moves now can take it away.
		for (const type of ['click', 'contextmenu', 'keydown']) target.addEventListener(type, release, options)
		for (const type of ['mouseup', 'pointercancel', 'dragstart']) target.addEventListener(type, releaseAfterTask, options)
		target.addEventListener('pointerup', () => (lifted = true), options)
		target.addEventListener('mousedown', () => (lifted = false), options)
		// Released where the page is not told, such as under a dialog of the browser.
		target.addEventListener(
			'pointermove',
			(event) => {
				const { buttons, pointerType } = event as PointerEvent
				if (pointerType === 'mouse' && buttons === 0) release()
			},
			options,
		)
		// Without capture, it is only the window that is left, not what is in it.
		target.addEventListener('blur', release, { signal })
	}

	target.addEventListener('pointerdown', hold, true)
	return {
		run: (task) => {
			if (press && !lifted) waiting.push(task)
			else task()
		},
		stop: () => {
			end()
			waiting = []
			target.removeEventListener('pointerdown', hold, true)
		},
	}
}
