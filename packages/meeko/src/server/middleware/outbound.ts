import type { ServerMiddleware } from './index'

import { defaultOutboundPath, isOutboundSlug, isOutboundSource, outboundUrl } from '../../shared/outbound'

/** How long the visitor may wait for `onClick`: the redirect matters more than its record. */
const recordTimeoutMs = 1_000
const hostPattern = /^(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*$/

/**
 * Destino de un enlace de {@link defineOutboundRedirect}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { OutboundDestination } from "@meekojs/meeko/server";
 *
 * const desk: OutboundDestination = { url: "https://shop.example/desk", params: { utm_campaign: "spring" } };
 * ```
 */
export interface OutboundDestination {
	/** URL absoluta `https:` o `http:`. */
	readonly url: string
	/** Parámetros de este enlace; sustituyen a los de la URL y a los de `params` del redirector. */
	readonly params?: Readonly<Record<string, string>>
}

/**
 * Un clic en un enlace de salida. No lleva la IP, el user agent, las cookies ni el `Referer`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { OutboundClick } from "@meekojs/meeko/server";
 *
 * const save = (click: OutboundClick) => db.query("insert into clicks (id, slug, source) values ($1, $2, $3)", [click.id, click.slug, click.source]);
 * ```
 */
export interface OutboundClick {
	/** ID aleatorio del clic, el mismo que recibe el destino en `clickParam`. */
	readonly id: string
	/** Slug del enlace. */
	readonly slug: string
	/** Host del destino. */
	readonly host: string
	/** Momento, en milisegundos desde la época. */
	readonly at: number
	/** Etiqueta de `?from=`, si es válida; la escribe el visitante, así que puede ser falsa. */
	readonly source?: string
}

/** A stored destination: its URL, or the URL with its own parameters. */
type StoredDestination = string | OutboundDestination

/**
 * Opciones de {@link defineOutboundRedirect}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { OutboundRedirectOptions } from "@meekojs/meeko/server";
 *
 * const options: OutboundRedirectOptions = { links: { desk: "https://shop.example/desk" }, params: { utm_source: "my-site" } };
 * ```
 */
export interface OutboundRedirectOptions {
	/** Ruta de la que cuelgan los slugs; por defecto, `/go`. */
	readonly path?: string
	/**
	 * Los destinos guardados, por slug, o una función que busca uno y devuelve `null` si no existe. Con
	 * una función, `allowedHosts` es obligatorio. El destino nunca sale de la petición.
	 */
	readonly links: Readonly<Record<string, StoredDestination>> | ((slug: string) => StoredDestination | null | undefined | Promise<StoredDestination | null | undefined>)
	/** Hosts a los que se puede salir: exactos (`shop.example`) o sus subdominios (`*.shop.example`). */
	readonly allowedHosts?: readonly string[]
	/** Parámetros de origen que se añaden a todo destino que no los tenga ya, como `{ utm_source: "mi-sitio" }`. */
	readonly params?: Readonly<Record<string, string>>
	/** Parámetro con el que el destino recibe el ID del clic, como `subid`. Sin él, no se envía. */
	readonly clickParam?: string
	/**
	 * Guarda el clic. Se espera como mucho un segundo, y su fallo no impide la redirección. Ni `HEAD` ni
	 * la precarga del navegador cuentan. Cualquiera puede pedir estas URL muchas veces: agrega o limita
	 * lo que guardas.
	 */
	readonly onClick?: (click: OutboundClick) => unknown
}

function hostAllowed(host: string, allowed: readonly string[] | undefined): boolean {
	return !allowed || allowed.some((entry) => (entry.startsWith('*.') ? host.endsWith(entry.slice(1)) : host === entry))
}

/** The stored destination as a URL that may be redirected to, or `undefined`. */
function destinationUrl(stored: StoredDestination, allowedHosts: readonly string[] | undefined): URL | undefined {
	const url = outboundUrl(typeof stored === 'string' ? stored : stored.url)
	return url && hostAllowed(url.hostname, allowedHosts) ? url : undefined
}

async function record(onClick: NonNullable<OutboundRedirectOptions['onClick']>, click: OutboundClick): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined
	const saved = (async () => onClick(click))().catch((error: unknown) => {
		// Its message may carry data of the store.
		console.error(`[meeko] outbound click on ${click.slug} was not recorded (${error instanceof Error ? error.name : typeof error})`)
	})
	await Promise.race([saved, new Promise((resolve) => (timer = setTimeout(resolve, recordTimeoutMs)))])
	clearTimeout(timer)
}

