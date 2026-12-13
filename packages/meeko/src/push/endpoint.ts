/**
 * Servicios push de los navegadores: los únicos hosts a los que se envía un mensaje si no se indican
 * otros. `*.` admite cualquier subdominio. Chrome, Edge (en Android), Opera y Samsung Internet usan
 * el de Google; Firefox, el de Mozilla; Edge en Windows, el de Microsoft, y Safari, el de Apple.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import { createWebPushSubscriptionSchema, webPushServiceHosts } from "@meekojs/meeko/push";
 *
 * export const subscriptionSchema = createWebPushSubscriptionSchema([...webPushServiceHosts, "push.example.com"]);
 * ```
 */
export const webPushServiceHosts: readonly string[] = Object.freeze(['fcm.googleapis.com', '*.push.services.mozilla.com', '*.notify.windows.com', '*.push.apple.com'])

/** Real endpoints stay under 600 characters. */
const maxEndpointLength = 2048
/** A name with at least two labels whose last one is not a number: never an IP address or `localhost`. */
const hostPattern = /^(?:\*\.)?(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+(?:[a-z][a-z\d-]*[a-z\d])$/

/** Checks the hosts that a project declares, which replace {@link webPushServiceHosts}. */
export function assertPushHosts(hosts: readonly string[]): void {
	for (const host of hosts) {
		if (typeof host !== 'string' || !hostPattern.test(host)) throw new TypeError(`Web Push: ${JSON.stringify(host)} no es un host válido; escribe un nombre completo en minúsculas, como "push.example.com" o "*.example.com"`)
	}
}

/**
 * The endpoint as a URL the server may call, or `undefined`. The browser of any user chooses it, so
 * it must be `https:` on its default port, without credentials, at a known push service: a list of
 * names cannot be bent with a private address, a redirecting domain or DNS rebinding.
 */
export function pushEndpoint(value: unknown, hosts: readonly string[] = webPushServiceHosts): URL | undefined {
	if (typeof value !== 'string' || value.length > maxEndpointLength || !URL.canParse(value)) return undefined
	const url = new URL(value)
	if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') return undefined
	return hosts.some((host) => (host.startsWith('*.') ? url.hostname.endsWith(host.slice(1)) : url.hostname === host)) ? url : undefined
}
