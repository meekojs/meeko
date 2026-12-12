// The look of <UIBlogArticle>: the heading of an entry, its cover and its text, in one column whose width is the one of
// what holds it (the reading column of <UILayoutBlog>).
import type { ThemeVariants } from '../../../utils/theme'

import { defineTheme } from '../../../utils/theme'
import { blogMetaSlots } from '../theme'

/**
 * Receta de `UIBlogArticle`, con los slots `base`, `header`, `title`, `description`, `details` (la fila de los datos y las
 * acciones), `actions`, `image`, `body`, `footer`, `meta`, `author` y `tags`.
 *
 * @example
 * ```ts
 * import { blogArticleTheme } from '@meekojs/ui/theme'
 *
 * const { title } = blogArticleTheme()
 * ```
 */
export const blogArticleTheme = defineTheme({
	slots: {
		base: 'grid w-full min-w-0 gap-10 font-sans text-ui-foreground',
		header: 'grid min-w-0 gap-4',
		title: 'm-0 text-4xl leading-tight font-semibold tracking-display text-balance',
		description: 'm-0 max-w-(--ui-prose-measure) text-xl leading-relaxed text-pretty text-ui-muted',
		details: 'mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 empty:hidden',
		actions: 'flex flex-wrap items-center gap-2',
		image: 'block h-auto w-full rounded-lg border-(length:--ui-border-width) border-ui-border bg-ui-control',
		body: 'min-w-0',
		footer: 'grid min-w-0 gap-8',
		...blogMetaSlots,
	},
})

/** Variantes de la receta de `UIBlogArticle`, derivadas de `blogArticleTheme`. */
export type BlogArticleThemeProps = ThemeVariants<typeof blogArticleTheme>
