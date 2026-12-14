import { createContext } from '../../core/reactivity'

/**
 * Carga que empieza en el navegador y que recibe un {@link LoadObserver}: una navegación o una
 * lectura de datos. No incluye parámetros, entradas ni respuestas.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * import type { AppLoad } from "@meekojs/meeko/framework";
 *
 * const label = (load: AppLoad): string => `${load.kind} ${load.key}`;
 * ```
 */
export interface AppLoad {
	/** `navigation`, una navegación del router; `data`, una petición de `useApi` o `useRpcQuery`. */
	readonly kind: 'navigation' | 'data'
	/** Lo que se carga, sin valores: el ID de la ruta (`/orders/[id]`, o `404`), `GET /api/orders/[id]` o `RPC orders.list`. */
	readonly key: string
	/** Si la página ya muestra datos de esa lectura y sólo los actualiza; en una navegación, `false`. */
	readonly refreshing: boolean
}

/**
 * Cómo termina una carga: `done`, con su resultado aplicado; `error`, con un fallo (en una
 * navegación, también la que muestra una página de error 5xx); `cancel`, sustituida por otra,
 * redirigida o sin nada que mostrar.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * import type { LoadResult } from "@meekojs/meeko/framework";
 *
 * const failed = (result: LoadResult): boolean => result === "error";
 * ```
 */
export type LoadResult = 'done' | 'error' | 'cancel'

/**
 * Observador que registra un plugin con `app.observeLoads`. Recibe cada carga al empezar y puede
 * devolver una función, que se llama una vez cuando termina; `error` sólo llega con `"error"`. Un
 * observador que lanza no cambia la carga: Meeko lo registra en la consola.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * import type { LoadObserver } from "@meekojs/meeko/framework";
 *
 * export const logLoads: LoadObserver = (load) => {
 *   const start = performance.now();
 *   return (result) => console.log(load.key, result, performance.now() - start);
 * };
 * ```
 */
export type LoadObserver = (load: AppLoad) => void | ((result: LoadResult, error?: unknown) => void)

/** Ends an observed load; later calls do nothing. */
export type LoadEnd = (result: LoadResult, error?: unknown) => void

/** Announces a load to every observer of the application. */
export type LoadStart = (load: AppLoad) => LoadEnd

/** The observers of the application, for the resources of its components; absent when there are none. */
export const loadStartKey = /*#__PURE__*/ createContext<LoadStart>('Meeko load observers')

/** Runs an observer: its failure is logged and never reaches the load. */
function guarded<T>(work: () => T): T | undefined {
	try {
		return work()
	} catch (error) {
		console.error('Meeko load observer failed', error)
		return undefined
	}
}

/** One function for every observer, or `undefined` without any, so that an unobserved load costs nothing. */
export function combineLoadObservers(observers: readonly LoadObserver[]): LoadStart | undefined {
	if (observers.length === 0) return undefined
	return (load) => {
		let ends: Array<LoadEnd> | undefined = observers.map((observer) => guarded(() => observer(load))).filter((end) => typeof end === 'function')
		return (result, error) => {
			const pending = ends
			ends = undefined
			for (const end of pending ?? []) guarded(() => end(result, error))
		}
	}
}
