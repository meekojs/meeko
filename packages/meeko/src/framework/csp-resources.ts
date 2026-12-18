import { parse } from 'parse5'

import type { ContentSecurityPolicy } from '../shared/csp'
import type { HeadInput } from '../shared/head'

/** The kinds of resource that a page loads and a `Content-Security-Policy` governs. */
export type ResourceKind = 'script' | 'style' | 'image' | 'font' | 'frame' | 'media' | 'object'

/** A resource that a page, a stylesheet or the document head asks the browser to load. */
export interface PageResource {
	readonly kind: ResourceKind
	/** The URL as written, which may be relative. */
	readonly url: string
	/** What asks for it, for a message: `<img src>`, `@font-face`. */
	readonly tag: string
}

/** A resource that the policy does not admit and what to write so that it does. */
export interface BlockedResource {
	readonly resource: PageResource
	/** The directive of the policy that governs the resource: the first of its fallback chain that the policy has. */
	readonly directive: string
	/** The source to add: the origin of the URL or its scheme (`data:`). */
	readonly source: string
	/** The directive to write, with its current sources and the new one: `img-src 'self' https://images.example`. */
	readonly suggestion: string
}

/**
 * The directives that govern each kind of resource, most specific first, and the one a policy
 * would write for it when it only has `default-src` (CSP Level 3, "directive fallback list").
 */
const governingDirectives: Readonly<Record<ResourceKind, { readonly chain: readonly string[]; readonly primary: string }>> = {
	script: { chain: ['script-src-elem', 'script-src', 'default-src'], primary: 'script-src' },
	style: { chain: ['style-src-elem', 'style-src', 'default-src'], primary: 'style-src' },
	image: { chain: ['img-src', 'default-src'], primary: 'img-src' },
	font: { chain: ['font-src', 'default-src'], primary: 'font-src' },
	frame: { chain: ['frame-src', 'child-src', 'default-src'], primary: 'frame-src' },
	media: { chain: ['media-src', 'default-src'], primary: 'media-src' },
	object: { chain: ['object-src', 'default-src'], primary: 'object-src' },
}

/** The origin that stands for the site when the configuration has no `site`: only relative URLs are known to be of it. */
const UNKNOWN_SITE = 'http://self.meeko.invalid'
const NETWORK_PROTOCOLS = new Set(['http:', 'https:', 'ws:', 'wss:'])
const DEFAULT_PORTS: Readonly<Record<string, string>> = { 'http:': '80', 'https:': '443', 'ws:': '80', 'wss:': '443' }

// --- Reading the resources ---

interface Parse5Node {
	readonly tagName?: string
	readonly value?: string
	readonly nodeName: string
	readonly attrs?: ReadonlyArray<{ readonly name: string; readonly value: string }>
	readonly childNodes?: readonly Parse5Node[]
}

/** URLs that load nothing: a fragment (`filter: url(#blur)`), the empty data URL of Meeko's default icon and non-fetching schemes. */
function loadsNothing(url: string): boolean {
	const value = url.trim().toLowerCase()
	return value === '' || value.startsWith('#') || value === 'data:,' || value.startsWith('about:') || value.startsWith('javascript:')
}

function resource(kind: ResourceKind, url: string, tag: string): PageResource[] {
	return loadsNothing(url) ? [] : [{ kind, url: url.trim(), tag }]
}

/** `srcset` candidates: URLs separated by commas, each with an optional `1x` or `100w` descriptor. */
function srcsetUrls(srcset: string): string[] {
	return srcset
		.split(/,(?=\s|$)|(?<=\d[wx]),/)
		.map((candidate) => candidate.trim().split(/\s+/)[0] ?? '')
		.filter(Boolean)
}

