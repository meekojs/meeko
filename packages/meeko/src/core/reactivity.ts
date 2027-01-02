import type { DevtoolsReadSite } from './devtools-protocol'

import { logClientError, observeCallback, observeReturnedPromise } from './error-observer'

/**
 * Señal de sólo lectura: leer `value` dentro de un `effect`, un `computed` o la plantilla registra
 * la dependencia. La devuelven `computed`, `useNavigation` y los composables de datos.
 *
 * @example
 * ```ts
 * import { computed, signal } from "@meekojs/meeko";
 * import type { ReadonlySignal } from "@meekojs/meeko";
 *
 * const count = signal(2);
 * const double: ReadonlySignal<number> = computed(() => count.value * 2);
 * ```
 * @see https://meekojs.com/docs/api#reactividad
 */
export interface ReadonlySignal<T> {
	/** Valor actual; leerlo registra la dependencia en el observador activo. */
	readonly value: T
}

/**
 * Señal editable: escribir `value` notifica a los observadores que la leyeron, salvo que el valor
 * sea igual (`Object.is`). Las señales del script de un componente forman parte de su estado SSR.
 *
 * @example
 * ```ts
 * import { signal } from "@meekojs/meeko";
 * import type { Signal } from "@meekojs/meeko";
 *
 * const name: Signal<string> = signal("Ada");
 * name.value = "Grace";
 * ```
 * @see https://meekojs.com/docs/api#reactividad
 */
export interface Signal<T> extends ReadonlySignal<T> {
	/** Valor actual; asignarlo notifica a los observadores. */
	value: T
}

/**
 * Clave nominal para compartir un valor tipado entre instancias anidadas con `provide` e `inject`.
 * Créela con {@link createContext}.
 *
 * @example
 * ```ts
 * import { createContext } from "@meekojs/meeko";
 * import type { ContextKey, Signal } from "@meekojs/meeko";
 *
 * export const themeKey: ContextKey<Signal<"light" | "dark">> = createContext("theme");
 * ```
 */
export type ContextKey<T> = symbol & {
	/** Marca sólo de tipos que fija `T`; nunca existe en tiempo de ejecución. */
	readonly __meekoValue?: (value: T) => T
}

/**
 * Crea una clave de contexto única. El tipo `T` se declara en la clave, no se infiere de un valor
 * global compartido.
 *
 * @param description Descripción que aparece en el error de `inject` si falta el proveedor.
 * @returns Una clave nueva.
 * @example
 * ```ts
 * // app/composables/theme.ts
 * import { createContext, inject, provide, signal } from "@meekojs/meeko";
 * import type { Signal } from "@meekojs/meeko";
 *
 * const themeKey = createContext<Signal<"light" | "dark">>("theme");
 * export function provideTheme(): Signal<"light" | "dark"> {
 *   const theme = signal<"light" | "dark">("light");
 *   provide(themeKey, theme);
 *   return theme;
 * }
 * export const useTheme = (): Signal<"light" | "dark"> => inject(themeKey);
 * ```
 * @see https://meekojs.com/docs/api#ciclo-de-vida
 */
export function createContext<T>(description?: string): ContextKey<T> {
	return Symbol(description) as ContextKey<T>
}

/** Ubicación de una expresión que lee una señal durante desarrollo. */
export type EffectSource = DevtoolsReadSite

interface Observer {
	/** Creation order: a region, or a `computed`, is always older than the observers it creates. */
	id: number
	/** In the pending queue; cleared when it runs or is disposed. */
	queued: boolean
	run(): void
	/**
	 * The signals its last run read: the first one here, the rest in `dependencies`. A signal is here
	 * exactly when the observer is among its `subscribers`, so neither side holds duplicates. Most
	 * bindings read a single signal, which then costs no collection.
	 */
	dependency: SignalState | undefined
	dependencies: SignalState[] | undefined
	disposed: boolean
	/** Keeps a derived value (`computed`) instead of having effects: it also runs in a dry render. */
	readonly derived: boolean
	/** Lecturas atribuidas a tramos concretos durante la última ejecución; sólo en desarrollo. */
	readSites: { owner: Owner | undefined; bySignal: Map<SignalState, EffectSource[]> } | undefined
	/**
	 * What one run of a public `effect` created: its `onCleanup` calls, the cleanup it returned, and
	 * the effects, `computed` and roots it created. Released before the next run and when it stops.
	 */
	scope: Owner | undefined
}

/**
 * What a root, or one run of an `effect`, owns. Its observers form a list linked through the
 * observers themselves, in creation order; its cleanups and context exist from their first entry:
 * most roots, such as the one of each list row, never provide a context or register a cleanup.
 */
interface Owner {
	firstObserver: EffectObserver | undefined
	lastObserver: EffectObserver | undefined
	children: Set<() => unknown> | undefined
	parent: Owner | undefined
	context: Map<symbol, unknown> | undefined
}

/** A new owner, child of `parent`, without collections yet. */
function createOwner(parent: Owner | undefined): Owner {
	return { firstObserver: undefined, lastObserver: undefined, children: undefined, parent, context: undefined }
}

function descendsFrom(owner: Owner | undefined, ancestor: Owner | undefined): boolean {
	for (let current = owner; current; current = current.parent) if (current === ancestor) return true
	return false
}

/** Adds `observer` at the end of the observers of its owner. */
function linkObserver(owner: Owner, observer: EffectObserver): void {
	observer.linked = true
	observer.previousInOwner = owner.lastObserver
	if (owner.lastObserver) owner.lastObserver.nextInOwner = observer
	else owner.firstObserver = observer
	owner.lastObserver = observer
}

/** Takes `observer` out of the observers of its owner, if it is still there. */
function unlinkObserver(owner: Owner, observer: EffectObserver): void {
	if (!observer.linked) return
	const { previousInOwner: previous, nextInOwner: next } = observer
	if (previous) previous.nextInOwner = next
	else owner.firstObserver = next
	if (next) next.previousInOwner = previous
	else owner.lastObserver = previous
	observer.linked = false
	observer.previousInOwner = undefined
	observer.nextInOwner = undefined
}

