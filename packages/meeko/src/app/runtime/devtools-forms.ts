/**
 * Registro de los formularios de `useForm` para Meeko DevTools. Sólo lo alcanza `useForm` detrás de
 * la comprobación de desarrollo, así que un build de producción no lo incluye.
 */
import type { DevtoolsFormMode, DevtoolsFormOutcome, DevtoolsFormOutcomeStatus } from '../../core/devtools-protocol'
import type { ReadonlySignal } from '../../core/reactivity'

import { currentEffectOwner, effect, onCleanup, signal } from '../../core/reactivity'
import { setupPhase } from './lifecycle'

/** Un array de campos de un formulario, visto por DevTools: su ruta actual y sus filas. */
export interface DevtoolsFormArrayInfo {
	/** Ruta actual del array; la de un array dentro de una fila sigue a su fila. */
	path(): string
	/** Las filas actuales con su clave, su índice y si difieren de la fila de la misma clave en la referencia. */
	rows(): readonly { readonly key: string; readonly index: ReadonlySignal<number>; readonly dirty: ReadonlySignal<boolean> }[]
}

/** Estado en bruto de un formulario; `snapshot` de DevTools lo copia al protocolo. */
export interface DevtoolsFormState {
	readonly values: Record<string, unknown>
	readonly messages: Readonly<Record<string, readonly string[]>>
	readonly error: string | null
	readonly touched: readonly string[]
	readonly dirty: readonly string[]
	readonly submitCount: number
	readonly validating: boolean
	readonly submitting: boolean
	readonly pending: boolean
	readonly submitted: boolean
	readonly lastOutcome: DevtoolsFormOutcome | null
	readonly validateOn: DevtoolsFormMode
	readonly fieldValidateOn: Readonly<Record<string, DevtoolsFormMode>>
	readonly action: string | undefined
	readonly arrays: Readonly<Record<string, readonly string[]>>
}

/** Lo que `useForm` entrega para que DevTools lea y maneje un formulario. */
export interface DevtoolsFormSource {
	/** El objeto que devuelve `useForm`; sirve para hallar su nombre entre los bindings del componente. */
	readonly form: object
	/** Lee el estado actual sin crear dependencias. */
	read(): DevtoolsFormState
	/** Lee todas las señales del formulario, para que el aviso de cambios dependa de ellas. */
	track(): void
	/** Valida el formulario como `form.validate()`. */
	validate(): void
	/** Restablece el formulario como `form.reset()`. */
	reset(): void
}

/** Un formulario registrado en el propietario reactivo de su componente. */
export interface DevtoolsFormEntry {
	readonly id: string
	readonly source: DevtoolsFormSource
}

/** Resultado de un envío (`FormSubmission`) en la forma del protocolo: sin el error original ni lo que devolvió `submit`. */
export function devtoolsOutcome(outcome: { readonly ok: boolean; readonly reason?: Exclude<DevtoolsFormOutcomeStatus, 'ok'>; readonly error?: string | null }): DevtoolsFormOutcome {
	const message = outcome.ok ? undefined : outcome.error
	return { status: outcome.ok ? 'ok' : outcome.reason!, ...(message ? { message: message.length > 200 ? `${message.slice(0, 200)}…` : message } : {}) }
}

/** Seguimiento de un formulario que `useForm` crea sólo en desarrollo y en el navegador. */
export interface DevtoolsFormWatch {
	/** Último envío; cambia con cada resultado y `null` lo descarta. */
	readonly lastOutcome: ReadonlySignal<DevtoolsFormOutcome | null>
	/** Anota cómo terminó el último envío, o `null` si un `reset` o un `load` lo descartó. */
	outcome(next: DevtoolsFormOutcome | null): void
	/** Registra un array de campos; devuelve la función que lo quita. */
	addArray(info: DevtoolsFormArrayInfo): () => void
	/** Los arrays de campos registrados; leerlos crea una dependencia de su alta y su baja. */
	arrays(): readonly DevtoolsFormArrayInfo[]
	/** Registra el formulario en el componente que lo creó; lo quita al liberarse ese componente. */
	attach(source: DevtoolsFormSource): void
}

const byOwner = new WeakMap<object, DevtoolsFormEntry[]>()
let nextForm = 1
let announce: (() => void) | undefined
let announced = false

/** DevTools se suscribe aquí para saber que cambió un formulario; el runtime de instancias lo instala al cargarse. */
export function onDevtoolsFormsChange(listener: () => void): void {
	announce = listener
}

/** Agrupa en una tarea los avisos de varios cambios: una escritura por pulsación no repinta los paneles más de una vez. */
function scheduleAnnounce(): void {
	if (announced) return
	announced = true
	queueMicrotask(() => {
		announced = false
		announce?.()
	})
}

/** Los formularios que creó el componente de `owner` (la raíz reactiva que lo ejecuta), en orden de creación. */
export function devtoolsFormsOf(owner: object | undefined): readonly DevtoolsFormEntry[] {
	return (owner && byOwner.get(owner)) || []
}

/** El formulario `id` de `owner`, o `undefined` si ya no existe. */
export function devtoolsFormOf(owner: object | undefined, id: string): DevtoolsFormEntry | undefined {
	return devtoolsFormsOf(owner).find((entry) => entry.id === id)
}

/**
 * Crea el seguimiento de un `useForm`, o `undefined` si no hay un navegador, un componente que se
 * monte o hidrate de verdad (no la pasada que sólo produce HTML) o una raíz reactiva a la que atarlo.
 */
export function createDevtoolsFormWatch(): DevtoolsFormWatch | undefined {
	if (typeof window === 'undefined' || setupPhase() !== 'mount') return undefined
	const owner = currentEffectOwner()
	if (!owner) return undefined
	const lastOutcome = signal<DevtoolsFormOutcome | null>(null)
	const arrays = new Set<DevtoolsFormArrayInfo>()
	const version = signal(0)
	return {
		lastOutcome,
		outcome(next) {
			lastOutcome.value = next
		},
		addArray(info) {
			arrays.add(info)
			version.value++
			return () => {
				if (arrays.delete(info)) version.value++
			}
		},
		arrays() {
			void version.value
			return [...arrays]
		},
		attach(source) {
			const entry: DevtoolsFormEntry = { id: `form-${nextForm++}`, source }
			const list = byOwner.get(owner)
			if (list) list.push(entry)
			else byOwner.set(owner, [entry])
			let first = true
			effect(() => {
				source.track()
				if (first) first = false
				else scheduleAnnounce()
			})
			onCleanup(() => {
				const current = byOwner.get(owner)
				const at = current?.indexOf(entry) ?? -1
				if (at >= 0) current!.splice(at, 1)
				scheduleAnnounce()
			})
			scheduleAnnounce()
		},
	}
}
