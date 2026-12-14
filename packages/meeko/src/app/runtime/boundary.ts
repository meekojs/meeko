/**
 * Loading boundaries: what `<MeekoBoundary>` and the dialogs of `@meekojs/ui` know about the content
 * they render. The children that mount late (`bindComponent`) and the resources without `await`
 * (`createResource`) report to the nearest one.
 *
 * Nothing is reported while a component only renders HTML: there every boundary is ready, in SSR and
 * in the render before a mount, so the hydration always finds the HTML it expects. What starts to load
 * while bindings hydrate is published once the mount batch ends, still before the paint.
 */
import type { ReadonlySignal } from '../../core/reactivity'

import { batch, createContext, effect, findContext, onCleanup, provide, signal, untrack } from '../../core/reactivity'
import { afterMountBatch, onMounted, setupPhase } from './lifecycle'

/**
 * Lo que un componente sabe de la frontera de carga que lo contiene, y cómo le avisa de lo que carga.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * import { useBoundary } from "@meekojs/meeko/framework";
 * import type { LoadingBoundary } from "@meekojs/meeko/framework";
 *
 * const boundary: LoadingBoundary = useBoundary();
 * ```
 */
export interface LoadingBoundary {
	/** `true` mientras algo de dentro carga o recarga. */
	readonly pending: ReadonlySignal<boolean>
	/** `true` cuando nada de dentro está cargando ni ha fallado. */
	readonly ready: ReadonlySignal<boolean>
	/** La frontera no está lista hasta que `promise` termine. Un rechazo es de quien llama: devuelve la misma promesa. */
	track<T>(promise: PromiseLike<T>): Promise<T>
	/** La frontera no está lista mientras `isPending` devuelva `true`. Se llama en el script de un componente y termina con él. */
	trackPending(isPending: () => boolean): void
}

/**
 * Opciones de `provideBoundary`.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * const options: BoundaryOptions = { delay: () => 150 };
 * ```
 */
export interface BoundaryOptions {
	/** Si el contenido está montado; una frontera que lo monta más tarde lo indica aquí. Por defecto, siempre. */
	readonly active?: () => boolean
	/** Elemento que contiene el contenido: si se queda vacío al cargar otra cosa, `loading` vuelve a ser `true`. */
	readonly content?: () => Element | null | undefined
	/** Milisegundos que espera `loading` antes de ser `true`, para que una carga rápida no parpadee; 0 por defecto. */
	readonly delay?: () => number | undefined
}

/**
 * La frontera de carga de un componente que pinta contenido ajeno, con lo que su plantilla necesita.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * import { provideBoundary } from "@meekojs/meeko/framework";
 * import type { ProvidedBoundary } from "@meekojs/meeko/framework";
 *
 * const boundary: ProvidedBoundary = provideBoundary();
 * ```
 */
export interface ProvidedBoundary extends LoadingBoundary {
	/** El primer fallo de un componente de dentro que no se pudo montar, o `null`. */
	readonly error: ReadonlySignal<Error | null>
	/** Toca pintar el estado de carga: el contenido todavía no se ha visto, o se quedó vacío. */
	readonly loading: ReadonlySignal<boolean>
	/** Toca ocultar el contenido, porque lo sustituye el estado de carga o el de error. */
	readonly covered: ReadonlySignal<boolean>
	/** Vuelve a cargar los componentes que fallaron. */
	retry(): void
}

/**
 * Textos de `<MeekoBoundary>` cuando no recibe el snippet `error`, para traducirlos con `bind:messages`.
 *
 * @since 2.1.0
 * @example
 * ```html
 * <MeekoBoundary bind:messages="{ error: 'Could not load.', retry: 'Retry' }"><ItemsList /></MeekoBoundary>
 * ```
 */
export interface BoundaryMessages {
	/** Aviso del fallo; por defecto, «No se pudo cargar el contenido.». */
	readonly error?: string
	/** Texto del botón que vuelve a cargar; por defecto, «Reintentar». */
	readonly retry?: string
}