/** What a `<link>` loads, by its `rel` (and `as` for a preload), or nothing for `canonical`, `preconnect` and the like. */
function linkResources(rel: string | undefined, href: string | undefined, as: string | undefined): PageResource[] {
	if (!href || !rel) return []
	const tokens = rel.toLowerCase().split(/\s+/)
	const tag = `<link rel="${rel.trim()}">`
	if (tokens.includes('stylesheet')) return resource('style', href, tag)
	if (tokens.includes('modulepreload')) return resource('script', href, tag)
	if (tokens.some((token) => ['icon', 'apple-touch-icon', 'apple-touch-icon-precomposed', 'mask-icon'].includes(token))) return resource('image', href, tag)
	if (tokens.includes('preload')) {
		const kind = { script: 'script', style: 'style', font: 'font', image: 'image' }[as?.toLowerCase() ?? ''] as ResourceKind | undefined
		return kind ? resource(kind, href, tag) : []
	}
	return []
}

const cssComment = /\/\*[\s\S]*?\*\//g
const cssFontFace = /@font-face\s*\{[^}]*\}/gi
const cssImport = /@import\s+(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^\s"');]+))/gi
const cssUrl = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/gi

function* cssUrls(css: string): Generator<string> {
	for (const match of css.matchAll(cssUrl)) yield match[1] ?? match[2] ?? match[3] ?? ''
}

/**
 * The resources of a stylesheet or a `<style>` text: the `url()` of each `@font-face` is a font,
 * an `@import` a stylesheet and any other `url()` (a background, a mask, a cursor) an image.
 */
export function resourcesOfCss(css: string): PageResource[] {
	const resources: PageResource[] = []
	let rest = css.replace(cssComment, '')
	rest = rest.replace(cssFontFace, (block) => {
		for (const url of cssUrls(block)) resources.push(...resource('font', url, '@font-face'))
		return ''
	})
	rest = rest.replace(cssImport, (_, double: string | undefined, single: string | undefined, bare: string | undefined) => {
		resources.push(...resource('style', double ?? single ?? bare ?? '', '@import'))
		return ''
	})
	for (const url of cssUrls(rest)) resources.push(...resource('image', url, 'url()'))
	return resources
}

/**
 * The resources that the elements of an HTML document ask for: scripts, stylesheets, preloads,
 * icons, images, media, frames, objects and the CSS of its `<style>` elements. A `<template>` is
 * inert and its content is skipped.
 */
export function resourcesOfHtml(html: string): PageResource[] {
	const resources: PageResource[] = []
	const visit = (node: Parse5Node): void => {
		const tag = node.tagName
		if (tag !== undefined) {
			const attribute = (name: string): string | undefined => node.attrs?.find((attr) => attr.name === name)?.value
			const src = attribute('src')
			switch (tag) {
				case 'script':
					if (src) resources.push(...resource('script', src, '<script src>'))
					break
				case 'link':
					resources.push(...linkResources(attribute('rel'), attribute('href'), attribute('as')))
					break
				case 'img':
					if (src) resources.push(...resource('image', src, '<img src>'))
					for (const url of srcsetUrls(attribute('srcset') ?? '')) resources.push(...resource('image', url, '<img srcset>'))
					break
				case 'source':
					if (src) resources.push(...resource('media', src, '<source src>'))
					for (const url of srcsetUrls(attribute('srcset') ?? '')) resources.push(...resource('image', url, '<source srcset>'))
					break
				case 'video':
					if (src) resources.push(...resource('media', src, '<video src>'))
					resources.push(...resource('image', attribute('poster') ?? '', '<video poster>'))
					break
				case 'audio':
				case 'track':
					if (src) resources.push(...resource('media', src, `<${tag} src>`))
					break
				case 'input':
					if (src && attribute('type')?.toLowerCase() === 'image') resources.push(...resource('image', src, '<input src>'))
					break
				case 'iframe':
					if (src) resources.push(...resource('frame', src, '<iframe src>'))
					break
				case 'embed':
					if (src) resources.push(...resource('object', src, '<embed src>'))
					break
				case 'object':
					resources.push(...resource('object', attribute('data') ?? '', '<object data>'))
					break
				case 'style':
					resources.push(...resourcesOfCss((node.childNodes ?? []).map((child) => (child.nodeName === '#text' ? (child.value ?? '') : '')).join('')))
					break
			}
		}
		// `<template>` keeps its content apart from `childNodes`, which this does not visit.
		for (const child of node.childNodes ?? []) visit(child)
	}
	visit(parse(html) as unknown as Parse5Node)
	return resources
}

/** The resources that the `<head>` of `document` in the configuration, with the ones of the modules, asks for in every page. */
export function resourcesOfHead(head: HeadInput): PageResource[] {
	return [
		...(head.link ?? []).flatMap((link) => linkResources(link.rel, link.href, link.as)),
		...(head.script ?? []).flatMap((script) => (script.src ? resource('script', script.src, '<script src>') : [])),
		...(head.style ?? []).flatMap((style) => resourcesOfCss(style.children)),
	]
}

// --- Matching the policy ---

function safeDecode(value: string): string {
	try {
		return decodeURIComponent(value)
	} catch {
		return value
	}
}

/** Whether a scheme source (`https:`) admits a URL scheme: `https:` also admits `wss:` and `http:` admits `https:`. */
function schemeAdmits(sourceScheme: string, protocol: string): boolean {
	if (sourceScheme === protocol) return true
	const upgrades: Readonly<Record<string, readonly string[]>> = { 'http:': ['https:'], 'https:': ['wss:'], 'ws:': ['wss:', 'http:', 'https:'], 'wss:': ['https:'] }
	return upgrades[sourceScheme]?.includes(protocol) ?? false
}

function samePort(url: URL, port: string): boolean {
	return port === '*' || url.port === port || (url.port === '' && DEFAULT_PORTS[url.protocol] === port)
}

const hostSource = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*|\*\.[^/:*]+|[^/:*]+)(?::(\*|\d+))?(\/.*)?$/i

