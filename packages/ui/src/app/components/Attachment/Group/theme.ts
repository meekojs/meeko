// The look of <UIAttachmentGroup>: the list of attachments, in a column, in a grid or in a row that scrolls. The group
// gives the width to the attachments that it holds with `--ui-attachment-width`, which each one reads.
import type { ThemeVariants } from '../../../utils/theme'

import { defineTheme } from '../../../utils/theme'

/**
 * Receta de `UIAttachmentGroup`: `layout` (`list`, `grid` o `scroll`), con los slots `base` (la lista) y `scroller` (la
 * caja que desplaza, sólo con `scroll`). Sin ella es `list`: una columna. `grid` reparte los adjuntos en columnas de
 * `--ui-attachment-grid-min` o más, y `scroll` los pone en una fila de `--ui-attachment-scroll-width` cada uno, dentro
 * de un `<UIScrollArea>` horizontal. Sus adjuntos son `<UIAttachment as="li">`.
 *
 * @example
 * ```ts
 * import { attachmentGroupTheme } from '@meekojs/ui/theme'
 *
 * const { base } = attachmentGroupTheme({ layout: 'grid' })
 * ```
 */
export const attachmentGroupTheme = defineTheme({
	slots: {
		base: 'm-0 flex min-w-0 list-none p-0',
		scroller: 'w-full pb-2',
	},
	variants: {
		layout: {
			list: { base: 'flex-col gap-2' },
			grid: { base: 'grid w-full grid-cols-[repeat(auto-fill,minmax(var(--ui-attachment-grid-min),1fr))] gap-2 [--ui-attachment-width:100%]' },
			scroll: { base: 'w-max flex-row gap-2 [--ui-attachment-width:var(--ui-attachment-scroll-width)] [&>*]:flex-none' },
		},
	},
	defaultVariants: { layout: 'list' },
})

/** Variantes de la receta de `UIAttachmentGroup`, derivadas de `attachmentGroupTheme`. */
export type AttachmentGroupThemeProps = ThemeVariants<typeof attachmentGroupTheme>
