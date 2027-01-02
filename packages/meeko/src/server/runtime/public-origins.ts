// The public origins of an application served on several hosts at once: `MEEKO_PUBLIC_ORIGINS` or
// `publicOrigins` of server/runtime.ts. Portable: the host of each request is checked against the
// list before the application sees it, so its URL always carries an origin that someone declared.
import type { ServerApp } from './app'
import type { ServerPlatform } from './platform'

import { envString, forwardedValue, publicOriginOf, socketAddressOf, trustProxyOf, warnOnce } from './env'

/** Variable with the list; it wins over `publicOrigins` of server/runtime.ts. */
export const publicOriginsEnv = 'MEEKO_PUBLIC_ORIGINS'

/** A parsed list. Both sets hold serialized origins; a wildcard is kept as the origin of its parent. */
export interface PublicOrigins {
	/** The entries in their canonical form, as `https://*.example.com`. */
	readonly entries: readonly string[]
	readonly exact: ReadonlySet<string>
	readonly wildcards: ReadonlySet<string>
	/** The host names of the entries, without scheme or port; that of a wildcard, as `*.example.com`. */
	readonly names: ReadonlySet<string>
}

/** `scheme://[*.]host[:port]`, with an optional final slash and nothing else. */
const entryPattern = /^(https?):\/\/(\*\.)?([^\s/?#@*\\]+)\/?$/i
/** A label of letters, digits and inner hyphens, as the URL parser serializes it. */
const labelPattern = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/
/**
 * What `Host` and `X-Forwarded-Host` may hold: a name or an address and a port, never a path or
 * credentials. With `_`, which the name of a container behind a proxy can have, and final dots, but
 * no other empty label.
 */
const authorityPattern = /^(?:[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.*|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i
const webSchemes: readonly string[] = ['http:', 'https:']

function parseEntry(entry: string): { readonly wildcard: boolean; readonly url: URL } | undefined {
	const match = entryPattern.exec(entry)
	if (!match || !URL.canParse(`${match[1]}://${match[3]}`)) return undefined
	const url = new URL(`${match[1]}://${match[3]}`)
	const wildcard = match[2] !== undefined
	if (url.hostname.startsWith('[')) return wildcard ? undefined : { wildcard, url }
	const labels = url.hostname.split('.')
	if (!labels.every((label) => labelPattern.test(label))) return undefined
	// `*.com` would admit the sites of everybody; the URL parser only leaves a numeric last label in an IPv4 address.
	if (wildcard && ((labels.length < 2 && url.hostname !== 'localhost') || /^\d+$/.test(labels.at(-1)!))) return undefined
	return { wildcard, url }
}

/**
 * Parses a list of public origins: `https://example.com` names one, and `https://*.example.com`
 * every host exactly one level below, without `https://example.com` itself.
 * @throws {TypeError} With `label` when the list is empty or an entry is anything else.
 */
export function parsePublicOrigins(value: unknown, label: string): PublicOrigins {
	const list: unknown = typeof value === 'string' ? value.split(/[\s,]+/).filter(Boolean) : value
	if (!Array.isArray(list) || !list.length) throw new TypeError(`${label} must list at least one origin, such as https://example.com or https://*.example.com`)
	const entries = new Set<string>()
	const exact = new Set<string>()
	const wildcards = new Set<string>()
	const names = new Set<string>()
	for (const entry of list as readonly unknown[]) {
		const parsed = typeof entry === 'string' ? parseEntry(entry) : undefined
		if (!parsed) throw new TypeError(`${label} must list origins such as https://example.com or https://*.example.com (one level, without a path), not ${JSON.stringify(entry)}`)
		const { origin, protocol, host, hostname } = parsed.url
		;(parsed.wildcard ? wildcards : exact).add(origin)
		entries.add(parsed.wildcard ? `${protocol}//*.${host}` : origin)
		names.add(parsed.wildcard ? `*.${hostname}` : hostname)
	}
	return { entries: [...entries], exact, wildcards, names }
}

/** The list that applies to an application: that of its environment or that of its runtime. */
export function configuredPublicOrigins(env: unknown, runtime: unknown): PublicOrigins | undefined {
	const value = envString(env, publicOriginsEnv)
	if (value !== undefined) return parsePublicOrigins(value, publicOriginsEnv)
	return runtime === undefined ? undefined : parsePublicOrigins(runtime, 'server/runtime.ts: publicOrigins')
}

/**
 * `host` without the label that a wildcard stands for, if it has one: a plain one. One in punycode
 * (`xn--…`), which can be drawn like another, has to be declared in full.
 */
function wildcardParent(host: string): string | undefined {
	const dot = host.indexOf('.')
	const label = host.slice(0, Math.max(0, dot))
	return labelPattern.test(label) && !label.startsWith('xn--') ? host.slice(dot + 1) : undefined
}

/** Whether the list declares the origin of `url`. */
export function isPublicOrigin(origins: PublicOrigins, url: URL): boolean {
	if (origins.exact.has(url.origin)) return true
	const parent = wildcardParent(url.host)
	return parent !== undefined && origins.wildcards.has(`${url.protocol}//${parent}`)
}

/** Whether an entry covers the name of `url`, whatever its scheme and port and with or without a final dot. */
function isDeclaredName(origins: PublicOrigins, url: URL): boolean {
	// Parsed again without the dots, which keep the short form of an address (`127.1..`) as it came.
	const address = `http://${url.hostname.replace(/\.+$/, '')}`
	if (!URL.canParse(address)) return false
	const name = new URL(address).hostname
	const parent = wildcardParent(name)
	return origins.names.has(name) || (parent !== undefined && origins.names.has(`*.${parent}`))
}

/** What tells the origin of a request, whatever the runtime that received it. */
export interface RequestOriginFacts {
	/** Its URL, which the adapters build on the `Host` header. */
	readonly url: string
	/** The address of its connection. */
	readonly address: string | undefined
	header(name: string): string | null | undefined
}

/** What the host says of itself: its variables and, in `name`, whether it receives the public URL. */
export type OriginPlatform = Pick<ServerPlatform, 'env' | 'name'>

/** The public scheme of `X-Forwarded-Proto`; Traefik writes `ws` and `wss` in a WebSocket handshake. */
function forwardedProtocol(value: string): string {
	const scheme = value.toLowerCase()
	return `${scheme === 'wss' ? 'https' : scheme === 'ws' ? 'http' : scheme}:`
}

/** The declared origin of a host in the first of these schemes that the list covers. */
function declaredOrigin(origins: PublicOrigins, schemes: readonly string[], host: string): string | undefined {
	if (!authorityPattern.test(host)) return undefined
	for (const scheme of schemes) {
		const address = `${scheme}//${host}`
		if (!webSchemes.includes(scheme) || !URL.canParse(address)) continue
		const candidate = new URL(address)
		if (isPublicOrigin(origins, candidate)) return candidate.origin
	}
	return undefined
}

/**
 * `X-Forwarded-Host`, only for a proxy that replaced `Host`. A `Host` with a declared name is what the
 * visitor and any shared cache asked for, and a proxy that keeps it may let the visitor's own
 * `X-Forwarded-Host` through: reading it would store the page of one subdomain under the address of
 * another. Only the name counts, because a cache may ignore the port and the final dot. Cloudflare Tunnel
 * is such a proxy, so there it never counts.
 */
function forwardedHost(origins: PublicOrigins, facts: RequestOriginFacts, url: URL, env: unknown): string | undefined {
	if (trustProxyOf(env) === 'cloudflare' || isDeclaredName(origins, url)) return undefined
	return forwardedValue(facts.header('x-forwarded-host'), env, facts.address)
}

/**
 * The declared origin that a request is for, or `undefined` when no entry covers its host. The
 * host is that of its URL or, when the list does not cover its name, {@link forwardedHost}. The scheme is
 * `X-Forwarded-Proto` with `MEEKO_TRUST_PROXY`; without it, a plain connection may come from a proxy
 * that ended TLS, so the list says which one is public, and an `https:` one is what it is. A Worker
 * receives the URL that the visitor asked for, so there a plain one is public too.
 */
export function resolvePublicOrigin(origins: PublicOrigins, facts: RequestOriginFacts, { env, name }: OriginPlatform): string | undefined {
	// Bun leaves only the path when the Host header is missing or malformed.
	if (!URL.canParse(facts.url)) return undefined
	const url = new URL(facts.url)
	const received = facts.header('host')
	// The URL parser reads `evil.com@example.com`, `example.com/x` or a name with a tab as example.com.
	// Without a warning: no entry of the list would admit them.
	if (url.username || url.password || (received && !authorityPattern.test(received))) return undefined
	const host = forwardedHost(origins, facts, url, env) ?? url.host
	const protocol = forwardedValue(facts.header('x-forwarded-proto'), env, facts.address)
	const schemes = protocol !== undefined ? [forwardedProtocol(protocol)] : url.protocol === 'https:' || name === 'cloudflare' ? [url.protocol] : webSchemes
	const origin = declaredOrigin(origins, schemes, host)
	if (origin !== undefined) return origin
	const refused = protocol === undefined ? host : `${forwardedProtocol(protocol)}//${host}`
	warnOnce('public-origins', `[meeko] Petición rechazada (421 UNKNOWN_HOST): ${JSON.stringify(refused.slice(0, 200))} no está entre los orígenes públicos (${origins.entries.join(', ')}). Si es una dirección de la aplicación, añádala a ${publicOriginsEnv} o a publicOrigins de server/runtime.ts. Este aviso sale una vez.`)
	return undefined
}

/**
 * Whether an absolute request target (`GET http://host/path`), or the URL that a runtime built on it,
 * names the host of the `Host` header. A proxy or a cache in front may have gone by either of them, so
 * they must agree. For an adapter: the application receives a URL that already has the public origin.
 */
export function targetMatchesHost(target: string, host: string): boolean {
	if (!URL.canParse(target)) return false
	const url = new URL(target)
	const received = `${url.protocol}//${host}`
	return URL.canParse(received) && new URL(received).host === url.host
}

/** {@link resolvePublicOrigin} for a Fetch request whose connection address the adapter recorded. */
export function requestPublicOrigin(origins: PublicOrigins, request: Request, platform: OriginPlatform): string | undefined {
	return resolvePublicOrigin(origins, { url: request.url, address: socketAddressOf(request), header: (name) => request.headers.get(name) }, platform)
}

/**
 * `origin` once the list declares it: with several origins, `publicOrigin` is only the main one, for
 * what no request names.
 * @throws {TypeError} When the list does not declare it, so that neither of them is silently ignored.
 */
export function mainPublicOrigin(origins: PublicOrigins, origin: string): string {
	if (isPublicOrigin(origins, new URL(origin))) return origin
	throw new TypeError(`publicOrigin (MEEKO_PUBLIC_ORIGIN) ${origin} is not in the list of public origins (${origins.entries.join(', ')}): add it to ${publicOriginsEnv}, or remove it`)
}

/** The only origin of the application, if any, or the list when it declares several. */
export interface AdapterOrigins {
	readonly origin?: string | undefined
	readonly origins?: PublicOrigins | undefined
}

/**
 * What an adapter builds the URLs of its requests and Socket handshakes on. `configured` is its own
 * `publicOrigin` option.
 * @throws {TypeError} When `configured` is not an origin or the list does not declare it.
 */
export function adapterOrigins(app: Pick<ServerApp, 'publicOrigin' | 'publicOrigins'>, configured: string | undefined): AdapterOrigins {
	const origin = configured ? publicOriginOf(configured) : app.publicOrigin
	if (!app.publicOrigins) return { origin }
	const origins = parsePublicOrigins(app.publicOrigins, 'publicOrigins')
	if (origin !== undefined) mainPublicOrigin(origins, origin)
	return { origins }
}
