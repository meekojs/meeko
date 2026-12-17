import type { Signal } from '@meekojs/meeko'

import { effect } from '@meekojs/meeko'

import type { ModalDismissReason } from '../components/Modal/types'

import { freezeDialog } from './frozen-dialog'
import { animates, withViewTransition } from './view-transition'

export interface ModalDialogOptions {
	closeOnEscape?: boolean
	closeOnBackdrop?: boolean
	/** Consulted before a dismissal by Escape, the backdrop or the button; `false` keeps the dialog open. */
	beforeDismiss?: ((reason: ModalDismissReason) => boolean | Promise<boolean>) | undefined
}

const orderAttribute = 'data-meeko-ui-modal-order'
/** On the dialog that is above the others: the one that paints the backdrop. */
export const modalTopAttribute = 'data-meeko-ui-modal-top'
const stateAttribute = 'data-meeko-ui-modal-state'
/** `loading` while only the backdrop and the spinner are in sight, `revealed` once the content has come in after it. */
export const modalContentAttribute = 'data-meeko-ui-modal-content'
/** On the spinner of a dialog whose content loads. */
export const modalSpinnerAttribute = 'data-meeko-ui-modal-spinner'
const exitTypes = ['ui-modal-close']
/** Where the backdrop and the spinner start from when they take over from the ones of the loader. */
const backdropFrom = '--ui-modal-backdrop-from'
const spinnerFrom = '--ui-modal-spinner-from'

/** What raises the on-screen keyboard when it takes the focus: a text field, but not a checkbox, a button or a range. */
const typingField = 'input:not([type=button],[type=checkbox],[type=color],[type=file],[type=hidden],[type=image],[type=radio],[type=range],[type=reset],[type=submit]),textarea,[contenteditable]:not([contenteditable=false])'

/**
 * Where the content of a dialog starts with a text field, the platform focuses it, and a touch screen raises its keyboard
 * over half of the dialog before the person has read it. On a coarse pointer the dialog takes the focus instead, and the
 * field is one tap or one Tab away. A field the dialog asked for with `autofocus` is left alone: that is a choice.
 */
function keepKeyboardClosed(element: HTMLDialogElement): void {
	const active = element.ownerDocument.activeElement
	if (!active || active === element || !active.matches(typingField) || active.hasAttribute('autofocus')) return
	if (!element.ownerDocument.defaultView?.matchMedia('(pointer: coarse)').matches) return
	if (!element.hasAttribute('tabindex')) element.tabIndex = -1
	element.focus({ preventScroll: true })
}

const focusable = 'a[href],area[href],button,input,select,textarea,summary,iframe,[tabindex],[contenteditable]:not([contenteditable=false])'

/**
 * Focuses an open dialog whose content has changed all at once, as the platform does when it opens: the control with
 * `autofocus` or the first one of the `content`, and the dialog itself without it or without any control.
 */
export function focusDialog(element: HTMLDialogElement, content: boolean): void {
	const candidates = content ? [...element.querySelectorAll<HTMLElement>('[autofocus]'), ...element.querySelectorAll<HTMLElement>(focusable)] : []
	for (const candidate of candidates) {
		if (candidate.tabIndex < 0) continue
		// A hidden or disabled control does not take it.
		candidate.focus({ preventScroll: true })
		if (element.ownerDocument.activeElement === candidate) return keepKeyboardClosed(element)
	}
	if (!element.hasAttribute('tabindex')) element.tabIndex = -1
	element.focus({ preventScroll: true })
}

/** The dialog that `<UIApp>` shows while a modal of `useModal()` loads, and what closes it at once. */
interface ModalLoader {
	readonly element: HTMLDialogElement
	release(): void
}

let loader: ModalLoader | undefined

/** Registers the loader of the application: the next dialog to open takes its place. Returns what removes it. */
export function registerModalLoader(next: ModalLoader): () => void {
	loader = next
	return () => {
		if (loader === next) loader = undefined
	}
}

/** Closes the loader, if it is open, and gives its backdrop and its spinner to `element` as they are, so that neither blinks. */
function takeOverLoader(element: HTMLDialogElement): void {
	if (!loader?.element.open || loader.element === element) return
	const current = loader
	const spinner = current.element.querySelector(`[${modalSpinnerAttribute}]`)
	element.style.setProperty(backdropFrom, getComputedStyle(current.element, '::backdrop').opacity)
	if (spinner) element.style.setProperty(spinnerFrom, getComputedStyle(spinner).opacity)
	// Before `showModal`, which remembers what has the focus: closing gives it back to the control that opened it.
	current.release()
}