/** Whether a host source (`https://*.example.com:8443/lib/`) admits the URL. */
function hostSourceAdmits(source: string, url: URL, self: URL): boolean {
	const match = hostSource.exec(source)
	if (!match || !NETWORK_PROTOCOLS.has(url.protocol)) return false
	const [, scheme, host = '', port, path] = match
	if (!schemeAdmits(scheme ? `${scheme.toLowerCase()}:` : self.protocol, url.protocol)) return false
	const name = host.toLowerCase()
	if (name !== '*' && !(name.startsWith('*.') ? url.hostname.endsWith(name.slice(1)) : url.hostname === name)) return false
	if (port ? !samePort(url, port) : url.port !== '' && url.port !== DEFAULT_PORTS[url.protocol]) return false
	if (!path) return true
	const [wanted, found] = [safeDecode(path), safeDecode(url.pathname)]
	return path.endsWith('/') ? found.startsWith(wanted) : found === wanted
}

/** `'self'`: the origin of the site, also over the secure scheme when the site is plain `http:`. */
function isSelf(url: URL, self: URL): boolean {
	if (!NETWORK_PROTOCOLS.has(url.protocol)) return false
	if (url.origin === self.origin) return true
	return url.hostname === self.hostname && url.port === self.port && schemeAdmits(self.protocol, url.protocol)
}

function sourceAdmits(source: string, url: URL, self: URL): boolean {
	const lower = source.toLowerCase()
	if (lower.startsWith("'")) return lower === "'self'" && isSelf(url, self)
	if (lower === '*') return NETWORK_PROTOCOLS.has(url.protocol) || url.protocol === self.protocol
	if (/^[a-z][a-z0-9+.-]*:$/.test(lower)) return schemeAdmits(lower, url.protocol)
	return hostSourceAdmits(source, url, self)
}

