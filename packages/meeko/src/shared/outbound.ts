/** Path of the redirector when nothing else is said. */
export const defaultOutboundPath = '/go'
/** A slug goes in a URL and in a log as written. */
const slugPattern = /^[A-Za-z0-9](?:[\w-]{0,98}[A-Za-z0-9])?$/
/** Where a click comes from: a label of the site, never free text nor an address. */
const sourcePattern = /^[\w./-]{1,64}$/

export const isOutboundSlug = (value: string): boolean => slugPattern.test(value)
export const isOutboundSource = (value: string): boolean => sourcePattern.test(value)

/** An absolute http(s) URL without credentials, or `undefined`. */
export function outboundUrl(value: string): URL | undefined {
	try {
		const url = new URL(value)
		return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url : undefined
	} catch {
		return undefined
	}
}

/**
 * Un enlace a otro sitio, para {@link outboundLink}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { OutboundLink } from "@meekojs/meeko/framework";
 *
 * const offer: OutboundLink = { url: "https://shop.example/desk", slug: "desk" };
 * ```
 */
export interface OutboundLink {
	/** Destino: una URL absoluta `https:` o `http:`. */
	readonly url: string
	/** Con él, el enlace sale por el redirector, que cuenta el clic; sin él, sale directo. */
	readonly slug?: string | undefined
	/** Si alguien paga por el enlace. Por defecto, los del redirector sí y los directos no. */
	readonly sponsored?: boolean | undefined
}

/**
 * Opciones de {@link outboundLink}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { OutboundLinkOptions } from "@meekojs/meeko/framework";
 *
 * const options: OutboundLinkOptions = { path: "/out", from: "home" };
 * ```
 */
export interface OutboundLinkOptions {
	/** Ruta del redirector, la misma de `defineOutboundRedirect`; por defecto, `/go`. */
	readonly path?: string
	/**
	 * De dónde sale el clic, como `home` o `blog/sillas`: letras, números y `_ - . /`, hasta 64. Va en
	 * `?from=`; no pongas nada que identifique a una persona.
	 */
	readonly from?: string
}

/**
 * Atributos de un enlace de salida.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { OutboundAttributes } from "@meekojs/meeko/framework";
 *
 * const attributes: OutboundAttributes = { href: "/go/desk", rel: "sponsored nofollow noopener" };
 * ```
 */
export interface OutboundAttributes {
	/** La ruta del redirector o el destino. */
	readonly href: string
	/** `sponsored nofollow noopener` en un enlace de pago, `nofollow noopener` en otro del redirector y `noopener` en uno directo. */
	readonly rel: string
}

/**
 * Decide si un enlace a otro sitio sale directo o por el redirector de `defineOutboundRedirect`, y con
 * qué `rel`. Es una función pura: sirve igual en el servidor y en el navegador.
 *
 * @param link Destino y, si el clic se cuenta, su slug.
 * @param options Ruta del redirector y origen del clic.
 * @returns `href` y `rel`.
 * @throws {TypeError} Si el destino no es `http(s):`, o el slug o el origen no son válidos.
 * @since 2.0.0
 * @example
 * ```ts
 * import { outboundLink } from "@meekojs/meeko/framework";
 *
 * outboundLink({ url: "https://shop.example/desk", slug: "desk" }, { from: "home" });
 * // { href: "/go/desk?from=home", rel: "sponsored nofollow noopener" }
 * outboundLink({ url: "https://example.com/" });
 * // { href: "https://example.com/", rel: "noopener" }
 * ```
 */
export function outboundLink(link: OutboundLink, options: OutboundLinkOptions = {}): OutboundAttributes {
	const url = outboundUrl(link.url)
	if (!url) throw new TypeError('outboundLink: url must be an absolute http(s) URL without credentials')
	const { slug } = link
	const sponsored = link.sponsored ?? slug !== undefined
	const rel = sponsored ? 'sponsored nofollow noopener' : slug === undefined ? 'noopener' : 'nofollow noopener'
	if (slug === undefined) return { href: url.href, rel }
	if (!isOutboundSlug(slug)) throw new TypeError(`outboundLink: invalid slug ${JSON.stringify(slug)}`)
	const { from, path = defaultOutboundPath } = options
	if (from !== undefined && !isOutboundSource(from)) throw new TypeError(`outboundLink: invalid from ${JSON.stringify(from)}`)
	return { href: `${path}/${slug}${from === undefined ? '' : `?from=${encodeURIComponent(from)}`}`, rel }
}
