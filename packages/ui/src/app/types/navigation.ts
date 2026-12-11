import type { UIRouteTarget } from './action'

/** `href` o `to`, excluyentes. */
type UILinkDestination = { readonly href: string; readonly to?: undefined; readonly params?: undefined; readonly search?: undefined; readonly resolve?: undefined; readonly match?: undefined } | (UIRouteTarget & { readonly href?: undefined; readonly resolve?: boolean; readonly match?: 'exact' | 'prefix' })

/**
 * Destino de un enlace dentro de una lista (`items`, `groups`…): `href` para cualquier URL o `to`
 * para una ruta de la aplicación, con `params` y `search` tipados, que navega con `<MeekoLink>` y
 * pasa por los resolvedores de enlaces, así que con `@meekojs/i18n` apunta al idioma del documento o
 * al de `hreflang`. Los dos a la vez son un error de tipos. Con `to`, `aria-current` lo decide la ruta
 * activa y sigue a la navegación del cliente, salvo que el enlace lleve su propio `current`;
 * `match: 'prefix'` marca también sus rutas hijas.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const guide: UILinkTarget = { to: '/docs/[slug]', params: { slug: 'inicio' } }
 * const repository: UILinkTarget = { href: 'https://github.com/meekojs/meeko', target: '_blank' }
 * ```
 */
export type UILinkTarget = UILinkDestination & {
	/** Dónde se abre el enlace. Con `"_blank"` y sin `rel`, añade `rel="noopener noreferrer"`. */
	readonly target?: '_self' | '_blank' | '_parent' | '_top'
	/** Relación con el destino; gana sobre el valor por defecto de `target="_blank"`. */
	readonly rel?: string
	/** Descarga el destino, con el nombre de archivo indicado o el del servidor con `true`. */
	readonly download?: string | boolean
	/** Idioma del destino. Con `to`, también elige el idioma del enlace con `@meekojs/i18n`. */
	readonly hreflang?: string
	/** Idioma del texto del enlace, cuando no es el del documento. */
	readonly lang?: string
	/** Texto de ayuda del enlace. */
	readonly title?: string
	/**
	 * Precarga los datos de la ruta al pasar el puntero por el enlace (`data-meeko-prefetch="data"`), para que el clic
	 * los use sin esperar. Sólo con `to`, o con un `href` que sea una ruta de la aplicación; sin él, el enlace precarga
	 * sólo el código de la ruta.
	 *
	 * @since 1.18.0
	 */
	readonly prefetch?: 'data'
}

/**
 * Un enlace con texto, la unidad de `<UIHeader>`, `<UIFooter>`, `<UINavigationTabs>` y
 * `<UIPageNavigation>`. `current` manda en cualquier enlace: `true` lo marca y `false` lo desmarca.
 * Sin `current`, uno con `to` se marca solo con la ruta activa, y uno con `href` es el actual si
 * coincide con la prop `current` del componente.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const items: UINavigationLink[] = [
 * 	{ label: 'Guía', to: '/docs' },
 * 	{ label: 'Sección', to: '/docs/[slug]', params: { slug: 'inicio' }, current: true },
 * 	{ label: 'GitHub', href: 'https://github.com/meekojs/meeko' },
 * ]
 * ```
 */
export type UINavigationLink = UILinkTarget & {
	/** Texto visible. */
	readonly label: string
	/** Marca (`true`) o desmarca (`false`) el enlace como página actual, por encima de la ruta activa y de la prop `current` del componente. */
	readonly current?: boolean
}

/**
 * La marca de `<UIHeader>` y `<UIFooter>`: un enlace a la portada con imagen, nombre y producto.
 * `width` y `height` de la imagen reservan su espacio, así que su carga no mueve nada.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const brand: UIBrand = { name: 'Meeko', product: 'UI', to: '/', image: { src: '/brand/logo.png', width: 24, height: 24 }, ariaLabel: 'Meeko UI: inicio' }
 * ```
 */
export type UIBrand = UILinkTarget & {
	/** Nombre visible. Con `product`, se oculta en un móvil estrecho. */
	readonly name: string
	/** Producto, tras el nombre. */
	readonly product?: string
	/** Sin producto, oculta también el nombre en un móvil estrecho, para dar sitio a las acciones; requiere `image` y `ariaLabel`. */
	readonly compact?: boolean
	/** Logotipo decorativo: el nombre del enlace lo da el texto o `ariaLabel`. */
	readonly image?: { readonly src: string; readonly width: number; readonly height: number }
	/** Nombre accesible del enlace, si el texto visible no basta. */
	readonly ariaLabel?: string
}
