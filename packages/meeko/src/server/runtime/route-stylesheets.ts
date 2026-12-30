import type { ErrorPageRecord, RouteRecord } from '../../app/runtime/router'
import type { ClientAssets } from './app'

import { escapeHtml } from '../../core/server'
import { moduleFiles } from './module-preload'

/** The stylesheets a document links after its `<style>` tags, besides those of the client entry, in cascade order. */
export type RouteStylesheets = (record: RouteRecord | ErrorPageRecord) => readonly string[]

/**
 * The modules of a document in the order in which the client imports them to hydrate it: the page and
 * its layouts, from the inside out. A `render: "client"` page hydrates its layouts first.
 */
function loadOrder(record: RouteRecord | ErrorPageRecord): string[] {
	const layouts = [...record.layouts].reverse()
	if ('render' in record && record.render === 'client') return [...layouts, ...(record.sidecar ? [record.sidecar] : []), record.file]
	return [record.file, ...layouts]
}

/**
 * The stylesheets of a route or an error page from {@link ClientAssets.stylesheets}, if a script of
 * its modules imports one. They are all the ones that Vite's loader links on hydration, in its
 * order: it skips a stylesheet that the document already links, so the page is painted with the
 * cascade it keeps afterwards and none is asked for again. Without an imported one, the `<style>`
 * tags of the document already paint the page. Computed once per record.
 */
export function createRouteStylesheets(client: ClientAssets): RouteStylesheets {
	const cache = new WeakMap<RouteRecord | ErrorPageRecord, readonly string[]>()
	const entry = new Set(client.css)
	const imported = new Set(client.stylesheets?.imported.map((index) => client.stylesheets!.files[index]))
	return (record) => {
		let urls = cache.get(record)
		if (!urls) {
			const found = moduleFiles(client.stylesheets, loadOrder(record), entry)
			urls = found.some((url) => imported.has(url)) ? found : []
			cache.set(record, urls)
		}
		return urls
	}
}

/** The `<link>` tags that download stylesheets of the build without applying them yet. */
export function stylesheetPreloads(urls: readonly string[]): string {
	return urls.map((href) => `<link rel="preload" as="style" href="${escapeHtml(href)}">`).join('')
}

/** The `<link>` tags of stylesheets of the build. */
export function stylesheetLinks(urls: readonly string[]): string {
	return urls.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('')
}