/** Records that `observer` reads `target`, once per run. */
function track(observer: Observer, target: SignalState): void {
	const subscribers = (target.subscribers ??= new Set())
	if (subscribers.has(observer)) return
	subscribers.add(observer)
	if (observer.dependency === undefined) observer.dependency = target
	else (observer.dependencies ??= []).push(target)
}

/** Queues every observer of `target` and runs them unless a batch or a flush is in progress. */
function notify(target: SignalState): void {
	if (target.subscribers) for (const observer of target.subscribers) pending.add(observer)
	flush()
}

/**
 * What a signal holds: its value and its readers. It is the identity of the signal inside the
 * runtime (dependencies, read sites, intercepted writes), since every way to reach the signal, also
 * a `Proxy` that wraps it, leads to the same state. It lives apart from the signal, so freezing a
 * signal does not freeze its value.
 */
interface SignalState {
	value: unknown
	subscribers: Set<Observer> | undefined
}

/**
 * Where a signal keeps its {@link SignalState}: a property of the signal under this symbol, which
 * `Object.keys` and `JSON.stringify` skip. A signal stays a plain object with its own enumerable
 * `value` accessor, as when each one had its own closures, but every signal shares the getter and
 * setter: they read the state of their receiver, also through a `Proxy` (its `get` trap returns
 * the same state), and never write to the receiver, so neither the `set` trap of a proxy nor
 * `Object.freeze` gets in the way.
 */
const signalState = Symbol('meeko.signal')

/** A signal as the runtime sees it. */
interface SignalObject {
	readonly [signalState]: SignalState
}

/** The getter of every signal. */
function readSignal(this: SignalObject): unknown {
	const state = this[signalState]
	if (activeObserver) track(activeObserver, state)
	return state.value
}

/** A `previewDry` in progress. */
interface Preview {
	/** The value that each signal written during it had before it. */
	readonly seen: Map<SignalState, unknown>
	/** The observers that were already waiting to run when it started. */
	readonly waiting: ReadonlySet<Observer>
	/** The observers created during it have this id or a later one. */
	readonly firstId: number
}

let preview: Preview | undefined

/** Whether something `observer` read in its last run no longer has the value it had before the preview. */
function readsPreviewed({ seen }: Preview, { dependency, dependencies }: Observer): boolean {
	const differs = (state: SignalState): boolean => seen.has(state) && !Object.is(seen.get(state), state.value)
	return (dependency !== undefined && differs(dependency)) || dependencies?.some(differs) === true
}

/**
 * The value of a `computed` that has just run during a preview. If all it read is as before the preview,
 * so is its value: a new object with the same content would wake its readers for nothing. One created
 * during the preview, or that was already out of date, has no such value.
 */
function previewedValue(current: Preview, observer: Observer, state: SignalState, next: unknown): unknown {
	if (observer.id >= current.firstId || current.waiting.has(observer) || readsPreviewed(current, observer)) return next
	return current.seen.has(state) ? current.seen.get(state) : state.value
}

/** Sets the value of a signal without its write interception; false if it was the same. */
function commitSignal(state: SignalState, next: unknown): boolean {
	if (Object.is(state.value, next)) return false
	if (preview && !preview.seen.has(state)) preview.seen.set(state, state.value)
	state.value = next
	return true
}

/** The `value` property of a signal. */
const signalAccessors: PropertyDescriptor = {
	get: readSignal,
	set(this: SignalObject, next: unknown) {
		const state = this[signalState]
		if (commitSignal(state, next)) notify(state)
	},
	enumerable: true,
	configurable: true,
}

/** Where an {@link interceptedSignal} sends its writes, by its state. */
const interceptedWrites = new WeakMap<SignalState, (next: never) => void>()

/** The `value` property of an {@link interceptedSignal}: its writes go elsewhere. */
const interceptedAccessors: PropertyDescriptor = {
	get: readSignal,
	set(this: SignalObject, next: unknown) {
		const state = this[signalState]
		if (!Object.is(state.value, next)) interceptedWrites.get(state)!(next as never)
	},
	enumerable: true,
	configurable: true,
}

/** The `value` property of a {@link computed}: since 1.7 a write throws, like one to the props. */
const computedAccessors: PropertyDescriptor = {
	get: readSignal,
	set() {
		throw new TypeError('Meeko computed values are read-only: change the signals it reads, or use a signal')
	},
	enumerable: true,
	configurable: true,
}

/**
 * Builds the object of a signal. A constructor, rather than a literal, lets the engine size every
 * signal to its two properties; its prototype is still `Object.prototype`.
 */
const SignalObjectConstructor = function (this: { [signalState]: SignalState }, state: SignalState, accessors: PropertyDescriptor): void {
	this[signalState] = state
	Object.defineProperty(this, 'value', accessors)
} as unknown as new (state: SignalState, accessors: PropertyDescriptor) => SignalObject
SignalObjectConstructor.prototype = Object.prototype

/** A base class whose constructor returns its argument, so a subclass adds its fields to it. */
class Identity {
	constructor(target: object) {
		return target as Identity
	}
}

/**
 * Marks the signals that Meeko creates. `#signal in value` never runs a trap of a `Proxy`, nor throws
 * on a revoked one, and it costs less than a `WeakSet`: neither a proxy of a signal nor a copy of it
 * (`{ ...count }`) is a signal, as when signals were kept in a `WeakSet`.
 */
class SignalBrand extends Identity {
	/** Only its presence matters. */
	#signal = undefined

	static has(value: object): boolean {
		return #signal in value
	}
}

/** A signal with `initial` as its value and the `value` property `accessors`. */
function createSignal(initial: unknown, accessors: PropertyDescriptor): SignalObject {
	const result = new SignalObjectConstructor({ value: initial, subscribers: undefined }, accessors)
	new SignalBrand(result)
	return result
}

const derivedSignals = new WeakSet<SignalObject>()
const effectSources = new WeakMap<Observer, { owner: Owner | undefined; source: EffectSource }>()

