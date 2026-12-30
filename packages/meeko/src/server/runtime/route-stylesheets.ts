import type { ErrorPageRecord, RouteRecord } from '../../app/runtime/router'
import type { ClientAssets } from './app'

import { escapeHtml } from '../../core/server'
import { hydrationModules, moduleFiles } from './module-preload'

/** The stylesheets a document links besides those of the client entry, in cascade order. */
export type RouteStylesheets = (record: RouteRecord | ErrorPageRecord) => readonly string[]

/**
 * The stylesheets that the scripts of a route or an error page import, from
 * {@link ClientAssets.stylesheets}: those of the layouts, from the outside in, and those of the
 * page. Vite's loader skips a stylesheet that the document already links, so hydrating asks for
 * none of them again. Computed once per record.
 */
export function createRouteStylesheets(client: ClientAssets): RouteStylesheets {
	const cache = new WeakMap<RouteRecord | ErrorPageRecord, readonly string[]>()
	const entry = new Set(client.css)
	return (record) => {
		let urls = cache.get(record)
		if (!urls) cache.set(record, (urls = moduleFiles(client.stylesheets, hydrationModules(record), entry)))
		return urls
	}
}

/** The `<link>` tags of stylesheets of the build. */
export function stylesheetLinks(urls: readonly string[]): string {
	return urls.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('')
}
