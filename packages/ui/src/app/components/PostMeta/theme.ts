// The look of <UIPostMeta>: the line of facts of an entry of a blog (author, date, reading time) that <UIBlogArticle> and
// <UIBlogPosts> paint (`blogMetaSlots`, ../Blog/theme.ts), for the heading of a page that is not one of them.
import type { ThemeVariants } from '../../utils/theme'

import { defineTheme } from '../../utils/theme'
import { blogMetaSlots } from '../Blog/theme'

/**
 * Receta de `UIPostMeta`, con los slots `base` (la línea de datos, con un punto entre uno y otro) y `author`.
 *
 * @example
 * ```ts
 * import { postMetaTheme } from '@meekojs/ui/theme'
 *
 * const { base } = postMetaTheme()
 * ```
 */
export const postMetaTheme = defineTheme({
	slots: {
		base: blogMetaSlots.meta,
		author: blogMetaSlots.author,
	},
})

/** Variantes de la receta de `UIPostMeta`, derivadas de `postMetaTheme`. */
export type PostMetaThemeProps = ThemeVariants<typeof postMetaTheme>