/** Identifica señales editables creadas por Meeko para conservarlas durante HMR. */
export function isWritableSignal(value: unknown): value is Signal<unknown> {
	return isSignal(value) && !derivedSignals.has(value as unknown as SignalObject)
}

const externalSignals = new WeakSet<object>()

/**
 * Marks a writable signal whose value lives elsewhere, such as the browser storage of `useStorage`
 * or the sources of a `writableComputed`: the SSR state and HMR neither snapshot nor restore it. Internal.
 */
export function markExternalSignal(value: Signal<unknown>): void {
	externalSignals.add(value)
}

/** Whether a component's state snapshot skips this signal (see `markExternalSignal`). Internal. */
export function isExternalSignal(value: unknown): boolean {
	return typeof value === 'object' && value !== null && externalSignals.has(value)
}

/**
 * Any signal created by Meeko, writable or derived (`computed`); not a `Proxy` that wraps one, nor
 * a copy of one. It runs no trap of a proxy. Internal.
 */
export function isSignal(value: unknown): value is ReadonlySignal<unknown> {
	return typeof value === 'object' && value !== null && SignalBrand.has(value)
}

let activeObserver: Observer | undefined
let activeOwner: Owner | undefined
let batchDepth = 0
let flushing = false
let nextObserverId = 0

/**
 * Observers waiting to run, oldest first. Running in creation order means a parent runs before
 * what it created: when an `if:` region hides, it disposes its bindings before they read the
 * value that hid it. A `computed` that changes queues its readers, and the oldest of them runs
 * next even if younger observers were already waiting.
 */
const pending = {
	heap: [] as Observer[],
	size: 0,
	add(observer: Observer): void {
		if (observer.queued || observer.disposed) return
		observer.queued = true
		this.size++
		const heap = this.heap
		heap.push(observer)
		for (let index = heap.length - 1; index > 0;) {
			const parent = (index - 1) >> 1
			if (heap[parent]!.id <= observer.id) break
			heap[index] = heap[parent]!
			heap[parent] = observer
			index = parent
		}
	},
	/** Removed lazily: the entry stays in the heap and is skipped when it surfaces. */
	delete(observer: Observer): void {
		if (!observer.queued) return
		observer.queued = false
		this.size--
	},
	pop(): Observer | undefined {
		const heap = this.heap
		while (heap.length > 0) {
			const top = heap[0]!
			const last = heap.pop()!
			if (heap.length > 0) {
				heap[0] = last
				for (let index = 0; ;) {
					const left = index * 2 + 1
					const right = left + 1
					let smallest = index
					if (left < heap.length && heap[left]!.id < heap[smallest]!.id) smallest = left
					if (right < heap.length && heap[right]!.id < heap[smallest]!.id) smallest = right
					if (smallest === index) break
					;[heap[index], heap[smallest]] = [heap[smallest]!, heap[index]!]
					index = smallest
				}
			}
			if (!top.queued) continue
			top.queued = false
			this.size--
			return top
		}
		return undefined
	},
	clear(): void {
		for (const observer of this.heap) observer.queued = false
		this.heap = []
		this.size = 0
	},
}

/**
 * Publica un valor en la instancia activa y sus descendientes. Las raíces independientes no
 * comparten valores. Si el valor es una señal, los descendientes la leen de forma reactiva.
 *
 * @param key Clave creada con {@link createContext}.
 * @param value Valor que reciben los `inject` de los descendientes.
 * @throws {Error} Sin una raíz de componente activa.
 * @example
 * ```html
 * <!-- app/app.meeko -->
 * <script lang="ts">
 * import { provide, signal } from "@meekojs/meeko";
 * import type { Component } from "@meekojs/meeko";
 * import { themeKey } from "./composables/theme.js";
 * const props = defineProps<{ outlet: Component<Record<string, unknown>> }>();
 * provide(themeKey, signal<"light" | "dark">("dark"));
 * </script>
 * <template><component is="props.outlet"></component></template>
 * ```
 * @see https://meekojs.com/docs/api#ciclo-de-vida
 */
export function provide<T>(key: ContextKey<T>, value: T): void {
	if (!activeOwner) throw new Error('provide() requires an active component root')
	;(activeOwner.context ??= new Map()).set(key, value)
}

/**
 * Lee el valor del proveedor más cercano. Falla si no hay ninguno, en lugar de devolver un valor
 * implícito.
 *
 * @param key Clave creada con {@link createContext}.
 * @returns El valor publicado con `provide`.
 * @throws {Error} `Missing Meeko context` si ningún ancestro publicó la clave.
 * @example
 * ```html
 * <script lang="ts">
 * import { inject } from "@meekojs/meeko";
 * import { themeKey } from "../composables/theme.js";
 * const theme = inject(themeKey);
 * </script>
 * <template><p bind:class="theme.value">Tema {theme.value}</p></template>
 * ```
 * @see https://meekojs.com/docs/api#ciclo-de-vida
 */
export function inject<T>(key: ContextKey<T>): T {
	for (let owner = activeOwner; owner; owner = owner.parent) {
		if (owner.context?.has(key)) return owner.context.get(key) as T
	}
	throw new Error(`Missing Meeko context${key.description ? `: ${key.description}` : ''}`)
}

/** Looks up optional context without creating a process-wide fallback. */
export function findContext<T>(key: ContextKey<T>): T | undefined {
	for (let owner = activeOwner; owner; owner = owner.parent) {
		if (owner.context?.has(key)) return owner.context.get(key) as T
	}
	return undefined
}

/** Receives a rejection from asynchronous work that an effect or cleanup returned by mistake. */
export type AsyncFailureReporter = (error: unknown, source: 'effect' | 'cleanup') => void

const asyncFailureReporterKey = createContext<AsyncFailureReporter>('asynchronous failure reporter')

/** Routes asynchronous effect and cleanup rejections from the active root to an observer. */
export function provideAsyncFailureReporter(reporter: AsyncFailureReporter): void {
	provide(asyncFailureReporterKey, reporter)
}

