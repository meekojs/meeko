import type { ReadonlySignal, ResolvedComponent } from '@meekojs/meeko'
import type { PluginApp } from '@meekojs/meeko/framework'

import { createContext, inject, onCleanup, onMounted, provide, signal, untrack } from '@meekojs/meeko'
import { navigate, useRoute } from '@meekojs/meeko/framework'

import type { ModalArgs, ModalConfirmInstance, ModalContext, ModalInstance, ModalInstanceContext, ModalName, ModalResolver, UIConfirmOptions } from '../components/Modal/types'

const modalKey = createContext<ModalContext>('@meekojs/ui/modal')
const instanceKey = createContext<ModalInstanceContext>('@meekojs/ui/modal.instance')
/**
 * Un `UIModal` o un `UIDrawer` ya hizo suya la instancia: los de su contenido son declarativos y no la heredan. La marca va con la
 * instancia, no con el diálogo: el contenido de un snippet se monta en quien lo escribe, que no desciende de él.
 */
const claimKey = createContext<{ taken: boolean }>('@meekojs/ui/modal.claimed')

const duplicateHost = 'Only one UIApp modal host can be mounted per provider'

interface PendingModal {
	id: number
	closing?: boolean
	component?: ResolvedComponent<ModalName>
	/** Una confirmación de `confirm()`: el host la pinta con su propio diálogo, sin cargar nada. */
	confirm?: UIConfirmOptions
	resolve(result: unknown): void
	reject(error: unknown): void
}

interface ModalManagerOptions {
	/**
	 * Admite el relevo de host propio de la HMR: `replaceHotModule` ejecuta el setup del `UIApp` nuevo antes
	 * de liberar el anterior para poder volver atrás. Por defecto es `import.meta.hot`, que Vite define sólo en
	 * el cliente de desarrollo y sustituye por `undefined` en producción, SSR y Node.
	 */
	hot?: boolean
	/**
	 * Admite el relevo de una navegación: al cambiar de layout raíz, Meeko hidrata el árbol nuevo antes de
	 * soltar el anterior para que un fallo deje intacta la ruta visible, y cada árbol puede traer su `UIApp`.
	 */
	relay?: boolean
}