/**
 * Snippets de `<MeekoBoundary>`. El contenido de la etiqueta es `default` y recibe `ready`, `false`
 * mientras algo de dentro carga. `pending` lo sustituye en la primera carga y `error` avisa de un fallo,
 * con el error y `retry`.
 *
 * @since 2.1.0
 * @example
 * ```html
 * <MeekoBoundary>
 *   <snippet name="pending"><ItemsSkeleton /></snippet>
 *   <snippet name="error" params="error, retry"><p role="alert">{error.message} <button on:click="retry">Reintentar</button></p></snippet>
 *   <ItemsList />
 * </MeekoBoundary>
 * ```
 */
export type MeekoBoundarySnippets = {
	/** El contenido; `ready` es `false` mientras algo de dentro carga o recarga. */
	default: [ready: boolean]
	/** La primera carga: un esqueleto, idealmente con la altura del contenido. */
	pending?: []
	/** Un fallo: el error y `retry`, que vuelve a cargar lo que falló. */
	error?: [error: Error, retry: () => void]
}

/** A child that mounts once its data loads, as its boundary sees it. */
export interface BoundaryTask {
	/** It waits for its data. */
	start(): void
	/** Its data, or its mount, failed: `retry` loads it again. */
	fail(error: unknown, retry: () => void): void
	/** It mounted, or its region was released. */
	end(): void
}

interface BoundaryContext extends LoadingBoundary {
	task(): BoundaryTask
}

const boundaryKey = createContext<BoundaryContext>('Meeko loading boundary')

/** Whether any boundary was provided: without one, nothing looks for it. */
let inUse = false

/** The nearest boundary of the active root, for the runtime. */
export function currentBoundary(): BoundaryContext | undefined {
	return inUse ? findContext(boundaryKey) : undefined
}

/**
 * Gives a root the boundary of another one. The content of a snippet hydrates in the root of the
 * component that wrote it, but loads for the one that renders it.
 */
export function inheritBoundary(boundary: BoundaryContext): void {
	provide(boundaryKey, boundary)
}

const readySignal = signal(true)
const pendingSignal = signal(false)

/** Outside any boundary: always ready, so a component works the same there. */
const noBoundary: LoadingBoundary = {
	pending: pendingSignal,
	ready: readySignal,
	track: (promise) => Promise.resolve(promise),
	trackPending: () => {},
}

/**
 * La frontera de carga más cercana: la de un `<MeekoBoundary>`, un `<UIModal>` o un `<UIDrawer>`. Sirve
 * para registrar algo que carga el componente y que Meeko no ve (`track`, `trackPending`) o para leer si
 * todo lo demás está listo. Fuera de una devuelve otra que siempre está lista. Se llama en el script
 * del componente.
 *
 * Los componentes con `await useApi(…)` que se montan tarde y los `useApi` y `useRpcQuery` sin `await`
 * ya se registran solos.
 *
 * @returns La frontera más cercana.
 * @since 2.1.0
 * @example
 * ```ts
 * import { useBoundary } from "@meekojs/meeko/framework";
 *
 * const boundary = useBoundary();
 * const upload = (file: File): Promise<Response> => boundary.track(fetch("/api/files", { method: "POST", body: file }));
 * ```
 */
export function useBoundary(): LoadingBoundary {
	return currentBoundary() ?? noBoundary
}

/** Whether `element` shows nothing: only comments and blank text. */
function isBlank(element: Element): boolean {
	return [...element.childNodes].every((node) => node.nodeType === 8 || (node.nodeType === 3 && !node.textContent?.trim()))
}

/** Focuses a container that is not a control, before the focused control inside it leaves. */
export function focusZone(element: Element | null | undefined): void {
	if (!element) return
	if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1')
	;(element as HTMLElement).focus({ preventScroll: true })
}

/**
 * Convierte el componente en la frontera de carga de lo que pinta, incluidos sus snippets. Es la base de
 * `<MeekoBoundary>`; úsela directamente en un componente propio con otro marcado, como un panel o un
 * diálogo. Se llama una vez, en el script del componente.
 *
 * Una frontera espera a las que tiene dentro: `ready` de la exterior es `false` mientras carga una interior.
 *
 * @param options Cuándo está montado el contenido, dónde está y cuánto esperar antes de `loading`.
 * @returns El estado de la carga.
 * @since 2.1.0
 * @example
 * ```html
 * <script lang="ts">
 * import { provideBoundary } from "@meekojs/meeko/framework";
 * const snippets = defineSnippets<{ default: [ready: boolean] }>();
 * const boundary = provideBoundary();
 * </script>
 * <template>
 * 	<p if:when="boundary.loading.value" role="status">Cargando…</p>
 * 	<div bind:hidden="boundary.covered.value"><render snippet="snippets.default" args="boundary.ready.value" /></div>
 * </template>
 * ```
 */