// Resolved while the owner context is still intact: the rejection arrives after
// a root may already have been disposed and its context cleared.
function asyncFailureReport(owner: Owner | undefined, source: 'effect' | 'cleanup', label: string): (error: unknown) => void {
	for (let current = owner; current; current = current.parent) {
		if (!current.context?.has(asyncFailureReporterKey)) continue
		const reporter = current.context.get(asyncFailureReporterKey) as AsyncFailureReporter
		return (error) =>
			observeCallback(
				() => reporter(error, source),
				(observerError) => logClientError(`${label}; its error observer failed`, observerError, error),
			)
	}
	return (error) => logClientError(label, error)
}

type SyncCleanupCallback<F extends () => unknown> = [Extract<ReturnType<F>, PromiseLike<unknown>>] extends [never] ? F : never

/** Guidance shared by the error and the development warning of `onCleanup` without a root. */
export const cleanupWithoutOwnerMessage = 'onCleanup() requires an active component root: call it synchronously in the component script, a composable it calls, an effect, onMounted or createRoot. After an await there is no active root: register the cleanup before the first await, or return it from onMounted or from an effect.'

/**
 * Whether the runtime runs in development: `import.meta.env.DEV` where a bundler defines it (Vite),
 * otherwise `NODE_ENV` other than `production`. Without either, it is not development.
 */
export function isDevelopment(): boolean {
	try {
		const env = (import.meta as { env?: { DEV?: unknown } }).env
		if (env && typeof env.DEV === 'boolean') return env.DEV
	} catch {
		/* `import.meta.env` may be a getter that throws in foreign hosts. */
	}
	const nodeEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.NODE_ENV
	return nodeEnv !== undefined && nodeEnv !== 'production'
}

/**
 * Registra la liberación síncrona de un recurso externo en el propietario activo:
 *
 * - en el script de un componente, en un composable que llama o en `onMounted`, en el componente,
 *   que la ejecuta al desmontarse o liberarse, también tras un render o una hidratación que fallan;
 * - dentro de un `effect` (desde `1.10`), en esa ejecución del efecto: se ejecuta antes de la
 *   siguiente ejecución y al detenerse el efecto;
 * - dentro de `createRoot`, en esa raíz.
 *
 * TypeScript y el runtime rechazan un callback que devuelve una promesa. Sin un propietario activo
 * (fuera de un componente o tras un `await`) lanza un error que indica qué usar y, en desarrollo,
 * lo avisa también por consola, porque en una función `async` ese error suele perderse.
 *
 * @param release Función síncrona que libera el recurso.
 * @throws {Error} Sin una raíz de componente activa.
 * @example
 * ```ts
 * // app/composables/now.ts
 * import { onCleanup, signal } from "@meekojs/meeko";
 * import type { ReadonlySignal } from "@meekojs/meeko";
 *
 * export function useNow(): ReadonlySignal<number> {
 *   const now = signal(Date.now());
 *   const timer = typeof window === "undefined" ? undefined : setInterval(() => { now.value = Date.now(); }, 1_000);
 *   onCleanup(() => clearInterval(timer));
 *   return now;
 * }
 * ```
 * @see https://meekojs.com/docs/api#reactividad
 */
export function onCleanup<const F extends () => unknown>(release: SyncCleanupCallback<F>): void {
	if (!activeOwner) {
		if (isDevelopment()) {
			try {
				console.warn(`[meeko] ${cleanupWithoutOwnerMessage}`)
			} catch {
				/* A broken console must not hide the error below. */
			}
		}
		throw new Error(cleanupWithoutOwnerMessage)
	}
	;(activeOwner.children ??= new Set()).add(release)
}

/** Throws the collected failures: the only one as is, several as an `AggregateError`. */
function throwFailures(failures: readonly unknown[], message: string): void {
	if (failures.length === 1) throw failures[0]
	if (failures.length > 1) throw new AggregateError(failures, message)
}

/**
 * Releases what an owner holds, in this order: its cleanups and child roots in registration order,
 * then its observers (and what their runs created). Every step runs even if an earlier one fails;
 * the failures are returned. The owner stays usable for new registrations.
 */
function releaseOwner(owner: Owner): unknown[] {
	const failures: unknown[] = []
	const children = owner.children
	if (children) {
		for (const child of [...children]) {
			children.delete(child)
			try {
				const result = child()
				if (mayBePromise(result) && observeReturnedPromise(result, asyncFailureReport(owner, 'cleanup', 'Meeko asynchronous cleanup rejected'))) {
					failures.push(new TypeError('Meeko cleanup callbacks must be synchronous'))
				}
			} catch (error) {
				failures.push(error)
			}
		}
	}
	if (owner.firstObserver) {
		const observers: EffectObserver[] = []
		for (let observer: EffectObserver | undefined = owner.firstObserver; observer; observer = observer.nextInOwner) observers.push(observer)
		for (const observer of observers) failures.push(...disposeObserver(observer))
		// The owner forgets every observer, also one created while the others were disposed.
		while (owner.firstObserver) unlinkObserver(owner, owner.firstObserver)
	}
	owner.context?.clear()
	return failures
}

/** Stops an observer for good and releases what its last run created. */
function disposeObserver(observer: Observer): unknown[] {
	observer.disposed = true
	pending.delete(observer)
	detach(observer)
	return observer.scope ? releaseOwner(observer.scope) : []
}

function detach(observer: Observer): void {
	const first = observer.dependency
	if (first) {
		first.subscribers?.delete(observer)
		observer.dependency = undefined
		const rest = observer.dependencies
		if (rest) {
			for (const dependency of rest) dependency.subscribers?.delete(observer)
			rest.length = 0
		}
	}
	if (observer.readSites) observer.readSites = undefined
}

/** Rounds that one observer may start in an update before it is taken for a cycle. */
const maxUpdateRounds = 1000
/** Rounds of a whole update. It cuts a cycle that creates its observers again on every lap, so none starts many. */
const maxTotalRounds = 100_000

/**
 * Runs the pending observers. In a dry render only the derived values follow a write: the effects of
 * what is mounted wait for {@link flushEffects}, since the regions they mount must be live and must not
 * take part in the discarded render. A derived value that fails there waits too, unless it succeeds later
 * in the same flush: an older effect may be about to release it.
 */