function orderedDialogs(document: Document): HTMLDialogElement[] {
	return [...document.querySelectorAll<HTMLDialogElement>(`dialog[${orderAttribute}]`)]
}

/** Sólo el diálogo superior pinta el fondo; el orden DOM puede diferir del orden de apertura. */
function syncBackdrop(document: Document): void {
	const dialogs = orderedDialogs(document)
	const active = dialogs.filter((dialog) => dialog.open).sort((a, b) => Number(a.getAttribute(orderAttribute)) - Number(b.getAttribute(orderAttribute)))
	const top = active.at(-1)
	for (const dialog of dialogs) {
		const depth = Math.max(0, Math.min(2, active.length - 1 - active.indexOf(dialog)))
		dialog.toggleAttribute(modalTopAttribute, dialog === top)
		dialog.toggleAttribute('data-meeko-ui-modal-behind', dialog.open && dialog !== top)
		dialog.style.setProperty('--ui-modal-depth', String(depth))
	}
}

function releaseBackdrop(element: HTMLDialogElement): void {
	element.removeAttribute(orderAttribute)
	element.removeAttribute(modalTopAttribute)
	element.removeAttribute('data-meeko-ui-modal-behind')
	for (const property of ['--ui-modal-depth', backdropFrom, spinnerFrom]) element.style.removeProperty(property)
	syncBackdrop(element.ownerDocument)
}

/**
 * Controlador DOM montado sólo en navegador. El `<dialog>` nativo gestiona foco, inert y capa superior,
 * `closedby` el cierre con Esc o clic fuera y `Modal/theme.ts` la entrada con `@starting-style`; aquí quedan el modelo, la salida
 * con View Transition, el motivo de `dismiss`, el clic fuera donde `closedby` no llega y el fondo apilado.
 */
