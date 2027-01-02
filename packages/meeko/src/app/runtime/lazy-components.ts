import type { Component } from './renderer'

import { loadComponentModule } from './document-load'
import { canSuspendLate, countLoaded, suspend, waitedLoads } from './suspense'

/** A `.meeko` module as the loaders of `defineLazyComponents` give it, with what Meeko reads of any component. */
type LoadedModule = Component<object> & { readonly hydrate?: unknown; readonly css?: unknown; readonly hasDataAwait?: unknown; readonly __meekoChildren?: unknown; readonly __meekoReactiveProps?: unknown }

/**
 * Cargadores de {@link defineLazyComponents}: por clave, una función con el `import()` de un `.meeko`.
 *
 * @since 2.19.0
 * @example
 * ```ts
 * import type { LazyComponentLoaders } from "@meekojs/meeko/framework";
 *
 * const loaders: LazyComponentLoaders = { classic: () => import("./classic/Home.meeko") };
 * ```
 */
export type LazyComponentLoaders = Readonly<Record<string, () => Promise<Component<never>>>>

/**
 * Registro que devuelve {@link defineLazyComponents}: por clave, el componente con sus props,
 * eventos y snippets, como si se hubiera importado con `import * as`.
 *
 * @typeParam Loaders Tipo de los cargadores.
 * @since 2.19.0
 * @example
 * ```ts
 * import type { LazyComponents } from "@meekojs/meeko/framework";
 *
 * type Homes = LazyComponents<{ classic: () => Promise<typeof import("./classic/Home.meeko")> }>;
 * ```
 */
export type LazyComponents<Loaders extends LazyComponentLoaders> = { readonly [Key in keyof Loaders]: Awaited<ReturnType<Loaders[Key]>> }

/** One attempt to load a module. Its failure belongs to those who waited for it: whoever asks later starts another. */
interface LazyLoad {
	/** Settles with the attempt, and never rejects. */
	readonly done: Promise<void>
	failure?: { readonly error: unknown }
}

/** The module of one file, which every registry of the browser that lists it shares. */
interface LazyModule {
	load: () => Promise<unknown>
	/** Project path of the file, such as `/app/homes/Classic.meeko`; only code that Vite compiled has it. */
	id?: string
	module?: LoadedModule
	/** The last attempt: without a failure nor `module`, it is in progress. */
	last?: LazyLoad
}

/** One key of a registry. `state` is replaced when another registry already knows the same file. */
interface LazyEntry {
	readonly label: string
	state: LazyModule
}

/** The entries of each registry, for {@link identifyLazyComponents}. */
const registries = new WeakMap<object, ReadonlyMap<string, LazyEntry>>()

/** In the browser, the modules by ID: hydration loads those of the document before anything renders. */
const known = new Map<string, LazyModule>()

/** IDs of the components that the current server render uses; see {@link collectLazyComponents}. */
let rendered: Set<string> | undefined

/** @internal Runs a synchronous server render and adds to `ids` the lazy components it renders. */
export function collectLazyComponents<T>(ids: Set<string>, render: () => T): T {
	const previous = rendered
	rendered = ids
	try {
		return render()
	} finally {
		rendered = previous
	}
}

/** Why the document cannot name a component, so that the browser would hydrate without it. */
const undeclared = 'el build no conoce su archivo. Declara defineLazyComponents en una constante del primer nivel de un script o de un módulo del proyecto, con un import() literal por clave'

/** Starts to load the module, or joins the attempt in progress. */
function start(state: LazyModule): LazyLoad {
	if (state.last && !state.last.failure) return state.last
	const attempt: LazyLoad = {
		done: loadComponentModule(state.load).then(
			(module) => {
				if (typeof (module as Partial<LoadedModule> | undefined)?.renderToString === 'function') state.module = module as LoadedModule
				else attempt.failure = { error: new TypeError(`defineLazyComponents: ${state.id ?? 'the module'} is not a .meeko component`) }
			},
			(error: unknown) => void (attempt.failure = { error }),
		),
	}
	return (state.last = attempt)
}

/** The module of a component that renders now; without it, the render waits as with a data `await`. */
function read({ label, state }: LazyEntry): LoadedModule {
	if (!state.module) {
		const waited = waitedLoads()
		// A render that cannot wait, such as the one that commits what the passes prepared, gets the last failure.
		const attempt = waited ? (waited.get(state) as LazyLoad | undefined) : canSuspendLate() ? undefined : state.last
		if (attempt?.failure) throw attempt.failure.error
		const next = start(state)
		waited?.set(state, next)
		suspend(next.done, label)
	}
	countLoaded()
	if (rendered) {
		if (state.id === undefined) throw new Error(`${label}: ${undeclared}`)
		rendered.add(state.id)
	}
	return state.module
}

/**
 * The component of one key. It keeps its identity while its module loads, and gives what that
 * module exports once it has: `bindComponent` and the SSR document read it like any other.
 */