function flush(): void {
	if (flushing || batchDepth > 0) return
	flushing = true
	const dry = dryDepth > 0
	let postponed: Set<Observer> | undefined
	const failures: unknown[] = []
	try {
		// A round is a pass in creation order; going back to an older observer starts a new one. Many
		// rounds alone are no cycle: each row of a long list may wake an older observer of its own. In
		// a cycle the same observer starts rounds forever, so past the limit those starts are counted
		// by observer; until then an update pays only for the counter.
		let rounds = 0
		let lastId = Infinity
		let roundsByObserver: Map<Observer, number> | undefined
		for (let observer = pending.pop(); observer; observer = pending.pop()) {
			if (observer.id <= lastId && ++rounds > maxUpdateRounds) {
				const started = ((roundsByObserver ??= new Map()).get(observer) ?? 0) + 1
				if (started > maxUpdateRounds || rounds > maxTotalRounds) {
					pending.clear()
					failures.push(new Error(`Reactive update cycle exceeded ${started > maxUpdateRounds ? maxUpdateRounds : maxTotalRounds} iterations`))
					break
				}
				roundsByObserver.set(observer, started)
			}
			lastId = observer.id
			if (observer.disposed) continue
			if (dry && !observer.derived) {
				;(postponed ??= new Set()).add(observer)
				continue
			}
			try {
				observer.run()
				// Running it again, outside the preview, would give its readers a new object for nothing.
				postponed?.delete(observer)
			} catch (error) {
				if (dry) (postponed ??= new Set()).add(observer)
				else failures.push(error)
			}
		}
	} finally {
		flushing = false
		if (postponed) for (const observer of postponed) pending.add(observer)
	}
	if (failures.length === 1) throw failures[0]
	if (failures.length > 1) throw new AggregateError(failures, 'Meeko reactive observers failed')
}

/**
 * Crea un valor observable y editable. Las escrituras de un valor igual (`Object.is`) no notifican.
 * En el script de un componente, sus señales forman el estado que `renderWithState` transfiere y
 * que HMR conserva por nombre.
 *
 * @param initial Valor inicial.
 * @returns La señal.
 * @example
 * ```html
 * <script lang="ts">
 * import { signal } from "@meekojs/meeko";
 * const count = signal(0);
 * </script>
 * <template><button on:click="() => count.value++">{count.value}</button></template>
 * ```
 * @see https://meekojs.com/docs/api#reactividad
 */
export function signal<T>(initial: T): Signal<T> {
	return createSignal(initial, signalAccessors) as unknown as Signal<T>
}

/** Local writers of the signals of {@link interceptedSignal}, for {@link restoreSignal}. */
const localWriters = new WeakMap<object, (next: never) => void>()

/**
 * A writable signal whose writes go to `write` instead of changing its value, and the means to
 * change it: `commit` sets the value and `refresh` notifies its readers without changing it, so a
 * control that shows something else goes back to the value. A write of the same value does nothing.
 * A `defineModel` that follows a prop uses it. Internal.
 */
export function interceptedSignal<T>(initial: T, write: (next: T) => void): { readonly signal: Signal<T>; commit(next: T): void; refresh(): void } {
	const result = createSignal(initial, interceptedAccessors)
	const state = result[signalState]
	interceptedWrites.set(state, write as (next: never) => void)
	const refresh = (): void => {
		// Its readers run again though the value is the same: no value equals this one.
		preview?.seen.set(state, preview)
		notify(state)
	}
	const commit = (next: T): void => {
		if (commitSignal(state, next)) refresh()
	}
	localWriters.set(result, commit as (next: never) => void)
	return { signal: result as unknown as Signal<T>, commit, refresh }
}

/**
 * A writable signal that holds no value of its own: reading `value` runs `read` (so the reader
 * tracks whatever `read` reads) and writing it calls `write`. `model` and the HMR snapshot take it
 * for a signal. The lens of `useField(form, 'address.city')` over the signal of `address` uses it.
 * Internal.
 */
export function lensSignal<T>(read: () => T, write: (next: T) => void): Signal<T> {
	return createSignal(undefined, {
		get: read,
		set: write,
		enumerable: true,
		configurable: true,
	}) as unknown as Signal<T>
}

/**
 * Deriva un valor de otras señales, como `computed`, y además admite escrituras: asignar `value`
 * llama a `set`, que las reparte entre las señales de origen. Sirve para pasar a `model` un valor
 * compuesto de varios modelos (desde `2.0`).
 *
 * Las escrituras de `set` se agrupan en una sola notificación, como con `batch`, y lo que lee no se
 * registra en el observador activo. El valor sólo cambia si cambia lo que lee `get`. No forma parte
 * del estado transferido: se vuelve a calcular al hidratar y en HMR.
 *
 * @param get Función pura que lee señales.
 * @param set Función que recibe el valor asignado y escribe las señales de origen.
 * @returns Una señal escribible con el valor derivado.
 * @example
 * ```ts
 * import { signal, writableComputed } from "@meekojs/meeko";
 *
 * const from = signal("2026-01-01");
 * const to = signal("2026-01-31");
 * const range = writableComputed(
 *   () => ({ from: from.value, to: to.value }),
 *   (next) => {
 *     from.value = next.from;
 *     to.value = next.to;
 *   },
 * );
 * range.value = { from: "2026-02-01", to: "2026-02-28" }; // escribe from y to
 * ```
 * @see https://meekojs.com/docs/api#reactividad
 */
export function writableComputed<T>(get: () => T, set: (value: T) => void): Signal<T> {
	const result = createSignal(undefined, {
		get: readSignal,
		set: (next: T) => untrack(() => batch(() => set(next))),
		enumerable: true,
		configurable: true,
	})
	derive(result[signalState], get)
	// Its sources own the value: a state snapshot that restored it would write them twice.
	externalSignals.add(result)
	return result as unknown as Signal<T>
}

/**
 * Restores the value of a signal from a state snapshot. On an {@link interceptedSignal} it only
 * changes its value: restoring is not a write of the component, so nobody hears about it. Internal.
 */
