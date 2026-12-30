/**
 * Elements above which a View Transition stops being worth it. With a high pixel ratio or on a phone, Chrome
 * spends seconds per frame in Layerize once a page gets this big, and the page does not respond meanwhile.
 */
const MAX_ANIMATED_ELEMENTS = 4000

/**
 * Indica si un documento es demasiado grande para animarlo con una View Transition: en una página de
 * miles de elementos, con una pantalla de alta densidad o en un teléfono, cada frame de la transición
 * bloquea la página durante segundos. Contar es barato. Compruébalo antes de empezar y otra vez al
 * aplicar el cambio, porque ese cambio puede traer el contenido grande; en ese caso, salta la
 * animación con `skipTransition()`.
 *
 * Las navegaciones con `viewTransitions` y {@link withViewTransition} ya lo hacen; úsalo solo si llamas a `document.startViewTransition()` por tu cuenta.
 *
 * @param target El documento, por defecto el global. Solo existe en el navegador.
 * @returns `true` si la transición debe omitirse y el cambio aplicarse sin animar.
 * @since 1.8.0
 * @example
 * ```ts
 * import { isTooLargeToAnimate } from '@meekojs/meeko'
 *
 * if (isTooLargeToAnimate()) update()
 * else document.startViewTransition(update)
 * ```
 */
export function isTooLargeToAnimate(target: Document = document): boolean {
	// A live collection: the browser caches its length until the DOM changes, and building no list keeps it cheap.
	return target.getElementsByTagName('*').length > MAX_ANIMATED_ELEMENTS
}

/**
 * Starts a transition with its types, so CSS can tell it from the others
 * (`:active-view-transition-type(meeko-route)`). A browser without transition types
 * (Chrome before 125, Safari before 18.2, Firefox before 147) rejects the options object, so it
 * gets the callback alone: the change still animates and those rules do not apply.
 */
function startTransition(browser: Window, update: () => void, types: readonly string[]): ViewTransition {
	const prototype = (browser as unknown as { ViewTransition?: { prototype: object } }).ViewTransition?.prototype
	if (types.length && prototype && 'types' in prototype) return browser.document.startViewTransition({ update, types: [...types] })
	return browser.document.startViewTransition(update)
}

/** Whether a change of the page can be animated now, for this browser, this person and this page. */
function canAnimate(browser: Window): boolean {
	const { document } = browser
	return typeof document.startViewTransition === 'function' && document.visibilityState !== 'hidden' && !(typeof browser.matchMedia === 'function' && browser.matchMedia('(prefers-reduced-motion: reduce)').matches) && !isTooLargeToAnimate(document)
}

/**
 * Aplica un cambio de la página dentro de una View Transition del navegador. El cambio se aplica
 * siempre; va sin animar si el navegador no tiene la API, la persona pidió menos movimiento, la
 * pestaña está oculta o la página es demasiado grande ({@link isTooLargeToAnimate}).
 *
 * Una animación que el navegador se salta a mitad no deja un error sin capturar; un fallo de `update`
 * sí llega a quien lo observe. Para las navegaciones usa `viewTransitions` en `meeko.config.ts`.
 *
 * @param update Cambia el DOM, por ejemplo al escribir en una señal. Se llama una sola vez.
 * @param options `types`: nombres con los que el CSS distingue esta transición, en `:active-view-transition-type(sort)`. Un navegador sin tipos la anima sin ellos.
 * @returns La transición, o `undefined` si el cambio se aplicó sin animar. Solo existe en el navegador.
 * @since 2.18.0
 * @example
 * ```ts
 * import { signal, withViewTransition } from '@meekojs/meeko'
 *
 * const rows = signal(['b', 'a'])
 * const sort = () => withViewTransition(() => (rows.value = rows.value.toSorted()), { types: ['sort'] })
 * ```
 */
export function withViewTransition(update: () => void, options: { readonly types?: readonly string[] } = {}): ViewTransition | undefined {
	const { document } = window
	if (!canAnimate(window)) {
		update()
		return undefined
	}
	let isStarted = false
	let transition: ViewTransition
	try {
		transition = startTransition(
			window,
			() => {
				isStarted = true
				update()
				// What the change brings can be the large part: the old state is captured, but the frames are not paid for.
				if (isTooLargeToAnimate(document)) transition.skipTransition()
			},
			options.types ?? [],
		)
	} catch (error) {
		// A browser failure before the callback falls back; a failed update is never retried.
		if (isStarted) throw error
		update()
		return undefined
	}
	// Both reject with what `updateCallbackDone` already reports, and `ready` also when the animation is skipped.
	void transition.ready.catch(() => {})
	void transition.finished.catch(() => {})
	return transition
}

