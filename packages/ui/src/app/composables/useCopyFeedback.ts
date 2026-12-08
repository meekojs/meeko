import type { Signal } from '@meekojs/meeko'

import { onCleanup, signal } from '@meekojs/meeko'

import { copyFeedbackTime, copyText } from '../utils/clipboard'

/** The result of the last copy of a button: waiting, copied or failed. It goes back to `idle` after `copyFeedbackTime`. */
export type CopyState = 'idle' | 'copied' | 'failed'

/** What `copy` reports: it copied, or why it could not. */
export type CopyOutcome = { readonly copied: true } | { readonly copied: false; readonly error: unknown }

/**
 * The state machine of a copy button (`idle`, then `copied` or `failed`, then `idle` again): it copies with
 * `copyText`, shows the result for `copyFeedbackTime`, and restarts the timer if it copies again meanwhile. The
 * timer is cleared when the component goes away. Used by `<UICodeBlock>` and `<UICopyButton>`.
 *
 * @example
 * ```ts
 * const { state, copy } = useCopyFeedback()
 * const outcome = await copy('pnpm add @meekojs/ui')
 * ```
 */
export function useCopyFeedback(): { readonly state: Signal<CopyState>; copy(text: string): Promise<CopyOutcome> } {
	const state = signal<CopyState>('idle')
	let timer: ReturnType<typeof setTimeout> | undefined

	onCleanup(() => {
		if (timer) clearTimeout(timer)
	})

	async function copy(text: string): Promise<CopyOutcome> {
		if (timer) clearTimeout(timer)
		let outcome: CopyOutcome
		try {
			await copyText(text)
			state.value = 'copied'
			outcome = { copied: true }
		} catch (error) {
			state.value = 'failed'
			outcome = { copied: false, error }
		}
		timer = setTimeout(() => (state.value = 'idle'), copyFeedbackTime)
		return outcome
	}

	return { state, copy }
}
