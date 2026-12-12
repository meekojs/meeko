import type { UIThemeProps } from '../../types/theme'
import type { UIBlogAuthor } from '../Blog/types'
import type { postMetaTheme } from './theme'

/**
 * Props de `<UIPostMeta>`, la línea de datos de una entrada (autor, fecha y tiempo de lectura) separados por un punto, la
 * misma de `<UIBlogArticle>` y `<UIBlogPosts>`, para el encabezado de una página de blog que no es ninguno de ellos
 * (el `heading` de `<UILayoutBlog>`). Sin ninguno de los tres datos no pinta nada. La fecha se escribe en el idioma del
 * documento, en UTC. `ui` añade clases a sus slots: `base` y `author`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UIPostMeta date="2026-12-12" bind:author="{ name: 'Ana Pérez' }" bind:readingMinutes="4" />
 * ```
 */
export type UIPostMetaProps = UIThemeProps<
	typeof postMetaTheme,
	{
		/** Fecha de publicación en ISO 8601 (`2026-12-12`, o con hora). */
		readonly date?: string
		/** La fecha ya escrita, en lugar de la que da `date`. */
		readonly dateLabel?: string
		/** Quien firma. */
		readonly author?: UIBlogAuthor
		/** Minutos de lectura. */
		readonly readingMinutes?: number
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
>