/** Estado por proveedor; las promesas y los resolvers no forman parte del estado reactivo. */
export function createModalManager(load: ModalResolver, options: ModalManagerOptions = {}) {
	const hot = options.hot ?? (import.meta as { hot?: unknown }).hot !== undefined
	const relay = options.relay === true
	const instances = signal<ReadonlyMap<number, ModalInstance>>(new Map())
	const confirms = signal<ReadonlyMap<number, ModalConfirmInstance>>(new Map())
	const pending = new Map<number, PendingModal>()
	const exits = new Map<number, () => Promise<void>>()
	let nextId = 0
	let disposed = false
	const hosts = new Set<object>()

	function publish() {
		const ready = new Map<number, ModalInstance>()
		const asks = new Map<number, ModalConfirmInstance>()
		for (const entry of pending.values()) {
			if (entry.confirm) asks.set(entry.id, { id: entry.id, options: entry.confirm })
			else if (entry.component) ready.set(entry.id, { id: entry.id, component: entry.component })
			// Un import lento no debe invertir el orden de las capas de diálogo.
			else break
		}
		instances.value = ready
		confirms.value = asks
	}

	function settle(entry: PendingModal, result: unknown) {
		if (pending.get(entry.id) !== entry) return
		pending.delete(entry.id)
		exits.delete(entry.id)
		try {
			publish()
		} finally {
			entry.resolve(result)
		}
	}

	function finish(id: number, result: unknown) {
		const entry = pending.get(id)
		if (!entry || entry.closing) return
		entry.closing = true
		const exit = exits.get(id)
		if (!exit) return settle(entry, result)
		try {
			void exit().then(
				() => settle(entry, result),
				() => settle(entry, result),
			)
		} catch {
			// Un fallo visual no debe dejar pendiente la promesa del modal.
			settle(entry, result)
		}
	}

	function clear() {
		const entries = [...pending.values()]
		pending.clear()
		exits.clear()
		try {
			publish()
		} finally {
			for (const entry of entries) entry.resolve(undefined)
		}
	}

	const manager = {
		instances: Object.freeze({
			get value() {
				return instances.value
			},
		}),
		confirms: Object.freeze({
			get value() {
				return confirms.value
			},
		}),
		confirm(options: UIConfirmOptions): Promise<boolean> {
			if (disposed) return Promise.reject(new Error('The modal provider has been disposed'))
			const id = ++nextId
			return new Promise<boolean>((resolve, reject) => {
				// Cualquier otro final (Esc, el fondo, el botón de cierre, el relevo del host) resuelve `false`.
				pending.set(id, { id, confirm: Object.freeze({ ...options }), resolve: (result) => resolve(result === true), reject })
				publish()
			})
		},
		open<R = unknown>(...request: ModalArgs): Promise<R | undefined> {
			return manager.begin<R>(...request).result
		},
		/** Como `open`, y además da el ID de la instancia, que hace falta para cerrarla desde fuera. */
		begin<R = unknown>(...request: ModalArgs): { id: number; result: Promise<R | undefined> } {
			if (disposed) return { id: 0, result: Promise.reject(new Error('The modal provider has been disposed')) }
			const id = ++nextId
			const result = new Promise<R | undefined>((resolve, reject) => {
				const entry: PendingModal = { id, resolve: (result) => resolve(result as R | undefined), reject }
				pending.set(id, entry)
				void Promise.resolve().then(async () => {
					if (!pending.has(id)) return
					try {
						const component = await load(...request)
						if (!pending.has(id)) return
						entry.component = component
						publish()
					} catch (error) {
						if (!pending.has(id)) return
						pending.delete(id)
						publish()
						entry.reject(error)
					}
				})
			})
			return { id, result }
		},
		dismiss(id: number) {
			finish(id, undefined)
		},
		dismissAll() {
			for (const id of [...pending.keys()]) finish(id, undefined)
		},
		close: finish,
		registerExit(id: number, exit: () => Promise<void>) {
			exits.set(id, exit)
			return () => {
				if (exits.get(id) === exit) exits.delete(id)
			}
		},
		get hosted() {
			return hosts.size > 0
		},
		attachHost() {
			if (hosts.size > 0 && !hot && !relay) throw new Error(duplicateHost)
			const host = {}
			hosts.add(host)
			// En un relevo el host anterior se libera justo después, en la misma tarea; si sigue ahí es un duplicado real.
			if (hosts.size > 1) queueMicrotask(() => hosts.size > 1 && console.error(new Error(duplicateHost)))
			return () => {
				if (!hosts.delete(host) || hosts.size > 0) return
				// Un host relevado no vacía los modales: pasan al host nuevo. La HMR libera el anterior y monta el nuevo
				// en la misma tarea (el setup de prueba del nuevo ya se liberó), así que el vaciado espera a ese relevo.
				if (hot) queueMicrotask(() => hosts.size === 0 && clear())
				else clear()
			}
		},
		dispose() {
			disposed = true
			clear()
		},
	}
	return manager
}

/** El miembro de `history.state` que marca la entrada que un modal abierto desde la URL añade al historial. */
const URL_ENTRY = 'meekoModal'

/** El elemento que se desplaza en lugar del documento en un layout de altura de ventana (`data-meeko-scroll`). */
const SCROLL_CONTAINER = '[data-meeko-scroll]'

/** Lee dónde está la página y devuelve la función que la deja ahí. */
function scrollSnapshot(): () => void {
	const container = document.querySelector(SCROLL_CONTAINER)
	const { scrollX, scrollY } = window
	const inner = { left: container?.scrollLeft ?? 0, top: container?.scrollTop ?? 0 }
	return () => {
		window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' })
		container?.scrollTo({ ...inner, behavior: 'instant' })
	}
}

