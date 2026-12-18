import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { MeekoAdapterName, MeekoConfig } from '../modules/define-meeko-config'
import type { ContentSecurityPolicy } from '../shared/csp'
import type { HeadInput } from '../shared/head'
import type { PrerenderIndex } from './prerender'

import { type BlockedResource, blockedResourceLines, blockedResources, resourcesOfCss, resourcesOfHead, resourcesOfHtml } from './csp-resources'
import { resolveSiteOrigin } from './module-loader'
import { configuredResponseSecurity } from './secure-defaults'

/**
 * The `Content-Security-Policy` that a build of `adapter` sends without the nonce or the hashes
 * of each page, or `undefined` when it sends none. The static adapter writes the policy of its own
 * `server.contentSecurityPolicy`; the others, the one of `configuredResponseSecurity`.
 */
export function configuredContentSecurityPolicy(config: MeekoConfig, adapter: MeekoAdapterName): ContentSecurityPolicy | undefined {
	if (adapter === 'static') return config.server?.adapter === 'static' ? config.server.contentSecurityPolicy : undefined
	return configuredResponseSecurity(config).contentSecurityPolicy
}

/** The public origin of the site, or `undefined` when the configuration and the environment give none or an invalid one. */
export function configuredSite(config: MeekoConfig): string | undefined {
	try {
		return resolveSiteOrigin(config)
	} catch {
		return undefined
	}
}

/** What {@link warnBlockedResources} reads and where it writes. */
export interface BlockedResourcesOptions {
	/** The policy of the build; without one nothing is blocked and nothing is read. */
	readonly policy: ContentSecurityPolicy | undefined
	/** Public origin of the site, which decides what `'self'` admits. */
	readonly site?: string | undefined
	/** Folder of the prerendered pages with its `manifest.json`. */
	readonly prerenderDirectory: string
	/** Folder of the client build, whose stylesheets are read. */
	readonly clientDirectory: string
	/** The `<head>` that `document` of the configuration and the modules give to every page. */
	readonly head?: HeadInput | undefined
	readonly write?: (text: string) => void
}

async function prerenderedPages(directory: string): Promise<Array<{ route: string; html: string }>> {
	let index: PrerenderIndex
	try {
		index = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8')) as PrerenderIndex
	} catch {
		return []
	}
	return Promise.all(Object.entries(index.pages).map(async ([route, page]) => ({ route, html: await readFile(join(directory, page.file), 'utf8') })))
}

async function stylesheets(directory: string): Promise<Array<{ file: string; css: string }>> {
	const files = (await readdir(directory, { recursive: true }).catch(() => [])).filter((file) => file.endsWith('.css') && !file.startsWith('.vite')).sort()
	return Promise.all(files.map(async (file) => ({ file: file.replaceAll('\\', '/'), css: await readFile(join(directory, file), 'utf8') })))
}

/**
 * Warns of the scripts, styles, images, fonts, frames and media of another origin (or in `data:`)
 * that the policy of the build would block in the browser: the ones in the document head, in the
 * prerendered pages and in the stylesheets of the client build. A page rendered per request is not
 * read, and `meeko check` does not report these. Each warning names the place, the directive that
 * governs the resource and the source that would admit it.
 */
export async function warnBlockedResources(options: BlockedResourcesOptions): Promise<void> {
	const { policy, site, write = (text) => process.stderr.write(text) } = options
	if (!policy) return
	const blockedIn = (resources: Parameters<typeof blockedResources>[1]): BlockedResource[] => blockedResources(policy, resources, { site })
	const head = options.head ? blockedIn(resourcesOfHead(options.head)) : []
	// The head is in every prerendered page: it is reported once, from the configuration.
	const fromHead = new Set(head.map(({ resource }) => `${resource.kind} ${resource.url}`))
	const pages = (await prerenderedPages(options.prerenderDirectory)).map(({ route, html }) => ({
		location: `la página ${route}`,
		blocked: blockedIn(resourcesOfHtml(html)).filter(({ resource }) => !fromHead.has(`${resource.kind} ${resource.url}`)),
	}))
	const styles = (await stylesheets(options.clientDirectory)).map(({ file, css }) => ({ location: file, blocked: blockedIn(resourcesOfCss(css)) }))
	for (const line of blockedResourceLines([{ location: 'document.head', blocked: head }, ...pages, ...styles])) write(line)
}
