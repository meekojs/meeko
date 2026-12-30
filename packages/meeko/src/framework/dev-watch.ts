import { statSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'

import { builtinComponentModules, linkComponentModule } from '../compiler'
import { extractLayoutPages } from './layout-pages'

/**
 * Files whose addition or removal changes what Meeko discovers: routes,
 * layouts, error pages, route middleware, app plugins and the server API, RPC,
 * Socket, task and middleware modules. Paths are relative to a source root, with `/`.
 */
const discoveryPath = /^(?:app\/(?:pages|layouts|middleware|plugins)\/|app\/(?:app|error)\.meeko$|server\/(?:api|rpc|socket|tasks|middleware)\/)/

/** Whether `file` is a discovery input of one of `sourceRoots` (the project and its layers or modules). */
export function isDiscoverySource(file: string, sourceRoots: readonly string[]): boolean {
	return sourceRoots.some((root) => {
		const path = relative(root, file).replaceAll('\\', '/')
		return !path.startsWith('../') && path !== '..' && discoveryPath.test(path)
	})
}

/** Whether a `.meeko` file belongs to a configured component directory (including external module dirs). */
export function isComponentSource(file: string, directories: readonly string[]): boolean {
	if (!file.endsWith('.meeko')) return false
	return directories.some((directory) => {
		const path = relative(directory, file)
		return path !== '' && path !== '..' && !path.startsWith('../') && !path.startsWith('..\\') && !isAbsolute(path)
	})
}

/**
 * Whether `file` holds route options that discovery reads without running them: a page (its
 * `<script server>`), a `*.route.ts` sidecar or a `+group.ts` under `app/pages` of a source root,
 * or (since 1.6) a route middleware of `app/middleware`, whose `{ global }` discovery reads. Editing
 * one may change `render`, the layout or the middleware of routes.
 */
export function isRouteOptionsSource(file: string, sourceRoots: readonly string[]): boolean {
	return sourceRoots.some((root) => {
		const path = relative(root, file).replaceAll('\\', '/')
		if (path.startsWith('app/middleware/')) return path.endsWith('.ts')
		return path.startsWith('app/pages/') && (path.endsWith('.meeko') || path.endsWith('.route.ts') || path.endsWith('/+group.ts'))
	})
}

/**
 * Whether `file` is a layout of `app/layouts` of a source root, whose `defineLayout({ pages })`
 * (since 1.15) discovery reads: editing it may change the layout of the pages it claims.
 */
export function isLayoutClaimSource(file: string, sourceRoots: readonly string[]): boolean {
	return sourceRoots.some((root) => {
		const path = relative(root, file).replaceAll('\\', '/')
		return path.startsWith('app/layouts/') && path.endsWith('.meeko')
	})
}

/**
 * What discovery reads of a layout of `app/layouts`: the patterns of its `defineLayout`, or the
 * error that reading them gives. Comparing it before and after an edit tells whether the routes
 * need to be discovered again.
 */
export function layoutClaimKey(file: string, source: string): string {
	try {
		return JSON.stringify(extractLayoutPages(file, source)?.map((pattern) => pattern.text) ?? null)
	} catch (error) {
		return `error: ${error instanceof Error ? error.message : String(error)}`
	}
}

/**
 * Whether `file` is one of the files that the modules read in their setup (`addWatchFile`), or lies
 * in one of their folders: `meeko dev` runs the modules again when one changes.
 */
export function isModuleWatchSource(file: string, watchFiles: readonly string[]): boolean {
	const changed = hotFileKey(resolve(file))
	return watchFiles.some((entry) => {
		const watched = hotFileKey(resolve(entry))
		return changed === watched || changed.startsWith(watched.endsWith('/') ? watched : `${watched}/`)
	})
}

/** What {@link reachesEagerModule} reads of a Vite module node. */
export interface HotModuleNode {
	readonly file: string | null
	readonly isSelfAccepting?: boolean | undefined
	readonly importers: ReadonlySet<HotModuleNode>
	readonly acceptedHmrDeps: ReadonlySet<HotModuleNode>
}

/** Comparable form of a file path: `/` separators, and no case on Windows. */
export function hotFileKey(file: string): string {
	const path = file.replaceAll('\\', '/')
	return process.platform === 'win32' ? path.toLowerCase() : path
}

/**
 * Whether an edit of `modules` reaches one of the `eager` files (keys of {@link hotFileKey}) through
 * importers that do not take the update themselves. A module that accepts its own update (a
 * component) or an importer that accepts it stops the walk: Vite replaces that module in place.
 * The development app keeps the modules its entry imports statically (`server/runtime.ts` and the
 * plugins) from when it was created; an edit that reaches them must rebuild it, as the browser
 * reloads. Otherwise a plugin went on providing a `createContext` key that the pages, evaluated
 * again, no longer read: `Missing Meeko context`.
 */
export function reachesEagerModule(modules: Iterable<HotModuleNode>, eager: ReadonlySet<string>): boolean {
	if (!eager.size) return false
	const seen = new Set<HotModuleNode>()
	const pending = [...modules]
	for (let node = pending.pop(); node; node = pending.pop()) {
		if (seen.has(node)) continue
		seen.add(node)
		if (node.file && eager.has(hotFileKey(node.file))) return true
		if (node.isSelfAccepting) continue
		for (const importer of node.importers) if (!importer.acceptedHmrDeps.has(node)) pending.push(importer)
	}
	return false
}

/**
 * Whether `file` is a script of a Meeko module (under one of its `directories`: the folders of its
 * entry, plugins, autoimports and components). Its edit reloads the browser, as one of `app/utils`
 * or `app/plugins` of the project does, instead of updating the components that import it: a
 * package rebuilt by its own tooling rewrites many files at once, and a component update applied
 * while a later file of the same rebuild changed imported a second evaluation of a module that a
 * plugin had already read (a `createContext` key: `Missing Meeko context`).
 */
export function isModuleScript(file: string, directories: readonly string[]): boolean {
	if (!/\.[cm]?[jt]sx?$/.test(file) || /\.d\.[cm]?ts$/.test(file)) return false
	const key = hotFileKey(file)
	return directories.some((directory) => key.startsWith(`${hotFileKey(directory).replace(/\/$/, '')}/`))
}

/** What {@link invalidateDevModules} reads of a Vite module node. */
export interface DevModuleNode {
	readonly file: string | null
	readonly importedModules: ReadonlySet<DevModuleNode>
}

/** What {@link invalidateDevModules} uses of a Vite module graph. */
export interface DevModuleGraph<Node extends DevModuleNode = DevModuleNode> {
	readonly idToModuleMap: ReadonlyMap<string, Node>
	invalidateModule(module: Node, seen?: Set<Node>, timestamp?: number): void
	invalidateAll(): void
}

/** What {@link invalidateDevModules} uses of a Vite development server. */
export interface DevModuleServer {
	/** The graph of every environment, which `invalidateAll` invalidates at once. */
	readonly moduleGraph: { invalidateAll(): void }
	readonly environments?: { readonly client: { readonly moduleGraph: DevModuleGraph }; readonly ssr?: { readonly moduleGraph: DevModuleGraph } }
}

/**
 * Per server module graph, the eager files (keys of {@link hotFileKey}) whose evaluations the
 * development app keeps. Keyed by the graph, not the server: Vite hands its plugins a proxy of the
 * server, and a restart replaces the graph, after which the app is built again and registers anew.
 */
const keptServerModules = new WeakMap<object, ReadonlySet<string>>()

/**
 * Tells {@link invalidateDevModules} which files the development app imported when it was created
 * from the server module `graph` (`server/runtime.ts` and the server and universal plugins, as
 * {@link hotFileKey}s). Each new app registers its own.
 */
export function keepServerModules(graph: object, files: ReadonlySet<string>): void {
	keptServerModules.set(graph, files)
}

/** Per server module graph, what {@link onServerGraphReset} runs on its `invalidateAll`. */
const graphResetListeners = new WeakMap<object, () => boolean>()

/**
 * Runs `listener` on every `invalidateAll()` of the server module `graph`. Vite invalidates every
 * module of every environment on its own, without a hot update that reaches the Meeko plugins:
 * when a `tsconfig.json` is added, edited or removed anywhere under the root, or when the
 * dependency optimizer reloads. The pages then evaluate again the modules that the development app
 * keeps ({@link keepServerModules}), and a `createContext` key that a plugin provides would no
 * longer be the one they read (`Missing Meeko context`), so the app must be built again.
 *
 * When `listener` returns `true` it takes the invalidation over: the graph stays as it is until
 * the listener invalidates it itself (the development app does so before it is built again, once
 * the requests in flight finish). A request that the current app was rendering would otherwise
 * import its page from the invalidated graph, a new evaluation of the key, while the app's plugins
 * provide the previous one. When it returns `false` the graph is invalidated at once. The method is
 * wrapped once per graph; a later call replaces the listener.
 */
export function onServerGraphReset(graph: { invalidateAll(): void }, listener: () => boolean): void {
	const wrapped = graphResetListeners.has(graph)
	graphResetListeners.set(graph, listener)
	if (wrapped) return
	const invalidateAll = graph.invalidateAll.bind(graph)
	graph.invalidateAll = () => {
		if (!graphResetListeners.get(graph)?.()) invalidateAll()
	}
}

/**
 * Invalidates the modules of a development server before a full reload: every module of the
 * browser, and every server module except the eager files registered with {@link keepServerModules}
 * and what they import. The app keeps their evaluations until it is built again; the pages, which
 * load per request, would otherwise evaluate them a second time, and a `createContext` key that a
 * plugin provides would no longer be the one they read (`Missing Meeko context`). An edit of one
 * of them rebuilds the app instead ({@link reachesEagerModule}), which starts from a clean graph.
 */
export function invalidateDevModules(server: DevModuleServer): void {
	const { environments } = server
	const graph = environments?.ssr?.moduleGraph
	const eager = graph && keptServerModules.get(graph)
	// Without a development app (a Vite project that uses the Meeko plugin alone), everything goes.
	if (!environments || !graph || !eager?.size) {
		server.moduleGraph.invalidateAll()
		return
	}
	environments.client.moduleGraph.invalidateAll()
	// What an eager module imports is kept too: a module outside this set is imported by none of them,
	// so invalidating it, and its importers with it, never reaches the set.
	const kept = new Set<DevModuleNode>()
	const pending = [...graph.idToModuleMap.values()].filter((node) => node.file && eager.has(hotFileKey(node.file)))
	for (let node = pending.pop(); node; node = pending.pop()) {
		if (kept.has(node)) continue
		kept.add(node)
		pending.push(...node.importedModules)
	}
	const seen = new Set<DevModuleNode>()
	const timestamp = Date.now()
	for (const node of graph.idToModuleMap.values()) if (!kept.has(node)) graph.invalidateModule(node, seen, timestamp)
}

/**
 * What a route manifest says about each route's render, layouts and named middleware (isomorphic
 * and server), and which route middleware is global, to compare two discoveries.
 */
export function routeOptionsKey(
	routes: readonly {
		readonly id: string
		readonly layouts: readonly string[]
		readonly render?: string
		readonly layout?: unknown
		readonly middleware?: readonly string[]
		readonly serverMiddleware?: readonly string[]
	}[],
	globalMiddleware: readonly string[] = [],
): string {
	return JSON.stringify([routes.map((route) => [route.id, route.layouts, route.render ?? null, route.layout ?? null, route.middleware ?? null, route.serverMiddleware ?? null]), globalMiddleware])
}

/**
 * Whether the dev watcher skips `file`: everything under a `.meeko` directory of
 * `root` except `.meeko/generated`, the entries Vite serves. `meeko check`, the
 * language server, type generation and builds rewrite the rest while `meeko dev`
 * runs, and a stale build output can hold thousands of files; watching them
 * would reload the browser on every check and slow the server start.
 *
 * The rule applies to the path relative to `root`, so a project that itself
 * lives under some `.meeko` directory keeps its own sources watched. Paths
 * outside `root` are never skipped.
 */
export function isDevWatchIgnored(file: string, root: string): boolean {
	const path = relative(root, file).replaceAll('\\', '/')
	if (path === '..' || path.startsWith('../') || isAbsolute(path)) return false
	const segments = path.split('/').filter(Boolean)
	for (let index = 0; index < segments.length - 1; index++) {
		if (segments[index] === '.meeko' && segments[index + 1] !== 'generated') return true
	}
	return false
}

/** The app `meeko dev` serves and the triggers that replace it; see {@link createDevAppReloader}. */
export interface DevAppReloader<T> {
	/** The app that answers the next request; pending while its replacement is built. */
	readonly current: Promise<T>
	/**
	 * Runs `run` with the app once no replacement is pending, and counts it as in flight until it
	 * settles: a restart lets it finish on the module runner it started on before closing that runner.
	 */
	use<R>(run: (app: T) => Promise<R>): Promise<R>
	/**
	 * Replaces the app after a discovery change or a reset of the server module graph. Changes within
	 * the coalescing delay make one replacement. Requests wait from this call on, and the replacement
	 * waits for the requests in flight (up to the drain timeout): it invalidates the server modules
	 * that those requests, rendered by the previous app, still import.
	 */
	rebuild(): void
	/**
	 * Runs the Vite restart `start` once the requests and the replacement in flight have finished
	 * (or after the drain timeout), and replaces the app once the restart settles, resolved or
	 * rejected. Requests wait from this call on: the restart closes the module runner the current
	 * app loads its modules through. Resolves or rejects as `start` does.
	 */
	restart<R>(start: () => Promise<R>): Promise<R>
}

/**
 * Serializes the replacements of the development app. One replacement is pending at a
 * time: a discovery change and a restart that coincide build a single app, after the restart.
 * `replace` builds the next app from the previous one and resolves to the app that serves
 * from then on; it must not reject (it returns the previous app when the new one fails).
 * `superseded()` tells it whether a restart began while it was building: the app is then built
 * again after that restart, so a failure of this one needs no report.
 *
 * A restart closes the module runner of the old Vite server. A request or a replacement that
 * started before it still loads modules through that runner ("transport was disconnected",
 * "module runner has been closed"), so the restart waits for them, up to `drainTimeout`
 * milliseconds; requests that arrive meanwhile wait for the app built after the restart. A
 * replacement waits for the requests in flight too, up to the same timeout, before `replace`
 * runs: it invalidates the server modules, and a request of the previous app that imported its
 * page afterwards would evaluate a `createContext` key again (`Missing Meeko context`).
 */
export function createDevAppReloader<T>(initial: T, replace: (prior: T, superseded: () => boolean) => Promise<T>, delay = 25, drainTimeout = 5_000): DevAppReloader<T> {
	let current: Promise<T> = Promise.resolve(initial)
	let queued = false
	/** Every Vite restart in flight, settled together. */
	let restarting: Promise<unknown> | undefined
	/** Restarts begun so far, to tell a replacement that one began while it was building. */
	let restarts = 0
	/** Requests and the replacement running on the module runner of the current Vite server. */
	let active = 0
	const idle = new Set<() => void>()
	const release = (): void => {
		active--
		if (active === 0) for (const done of [...idle]) done()
	}
	const drained = (): Promise<void> =>
		active === 0
			? Promise.resolve()
			: new Promise((done) => {
					const finish = (): void => {
						clearTimeout(timer)
						idle.delete(finish)
						done()
					}
					const timer = setTimeout(finish, drainTimeout)
					idle.add(finish)
				})
	const schedule = (): void => {
		if (queued) return
		queued = true
		const previous = current
		current = (async () => {
			const prior = await previous
			// Coalesces the events of a file tree created or removed at once.
			await new Promise((done) => setTimeout(done, delay))
			// The requests of the previous app finish on the modules they started with.
			await drained()
			// The app must load through the module runner of the server that results from the restart.
			while (restarting) {
				const waiting = restarting
				await waiting
				if (restarting === waiting) restarting = undefined
			}
			queued = false
			const begun = restarts
			active++
			try {
				return await replace(prior, () => restarts !== begun)
			} finally {
				release()
			}
		})()
	}
	return {
		get current() {
			return current
		},
		async use(run) {
			// A replacement scheduled while this request waited (a restart, a discovery change) is waited for too.
			let pending: Promise<T>
			let app: T
			do {
				pending = current
				app = await pending
			} while (pending !== current)
			active++
			try {
				return await run(app)
			} finally {
				release()
			}
		},
		rebuild: schedule,
		restart(start) {
			restarts++
			let settle!: () => void
			const settled = new Promise<void>((done) => {
				settle = done
			})
			restarting = restarting ? Promise.all([restarting, settled]) : settled
			schedule()
			const running = drained().then(start)
			void running.then(settle, settle)
			return running
		},
	}
}

/**
 * Dependency-scan globs that keep Vite's optimizer out of `.meeko`, where a
 * previous build leaves prerendered HTML, except `.meeko/generated`, which has the client entry.
 * They are negated `optimizeDeps.entries` patterns, relative to the Vite root.
 */
export const devScanIgnored: readonly string[] = ['!**/.meeko/!(generated)/**']

/**
 * The entry points of Meeko that the browser bundle of every app imports: the runtime of the
 * signals (`@meekojs/meeko`, from the user's components), the client entry the framework generates
 * (`@meekojs/meeko/framework`) and the helpers that every compiled component imports
 * (`@meekojs/meeko/internal`). Optional ones (`auth/client`, `i18n`) are left out: not every app
 * imports them.
 */
const runtimeEntryPoints: readonly string[] = ['@meekojs/meeko', '@meekojs/meeko/framework', '@meekojs/meeko/internal', '@meekojs/meeko/analytics']

/**
 * `optimizeDeps.include` of the browser in `meeko dev` for what Meeko itself ships: its runtime
 * entry points (`analytics` among them, which `analyticsPlugin` pages import) and the modules of its own components (`@meekojs/meeko/builtins/*`, `MeekoLink` included), which only the
 * pages that use their tags import. Pages load with `import()`, so Vite would find each of them
 * after the first request, optimize it and reload the page, and a reload loses what is typed in a
 * form; after an update of the packages it did so once per entry point. Only when Vite optimizes
 * Meeko (installed in `node_modules`, not linked from a workspace and not in
 * `optimizeDeps.exclude`): including them from a linked copy would bundle a second runtime. The
 * packages of the user are not listed: `dependencyScanPlugin` finds which of them the pages import.
 */
export function meekoOptimizeInclude(runtime: string, exclude: readonly string[] | undefined): string[] {
	if (!runtime.replaceAll('\\', '/').includes('/node_modules/')) return []
	if (exclude?.some((entry) => entry === '@meekojs/meeko' || entry.startsWith('@meekojs/meeko/'))) return []
	return [...runtimeEntryPoints, ...[...Object.values(builtinComponentModules), linkComponentModule].map((module) => module.specifier)]
}

/** How long after a `change` a file is looked at again: past the 50 ms in which chokidar drops the changes that follow it. */
const droppedChangeDelay = 60
/** How often, and how many times, a file announced empty is looked at until it has its contents. */
const emptyFileDelay = 5
const emptyFileAttempts = 20

/** The part of Vite's watcher that {@link completeSaveEvents} uses, without the types of each event. */
export interface ChangeEmitter {
	emit(event: string, ...args: unknown[]): boolean
}

/**
 * Makes each `change` of `watcher` reach its listeners, Vite's included, once the file holds what was
 * saved. Saving a file empties it and then writes it. Chokidar announces the first of the two and drops
 * the changes of the next 50 ms without a last one, so a slow write, or a second save right after the
 * first (a formatter), left the page with the empty file or the previous one until the next save.
 *
 * An empty file is announced when it gets its contents, or as it is after 100 ms. Once announced, it is
 * looked at again when chokidar no longer drops changes, and announced again only if it is different.
 */
export function completeSaveEvents(watcher: ChangeEmitter): void {
	const emit = watcher.emit.bind(watcher)
	const timers = new Map<string, NodeJS.Timeout>()
	const later = (file: string, delay: number, run: () => void): void => {
		clearTimeout(timers.get(file))
		timers.set(file, setTimeout(run, delay).unref())
	}
	const readStats = (file: string) => statSync(file, { throwIfNoEntry: false })
	const announce = (file: string, attempts = emptyFileAttempts): void => {
		const stats = readStats(file)
		if (stats?.size === 0 && attempts > 0) return later(file, emptyFileDelay, () => announce(file, attempts - 1))
		// Before the listeners: what they read is this version of the file or a later one.
		later(file, droppedChangeDelay, () => {
			timers.delete(file)
			const current = readStats(file)
			if (stats && current && (current.mtimeMs !== stats.mtimeMs || current.size !== stats.size)) announce(file)
		})
		emit('change', file, stats)
		emit('all', 'change', file, stats)
	}
	watcher.emit = (event, ...args) => {
		// Chokidar emits `all` after each event: `announce` already did it for a change.
		if (event === 'all' && args[0] === 'change') return true
		if (event !== 'change') return emit(event, ...args)
		announce(String(args[0]))
		return true
	}
}
