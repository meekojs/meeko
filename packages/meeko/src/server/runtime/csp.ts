import type { ContentSecurityPolicy, ResolvedPageHeaders } from '../../shared/csp'

import { hashSource } from '../../shared/csp'
import { encodeBase64Url } from './base64url'

export { contentSecurityPolicy, resolvePageHeaders } from '../../shared/csp'
export type { ContentSecurityPolicy, PageHeaders, ResolvedPageHeaders } from '../../shared/csp'

/** `'nonce-<base64>'`; base64url characters are valid too. */
const nonceSource = /^'nonce-[A-Za-z0-9+/_-]+={0,2}'$/

/**
 * The policy of JSON responses (API, RPC and navigation payloads), which run no script and embed
 * nothing: no source of any kind, and no framing.
 */
export const JSON_CONTENT_SECURITY_POLICY = "default-src 'none'; frame-ancestors 'none'"

/**
 * The header of a server-rendered document with its nonce or the hashes of its inline scripts and
 * styles. Unlike {@link contentSecurityPolicy}, no source is added to a directive that allows
 * `'unsafe-inline'`, for scripts as for styles: a nonce or a hash makes the browser ignore
 * `'unsafe-inline'`, which the policy keeps for what neither can allow (`style="…"` attributes,
 * `on*` handlers). A directive with `'strict-dynamic'` is the exception: there the browser already
 * ignores `'unsafe-inline'` (it stays only for older browsers) and the host sources, so only a
 * nonce or a hash lets Meeko's scripts run. The policy was validated when the configuration was
 * loaded.
 */
export function documentContentSecurityPolicy(policy: ContentSecurityPolicy, scriptSources: readonly string[], styleSources: readonly string[]): string {
	for (const source of [...scriptSources, ...styleSources]) {
		if (!hashSource.test(source) && !nonceSource.test(source)) throw new TypeError(`contentSecurityPolicy: invalid source ${JSON.stringify(source)}`)
	}
	const directives = new Map<string, string[]>(Object.entries(policy).map(([name, sources]) => [name, [...sources]]))
	const has = (sources: readonly string[], keyword: string): boolean => sources.some((source) => source.toLowerCase() === keyword)
	const extend = (name: string, base: readonly string[] | undefined, sources: readonly string[]): void => {
		if (!sources.length || !base) return
		if (has(base, "'unsafe-inline'") && !has(base, "'strict-dynamic'")) return
		directives.set(name, [...new Set([...base, ...sources])])
	}
	// `<script>` elements follow script-src-elem when the policy has it, else script-src, else default-src.
	const script = directives.has('script-src-elem') ? 'script-src-elem' : 'script-src'
	extend(script, directives.get(script) ?? directives.get('default-src'), scriptSources)
	// `<style>` elements follow style-src-elem when the policy has it, else style-src, else default-src.
	const style = directives.has('style-src-elem') ? 'style-src-elem' : 'style-src'
	extend(style, directives.get(style) ?? directives.get('default-src'), styleSources)
	return [...directives].map(([name, sources]) => [name, ...sources].join(' ')).join('; ')
}

/**
 * What a fetch directive falls back to when the policy lacks it, nearest first (CSP Level 3,
 * "directive fallback list"). Any other `*-src` directive falls back to `default-src`.
 */
const directiveFallbacks: Readonly<Record<string, readonly string[]>> = {
	'default-src': [],
	'script-src-elem': ['script-src', 'default-src'],
	'script-src-attr': ['script-src', 'default-src'],
	'style-src-elem': ['style-src', 'default-src'],
	'style-src-attr': ['style-src', 'default-src'],
	'worker-src': ['child-src', 'script-src', 'default-src'],
	'frame-src': ['child-src', 'default-src'],
}

function fallbacksOf(name: string): readonly string[] {
	return directiveFallbacks[name] ?? (name.endsWith('-src') ? ['default-src'] : [])
}

/** `'none'` matches nothing only alone: next to another source it would be ignored, so it gives way. */
function sourceUnion(base: readonly string[], added: readonly string[]): string[] {
	const sources = [...new Set([...base, ...added])]
	return sources.length > 1 ? sources.filter((source) => source.toLowerCase() !== "'none'") : sources
}

/**
 * The policy of a page's documents: the global policy widened with the page's directives and with
 * its own `frame-ancestors`. Without a global policy, only the page's `frame-ancestors`, which
 * restricts no script or style; `undefined` when there is nothing to send.
 */
export function pageContentSecurityPolicy(policy: ContentSecurityPolicy | undefined, page: ResolvedPageHeaders | undefined): ContentSecurityPolicy | undefined {
	if (!page) return policy
	let merged = policy
	if (policy && page.contentSecurityPolicy) {
		const directives = new Map<string, readonly string[] | undefined>(Object.entries(policy))
		const added = Object.entries(page.contentSecurityPolicy)
		// New directives keep their written order after the global ones.
		for (const [name] of added) if (!directives.has(name)) directives.set(name, undefined)
		// A directive's fallbacks first, so one it inherits already carries the page's sources.
		for (const [name, sources] of added.sort(([a], [b]) => fallbacksOf(a).length - fallbacksOf(b).length)) {
			const inherited = fallbacksOf(name)
				.map((fallback) => directives.get(fallback))
				.find(Boolean)
			directives.set(name, sourceUnion(directives.get(name) ?? inherited ?? [], sources))
		}
		merged = Object.fromEntries(directives) as ContentSecurityPolicy
	}
	if (page.frameAncestors) merged = { ...merged, 'frame-ancestors': page.frameAncestors }
	return merged
}

/** A fresh CSP nonce for one response: 128 random bits in base64url. */
export function createCspNonce(): string {
	return encodeBase64Url(crypto.getRandomValues(new Uint8Array(16)))
}
