import type { DomScope } from './renderer'

import { signal } from '../../core/reactivity'
import { regionHtml, regionStart } from '../../shared/hydration-markers'
import { componentErrorReporter } from './component-errors'
import { bindIf, markerRegion } from './renderer'

/**
 * Cuándo monta el navegador un componente con `load:lazy`: `mount` (sin valor) en cuanto se
 * hidrata o se monta su padre, `idle` cuando el navegador queda libre, `visible` cuando el elemento
 * que contiene su hueco entra en la ventana e `interaction` con la primera interacción dentro de
 * ese elemento.
 *
 * @since 1.14.0
 */
export type LazyLoadMode = 'mount' | 'idle' | 'visible' | 'interaction'

/** Events of `load:lazy="interaction"`: a click or touch, the focus and a key, inside the element. */
const interactionEvents = ['pointerdown', 'focusin', 'keydown'] as const

/** Delay of `load:lazy="idle"` in a browser without `requestIdleCallback`. */
export const idleFallbackDelay = 200

/**
 * Hueco de un componente con `load:lazy` en el HTML: la región vacía de una condición, igual en
 * SSR y en cada render del navegador. El componente no se renderiza nunca en el servidor, así que
 * su hidratación no puede desajustarse.
 */
export function renderLazy(id: number): string {
	return regionHtml(regionStart('if', id), '')
}

/**
 * Runs `start` once when `mode` says so, and returns what cancels the wait. `anchor` is the element
 * that holds the region: `visible` observes it and `interaction` listens inside it. Without the
 * API that a mode needs (or without an element), the component loads at once.
 */
function whenReady(mode: LazyLoadMode, anchor: Element | null, start: () => void): () => void {
	if (mode === 'mount') {
		start()
		return () => {}
	}
	const view = (anchor?.ownerDocument.defaultView ?? globalThis) as Window & typeof globalThis
	if (mode === 'idle') {
		if (typeof view.requestIdleCallback === 'function') {
			const handle = view.requestIdleCallback(() => start())
			return () => view.cancelIdleCallback(handle)
		}
		const timer = view.setTimeout(start, idleFallbackDelay)
		return () => view.clearTimeout(timer)
	}
	if (!anchor || (mode === 'visible' && typeof view.IntersectionObserver !== 'function')) {
		start()
		return () => {}
	}
	if (mode === 'visible') {
		const observer = new view.IntersectionObserver((entries) => {
			if (!entries.some((entry) => entry.isIntersecting)) return
			observer.disconnect()
			start()
		})
		observer.observe(anchor)
		return () => observer.disconnect()
	}
	const stop = (): void => {
		for (const name of interactionEvents) anchor.removeEventListener(name, listener, true)
	}
	const listener = (): void => {
		stop()
		start()
	}
	for (const name of interactionEvents) anchor.addEventListener(name, listener, { capture: true, passive: true })
	return stop
}

/**
 * Hidrata el hueco de `<AppDialog load:lazy="modo" />` y monta el componente cuando se cumple el
 * modo: `mount` al hidratarse o montarse el padre, `idle` con `requestIdleCallback` (o tras
 * {@link idleFallbackDelay} ms sin él), `visible` cuando el elemento que contiene el hueco entra en
 * la ventana (`IntersectionObserver`) e `interaction` con el primer `pointerdown`, `focusin` o
 * `keydown` dentro de ese elemento. `load` es el `import()` del módulo; `render` y `hydrate` son la
 * etiqueta del componente, que se renderiza e hidrata como la de un hijo normal, con sus props,
 * eventos, modelos y snippets.
 *
 * Liberar el enlace antes de que el módulo llegue cancela la espera (temporizador, observador o
 * escuchas) y descarta una carga tardía sin montar nada. Un fallo al cargar el módulo va al
 * manejador de errores más cercano, como un `onMounted` que falla.
 */
export function bindLazy<M>(scope: DomScope, id: number, mode: LazyLoadMode, load: () => PromiseLike<M>, render: (module: M) => string, hydrate: (module: M, scope: DomScope) => () => void): () => void {
	const report = componentErrorReporter('mounted')
	const ready = signal(false)
	let module: M | undefined
	let released = false
	let started = false
	const release = bindIf(
		scope,
		id,
		() => ready.value,
		() => render(module as M),
		(inner) => hydrate(module as M, inner),
	)
	let cancel = (): void => {}
	const start = (): void => {
		if (started || released) return
		started = true
		// Each trigger already stopped itself: nothing is left to cancel.
		cancel = () => {}
		let loading: PromiseLike<M>
		try {
			loading = load()
		} catch (error) {
			report(error)
			return
		}
		Promise.resolve(loading).then(
			(value) => {
				if (released) return
				module = value
				// Showing the region renders and hydrates the child at once: what it throws is reported too.
				try {
					ready.value = true
				} catch (error) {
					report(error)
				}
			},
			(error: unknown) => {
				if (!released) report(error)
			},
		)
	}
	cancel = whenReady(mode, markerRegion(scope, 'if', id).start?.parentElement ?? null, start)
	return () => {
		released = true
		cancel()
		release()
	}
}
