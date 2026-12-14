import type { ReadonlySignal, Signal } from '@meekojs/meeko'
import type { ProvidedBoundary } from '@meekojs/meeko/framework'

import { computed, effect, onCleanup, signal, untrack } from '@meekojs/meeko'
import { provideBoundary } from '@meekojs/meeko/framework'

/** What `<UIModal>` and `<UIDrawer>` share about the content of their body. */
export interface DialogContent {
	readonly boundary: ProvidedBoundary
	/** Whether the body renders its content: always, or from the first time it opens with `lazy`. */
	readonly mounted: ReadonlySignal<boolean>
	/** Loads again what failed; the body takes the focus of the button, which leaves. */
	retry(): void
	/** Follows the native state of the dialog and calls `ready` whenever it is open and its content is ready. Call it after mounting the dialog. */
	announce(dialog: HTMLDialogElement, ready: () => void): void
}

/** Makes a dialog the loading boundary of its content. Called once, in the script of the component. */
export function useDialogContent(open: Signal<boolean>, props: { readonly lazy?: boolean; readonly loadingDelay?: number }, body: ReadonlySignal<HTMLElement | null | undefined>): DialogContent {
	let opened = false
	/** A `commandfor` of the application opens the dialog without the model. */
	const native = signal(false)
	const visible = computed(() => open.value || native.value)
	// Derived, not written by an effect: the content mounts before the dialog opens, so the native focus finds it.
	const mounted = computed(() => {
		opened ||= visible.value
		return opened || !props.lazy
	})
	const boundary = provideBoundary({ active: () => mounted.value, content: () => body.value, delay: () => props.loadingDelay })
	return {
		boundary,
		mounted,
		retry() {
			const element = body.value
			if (element) {
				if (!element.hasAttribute('tabindex')) element.tabIndex = -1
				element.focus({ preventScroll: true })
			}
			boundary.retry()
		},
		announce(dialog, ready) {
			// Before it opens, so that the native focus finds the content.
			const follow = (event: Event): void => {
				native.value = (event as ToggleEvent).newState === 'open'
			}
			native.value = dialog.open
			dialog.addEventListener('beforetoggle', follow)
			onCleanup(() => dialog.removeEventListener('beforetoggle', follow))
			effect(() => {
				// Untracked: a handler that reads what it writes would run this again.
				if (visible.value && boundary.ready.value) untrack(ready)
			})
		},
	}
}
