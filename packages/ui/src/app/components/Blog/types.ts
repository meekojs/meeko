import type { UILinkTarget } from '../../types/navigation'

/**
 * Quien firma una entrada de blog. Con `href`, o con `to` para una ruta de la aplicación, su nombre es un enlace.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * const author: UIBlogAuthor = { name: 'Ana Pérez', image: '/ana.webp', to: '/about' }
 * ```
 */
export type UIBlogAuthor = {
	/** Nombre visible. */
	readonly name: string
	/** URL de su foto; sin ella, sus iniciales. */
	readonly image?: string
} & (UILinkTarget | { readonly href?: undefined; readonly to?: undefined })

/**
 * Una etiqueta de una entrada de blog. Con `href` o `to` enlaza, por ejemplo, con el listado filtrado.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * const tag: UIBlogTag = { label: 'IA', href: '/blog?tag=ia' }
 * ```
 */
export type UIBlogTag = {
	/** Texto visible. */
	readonly label: string
} & (UILinkTarget | { readonly href?: undefined; readonly to?: undefined })

/**
 * La imagen de una entrada de blog. `width` y `height` reservan su espacio, así que su carga no mueve nada.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * const image: UIBlogImage = { src: '/blog/line.webp', width: 1280, height: 800, alt: 'Una página con su columna de lectura' }
 * ```
 */
export interface UIBlogImage {
	readonly src: string
	readonly width: number
	readonly height: number
	/** Lo que se ve, si la imagen dice algo que el texto no; vacío por defecto. */
	readonly alt?: string
}

/**
 * Una entrada de `<UIBlogPosts>`: el destino (`href`, o `to` para una ruta de la aplicación) y lo que se sabe de ella.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * const post: UIBlogPost = {
 * 	to: '/blog/[slug]',
 * 	params: { slug: 'ancho-de-linea' },
 * 	title: 'La longitud de la línea',
 * 	description: 'Por qué 70 caracteres.',
 * 	date: '2026-12-12',
 * 	readingMinutes: 4,
 * }
 * ```
 */
export type UIBlogPost = UILinkTarget & {
	/** Título, que es también el texto del enlace. */
	readonly title: string
	/** Resumen. */
	readonly description?: string
	/** Fecha de publicación en ISO 8601 (`2026-12-12`, o con hora). Se escribe en el idioma del documento, en UTC. */
	readonly date?: string
	/** La fecha ya escrita, en lugar de la que da `date`. */
	readonly dateLabel?: string
	/** Quien la firma. */
	readonly author?: UIBlogAuthor
	/** Minutos de lectura. */
	readonly readingMinutes?: number
	/** Etiquetas. */
	readonly tags?: readonly UIBlogTag[]
	/** Imagen de portada. */
	readonly image?: UIBlogImage
}
