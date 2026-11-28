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
 * The `modulepreload` URLs of a document: those of the entry and, for a route or the error page,
 * the static imports of its hydration modules from {@link ClientAssets.modulePreload}, without
 * repeating any. Computed once per record.
 */
export function createModulePreload(client: ClientAssets): (record?: RouteRecord | ErrorPageRecord) => readonly string[] {
	const graph = client.modulePreload
	if (!graph) return () => client.preload
	const cache = new WeakMap<RouteRecord | ErrorPageRecord, readonly string[]>()
	return (record) => {
		if (!record) return client.preload
		let urls = cache.get(record)
		if (!urls) {
			const found = new Set(client.preload)
			for (const module of hydrationModules(record)) {
				for (const index of graph.modules[module] ?? []) {
					const url = graph.files[index]
					if (url !== undefined) found.add(url)
				}
			}
			urls = [...found]
			cache.set(record, urls)
		}
		return urls
	}
}
