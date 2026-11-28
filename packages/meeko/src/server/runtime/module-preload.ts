import type { ErrorPageRecord, RouteRecord } from '../../app/runtime/router'
import type { ClientAssets } from './app'

/**
 * Modules the browser imports to hydrate the document of a route or of the error page, as the
 * client entry loads them: the layouts, from the outside in, the page and, in a `render: "client"`
 * route, its sidecar. The route's `+error.meeko` and its named middleware load only when needed.
 */
export function hydrationModules(record: RouteRecord | ErrorPageRecord): string[] {
	const sidecar = 'sidecar' in record && record.render === 'client' && record.sidecar ? [record.sidecar] : []
	return [...record.layouts, record.file, ...sidecar]
}

/**
 * The `modulepreload` URLs of a document. `entry` are the static imports of the client entry, which
 * every document needs before anything runs. `route` are those of the modules that hydrate the route
 * or the error page: they are announced with `fetchpriority="low"`, because dozens of high-priority
 * module requests compete for bandwidth with the stylesheet and the font that the first paint waits for.
 */
export interface ModulePreloadLinks {
	readonly entry: readonly string[]
	readonly route: readonly string[]
}

/**
 * The `modulepreload` links of a document: those of the entry and, for a route or the error page,
 * the static imports of its hydration modules from {@link ClientAssets.modulePreload}, without
 * repeating any. Computed once per record.
 */
export function createModulePreload(client: ClientAssets): (record?: RouteRecord | ErrorPageRecord) => ModulePreloadLinks {
	const graph = client.modulePreload
	const entryOnly: ModulePreloadLinks = { entry: client.preload, route: [] }
	if (!graph) return () => entryOnly
	const cache = new WeakMap<RouteRecord | ErrorPageRecord, ModulePreloadLinks>()
	const entry = new Set(client.preload)
	return (record) => {
		if (!record) return entryOnly
		let links = cache.get(record)
		if (!links) {
			const found = new Set<string>()
			for (const module of hydrationModules(record)) {
				for (const index of graph.modules[module] ?? []) {
					const url = graph.files[index]
					if (url !== undefined && !entry.has(url)) found.add(url)
				}
			}
			links = { entry: client.preload, route: [...found] }
			cache.set(record, links)
		}
		return links
	}
}
