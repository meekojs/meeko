import { effect, onMounted } from '@meekojs/meeko'

/** The ids of two panes of which a narrow screen shows one, and which one it is. */
interface PaneFocus {
	/** Whether the detail is the pane that is shown. */
	detail: () => boolean
	listId: string
	detailId: string
}

/**
 * When only one of two panes is on screen and it changes, the focus follows the pane that appears, so that it is not lost
 * on the one that left. Side by side nothing moves, and the focus stays where the reader is. The panes are found by their
 * ids, because they can be content of another component, where a `ref:` cannot go; each one takes the focus (`tabindex="-1"`).
 */
export function usePaneFocus({ detail, listId, detailId }: PaneFocus): void {
	onMounted(() => {
		let previous = detail()
		return effect(() => {
			const now = detail()
			if (now === previous) return
			previous = now
			// After the classes of the new state.
			requestAnimationFrame(() => {
				const shown = document.getElementById(now ? detailId : listId)
				const other = document.getElementById(now ? listId : detailId)
				if (!shown || !other || getComputedStyle(other).display !== 'none') return
				shown.focus({ preventScroll: true })
			})
		})
	})
}
