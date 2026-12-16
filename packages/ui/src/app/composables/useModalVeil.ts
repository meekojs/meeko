import type { ReadonlySignal } from '@meekojs/meeko'

import { effect, signal, untrack } from '@meekojs/meeko'

import type { OverlayContent } from './useOverlayContent'

import { focusDialog, modalContentAttribute } from '../utils/modal-dialog'

/** What <UIModal> knows while its content loads for an opening. */
export interface ModalVeil {
	/** Only the backdrop and the spinner are in sight: the modal enters when its content is ready. */
	readonly waiting: ReadonlySignal<boolean>
	/** Follows the dialog. Call it before mounting its controller, so that it opens already veiled. */
	follow(dialog: HTMLDialogElement): void
}

/**
 * Keeps a modal out of sight, with its backdrop and a spinner, while its content loads for the first time of an opening;
 * then it enters with its animation and takes the focus to the content. Once in sight it is never hidden again: what
 * loads later shows its state inside. `enabled` is false when the application paints the loading state itself.
 */
export function useModalVeil(content: OverlayContent, enabled: () => boolean): ModalVeil {
	const waiting = signal(false)
	const { loading } = content.boundary
	return {
		waiting,
		follow(dialog) {
			let visible = false
			/** This opening already showed the modal. */
			let shown = false
			const veil = (): void => {
				waiting.value = true
				dialog.setAttribute(modalContentAttribute, 'loading')
				// It opened before the content started to load: what had the focus is out of sight now.
				if (dialog.open && dialog.contains(dialog.ownerDocument.activeElement)) focusDialog(dialog, false)
			}
			const reveal = (): void => {
				shown = true
				if (!waiting.value) return
				waiting.value = false
				dialog.setAttribute(modalContentAttribute, 'revealed')
				focusDialog(dialog, true)
			}
			const update = (open: boolean, pending: boolean): void => {
				// While it leaves nothing changes: a load that ends then does not bring the modal in.
				if (!open) {
					visible = false
					return
				}
				if (!visible) {
					visible = true
					shown = false
					if (!pending) {
						waiting.value = false
						dialog.removeAttribute(modalContentAttribute)
						// The content may start to load in this same task, after the dialog has opened.
						queueMicrotask(() => {
							if (visible && !waiting.value) shown = true
						})
					}
				}
				if (pending && !shown) veil()
				else if (!pending && waiting.value) reveal()
			}
			effect(() => {
				const open = content.visible.value
				const pending = loading.value && enabled()
				untrack(() => update(open, pending))
			})
		},
	}
}
