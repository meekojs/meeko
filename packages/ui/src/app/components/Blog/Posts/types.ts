import type { UIThemeProps } from '../../../types/theme'
import type { UIBlogPost } from '../types'
import type { blogPostsTheme, UIBlogPostsLayout } from './theme'

export type { UIBlogPostsLayout }

/**
 * Snippets de `<UIBlogPosts>`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UIBlogPosts bind:posts="posts"><snippet name="empty">Nada con esa etiqueta. <a href="/blog">Ver todas</a></snippet></UIBlogPosts>
 * ```
 */
export interface UIBlogPostsSnippets {
	/** Lo que se ve sin entradas, en lugar de `emptyText`. */
	empty?: []
}

/**
 * Props de `<UIBlogPosts>`, el listado de entradas de un blog. Cada entrada es un `<article>` con su imagen, fecha, autor,
 * tiempo de lectura, título, resumen y etiquetas, y toda ella lleva a su página: el enlace es el título, así que un lector
 * de pantalla oye sólo su texto, y las etiquetas y el autor con destino siguen siendo enlaces propios. `layout` las pone en
 * filas separadas por una línea (`list`) o en tarjetas (`grid`), y `featured` destaca la primera. Las columnas dependen del
 * ancho del listado, no del de la ventana. `ui` añade clases a sus slots: `base`, `list`, `item`, `image`, `text`, `title`,
 * `link`, `description` y `empty`, y a los de la línea de datos y las etiquetas: `meta`, `author` y `tags`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UIPage>
 * 	<UIPageHeader title="Blog" />
 * 	<UIBlogPosts featured label="Entradas" bind:posts="posts" />
 * </UIPage>
 * ```
 */
export type UIBlogPostsProps = UIThemeProps<
	typeof blogPostsTheme,
	{
		/** Las entradas, en orden. */
		readonly posts: readonly UIBlogPost[]
		/** Cómo se ponen: `"list"` (por defecto), en filas, o `"grid"`, en tarjetas. */
		readonly layout?: UIBlogPostsLayout
		/** Destaca la primera, con su imagen a todo el ancho y el título mayor; `false` por defecto. */
		readonly featured?: boolean
		/** Nivel del título de cada entrada; `2` por defecto. */
		readonly headingLevel?: 2 | 3 | 4
		/** `aria-label` del listado. */
		readonly label?: string
		/** Texto sin entradas; por defecto, `blog.empty` de los mensajes. */
		readonly emptyText?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
>