function lazyComponent(entry: LazyEntry): object {
	const component = {
		renderToString: (...args: Parameters<LoadedModule['renderToString']>) => read(entry).renderToString(...args),
		renderWithState: (...args: Parameters<LoadedModule['renderWithState']>) => read(entry).renderWithState(...args),
		hydrateScope: (...args: Parameters<LoadedModule['hydrateScope']>) => {
			if (!entry.state.module) throw new Error(`${entry.label} no se cargó antes de hidratar: ${undeclared}`)
			return entry.state.module.hydrateScope(...args)
		},
	}
	for (const name of ['hydrate', 'css', 'hasDataAwait', '__meekoChildren', '__meekoReactiveProps'] as const) {
		Object.defineProperty(component, name, { get: () => entry.state.module?.[name], enumerable: true })
	}
	return Object.freeze(component)
}

/** Names that the language itself looks up in any object, such as `await` and `JSON.stringify`: they are never a missing key. */
const probedNames: ReadonlySet<string> = new Set(['then', 'toJSON'])

/**
 * Registro de componentes `.meeko` que se eligen por una clave, para pintarlos con
 * `<component is="HOMES[clave]">`. El HTML del servidor lleva el elegido y el navegador sólo
 * descarga el código de ese, que el documento precarga e hidrata sin saltos. Si la clave cambia en
 * el navegador, se carga entonces el componente nuevo; mientras llega, su hueco está vacío, y
 * `<MeekoBoundary>` puede mostrar ahí un estado de carga. Una navegación lo espera antes de cambiar
 * de página.
 *
 * Decláralo en una constante del primer nivel de un `<script>` o de un módulo de `app/`, con un
 * `() => import("./Archivo.meeko")` literal por clave: el build lo necesita para saber qué archivos
 * son. Leer una clave que no existe lanza un error con las que hay; compruébala antes con
 * `clave in HOMES` si viene de fuera.
 *
 * @typeParam Loaders Tipo de los cargadores, que se infiere.
 * @param loaders Por clave, la función que importa el componente.
 * @returns El registro: por clave, el componente.
 * @throws {Error} Al leer una clave que no está en el registro.
 * @since 2.19.0
 * @example
 * ```html
 * <script lang="ts">
 * const HOMES = defineLazyComponents({
 *   classic: () => import("../homes/Classic.meeko"),
 *   bold: () => import("../homes/Bold.meeko"),
 * });
 * const props = defineProps<{ data: { design: keyof typeof HOMES; name: string } }>();
 * </script>
 * <template><component is="HOMES[props.data.design]" bind:name="props.data.name" /></template>
 * ```
 * @see https://meekojs.com/docs/framework
 */
export function defineLazyComponents<const Loaders extends LazyComponentLoaders>(loaders: Loaders): LazyComponents<Loaders> {
	const entries = new Map<string, LazyEntry>()
	const components = Object.create(null) as Record<string, object>
	for (const [key, load] of Object.entries(loaders)) {
		if (typeof load !== 'function') throw new TypeError(`defineLazyComponents: ${JSON.stringify(key)} must be a function that imports a component`)
		const entry: LazyEntry = { label: `defineLazyComponents[${JSON.stringify(key)}]`, state: { load } }
		entries.set(key, entry)
		components[key] = lazyComponent(entry)
	}
	const registry = new Proxy(Object.freeze(components), {
		get(target, key) {
			if (typeof key !== 'string' || key in target || probedNames.has(key)) return Reflect.get(target, key)
			throw new Error(
				`defineLazyComponents: no existe la clave ${JSON.stringify(key)}; las del registro son ${Object.keys(target)
					.map((name) => JSON.stringify(name))
					.join(', ')}`,
			)
		},
	})
	registries.set(registry, entries)
	return registry as LazyComponents<Loaders>
}

/**
 * @internal Gives each key of a registry the project path of its file. The Vite plugin writes this
 * call after the declaration: the server names with it the components of a document, and the browser
 * finds their loaders before hydrating. Evaluating a module again (HMR) keeps in the browser what it
 * had loaded; the server always loads the current version.
 */
export function identifyLazyComponents(registry: object, ids: Readonly<Record<string, string>>): void {
	for (const [key, entry] of registries.get(registry) ?? []) {
		const id = ids[key]
		if (id === undefined) continue
		entry.state.id = id
		if (typeof document === 'undefined') continue
		const state = known.get(id)
		if (state) {
			state.load = entry.state.load
			entry.state = state
		} else known.set(id, entry.state)
	}
}

/** Loads the component of `id` if a registry already evaluated lists it. */
export async function loadLazyComponent(id: string): Promise<void> {
	const state = known.get(id)
	if (!state || state.module) return
	const attempt = start(state)
	await attempt.done
	if (attempt.failure) throw attempt.failure.error
}

/**
 * Loads the components that the server rendered, before hydrating them. The registry of a component
 * inside another lazy one only exists once the outer module has run: each round loads those found.
 */
export async function loadLazyComponents(ids: readonly string[], load: (id: string) => Promise<void> = loadLazyComponent): Promise<void> {
	let pending = ids
	while (pending.length) {
		const found = pending.filter((id) => known.has(id))
		if (!found.length) return
		await Promise.all(found.map((id) => load(id)))
		pending = pending.filter((id) => !found.includes(id))
	}
}
