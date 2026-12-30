import { createContext, provide } from '../../core/reactivity'

/** A component that may hold the user on its page. */
export interface LeaveGuard {
	/** Whether leaving now would lose something. */
	readonly active: () => boolean
	/** Asks the user; without it, the browser's own dialog. */
	readonly confirm?: (() => boolean | Promise<boolean>) | undefined
}

/** The guards mounted in one browser application. */
export interface LeaveGuards {
	add(guard: LeaveGuard): () => void
	/** Whether any guard would ask now. */
	blocking(): boolean
	/** `true` when no guard objects or the user accepts to leave. */
	allow(): Promise<boolean>
	/** Lets the next `beforeunload` pass without the browser's question, if `accepted`: the user already said yes to this document load. */
	letGo(accepted: boolean): void
	dispose(): void
}

export const leaveGuardsKey = /*#__PURE__*/ createContext<LeaveGuards>('Meeko leave guards')

/** Makes the guards of an application available to its component tree. */
export function provideLeaveGuards(guards: LeaveGuards): void {
	provide(leaveGuardsKey, guards)
}

/** The question of a guard without `confirm`, in the language of the document. */
function defaultQuestion(browser: Window): string {
	return /^es\b/i.test(browser.document.documentElement.lang) ? '¿Salir de la página? Los cambios sin guardar se perderán.' : 'Leave this page? Your unsaved changes will be lost.'
}

export function createLeaveGuards(browser: Window): LeaveGuards {
	const guards = new Set<LeaveGuard>()
	let question: Promise<boolean> | undefined
	/** The user accepted the document load on its way. The load uses it up: if it keeps this document, the guards ask again. */
	let accepted = false
	const blocking = (): boolean => [...guards].some((guard) => guard.active())
	const ask = async (): Promise<boolean> => {
		for (const guard of [...guards]) {
			// An earlier answer may have saved or discarded what this guard protects.
			if (!guards.has(guard) || !guard.active()) continue
			if (!(guard.confirm ? await guard.confirm() : browser.confirm(defaultQuestion(browser)))) return false
		}
		return true
	}
	// The browser shows its own text: a page cannot change it, nor wait for another dialog.
	const onBeforeUnload = (event: BeforeUnloadEvent): void => {
		if (accepted) accepted = false
		else if (blocking()) event.preventDefault()
	}
	const listen = (): void => browser.addEventListener('beforeunload', onBeforeUnload)
	const unlisten = (): void => browser.removeEventListener('beforeunload', onBeforeUnload)
	return {
		add(guard) {
			// Only while a page needs it: a `beforeunload` listener can keep a page out of the back/forward cache.
			if (!guards.size) listen()
			guards.add(guard)
			return () => {
				if (guards.delete(guard) && !guards.size) unlisten()
			}
		},
		blocking,
		// A navigation that replaces another while the question is open waits for the same answer.
		allow() {
			question ??= ask().finally(() => {
				question = undefined
			})
			return question
		},
		letGo(next) {
			accepted = next
		},
		dispose() {
			guards.clear()
			unlisten()
		},
	}
}
