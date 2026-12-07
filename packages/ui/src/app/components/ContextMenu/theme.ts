// The look of <UIContextMenu>: the list is the one of <UIMenu> (../Menu/theme.ts), so this recipe only has the zone that
// opens it, with the ring of the focus when it takes it, and the point where the pointer was, the anchor of the list.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIContextMenu`, con los slots `base` (la zona), `anchor` (el punto donde se abre el menú) y `menu` (la
 * lista, que pinta `UIMenu`), y `focusable`, que le da a la zona el anillo de foco de la biblioteca.
 *
 * @example
 * ```ts
 * import { contextMenuTheme } from '@meekojs/ui/theme'
 *
 * const { base } = contextMenuTheme({ focusable: true })
 * ```
 */
export const contextMenuTheme = defineTheme({
	slots: {
		/**
		 * The zone: a box that wraps what the menu is for. While a finger waits to be a long press (`data-pressing`), the
		 * text under it is not selected and iOS does not offer its callout: the menu is the answer to that press.
		 */
		base: 'block data-pressing:[-webkit-touch-callout:none] data-pressing:select-none',
		/** The point of the pointer, a box without size that the script moves with CSSOM: the list opens on it. */
		anchor: 'pointer-events-none fixed size-0',
		/**
		 * The list: the one of <UIMenu>, with two differences. It also tries the opposite corner, because a pointer near
		 * the corner of the window has neither side to the right nor below. And it takes no pointer while it fades out, so
		 * that the next right click on the same place reaches the zone and not the list that is leaving.
		 */
		menu: ['[position-try-fallbacks:flip-block,flip-inline,flip-block_flip-inline]', 'not-open:pointer-events-none'],
	},
	variants: {
		/** The zone takes the keyboard focus (`tabindex="0"`), and shows it. */
		focusable: {
			true: { base: ['rounded-md', focusRing] },
			false: '',
		},
	},
	defaultVariants: {
		focusable: false,
	},
})

/** Variantes de la receta de `UIContextMenu`, derivadas de `contextMenuTheme`. */
export type ContextMenuThemeProps = ThemeVariants<typeof contextMenuTheme>