function isOwnEntry(id: number): boolean {
	return (history.state as Record<string, unknown> | null)?.[URL_ENTRY] === id
}

/**
 * Añade una entrada al historial mientras el modal `id` está abierto: «Atrás» lo cierra, y cerrarlo de otro modo
 * (Escape, el fondo, `close`) retira la entrada. Es una entrada de la misma URL, que el router de Meeko trata como
 * una entrada de la aplicación: no vuelve a cargar la página, pero sí la lleva arriba al volver a una entrada que
 * nunca se desplazó, así que se devuelve a su sitio.
 */
function closeWithBack(manager: ReturnType<typeof createModalManager>, id: number, result: Promise<unknown>): void {
	const state: unknown = history.state
	history.pushState({ ...(typeof state === 'object' && state !== null ? state : {}), [URL_ENTRY]: id }, '', location.href)
	// El navegador y el router llevan la página arriba al volver a esta entrada, que nunca se desplazó: se guarda dónde estaba
	// mientras el modal está abierto y se devuelve a su sitio al cerrarlo.
	let restore = scrollSnapshot()
	const onScroll = (): void => {
		if (isOwnEntry(id)) restore = scrollSnapshot()
	}
	const onPop = (): void => {
		if (isOwnEntry(id)) return
		stop()
		manager.dismiss(id)
		requestAnimationFrame(restore)
	}
	const stop = (): void => {
		removeEventListener('popstate', onPop)
		removeEventListener('scroll', onScroll, true)
	}
	addEventListener('popstate', onPop)
	addEventListener('scroll', onScroll, { capture: true, passive: true })
	const release = (): void => {
		// Cerrado desde el modal: la entrada sigue ahí, encima de la de la página, y se retira al volver.
		if (isOwnEntry(id)) history.back()
		else stop()
	}
	void result.then(release, release)
}

function modalContext(manager: ReturnType<typeof createModalManager>, client: () => boolean): ModalContext {
	return {
		instances: manager.instances,
		open: <R = unknown>(...request: ModalArgs) => {
			if (!client()) return Promise.reject<R | undefined>(new Error('Modals can only be opened in the browser'))
			if (!manager.hosted) return Promise.reject<R | undefined>(new Error('Mount UIApp before opening a modal'))
			return manager.open<R>(...request)
		},
		confirm: (options: UIConfirmOptions) => {
			if (!client()) return Promise.reject<boolean>(new Error('Modals can only be opened in the browser'))
			if (!manager.hosted) return Promise.reject<boolean>(new Error('Mount UIApp before opening a modal'))
			return manager.confirm(options)
		},
		openFromUrl(param, resolve, options = {}) {
			const route = useRoute()
			onMounted(() => {
				const initial = new URL(
					untrack(() => route.url.value),
					'http://meeko.local',
				).searchParams.get(param)
				const request = initial === null ? undefined : resolve(initial)
				if (!request) return
				const report = (error: unknown): void => console.error(error)
				if (!manager.hosted) return report(new Error('Mount UIApp before opening a modal'))
				const { id, result } = manager.begin(...request)
				result.catch(report)
				// El enlace ya cumplió su función: recargar la página no debe abrir el modal otra vez. La entrada del
				// historial se añade después, para que el router no sustituya la de «Atrás» en lugar de la de la página.
				const clean = new URL(location.href)
				clean.searchParams.delete(param)
				navigate(clean.pathname + clean.search + clean.hash, { replace: true, viewTransition: false }).then(() => options.history === true && closeWithBack(manager, id, result), report)
			})
		},
		dismiss: manager.dismiss,
		dismissAll: manager.dismissAll,
	}
}

/** Crea un proveedor local opcional en el setup; el módulo UI ya instala uno por aplicación. */
export function provideModal(resolve: ModalResolver): ModalContext {
	const manager = createModalManager(resolve)
	const context = modalContext(manager, () => typeof document !== 'undefined')
	provide(modalKey, context)
	provide(managerKey, manager)
	onCleanup(manager.dispose)
	return context
}

