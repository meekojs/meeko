import type { ReadonlySignal, Signal } from '@meekojs/meeko'

import { computed, effect, onMounted, signal, untrack, writableComputed } from '@meekojs/meeko'
import { navigate, useRoute } from '@meekojs/meeko/framework'

import { isDialogEntry, pushDialogEntry } from '../utils/dialog-entry'

/** Lo que vale el parámetro de un modal que se abre sin valor, con `open.value = true` o `show()`. */
const DEFAULT_VALUE = '1'

/** Opciones de {@link useModalParam}. */
export interface ModalParamOptions {
	/**
	 * Se consulta cuando «Atrás» va a cerrar el modal; si devuelve `false` (o una promesa que resuelve `false`), sigue
	 * abierto y el parámetro vuelve a la URL. Pasa la misma función al `beforeDismiss` de `UIModal` o `UIDrawer`, que
	 * la consulta con Escape, el fondo y el botón de cierre. `close()` no pregunta.
	 */
	readonly beforeDismiss?: (() => boolean | Promise<boolean>) | undefined
}

/** El modal de un parámetro de la URL, que devuelve {@link useModalParam}. */
export interface ModalParam {
	/** Si está abierto: pásalo al `model` de `UIModal` o `UIDrawer`. Escribir `false` lo cierra. */
	readonly open: Signal<boolean>
	/** El valor del parámetro, como el ID del registro. Al cerrar conserva el último, para que el contenido no cambie mientras sale. */
	readonly value: ReadonlySignal<string | undefined>
	/** Abre el modal con `value` (`"1"` por defecto), o cambia el valor si ya está abierto. */
	show(value?: string): void
	/** Cierra el modal sin consultar `beforeDismiss`, por ejemplo después de guardar. */
	close(): void
}

/**
 * Guarda en un parámetro de la URL si un modal está abierto y con qué (`?cliente=42`): el enlace lo abre, recargar lo
 * conserva y «Atrás» lo cierra. La página no se vuelve a cargar: sigue montada, con lo que haya escrito en ella.
 * Llámalo en el setup. Úsalo con lo que tiene identidad propia, como un registro o una sección de ajustes, y no con una
 * confirmación. El valor llega de la URL: compruébalo en el servidor, como cualquier entrada, y no pongas en él datos
 * personales.
 *
 * Al abrirlo añade una entrada al historial, que cerrarlo retira. Si se llegó por el enlace, cerrarlo quita el parámetro.
 *
 * @param param Nombre del parámetro, como `"cliente"`.
 * @param options `beforeDismiss`.
 * @since 2.1.0
 * @example
 * ```html
 * <script lang="ts">
 * const customer = useModalParam("cliente");
 * </script>
 * <template>
 *   <UIButton on:click="() => customer.show('42')">Ver cliente</UIButton>
 *   <UIModal model="customer.open" title="Cliente">
 *     <CustomerForm if="customer.value.value" bind:id="customer.value.value" />
 *   </UIModal>
 * </template>
 * ```
 */
export function useModalParam(param: string, options: ModalParamOptions = {}): ModalParam {
	if (typeof param !== 'string' || param === '') throw new TypeError('useModalParam: the parameter must be a non-empty string')
	const route = useRoute()
	const inUrl = computed(() => new URL(route.url.value, 'http://meeko.local').searchParams.get(param) ?? undefined)
	const initial = untrack(() => inUrl.value)
	const opened = signal(initial !== undefined)
	const value = signal(initial)
	/** The value that the URL should have. */
	const wanted = (): string | undefined => untrack(() => (opened.value ? value.value : undefined))

	let mounted = false
	/** `history.back()` is on its way: until its `popstate`, the URL is still the one of the open modal. */
	let leaving = false
	let asking = false
	/** The path of the page where the modal is open. */
	let openedAt = untrack(() => route.path.value)

	function set(next: string | undefined): void {
		if (next !== undefined) {
			value.value = next
			openedAt = untrack(() => route.path.value)
		}
		opened.value = next !== undefined
	}

	/** Takes the URL to the state of the modal. */
	function writeUrl(): void {
		const next = wanted()
		const current = untrack(() => inUrl.value)
		if (!mounted || leaving || next === current) return
		if (next === undefined && isDialogEntry(param)) {
			leaving = true
			history.back()
			return
		}
		const url = new URL(location.href)
		if (next === undefined) url.searchParams.delete(param)
		else url.searchParams.set(param, next)
		const write = current === undefined ? pushDialogEntry(param, url.href) : navigate(url.href, { replace: true, shallow: true })
		write.catch((error: unknown) => console.error(error))
	}

	/** Takes the modal to a URL that someone else changed: Back, Forward or a link. */
	function followUrl(next: string | undefined): void {
		if (leaving || asking || next === wanted()) return
		const path = untrack(() => route.path.value)
		// Another page is not a dismissal that can still be prevented: the modal only follows it.
		const ask = next === undefined && path === openedAt ? options.beforeDismiss : undefined
		if (!ask) return set(next)
		asking = true
		void Promise.resolve()
			.then(ask)
			.then(
				(allowed) => allowed !== false,
				(error: unknown) => {
					console.error(error)
					return false
				},
			)
			.then((allowed) => {
				asking = false
				// The modal may have been closed, or the URL changed again, while the answer was pending.
				if (allowed) set(untrack(() => inUrl.value))
				else writeUrl()
			})
	}

	onMounted(() => {
		mounted = true
		writeUrl()
		let first = true
		const stop = effect(() => {
			const next = inUrl.value
			if (first) first = false
			else untrack(() => followUrl(next))
		})
		// After the one of the router, which has already updated the route.
		const onPop = (): void => {
			if (!leaving) return
			leaving = false
			// Opened again before the entry was gone.
			if (wanted() !== undefined) writeUrl()
		}
		addEventListener('popstate', onPop)
		return () => {
			mounted = false
			stop()
			removeEventListener('popstate', onPop)
		}
	})

	function show(next: string = DEFAULT_VALUE): void {
		set(next)
		writeUrl()
	}
	function close(): void {
		set(undefined)
		writeUrl()
	}
	const open = writableComputed<boolean>(
		() => opened.value,
		(next) => {
			if (next === untrack(() => opened.value)) return
			if (next) show()
			else close()
		},
	)
	return { open, value, show, close }
}
