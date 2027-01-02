import type { ErrorPageRecord, RouteRecord } from '../../app/runtime/router'
import type { ClientAssets } from './app'

import { escapeHtml, serializeJson } from '../../core/server'

/**
 * Modules the browser imports to hydrate the document of a route or of the error page, as the
 * client entry loads them: the layouts, from the outside in, the page and, in a `render: "client"`
 * route, its sidecar. The route's `+error.meeko`, which hydrates in its own document, and its named
 * middleware load only when needed.
 */
export function hydrationModules(record: RouteRecord | ErrorPageRecord): string[] {
	const sidecar = 'sidecar' in record && record.render === 'client' && record.sidecar ? [record.sidecar] : []
	return [...record.layouts, record.file, ...sidecar]
}

/** The modules of every document of an application, for the graph of the build: those of each route, of its `+error.meeko` and of the error page. */
export function documentModules(routes: readonly RouteRecord[], errorPage?: ErrorPageRecord): string[] {
	return [...routes.flatMap((route) => [...hydrationModules(route), ...(route.error ? [route.error] : [])]), ...(errorPage ? hydrationModules(errorPage) : [])]
}

/** The URLs that a table of {@link ClientAssets} gives to `modules`, without repeating any nor those of `known`. */
export function moduleFiles(table: ClientAssets['modulePreload'], modules: readonly string[], known: ReadonlySet<string>): string[] {
	const found = new Set<string>()
	for (const module of table ? modules : []) {
		for (const index of table!.modules[module] ?? []) {
			const url = table!.files[index]
			if (url !== undefined && !known.has(url)) found.add(url)
		}
	}
	return [...found]
}

/**
 * The `modulepreload` URLs of a document. `entry` are the static imports of the client entry, which
 * every document needs before anything runs, announced in the `<head>`. `route` are those of the
 * modules that hydrate the route or the error page, announced by {@link routePreloadScript} from the
 * end of the `<body>`: dozens of module requests started with the stylesheet take bandwidth from it
 * and delay the first paint, and request priorities cannot be relied on to prevent it.
 */
export interface ModulePreloadLinks {
	readonly entry: readonly string[]
	readonly route: readonly string[]
	/** `false` announces `route` with links in the same place instead of a script. */
	readonly inlineScripts?: boolean
}

/**
 * The `modulepreload` links of a document: those of the entry and, for a route or the error page,
 * the static imports of its hydration modules from {@link ClientAssets.modulePreload}, without
 * repeating any. Computed once per record. `lazy` are the `defineLazyComponents` components that this
 * document rendered, whose modules follow those of the route. `inlineScripts` is that of the manifest.
 */
export function createModulePreload(client: ClientAssets, inlineScripts = true): (record?: RouteRecord | ErrorPageRecord, lazy?: readonly string[]) => ModulePreloadLinks {
	const graph = client.modulePreload
	const entryOnly: ModulePreloadLinks = { entry: client.preload, route: [] }
	if (!graph) return () => entryOnly
	const cache = new WeakMap<RouteRecord | ErrorPageRecord, ModulePreloadLinks>()
	const entry = new Set(client.preload)
	return (record, lazy = []) => {
		if (!record) return entryOnly
		let links = cache.get(record)
		if (!links) {
			links = { entry: client.preload, route: moduleFiles(graph, hydrationModules(record), entry), ...(inlineScripts ? {} : { inlineScripts }) }
			cache.set(record, links)
		}
		const chosen = lazy.length ? moduleFiles(graph, lazy, new Set([...entry, ...links.route])) : []
		return chosen.length ? { ...links, route: [...links.route, ...chosen] } : links
	}
}

/**
 * Text of the classic script that announces the modules of a route: it reads their URLs from its
 * own `data-meeko-preload` and appends to `<head>` a low-priority `modulepreload` for each one, with
 * the script's nonce, which `'strict-dynamic'` asks for. The text is the same in every document, so
 * a policy built from hashes (prerendered pages, the `static` adapter, `cache`) needs one hash for it.
 */
export const ROUTE_PRELOAD_SCRIPT = "{const d=document,s=d.currentScript,n=s.nonce;for(const h of JSON.parse(s.dataset.meekoPreload)){const l=d.createElement('link');l.rel='modulepreload';l.fetchPriority='low';if(n)l.nonce=n;l.href=h;d.head.append(l)}}"

/**
 * The `data-meeko-preload` value of each URL list. {@link createModulePreload} keeps one list per
 * route, which no one changes, so each route serializes and escapes it once, not once per document.
 */
const preloadAttributes = new WeakMap<readonly string[], string>()

/**
 * The script that announces `urls` with `modulepreload`, for the end of the `<body>`, after the
 * client entry; empty without URLs. The parser does not run an inline classic script while a
 * stylesheet of the document is still loading, so the requests start once the CSS has arrived,
 * whatever priorities the server honours, and still before the deferred entry runs and imports the
 * page. If the CSP blocks it, the entry finds the same modules as it imports them. Without
 * `inlineScripts`, plain links take its place, which the browser may request before the CSS arrives.
 */
export function routePreloadScript(urls: readonly string[], nonceAttribute: string, inlineScripts = true): string {
	if (!urls.length) return ''
	if (!inlineScripts) return urls.map((href) => `<link rel="modulepreload" fetchpriority="low"${nonceAttribute} href="${escapeHtml(href)}">`).join('')
	let attribute = preloadAttributes.get(urls)
	if (attribute === undefined) {
		attribute = escapeHtml(serializeJson(urls))
		preloadAttributes.set(urls, attribute)
	}
	return `<script${nonceAttribute} data-meeko-preload="${attribute}">${ROUTE_PRELOAD_SCRIPT}</script>`
}
