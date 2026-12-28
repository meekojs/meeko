import type { MeekoConfig, ServerHeaders, ServerResponseConfig } from '../modules/define-meeko-config'
import type { ContentSecurityPolicy } from '../server/runtime/csp'

/**
 * The policy of `server.secureDefaults`. Meeko adds to it the nonce or the hashes of each page, so
 * its own inline scripts and `<style>` elements run. `style-src` keeps `'unsafe-inline'` because
 * components write `style="…"` attributes, which no hash allows; scripts get no such exception.
 * `img-src` admits `data:` for the empty icon (`data:,`) that Meeko writes in a page without its own,
 * which `default-src 'self'` alone would block with an error in the console.
 */
export const secureDefaultPolicy: ContentSecurityPolicy = Object.freeze({
	'default-src': ["'self'"],
	'style-src': ["'self'", "'unsafe-inline'"],
	'img-src': ["'self'", 'data:'],
	'object-src': ["'none'"],
	'base-uri': ["'none'"],
	'frame-ancestors': ["'none'"],
	'form-action': ["'self'"],
})

/** The headers of `server.secureDefaults`, for every origin. */
export const secureDefaultHeaders: Readonly<Record<string, string>> = Object.freeze({
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'Cross-Origin-Opener-Policy': 'same-origin',
	'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
})

/**
 * `Strict-Transport-Security` of `server.secureDefaults`, only with an HTTPS `site` that is not a
 * local host: a browser keeps it for the host, whatever the port, so one sent by a preview on
 * `https://localhost` would move every other local project to HTTPS for a year. It has no
 * `includeSubDomains`, which would bind other hosts.
 */
export const secureDefaultTransport = 'max-age=31536000'

/** Hosts that a browser treats as this machine: HSTS never goes there. */
function localHost(hostname: string): boolean {
	return hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname)
}

/**
 * The `Content-Security-Policy` and the headers that a server adapter applies. Without
 * `secureDefaults` they are those of the configuration. With it, a directive of
 * `contentSecurityPolicy` replaces the one of {@link secureDefaultPolicy} and adds the rest, and a
 * header of `headers` (global or by path) wins over the one of {@link secureDefaultHeaders} with
 * its name. `contentSecurityPolicy: false` leaves the policy out and keeps the headers. `site` is
 * the public origin of the configuration, which decides `Strict-Transport-Security`.
 */
export function serverResponseSecurity(server: ServerResponseConfig | undefined, site?: string): { readonly contentSecurityPolicy?: ContentSecurityPolicy; readonly headers?: ServerHeaders } {
	const policy = server?.contentSecurityPolicy || undefined
	if (!server?.secureDefaults) return { ...(policy ? { contentSecurityPolicy: policy } : {}), ...(server?.headers ? { headers: server.headers } : {}) }
	const origin = site ? new URL(site) : undefined
	const transport = origin?.protocol === 'https:' && !localHost(origin.hostname) ? { 'Strict-Transport-Security': secureDefaultTransport } : {}
	// The runtime applies the global headers in order and a later one wins, so the defaults go first.
	return {
		...(server.contentSecurityPolicy === false ? {} : { contentSecurityPolicy: { ...secureDefaultPolicy, ...policy } }),
		headers: { ...secureDefaultHeaders, ...transport, ...server.headers },
	}
}

/**
 * The policy and headers of the adapters with a server for a configuration, whatever adapter a
 * build targets: the static adapter writes its own files, so it has none here.
 */
export function configuredResponseSecurity(config: MeekoConfig): ReturnType<typeof serverResponseSecurity> {
	return serverResponseSecurity(config.server && config.server.adapter !== 'static' ? config.server : undefined, config.site)
}