/** The source to add so that a URL loads: its origin, or its scheme for `data:` and `blob:`. */
function sourceFor(url: URL): string {
	return NETWORK_PROTOCOLS.has(url.protocol) ? url.origin : url.protocol
}

function siteUrl(site: string | undefined): URL {
	try {
		return new URL(site ?? UNKNOWN_SITE)
	} catch {
		return new URL(UNKNOWN_SITE)
	}
}

/**
 * The resources that `policy` does not admit. A directive that the policy lacks falls back along
 * the chain of its kind (`script-src-elem`, `script-src`, `default-src`), and a policy without
 * any of them does not restrict the kind. Host sources do not count in a script directive with
 * `'strict-dynamic'`, where the browser ignores them and only a nonce or a hash lets a script
 * run, so scripts are not judged there. `site` is the public origin; without it, only relative
 * URLs are of the same origin.
 */
export function blockedResources(policy: ContentSecurityPolicy | undefined, resources: readonly PageResource[], options: { readonly site?: string | undefined } = {}): BlockedResource[] {
	if (!policy) return []
	const self = siteUrl(options.site)
	const blocked: BlockedResource[] = []
	for (const found of resources) {
		const { chain, primary } = governingDirectives[found.kind]
		const directive = chain.find((name) => Object.hasOwn(policy, name))
		if (directive === undefined) continue
		const sources = policy[directive]!
		if (found.kind === 'script' && sources.some((source) => source.toLowerCase() === "'strict-dynamic'")) continue
		let url: URL
		try {
			url = new URL(found.url, self)
		} catch {
			continue
		}
		if (sources.some((source) => sourceAdmits(source, url, self))) continue
		const source = sourceFor(url)
		const written = directive === 'default-src' ? primary : directive
		const current = sources.filter((value) => value.toLowerCase() !== "'none'")
		blocked.push({ resource: found, directive, source, suggestion: [written, ...new Set([...current, source])].join(' ') })
	}
	return blocked
}

// --- Writing the warnings ---

/** How many places a warning names before it summarizes the rest. */
const NAMED_LOCATIONS = 3
const DISPLAYED_URL_LENGTH = 80

/** A URL for a message: a `data:` URL stops at its comma, a long one is cut. */
function displayedUrl(url: string): string {
	if (url.toLowerCase().startsWith('data:')) return `${url.slice(0, url.indexOf(',') + 1)}…`
	return url.length > DISPLAYED_URL_LENGTH ? `${url.slice(0, DISPLAYED_URL_LENGTH)}…` : url
}

/**
 * The warnings of the blocked resources, one line each with its final newline: the same resource
 * and fix in several places is a single line that names the first places. `location` says where
 * the resources were found (`la página /docs`, `assets/app.css`).
 */
export function blockedResourceLines(found: ReadonlyArray<{ readonly location: string; readonly blocked: readonly BlockedResource[] }>): string[] {
	const groups = new Map<string, { entry: BlockedResource; locations: Set<string> }>()
	for (const { location, blocked } of found) {
		for (const entry of blocked) {
			const key = `${entry.resource.tag}\n${entry.resource.url}\n${entry.suggestion}`
			const group = groups.get(key) ?? { entry, locations: new Set<string>() }
			group.locations.add(location)
			groups.set(key, group)
		}
	}
	return [...groups.values()].map(({ entry, locations }) => {
		const places = [...locations]
		const named = places.slice(0, NAMED_LOCATIONS).join(', ')
		const where = places.length > NAMED_LOCATIONS ? `${named} y ${places.length - NAMED_LOCATIONS} más` : places.length > 1 ? named.replace(/, ([^,]*)$/, ' y $1') : named
		const directive = entry.suggestion.split(' ')[0]!
		return `[meeko] Aviso: la CSP bloquearía ${entry.resource.tag} de ${displayedUrl(entry.resource.url)} (la rige ${entry.directive}) en ${where}; añade ${entry.source} a ${directive}: ${entry.suggestion}\n`
	})
}