/** The elements that a press focuses. */
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex], [contenteditable]'

/** Coordina las transiciones nativas de una aplicación sin retrasar la carga ni duplicar commits. */
export function createViewTransitionController(browser: Window) {
	let active: ViewTransition | undefined
	function skip(): void {
		active?.skipTransition()
		active = undefined
	}
	return {
		skip,
		/**
		 * Keeps the clicks made during a transition: of a navigation, of a component or of the application. While it
		 * runs, the browser hits no element that it captured: the pointer events go to what is behind, `<html>` when it
		 * captured the page, and so does the click of a mouse that was pressed or released in it. A press or a release
		 * ends the transition, and that click is sent again to the element under the pointer. Returns the function that
		 * stops it.
		 */
		keepClicks(): () => void {
			const { document } = browser
			let pressed: Element | null = null
			let redirect = false
			const onPointer = (event: PointerEvent): void => {
				// Chrome before 142, Safari before 26.2 and Firefox before 147 only know the ones of the router.
				const running = active ?? (document as Document & { readonly activeViewTransition?: ViewTransition | null }).activeViewTransition
				const interrupted = Boolean(running)
				if (running) {
					// Whoever started it may not expect that it is skipped before its first frame.
					running.ready.catch(() => {})
					running.skipTransition()
					active = undefined
				}
				if (event.type === 'pointerdown') {
					redirect = interrupted
					// Once skipped, the page can be hit again at once.
					pressed = interrupted ? document.elementFromPoint(event.clientX, event.clientY) : (event.target as Element)
				} else if (interrupted) redirect = true
			}
			const onClick = (event: MouseEvent): void => {
				if (!event.isTrusted) return
				let target = redirect && pressed?.isConnected ? pressed : null
				redirect = false
				pressed = null
				// As in any click, the closest element that has both ends of it. One that is gone or disabled gets none.
				const released = document.elementFromPoint(event.clientX, event.clientY)
				while (target && !target.contains(released)) target = target.parentElement
				// A tap already has its element: the browser looks for it after the release.
				if (!target || target === event.target || !(event.target as Element).contains(target) || target.closest(':disabled:not(fieldset)')) return
				event.stopImmediatePropagation()
				target.closest<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true, focusVisible: false })
				target.dispatchEvent(new (event.constructor as typeof MouseEvent)(event.type, event))
			}
			browser.addEventListener('pointerdown', onPointer, true)
			browser.addEventListener('pointerup', onPointer, true)
			browser.addEventListener('click', onClick, true)
			return () => {
				browser.removeEventListener('pointerdown', onPointer, true)
				browser.removeEventListener('pointerup', onPointer, true)
				browser.removeEventListener('click', onClick, true)
			}
		},
		async commit(update: () => void, signal: AbortSignal, enabled: boolean): Promise<boolean> {
			if (signal.aborted) return false
			let committed = false
			let started = false
			const apply = () => {
				if (signal.aborted) return
				started = true
				update()
				committed = true
			}
			const document = browser.document
			if (!enabled || !canAnimate(browser)) {
				apply()
				return committed
			}
			skip()
			let transition: ViewTransition
			try {
				transition = startTransition(browser, () => {
					apply()
					// The page that arrives can be the large one: the old state is captured, but the frames are not paid for.
					if (committed && isTooLargeToAnimate(document)) transition.skipTransition()
				}, ['meeko-route'])
			} catch (error) {
				// A browser failure before the callback falls back; a failed update is never retried.
				if (started) throw error
				apply()
				return committed
			}
			active = transition
			const abort = () => transition.skipTransition()
			signal.addEventListener('abort', abort, { once: true })
			if (signal.aborted) abort()
			// Duplicate names or a skipped animation reject `ready`, not the page's DOM update.
			void transition.ready.catch(() => {})
			void transition.finished
				.catch(() => {})
				.then(() => {
					signal.removeEventListener('abort', abort)
					if (active === transition) active = undefined
				})
			await transition.updateCallbackDone
			return committed
		},
	}
}
