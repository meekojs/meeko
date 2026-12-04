// The look of <UIHoverCard>: the content is the `none` role of the popover (../Popover/theme.ts), a raised surface in
// the top layer, wider than a tooltip and with the padding of a panel, because it holds a profile or a preview and
// not a sentence. Its width is a token (`--ui-hover-card-width`). The trigger is, without a trigger of its own, a
// button that looks like a link: the card previews where the link goes, so it keeps the text around it.
import type { ThemeVariants } from '../../utils/theme'

import { focusRing } from '../../theme/base/focus'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIHoverCard`, con los slots `base` (el contenido, el elemento con `popover`) y `trigger` (el
 * `<button>` que pinta Meeko cuando no hay un disparador propio).
 *
 * @example
 * ```ts
 * import { hoverCardTheme } from '@meekojs/ui/theme'
 *
 * const { base, trigger } = hoverCardTheme()
 * ```
 */
export const hoverCardTheme = defineTheme({
	slots: {
		/** The content: its place, its surface and its motion are the ones of `popoverTheme`; this is what makes it a card. */
		base: 'w-[min(var(--ui-hover-card-width),calc(100vw-var(--ui-space-8)))] p-4 text-md [box-shadow:var(--ui-shadow-md)]',
		/** The trigger that <UIHoverCard> paints: text that is a link or a button, with the focus ring of the library. */
		trigger: ['cursor-pointer [border:0] bg-transparent p-0 [color:inherit] [font:inherit] underline decoration-ui-border-strong underline-offset-4 hover:decoration-current', focusRing],
	},
})

/** Variantes de la receta de `UIHoverCard`, derivadas de `hoverCardTheme`. */
export type HoverCardThemeProps = ThemeVariants<typeof hoverCardTheme>
