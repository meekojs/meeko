// The decisions of <UIComposer>, apart from the DOM so that they can be tested: what a key does in the box to write in,
// whether the text can be sent, and how tall the box is allowed to grow.

/** The key that sends the message: `enter` (and `Shift`+`Enter` breaks the line) or `mod-enter` (`Ctrl`/`Cmd`+`Enter` sends). */
export type ComposerSubmitOn = 'enter' | 'mod-enter'

/** What a key does: `submit` sends the message, `newline` leaves the key to the box (it breaks the line) and `none` is not for the composer. */
export type ComposerKeyAction = 'newline' | 'none' | 'submit'

/** The part of a `KeyboardEvent` that the decision reads. */
export interface ComposerKey {
	readonly key: string
	readonly shiftKey?: boolean
	readonly ctrlKey?: boolean
	readonly metaKey?: boolean
	/** An IME composition is in progress: the `Enter` that confirms it is not a message. */
	readonly isComposing?: boolean
	/** Browsers that predate `isComposing` report `229` while an IME is composing. */
	readonly keyCode?: number
}

/** The `keyCode` that a key gets while an IME composes. */
const composingKeyCode = 229

/** The rows of the box when the app does not say, and how many it grows to. */
export const composerDefaultRows = 1
export const composerDefaultMaxRows = 8

/**
 * What a key does in the composer. Nothing sends while an IME composes. With `submitOn="enter"`, `Enter` sends and
 * `Shift`+`Enter` breaks the line, except with a coarse pointer (`coarse`: a phone, a tablet), where the on-screen
 * keyboard has no `Shift`+`Enter` and `Enter` always breaks the line, and the button sends. With `"mod-enter"`,
 * `Ctrl` or `Cmd` plus `Enter` sends and `Enter` breaks the line.
 *
 * @example
 * ```ts
 * composerKeyAction({ key: 'Enter' }, { submitOn: 'enter', coarse: false }) // 'submit'
 * composerKeyAction({ key: 'Enter', shiftKey: true }, { submitOn: 'enter', coarse: false }) // 'newline'
 * ```
 */
export function composerKeyAction(event: ComposerKey, options: { readonly submitOn: ComposerSubmitOn; readonly coarse: boolean }): ComposerKeyAction {
	if (event.key !== 'Enter' || event.isComposing === true || event.keyCode === composingKeyCode) return 'none'
	if (options.submitOn === 'mod-enter') return event.ctrlKey === true || event.metaKey === true ? 'submit' : 'newline'
	return options.coarse || event.shiftKey === true ? 'newline' : 'submit'
}

/** Whether a message can be sent: there is text (or, with `allowEmpty`, no text is needed) and the composer is not disabled or waiting for a reply. */
export function canSubmitComposer(text: string, options: { readonly allowEmpty?: boolean | undefined; readonly disabled?: boolean | undefined; readonly loading?: boolean | undefined }): boolean {
	if (options.disabled === true || options.loading === true) return false
	return options.allowEmpty === true || text.trim() !== ''
}

/** A number of rows, at least one and whole; `fallback` for anything that is not a finite number. */
function wholeRows(value: unknown, fallback: number): number {
	const rows = typeof value === 'string' ? Number(value) : value
	return typeof rows === 'number' && Number.isFinite(rows) ? Math.max(1, Math.floor(rows)) : fallback
}

/**
 * The rows the box starts with and the rows it stops growing at, from the props: whole numbers of at least one, with
 * the maximum never below the minimum.
 *
 * @example
 * ```ts
 * composerRowLimits(2, 6) // { rows: 2, maxRows: 6 }
 * composerRowLimits(undefined, undefined) // { rows: 1, maxRows: 8 }
 * ```
 */
export function composerRowLimits(rows: unknown, maxRows: unknown): { readonly rows: number; readonly maxRows: number } {
	const min = wholeRows(rows, composerDefaultRows)
	return { rows: min, maxRows: Math.max(min, wholeRows(maxRows, composerDefaultMaxRows)) }
}

/**
 * The height, in pixels, that makes a box show all its text without scrolling: what it scrolls to (`scrollHeight`) and
 * the part of its height that is not content (the scroll bar of a horizontal overflow, a border), which the box
 * measures as the difference between its outer and inner heights. Zero while the box is not laid out (it is hidden).
 */
export function composerFitHeight(box: { readonly scrollHeight: number; readonly offsetHeight: number; readonly clientHeight: number }): number {
	return box.scrollHeight === 0 ? 0 : box.scrollHeight + Math.max(0, box.offsetHeight - box.clientHeight)
}