export function provideBoundary(options: BoundaryOptions = {}): ProvidedBoundary {
	const phase = setupPhase()
	if (!phase) throw new Error('provideBoundary() must be called while a component script runs, at the top level of <script>')
	const pending = signal(false)
	const ready = signal(true)
	const loading = signal(false)
	const covered = signal(false)
	const error = signal<Error | null>(null)
	const waiting = new Set<BoundaryTask>()
	const failures = new Map<BoundaryTask, { readonly error: Error; readonly retry: () => void }>()
	/** Resources, promises and inner boundaries that load: they leave the content in sight. */
	let tracked = 0
	/** The content has been ready once: what loads later inside it does not hide it. */
	let shown = false
	/** The loading or the failure in progress takes the place of the content. */
	let covering = false
	let delayed: ReturnType<typeof setTimeout> | undefined
	let released = false

	const stopDelay = (): void => {
		if (delayed !== undefined) clearTimeout(delayed)
		delayed = undefined
	}
	const reveal = (): void => {
		delayed = undefined
		batch(() => {
			loading.value = true
			covered.value = true
		})
	}
	const publish = (): void => {
		if (released) return
		const failure = failures.values().next().value?.error ?? null
		if (waiting.size > 0) {
			const content = options.content?.()
			covering ||= !shown || (content ? isBlank(content) : false)
		} else if (!failure) covering = false
		const wait = waiting.size > 0 && covering
		batch(() => {
			pending.value = waiting.size > 0 || tracked > 0
			ready.value = !pending.value && !failure
			// While a failed child loads again, the loading state takes its place.
			error.value = wait ? null : failure
			if (wait) {
				if (loading.value || delayed !== undefined) return
				const delay = options.delay?.() ?? 0
				if (delay > 0) delayed = setTimeout(reveal, delay)
				else reveal()
				return
			}
			stopDelay()
			loading.value = false
			covered.value = covering && failure !== null
		})
	}
	const changed = (): void => void afterMountBatch(publish)
	const count = (change: 1 | -1): void => {
		tracked += change
		changed()
	}
	const boundary: BoundaryContext = {
		pending,
		ready,
		track(promise) {
			const result = Promise.resolve(promise)
			if (setupPhase() === 'render') return result
			count(1)
			const done = (): void => count(-1)
			result.then(done, done)
			return result
		},
		trackPending(isPending) {
			if (setupPhase() === 'render') return
			let counted = false
			const update = (next: boolean): void => {
				if (next === counted) return
				counted = next
				count(next ? 1 : -1)
			}
			effect(() => {
				const next = isPending()
				untrack(() => update(next))
			})
			onCleanup(() => update(false))
		},
		task() {
			const task: BoundaryTask = {
				start() {
					failures.delete(task)
					waiting.add(task)
					changed()
				},
				fail(reason, retry) {
					waiting.delete(task)
					failures.set(task, { error: reason instanceof Error ? reason : new Error(String(reason)), retry })
					changed()
				},
				end() {
					const waited = waiting.delete(task)
					if (failures.delete(task) || waited) changed()
				},
			}
			return task
		},
	}
	const outer = currentBoundary()
	inUse = true
	provide(boundaryKey, boundary)
	outer?.trackPending(() => pending.value)
	if (phase === 'mount') {
		onCleanup(() => {
			released = true
			stopDelay()
		})
		// After the bindings of the template, so what the content starts to load has been published.
		onMounted(() => {
			effect(() => {
				if ((options.active?.() ?? true) && ready.value) shown = true
			})
		})
	}
	return {
		pending,
		ready,
		loading,
		covered,
		error,
		track: boundary.track,
		trackPending: boundary.trackPending,
		retry() {
			for (const failure of [...failures.values()]) failure.retry()
		},
	}
}