const managerKey = createContext<ReturnType<typeof createModalManager>>('@meekojs/ui/modal.manager')
const hostKey = createContext<ReturnType<typeof createModalManager>>('@meekojs/ui/modal.host')

/** El gestor del `UIApp` que envuelve este setup, si lo hay; `inject` lanza cuando no existe. */
function enclosingHost(): ReturnType<typeof createModalManager> | undefined {
	try {
		return inject(hostKey)
	} catch {
		return undefined
	}
}

/** Registro del módulo: estado nuevo por aplicación y por petición SSR. */
export function installModalPlugin(app: Pick<PluginApp, 'provide' | 'side'>, resolve: ModalResolver): void {
	const manager = createModalManager(resolve, { relay: app.side === 'client' })
	app.provide(
		modalKey,
		modalContext(manager, () => app.side === 'client'),
	)
	app.provide(managerKey, manager)
}

/** Vincula la vida del host con sus instancias y sus cargas pendientes. */
export function useModalHost(): ModalContext {
	const manager = inject(managerKey)
	// Un relevo llega de otro árbol: un UIApp dentro de otro del mismo gestor sigue siendo un error.
	if (enclosingHost() === manager) throw new Error(duplicateHost)
	provide(hostKey, manager)
	onCleanup(manager.attachHost())
	return useModal()
}

const noConfirms: ReadonlySignal<ReadonlyMap<number, ModalConfirmInstance>> = Object.freeze({ value: new Map() })

/** Las confirmaciones de `confirm()` que pinta el host; uso interno de `UIApp`. */
export function useModalConfirms(): ReadonlySignal<ReadonlyMap<number, ModalConfirmInstance>> {
	// Un proveedor creado antes de actualizar el paquete por HMR puede no tenerlas todavía.
	return inject(managerKey).confirms ?? noConfirms
}

/** Obtiene el gestor del UIApp más cercano. Llámalo durante el setup, antes de await. */
export function useModal(): ModalContext {
	return inject(modalKey)
}

/** Obtiene la instancia actual; close devuelve el resultado a quien llamó a open. */
export function useModalInstance<R = unknown>(): ModalInstanceContext<R> {
	return inject(instanceKey) as ModalInstanceContext<R>
}

/** Conecta el componente dinámico con su propia instancia; uso interno del host. */
export function provideModalInstance(id: number): ModalInstanceContext {
	const manager = inject(managerKey)
	const instance: ModalInstanceContext = { id, close: (result) => manager.close(id, result), dismiss: () => manager.dismiss(id) }
	provide(instanceKey, instance)
	provide(claimKey, { taken: false })
	return instance
}

/**
 * La instancia que le toca a un `UIModal` o un `UIDrawer`, o `undefined` si es declarativo: sin instancia, o con la de un
 * diálogo ancestro que ya la reclamó (`claimModalInstance`). `useModalInstance` la sigue viendo entera.
 */
export function optionalModalInstance(): ModalInstanceContext | undefined {
	try {
		const instance = inject(instanceKey)
		return isClaimed() ? undefined : instance
	} catch {
		return undefined
	}
}

function isClaimed(): boolean {
	try {
		return inject(claimKey).taken
	} catch {
		return false
	}
}

/** Tras leer su instancia, el diálogo la marca como tomada para que ninguno de su contenido la herede. */
export function claimModalInstance(): void {
	const claim = inject(claimKey)
	claim.taken = true
	// The render before the mount claims it too, and leaves it to the dialog that hydrates.
	onCleanup(() => {
		claim.taken = false
	})
}

/** Captura durante setup el registro privado que aplaza el desmontaje hasta terminar la salida. */
export function modalExitRegistration(): ((exit: () => Promise<void>) => () => void) | undefined {
	const instance = optionalModalInstance()
	if (!instance) return undefined
	const manager = inject(managerKey)
	// Un proveedor creado antes de actualizar el paquete por HMR puede no tener todavía este hook.
	if (typeof manager.registerExit !== 'function') return undefined
	return (exit) => manager.registerExit(instance.id, exit)
}
