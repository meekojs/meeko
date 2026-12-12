import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { UIBlogAuthor, UIBlogImage, UIBlogTag } from '../types'
import type { blogArticleTheme } from './theme'

/**
 * Snippets de `<UIBlogArticle>`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UIBlogArticle title="La longitud de la línea">
 * 	<snippet name="breadcrumb"><UIBreadcrumb bind:items="trail" /></snippet>
 * 	<UIProse bind:html="html" />
 * </UIBlogArticle>
 * ```
 */
export interface UIBlogArticleSnippets {
	/** El cuerpo, normalmente un `<UIProse>`. */
	default: []
	/** Encima del título: la ruta de navegación, un enlace de vuelta. */
	breadcrumb?: []
	/** Junto a los datos de la entrada: compartir, guardar. */
	actions?: []
	/** Al final del artículo, tras las etiquetas: el autor, una llamada a la acción. */
	footer?: []
}

/**
 * Props de `<UIBlogArticle>`, una entrada de blog completa: un `<article>` que se llama como su título, con el resumen, el
 * autor, la fecha, el tiempo de lectura, la portada, el cuerpo y las etiquetas. Va en la `<UIPage>` de la página, dentro de
 * `<UILayoutBlog>`; su título es el `<h1>`, así que no lleva `<UIPageHeader>`. Los datos son los de una entrada de
 * `<UIBlogPosts>`. Los demás atributos (`id`, `lang`, `data-*`) llegan a la raíz. `ui` añade clases a sus slots: `base`,
 * `header`, `title`, `description`, `details`, `actions`, `image`, `body`, `footer`, `meta`, `author` y `tags`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UIPage>
 * 	<UIBlogArticle bind:title="post.title" bind:description="post.excerpt" bind:date="post.publishedAt" bind:author="{ name: 'Ana Pérez' }">
 * 		<UIProse bind:html="post.html" />
 * 	</UIBlogArticle>
 * </UIPage>
 * ```
 */
export type UIBlogArticleProps = Omit<ElementAttributes<'article'>, 'class' | 'title'> &
	UIThemeProps<
		typeof blogArticleTheme,
		{
			/** Título de la entrada. */
			readonly title: string
			/** Resumen, bajo el título. */
			readonly description?: string
			/** Fecha de publicación en ISO 8601 (`2026-12-12`, o con hora). Se escribe en el idioma del documento, en UTC. */
			readonly date?: string
			/** La fecha ya escrita, en lugar de la que da `date`. */
			readonly dateLabel?: string
			/** Quien la firma. */
			readonly author?: UIBlogAuthor
			/** Minutos de lectura. */
			readonly readingMinutes?: number
			/** Etiquetas, al final del cuerpo. */
			readonly tags?: readonly UIBlogTag[]
			/** Portada, bajo el título. */
			readonly image?: UIBlogImage
			/** Nivel del título; `1` por defecto. */
			readonly headingLevel?: 1 | 2
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