export function restoreSignal(target: Signal<unknown>, value: unknown): void {
	const local = localWriters.get(target) as ((next: unknown) => void) | undefined
	if (local) local(value)
	else target.value = value
}

/**
 * The cleanups among `Result` that return a promise. A cleanup that only throws (`() => never`) is
 * not one: `never` is assignable to a promise, but the cleanup never returns.
 */
type AsyncCleanup<Result> = Result extends () => infer Returned ? ([Returned] extends [never] ? never : [Extract<Returned, PromiseLike<unknown>>] extends [never] ? never : Result) : never

/** Rejects an asynchronous effect, and one that returns an asynchronous cleanup. */
type SyncEffectCallback<F extends () => unknown> = [Extract<ReturnType<F>, PromiseLike<unknown>>] extends [never] ? ([AsyncCleanup<ReturnType<F>>] extends [never] ? F : never) : never

/**
 * Depth of renders whose output is discarded and that must not touch the browser: the render
 * that loads a client navigation's data before its commit, and the one that loads the data of a
 * component that mounts later. `effect` callbacks do not run there.
 */
let dryDepth = 0

/**
 * Runs `work` as a dry render: an `effect` created inside never runs and its stop does nothing;
 * `computed` still derives its value. The effects of what is already mounted that its writes wake
 * wait for `flushEffects`, which the caller runs after it. Internal to the framework's data loading.
 */
export function runDry<T>(work: () => T): T {
	dryDepth++
	try {
		return work()
	} finally {
		dryDepth--
	}
}

/** Runs the effects that the writes of a dry render left waiting. Internal. */
export function flushEffects(): void {
	flush()
}

/**
 * Runs `work` in a dry render with `change` applied, and then `undo`. Derived values follow the change.
 * An effect that only noticed it does not run: one stays waiting for `flushEffects` if something it
 * read no longer has the value it saw, whatever changed it. Internal.
 */
export function previewDry<T>(change: () => void, undo: () => void, work: () => T): T {
	const waiting = new Set(pending.heap.filter((observer) => observer.queued))
	const previous = preview
	const current: Preview = { seen: new Map(), waiting, firstId: nextObserverId }
	preview = current
	return finishWithCleanup(
		() => {
			change()
			return work()
		},
		() => {
			undo()
			preview = previous
			for (const observer of [...pending.heap]) if (!observer.derived && !waiting.has(observer) && !readsPreviewed(current, observer)) pending.delete(observer)
		},
	)
}

/** True inside `runDry`: a render whose output is discarded and must not touch the browser. Internal. */
export function isDryRender(): boolean {
	return dryDepth > 0
}

/**
 * Lo que puede devolver el callback de un {@link effect}: nada, o una limpieza síncrona que se
 * ejecuta antes de la siguiente ejecución y al detener el efecto (desde `1.10`).
 *
 * @example
 * ```ts
 * import { effect, signal } from "@meekojs/meeko";
 * import type { EffectResult } from "@meekojs/meeko";
 *
 * const delay = signal(1_000);
 * const tick = (): EffectResult => {
 *   const id = setInterval(() => console.log("tic"), delay.value);
 *   return () => clearInterval(id);
 * };
 * effect(tick);
 * ```
 * @see https://meekojs.com/docs/api#reactividad
 */
export type EffectResult = void | (() => void)

/**
 * Ejecuta `fn` ahora y cada vez que cambia una señal que leyó. Pertenece a la raíz activa y se
 * libera con ella. El callback debe ser síncrono: TypeScript y el runtime rechazan uno que devuelve
 * una promesa. En SSR sólo se ejecuta la primera vez.
 *
 * Desde `1.10` cada ejecución es propietaria de lo que registra: la función que devuelve `fn`, los
 * `onCleanup` que llama y los `effect`, `computed` y `createRoot` que crea se liberan antes de la
 * siguiente ejecución y al detener el efecto (con `stop`, o al liberar su componente o raíz). En
 * SSR la limpieza se ejecuta al terminar el render, cuando se libera la raíz.
 *
 * @param fn Callback síncrono que lee señales; puede devolver una limpieza síncrona.
 * @param source Ubicación de la expresión para DevTools; la añade el compilador en desarrollo.
 * @returns Una función que detiene el observador y ejecuta su última limpieza.
 * @throws {TypeError} Si `fn` devuelve una promesa.
 * @example
 * ```ts
 * import { effect, signal } from "@meekojs/meeko";
 *
 * const delay = signal(1_000);
 * const stop = effect(() => {
 *   const id = setInterval(() => console.log("tic"), delay.value);
 *   return () => clearInterval(id); // antes de cada nueva ejecución y al detenerlo
 * });
 * delay.value = 500; // limpia el intervalo de 1 s y crea uno de 500 ms
 * stop(); // limpia el último
 * ```
 * @see https://meekojs.com/docs/api#reactividad
 */
export function effect<const F extends () => unknown>(fn: SyncEffectCallback<F>, source?: EffectSource): () => void {
	if (dryDepth > 0) return () => {}
	return observe(fn, source, nextObserverId++, true)
}

/**
 * An effect whose callback's return value is ignored and whose runs own nothing: what it creates
 * belongs to the enclosing root, as `effect` did before `1.10`. The template bindings use it, since
 * they manage the regions they create across runs. Internal.
 */
export function bindingEffect(fn: () => unknown, source?: EffectSource): () => void {
	if (dryDepth > 0) return () => {}
	return observe(fn, source)
}

/**
 * Reserves a place in the update order for an effect created later. A region that hydrates its
 * content before creating its own effect takes its place first, so it still updates (and disposes
 * that content) before the content's own bindings run. Internal.
 */
export function reserveUpdateOrder(): number {
	return nextObserverId++
}

/** `effect` in a place reserved with {@link reserveUpdateOrder}. Internal. */
export function effectInOrder(order: number, fn: () => unknown, source?: EffectSource): () => void {
	if (dryDepth > 0) return () => {}
	return observe(fn, source, order)
}

