// The look of <UIEmpty>: a title, its help and the actions of the `actions` snippet, inline in the content or as a
// panel, a neutral surface (styles/surfaces.css) with its border; `inline` paints nothing and reads the context of its
// parent. It has no color of its own: `layout` is where it sits, not a treatment of
// the catalog.
import type { ThemeVariants } from '../../utils/theme'

import { messageActions } from '../../theme/base/message'
import { defineTheme } from '../../utils/theme'

/**
 * Receta de `UIEmpty`: `layout` (`inline` o `panel`), con los slots `base`, `title`, `description` y `actions`.
 * Sin ella es `inline`.
 *
 * @example
 * ```ts
 * import { emptyTheme } from '@meekojs/ui/theme'
 *
 * const { base } = emptyTheme({ layout: 'panel' })
 * ```
 */
export const emptyTheme = defineTheme({
	slots: {
		base: 'grid justify-items-start gap-2 font-sans text-md leading-normal font-regular text-ui-foreground',
		title: 'm-0 font-semibold',
		description: 'm-0 text-ui-muted',
		actions: messageActions,
	},
	variants: {
		layout: {
			inline: { base: 'py-4' },
			panel: { base: 'ui-surface-neutral rounded-lg border-(length:--ui-border-width) border-solid border-ui-border bg-ui-surface p-6' },
		},
	},
	defaultVariants: {
		layout: 'inline',
	},
})

/** Variantes de la receta de `UIEmpty`, derivadas de `emptyTheme`. */
export type EmptyThemeProps = ThemeVariants<typeof emptyTheme>