export function mountModalDialog(element: HTMLDialogElement, open: Signal<boolean>, options: ModalDialogOptions, dismiss: (reason: ModalDismissReason) => void): { hold(): void; close(): Promise<void>; closeNow(): void; request(reason: ModalDismissReason, vetoed?: () => void): void | Promise<void>; dispose(): void } {
	let pointerOutside = false
	let asking = false
	/** The reason of a close that the browser does not let `cancel` prevent, and what had the focus: see `close`. */
	let forced: ModalDismissReason | undefined
	let focused: Element | null = null
	let closing: Promise<void> | undefined
	let version = 0
	/** Removes the still copy that covers the content during the exit. */
	let thaw: (() => void) | undefined
	const release = () => {
		thaw?.()
		thaw = undefined
	}
	function closeElement() {
		if (element.open) element.close()
		release()
		releaseBackdrop(element)
	}
	/** Freezes what the dialog shows: it is about to close, and what changes from here on is not to be seen. */
	function hold() {
		if (thaw || !element.open || element.getAttribute(modalContentAttribute) === 'loading' || !animates(exitTypes)) return
		thaw = freezeDialog(element)
		// The owner of the model may keep it open.
		queueMicrotask(() => {
			if (!closing) release()
		})
	}
	function exit(): Promise<void> {
		if (closing) return closing
		if (!element.open) return Promise.resolve()
		hold()
		const current = ++version
		element.setAttribute(stateAttribute, 'closing')
		// Volver a abrir antes de la captura cancela el cierre: la actualización llega siempre, aunque tarde.
		const transition = withViewTransition(
			() => {
				if (current === version) closeElement()
			},
			{ types: exitTypes },
		)
		const done = () => {
			if (current !== version) return
			closing = undefined
			element.removeAttribute(stateAttribute)
		}
		if (!transition) {
			done()
			return Promise.resolve()
		}
		closing = transition.finished.then(done, done)
		return closing
	}
	const outside = (event: MouseEvent) => {
		const rect = element.getBoundingClientRect()
		return event.target === element && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)
	}
	function stack() {
		// Guardar el orden en el DOM también conserva la pila tras recargas del helper por HMR.
		const order = Math.max(0, ...orderedDialogs(element.ownerDocument).map((dialog) => Number(dialog.getAttribute(orderAttribute)))) + 1
		element.setAttribute(orderAttribute, String(order))
	}
	/** Opened without the model, by a native `command`: the model follows, so that everything that closes it finds it open. */
	const follow = () => {
		if (!element.open || open.value || closing) return
		stack()
		syncBackdrop(element.ownerDocument)
		open.value = true
	}
	function openElement() {
		takeOverLoader(element)
		stack()
		try {
			element.showModal()
		} catch (error) {
			releaseBackdrop(element)
			throw error
		}
		keepKeyboardClosed(element)
		syncBackdrop(element.ownerDocument)
	}
	/**
	 * A dismissal that the user asked for: `options.beforeDismiss` decides first, and `false` keeps the dialog open
	 * (`vetoed` runs then). The model closing it and the native close are not asked. An asynchronous answer is awaited,
	 * and until it arrives a second request is ignored instead of asking again.
	 */
	const request = (reason: ModalDismissReason, vetoed?: () => void): void | Promise<void> => {
		const ask = options.beforeDismiss
		if (!ask) return dismiss(reason)
		if (asking) return
		const answer = ask(reason)
		if (typeof (answer as Promise<boolean> | undefined)?.then !== 'function') return answer === false ? vetoed?.() : dismiss(reason)
		asking = true
		return (answer as Promise<boolean>)
			.then((allowed) => {
				if (allowed === false) vetoed?.()
				else if (open.value) dismiss(reason)
			})
			.finally(() => {
				asking = false
			})
	}
	// `closedby` no distingue Esc de un clic fuera: el motivo sale del último `pointerdown`.
	const cancel = (event: Event) => {
		follow()
		if (!open.value) return
		event.preventDefault()
		const reason = pointerOutside ? 'backdrop' : 'escape'
		pointerOutside = false
		forced = undefined
		if (closing || (reason === 'backdrop' ? options.closeOnBackdrop : options.closeOnEscape) === false) return
		// Without a recent user activation (a second Escape), the browser closes the dialog whatever the event says:
		// `close` asks then, and opens it again if the answer is no.
		if (!event.cancelable && options.beforeDismiss) {
			forced = reason
			focused = element.ownerDocument.activeElement
		} else void request(reason)
	}
	const close = () => {
		// Ignora un evento close encolado si el diálogo ya volvió a abrirse, y el de su propia salida.
		if (element.open || closing) return
		releaseBackdrop(element)
		if (!open.value) return
		const reason = forced
		forced = undefined
		if (reason === undefined) return dismiss('native')
		void request(reason, () => {
			if (!open.value || element.open) return
			openElement()
			if (focused && element.contains(focused)) (focused as HTMLElement).focus?.()
		})
	}
	const pointerdown = (event: PointerEvent) => {
		// Here too: a browser without `closedby` may not fire `toggle` on a dialog either.
		follow()
		pointerOutside = outside(event)
	}
	// El clic fuera sin `closedby="any"`: un navegador sin `closedby` o un modal que sólo admite ese cierre.
	const click = (event: MouseEvent) => {
		if (!closing && open.value && pointerOutside && outside(event) && options.closeOnBackdrop !== false) void request('backdrop')
		pointerOutside = false
	}
	element.addEventListener('toggle', follow)
	element.addEventListener('cancel', cancel)
	element.addEventListener('close', close)
	element.addEventListener('pointerdown', pointerdown)
	element.addEventListener('click', click)
	const stop = effect(() => {
		if (open.value && closing) {
			version++
			closing = undefined
			release()
			element.removeAttribute(stateAttribute)
		}
		if (open.value && !element.open) {
			openElement()
		} else if (!open.value && element.open) {
			void exit()
		}
	})
	/** Without an exit: a navigation is about to start its own transition. */
	const closeNow = () => {
		version++
		closing = undefined
		closeElement()
		element.removeAttribute(stateAttribute)
	}
	return {
		hold,
		close: exit,
		closeNow,
		request,
		dispose() {
			stop()
			element.removeEventListener('toggle', follow)
			element.removeEventListener('cancel', cancel)
			element.removeEventListener('close', close)
			element.removeEventListener('pointerdown', pointerdown)
			element.removeEventListener('click', click)
			closeNow()
		},
	}
}