/** Whether a callback returned something that may be a promise, which `observeReturnedPromise` checks. */
function mayBePromise(result: unknown): boolean {
	return result !== null && (typeof result === 'object' || typeof result === 'function')
}

/**
 * The observer of an `effect`, a binding or a `computed`. Its methods live on the prototype, so an
 * observer costs one object and the function that stops it.
 */
class EffectObserver implements Observer {
	queued = false
	dependency: SignalState | undefined = undefined
	dependencies: SignalState[] | undefined = undefined
	disposed = false
	readSites: Observer['readSites'] = undefined
	/** Its place among the observers of its owner (see {@link linkObserver}). */
	linked = false
	previousInOwner: EffectObserver | undefined = undefined
	nextInOwner: EffectObserver | undefined = undefined
	readonly id: number
	readonly scope: Owner | undefined
	private readonly fn: () => unknown
	/** The root it belongs to, active while it runs unless it has its own `scope`. */
	private readonly owner: Owner | undefined
	readonly derived: boolean

	constructor(id: number, fn: () => unknown, owner: Owner | undefined, scope: Owner | undefined, derived: boolean) {
		this.id = id
		this.fn = fn
		this.owner = owner
		this.scope = scope
		this.derived = derived
	}

	run(): void {
		detach(this)
		const scope = this.scope
		const owner = this.owner
		const failures = scope ? releaseOwner(scope) : []
		const previous = activeObserver
		const previousOwner = activeOwner
		// The observer that the signals read during this run subscribe.
		// eslint-disable-next-line @typescript-eslint/no-this-alias
		activeObserver = this
		activeOwner = scope ?? owner
		try {
			const result: unknown = this.fn()
			if (mayBePromise(result) && observeReturnedPromise(result, asyncFailureReport(owner, 'effect', 'Meeko asynchronous effect rejected'))) {
				failures.push(...this.stop())
				failures.push(new TypeError('Meeko effect callbacks must be synchronous'))
			} else if (scope && typeof result === 'function') {
				;(scope.children ??= new Set()).add(result as () => unknown)
			}
		} catch (error) {
			failures.push(error)
		} finally {
			activeObserver = previous
			activeOwner = previousOwner
		}
		// Stopped during its own run: what the run registered afterwards is released now.
		if (scope && this.disposed) failures.push(...releaseOwner(scope))
		throwFailures(failures, 'Meeko effect and its cleanup failed')
	}

	/** Leaves its root and stops for good; returns the failures of what it released. */
	stop(): unknown[] {
		if (this.owner) unlinkObserver(this.owner, this)
		return disposeObserver(this)
	}
}

function observe(fn: () => unknown, source?: EffectSource, order = nextObserverId++, scoped = false, derived = false): () => void {
	const owner = activeOwner
	// One owner per effect, reused by every run: released before the next one and when it stops.
	const observer = new EffectObserver(order, fn, owner, scoped ? createOwner(owner) : undefined, derived)
	if (source) effectSources.set(observer, { owner, source })
	if (owner) linkObserver(owner, observer)
	try {
		observer.run()
	} catch (error) {
		const failures = observer.stop()
		if (failures.length > 0) throw new AggregateError([error, ...failures], 'Meeko effect setup and cleanup failed', { cause: error })
		throw error
	}
	return () => throwFailures(observer.stop(), 'Meeko effect cleanup failed')
}

/** Identidad opaca de la raíz reactiva activa; permite aislar instancias anidadas. */
export function currentEffectOwner(): object | undefined {
	return activeOwner
}

/**
 * Makes `owner` (from `currentEffectOwner`) the active root, without a tracking observer, until
 * the returned function restores the previous ones. A browser continuation of a component uses
 * it to resume its root after each `await`. Internal to compiled components.
 */
export function switchOwner(owner: object | undefined): () => void {
	const previousOwner = activeOwner
	const previousObserver = activeObserver
	activeOwner = owner as Owner | undefined
	activeObserver = undefined
	return () => {
		activeOwner = previousOwner
		activeObserver = previousObserver
	}
}

/** Captures the parent of a component root for a later HMR replacement. */
export function captureParentOwner(): <T>(work: () => T) => T {
	const parent = activeOwner?.parent
	return <T>(work: () => T): T => {
		const previous = activeOwner
		activeOwner = parent
		try {
			return work()
		} finally {
			activeOwner = previous
		}
	}
}

/**
 * Atribuye a `source` las señales que lee `read` dentro del observador activo.
 * El compilador sólo lo emite en desarrollo; fuera de un observador ejecuta `read` sin coste añadido.
 */
export function trackReadSite<T>(source: EffectSource, read: () => T): T {
	const outer = activeObserver
	if (!outer) return read()
	const probe: Observer = { id: nextObserverId++, queued: false, run() {}, dependency: undefined, dependencies: undefined, disposed: false, derived: false, readSites: undefined, scope: undefined }
	activeObserver = probe
	try {
		return read()
	} finally {
		activeObserver = outer
		const signals = probe.dependency ? [probe.dependency, ...(probe.dependencies ?? [])] : []
		if (!outer.disposed) {
			const sites = (outer.readSites ??= { owner: activeOwner, bySignal: new Map() })
			for (const dependency of signals) {
				dependency.subscribers?.delete(probe)
				track(outer, dependency)
				const list = sites.bySignal.get(dependency)
				if (!list) sites.bySignal.set(dependency, [source])
				else if (!list.includes(source)) list.push(source)
			}
		} else {
			for (const dependency of signals) dependency.subscribers?.delete(probe)
		}
	}
}

/** Crea una vez una lectura atribuida a `source`; el compilador la usa con `computed` en desarrollo. */
export function withReadSite<A extends unknown[], T>(source: EffectSource, read: (...args: A) => T): (...args: A) => T {
	return function (this: unknown, ...args: A): T {
		return trackReadSite(source, () => read.apply(this, args))
	}
}

