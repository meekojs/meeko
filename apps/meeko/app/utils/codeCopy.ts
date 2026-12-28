/** What the button says after copying. */
export interface CodeCopyLabels {
	readonly copied: string
	readonly failed: string
}

const RESET_AFTER = 1600

/**
 * Copies the code of the block whose `button[data-copy]` is clicked: the renderer of the snapshot writes those
 * buttons in the HTML, and no component owns them. Returns the function that stops listening.
 */
export function listenCodeCopy(labels: CodeCopyLabels): () => void {
	const timers = new Map<HTMLButtonElement, ReturnType<typeof setTimeout>>()

	function show(button: HTMLButtonElement, state: 'done' | 'error'): void {
		button.dataset.label ??= button.textContent ?? ''
		button.textContent = state === 'done' ? labels.copied : labels.failed
		button.dataset.state = state
		clearTimeout(timers.get(button))
		timers.set(
			button,
			setTimeout(() => {
				button.textContent = button.dataset.label ?? ''
				delete button.dataset.state
			}, RESET_AFTER),
		)
	}

	function click(event: Event): void {
		const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-copy]') : null
		if (!button) return
		const code = button.closest('.code-block')?.querySelector('pre code')?.textContent ?? ''
		// Outside a secure context there is no clipboard: it says so, as when the browser refuses.
		Promise.resolve()
			.then(() => navigator.clipboard.writeText(code))
			.then(
				() => show(button, 'done'),
				() => show(button, 'error'),
			)
	}

	document.addEventListener('click', click)
	return () => {
		document.removeEventListener('click', click)
		for (const timer of timers.values()) clearTimeout(timer)
	}
}
