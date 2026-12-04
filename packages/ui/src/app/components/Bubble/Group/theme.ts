// The look of <UIBubbleGroup>: bubbles of the same author one after the other. Its children chain their corners: the
// ones that touch another bubble square the corner of the side of the author, so that the stack reads as one speech.
import type { ThemeVariants } from '../../../utils/theme'

import { defineTheme } from '../../../utils/theme'

/**
 * Receta de `UIBubbleGroup`: `align` (`start` o `end`). Apila las burbujas con un hueco pequeño y encadena sus esquinas
 * del lado del autor: la primera las redondea arriba, la última tiene la cola abajo y las de en medio las cuadran.
 *
 * @example
 * ```ts
 * import { bubbleGroupTheme } from '@meekojs/ui/theme'
 *
 * const base = bubbleGroupTheme({ align: 'end' })
 * ```
 */
export const bubbleGroupTheme = defineTheme({
	base: 'm-0 flex min-w-0 flex-col gap-0.5',
	variants: {
		align: {
			start: 'items-start [&>:not(:first-child)]:rounded-ss-sm [&>:not(:last-child)]:rounded-es-sm',
			end: 'items-end [&>:not(:first-child)]:rounded-se-sm [&>:not(:last-child)]:rounded-ee-sm',
		},
	},
	defaultVariants: { align: 'start' },
})

/** Variantes de la receta de `UIBubbleGroup`, derivadas de `bubbleGroupTheme`. */
export type BubbleGroupThemeProps = ThemeVariants<typeof bubbleGroupTheme>
