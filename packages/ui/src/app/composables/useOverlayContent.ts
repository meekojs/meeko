import type { ReadonlySignal, Signal } from '@meekojs/meeko'

import { computed, effect, onCleanup, signal, untrack } from '@meekojs/meeko'

import type { ContentBoundary, ContentOptions } from './useContentBoundary'

import { popoverOpen } from '../utils/popover'
import { useContentBoundary } from './useContentBoundary'

/** What a `<dialog>` or a popover that waits for its content shares: the boundary and the native opening. */
export interface OverlayContent extends ContentBoundary {
	/** Whether the overlay is open, by its model or by a native control. */
	readonly visible: ReadonlySignal<boolean>
	/**
	 * Follows the native state of the overlay and calls `ready`, if given, whenever it is open and its content is ready. Call
	 * it after mounting the overlay.
	 */
	announce(overlay: HTMLElement, ready?: () => void): void
}

/**
 * Makes a dialog or a popover the loading boundary of its content: `<UIModal>`, `<UIDrawer>`, `<UIPopover>` and `<UIHoverCard>`.
 * Their model says when they are open, and a native `commandfor` or `popovertarget` opens them without it. `watch` is
 * what {@link useContentBoundary} takes.
 */
export function useOverlayContent(open: Signal<boolean>, options: ContentOptions, body: ReadonlySignal<HTMLElement | null | undefined>, watch = true): OverlayContent {
	/** A native control of the application opens the overlay without the model. */
	const native = signal(false)
	const visible = computed(() => open.value || native.value)
	const content = useContentBoundary(() => visible.value, options, body, watch)
	return {
		...content,
		visible,
		announce(overlay, ready) {
			if (!watch && !ready) return
			// Before it opens, so that the native focus finds the content.
			const follow = (event: Event): void => {
				native.value = (event as ToggleEvent).newState === 'open'
			}
			native.value = typeof (overlay as HTMLDialogElement).open === 'boolean' ? (overlay as HTMLDialogElement).open : popoverOpen(overlay)
			overlay.addEventListener('beforetoggle', follow)
			onCleanup(() => overlay.removeEventListener('beforetoggle', follow))
			if (!ready) return
			effect(() => {
				// Untracked: a handler that reads what it writes would run this again.
				if (visible.value && content.boundary.ready.value) untrack(ready)
			})
		},
	}
}
