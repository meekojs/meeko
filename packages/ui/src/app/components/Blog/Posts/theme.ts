// The look of <UIBlogPosts>: rows with a line between them, so the list reads as an index, or cards in columns. How many
// columns there are depends on the width of the list (`@container`), which an aside narrows.
import type { ThemeVariants } from '../../../utils/theme'

import { defineTheme } from '../../../utils/theme'
import { blogMetaSlots } from '../theme'

/**
 * Receta de `UIBlogPosts`: `layout` (`list` o `grid`) y `featured` (de la entrada), con los slots `base`, `list`, `item`,
 * `image`, `text`, `title`, `link`, `description`, `empty`, `meta`, `author` y `tags`.
 *
 * @example
 * ```ts
 * import { blogPostsTheme } from '@meekojs/ui/theme'
 *
 * const { item } = blogPostsTheme({ layout: 'grid' })
 * ```
 */
export const blogPostsTheme = defineTheme({
	slots: {
		// The width is explicit: a container has none of its own, and a flex parent would measure it at zero.
		base: '@container/posts w-full font-sans text-ui-foreground',
		list: 'm-0 grid list-none p-0',
		// The link of the title covers the whole entry, which is the one that shows the focus.
		item: [
			'group/post relative grid min-w-0 content-start gap-x-8 gap-y-4',
			'has-[[data-post-link]:focus-visible]:rounded-md has-[[data-post-link]:focus-visible]:outline-(--ui-focus-ring) has-[[data-post-link]:focus-visible]:outline-offset-4',
		],
		image: 'block aspect-video h-auto w-full rounded-lg border-(length:--ui-border-width) border-ui-border bg-ui-control object-cover',
		text: 'grid min-w-0 content-start gap-2',
		title: 'm-0 font-semibold text-balance',
		link: "text-inherit no-underline decoration-1 underline-offset-4 outline-none group-hover/post:underline after:absolute after:inset-0 after:content-['']",
		description: 'm-0 max-w-(--ui-prose-measure) text-pretty text-ui-muted',
		empty: 'm-0 py-8 text-ui-muted',
		...blogMetaSlots,
	},
	variants: {
		layout: {
			list: { item: 'border-t-(length:--ui-border-width) border-t-ui-border py-7 [li:first-child>&]:border-t-0 [li:first-child>&]:pt-0 [li:last-child>&]:pb-0' },
			grid: { list: 'gap-x-8 gap-y-12 @blog-medium/posts:grid-cols-2 @blog-wide/posts:grid-cols-3' },
		},
		featured: {
			true: { title: 'text-3xl leading-tight', description: 'text-lg leading-relaxed' },
			false: { title: 'text-xl leading-snug', description: 'text-md leading-normal' },
		},
	},
	compoundVariants: [
		// From a tablet on, the image of a row goes to its end; it stays first in the document, before the text.
		{ layout: 'list', featured: false, class: { item: 'has-[>img]:@blog-medium/posts:grid-cols-[minmax(0,1fr)_auto]', image: '@blog-medium/posts:order-last @blog-medium/posts:w-52' } },
		{ layout: 'grid', featured: true, class: { item: 'col-span-full @blog-wide/posts:has-[>img]:grid-cols-2 @blog-wide/posts:items-center' } },
	],
	defaultVariants: {
		layout: 'list',
		featured: false,
	},
})

/** Variantes de la receta de `UIBlogPosts`, derivadas de `blogPostsTheme`. */
export type BlogPostsThemeProps = ThemeVariants<typeof blogPostsTheme>

/** Disposición de `UIBlogPosts`: `list`, en filas, o `grid`, en tarjetas. */
export type UIBlogPostsLayout = NonNullable<BlogPostsThemeProps['layout']>
