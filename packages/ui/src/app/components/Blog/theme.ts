// What <UIBlogPosts> and <UIBlogArticle> share: the line with the author, the date and the reading time, and the tags.
import { focusRing } from '../../theme/base/focus'

/** A link inside an entry: over the link of the title, which covers the whole entry in a list. */
export const blogInnerLink = ['relative z-1 rounded-sm text-inherit no-underline decoration-current hover:underline', focusRing]

/** The slots of that line and of the tags, the same in both recipes. */
export const blogMetaSlots = {
	// A dot between two facts; it is decoration, so it is not in the text.
	meta: "flex flex-wrap items-center gap-y-1 text-sm leading-normal text-ui-muted [&>*:not(:last-child)]:after:mx-2 [&>*:not(:last-child)]:after:content-['·'/'']",
	author: 'inline-flex items-center',
	tags: 'm-0 flex list-none flex-wrap gap-1.5 p-0',
}