/**
 * Middleware de servidor para los enlaces de salida de afiliados o campañas: `GET /go/<slug>` redirige
 * con un `302` al destino guardado con ese slug, le añade los parámetros de origen y el ID del clic, y
 * entrega el clic a `onClick` sin datos personales. Un slug desconocido sigue su curso y acaba en la
 * página 404.
 *
 * No hay redirección abierta: la petición sólo elige el slug, nunca la URL ni sus parámetros, y el
 * destino debe ser `http(s):` y, con `allowedHosts`, de uno de sus hosts. La respuesta no se guarda en
 * cachés ni se indexa. Enlázalo con `outboundLink`, que decide el `href` y el `rel`.
 *
 * @param options Destinos, hosts permitidos, parámetros y registro del clic.
 * @returns El middleware, para el export por defecto de `server/middleware/<nombre>.ts`.
 * @throws {TypeError} Si la ruta, un slug, un destino o un host no son válidos, o falta `allowedHosts`.
 * @since 2.0.0
 * @example
 * ```ts
 * // server/middleware/go.ts
 * import { defineOutboundRedirect } from "@meekojs/meeko/server";
 * import { findLink, saveClick } from "../utils/links";
 *
 * export default defineOutboundRedirect({
 *   links: (slug) => findLink(slug), // { url } o null
 *   allowedHosts: ["shop.example", "*.partner.example"],
 *   params: { utm_source: "mi-sitio" },
 *   clickParam: "subid",
 *   onClick: (click) => saveClick(click),
 * });
 * ```
 */
export function defineOutboundRedirect(options: OutboundRedirectOptions): ServerMiddleware {
	const { allowedHosts, clickParam, links, onClick, params = {}, path = defaultOutboundPath } = options
	if (!/^(?:\/[\w-]+)+$/.test(path)) throw new TypeError(`defineOutboundRedirect: invalid path ${JSON.stringify(path)}`)
	for (const host of allowedHosts ?? []) if (!hostPattern.test(host)) throw new TypeError(`defineOutboundRedirect: invalid host ${JSON.stringify(host)}; use a lowercase hostname such as "shop.example" or "*.shop.example"`)
	if (typeof links === 'function') {
		if (!allowedHosts?.length) throw new TypeError('defineOutboundRedirect: links as a function requires allowedHosts')
	} else {
		for (const [slug, stored] of Object.entries(links)) {
			if (!isOutboundSlug(slug)) throw new TypeError(`defineOutboundRedirect: invalid slug ${JSON.stringify(slug)}`)
			if (!destinationUrl(stored, allowedHosts)) throw new TypeError(`defineOutboundRedirect: the destination of ${slug} must be an http(s) URL of an allowed host`)
		}
	}
	const find = typeof links === 'function' ? links : (slug: string) => (Object.hasOwn(links, slug) ? links[slug] : undefined)
	const prefix = `${path}/`

	return async (request, next) => {
		const requested = new URL(request.url)
		const slug = requested.pathname.startsWith(prefix) ? requested.pathname.slice(prefix.length) : ''
		if (!isOutboundSlug(slug)) return next()
		if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
		const stored = await find(slug)
		if (!stored) return next()
		const url = destinationUrl(stored, allowedHosts)
		if (!url) {
			console.error(`[meeko] outbound link ${slug}: its destination is not an http(s) URL of allowedHosts`)
			return next()
		}
		for (const [name, value] of Object.entries(params)) if (!url.searchParams.has(name)) url.searchParams.set(name, value)
		for (const [name, value] of Object.entries((typeof stored === 'object' && stored.params) || {})) url.searchParams.set(name, value)
		// A HEAD or a prefetch is not a visit: it gets no click ID either.
		if (request.method === 'GET' && !/prefetch|prerender/i.test(`${request.headers.get('sec-purpose')} ${request.headers.get('purpose')}`)) {
			const source = requested.searchParams.get('from')
			const click: OutboundClick = { id: crypto.randomUUID(), slug, host: url.hostname, at: Date.now(), ...(source !== null && isOutboundSource(source) ? { source } : {}) }
			if (clickParam) url.searchParams.set(clickParam, click.id)
			if (onClick) await record(onClick, click)
		}
		return new Response(null, { status: 302, headers: { location: url.href, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'strict-origin' } })
	}
}