/** Devuelve las expresiones actualmente dependientes de una señal en una raíz. */
export function signalReadSites(value: Signal<unknown>, owner: object | undefined): EffectSource[] {
	if (!owner || !isWritableSignal(value)) return []
	const sites = new Map<string, EffectSource>()
	const add = (source: EffectSource): void => {
		const key = `${source.file}\u0000${source.line}\u0000${source.column}\u0000${source.kind}\u0000${source.expression}\u0000${source.name ?? ''}`
		if (!sites.has(key)) sites.set(key, source)
	}
	const internal = (value as unknown as SignalObject)[signalState]
	for (const observer of internal.subscribers ?? []) {
		if (observer.disposed) continue
		const metadata = effectSources.get(observer)
		if (metadata?.owner === owner) add(metadata.source)
		if (observer.readSites?.owner === owner) for (const source of observer.readSites.bySignal.get(internal) ?? []) add(source)
	}
	return [...sites.values()]
}

/**
 * Deriva un valor de otras señales y lo recalcula cuando cambian. Es de sólo lectura (desde `1.7`,
 * asignar `value` lanza un `TypeError`, como en las props) y no forma parte del estado transferido:
 * se vuelve a calcular al hidratar y en HMR.
 *
 * @param fn Función pura que lee señales.
 * @returns Una señal de sólo lectura con el valor derivado.
 * @example
 * ```ts
 * import { computed, signal } from "@meekojs/meeko";
 *
 * const items = signal([{ price: 3 }, { price: 4 }]);
 * const total = computed(() => items.value.reduce((sum, item) => sum + item.price, 0));
 * total.value; // 7
 * ```
 * @see https://meekojs.com/docs/api#reactividad
 */
export function computed<T>(fn: () => T): ReadonlySignal<T> {
	const result = createSignal(undefined, computedAccessors)
	derivedSignals.add(result)
	derive(result[signalState], fn)
	return result as unknown as ReadonlySignal<T>
}

/** Keeps `state` equal to what `read` returns. Without side effects, it also works in a dry render. */
function derive(state: SignalState, read: () => unknown): void {
	const update = (): void => {
		const next = read()
		if (commitSignal(state, preview ? previewedValue(preview, activeObserver!, state, next) : next)) notify(state)
	}
	observe(update, undefined, nextObserverId++, false, true)
}

/**
 * Agrupa varias escrituras en una sola ronda de notificaciones, al terminar `fn`. Si fallan `fn` y
 * algún observador, se conservan ambas causas.
 *
 * @param fn Función que escribe señales.
 * @returns El resultado de `fn`.
 * @example
 * ```ts
 * import { batch, effect, signal } from "@meekojs/meeko";
 *
 * const first = signal("Ada");
 * const last = signal("Lovelace");
 * effect(() => console.log(`${first.value} ${last.value}`));
 * batch(() => {
 *   first.value = "Grace";
 *   last.value = "Hopper";
 * }); // un solo log: "Grace Hopper"
 * ```
 * @see https://meekojs.com/docs/api#reactividad
 */
export function batch<T>(fn: () => T): T {
	batchDepth++
	return finishWithCleanup(fn, () => {
		batchDepth--
		flush()
	})
}

/**
 * Ejecuta `fn` leyendo señales sin registrarlas como dependencias del observador activo.
 *
 * @param fn Función que lee señales.
 * @returns El resultado de `fn`.
 * @example
 * ```ts
 * import { effect, signal, untrack } from "@meekojs/meeko";
 *
 * const query = signal("");
 * const page = signal(1);
 * // Sólo se repite al cambiar query; page se lee sin suscribirse.
 * effect(() => console.log(query.value, untrack(() => page.value)));
 * ```
 * @see https://meekojs.com/docs/api#reactividad
 */
export function untrack<T>(fn: () => T): T {
	const previous = activeObserver
	activeObserver = undefined
	try {
		return fn()
	} finally {
		activeObserver = previous
	}
}

/**
 * Crea una raíz reactiva: los efectos, limpiezas y valores de contexto creados dentro de `fn`
 * pertenecen a ella y se liberan al llamar a `dispose`. Los fallos de varias limpiezas se agrupan
 * en un `AggregateError`.
 *
 * @param fn Función que recibe `dispose`.
 * @returns El resultado de `fn`.
 * @example
 * ```ts
 * import { createRoot, effect, signal } from "@meekojs/meeko";
 *
 * const count = signal(0);
 * const dispose = createRoot((dispose) => {
 *   effect(() => console.log(count.value));
 *   return dispose;
 * });
 * dispose(); // detiene el efecto
 * ```
 * @see https://meekojs.com/docs/api#reactividad
 */
export function createRoot<T>(fn: (dispose: () => void) => T): T {
	return createRootWithContext(activeOwner, fn)
}

/**
 * `createRoot` that looks its contexts up from `context` (an owner, from `currentEffectOwner`), if
 * that one descends from the active root: the active root still releases it. The content of a
 * `<snippet>` belongs to the component that wrote it and sees what the one that renders it provides.
 */
export function createRootWithContext<T>(context: object | undefined, fn: (dispose: () => void) => T): T {
	const parent = activeOwner
	const owner = createOwner(descendsFrom(context as Owner | undefined, parent) ? (context as Owner) : parent)
	activeOwner = owner
	const dispose = () => {
		const failures = releaseOwner(owner)
		parent?.children?.delete(dispose)
		throwFailures(failures, 'Meeko root cleanup failed')
	}
	if (parent) (parent.children ??= new Set()).add(dispose)
	try {
		return fn(dispose)
	} catch (error) {
		try {
			dispose()
		} catch (cleanupError) {
			throw new AggregateError([error, cleanupError], 'Meeko root setup and cleanup failed', { cause: cleanupError })
		}
		throw error
	} finally {
		activeOwner = parent
	}
}

/** Runs cleanup on either outcome without losing an earlier failure. */
export function finishWithCleanup<T>(work: () => T, cleanup: () => void): T {
	let failed = false
	let failure: unknown
	let value!: T
	try {
		value = work()
	} catch (error) {
		failed = true
		failure = error
	}
	try {
		cleanup()
	} catch (error) {
		if (failed) throw new AggregateError([failure, error], 'Meeko work and cleanup failed', { cause: error })
		throw error
	}
	if (failed) throw failure
	return value
}
