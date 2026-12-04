import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { UIBubbleAlign } from '../theme'
import type { bubbleGroupTheme } from './theme'

/**
 * Props de `<UIBubbleGroup>`, varias burbujas seguidas del mismo autor: un `<div role="group">` que las apila con un hueco
 * pequeño, las alinea a un lado y encadena sus esquinas, de modo que las que tocan a otra cuadran la del lado del autor y
 * el conjunto se lee como una sola intervención. Cada `<UIBubble>` conserva su `align`: el del grupo es el mismo. Los demás
 * atributos, como `aria-label`, llegan al `<div>`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIBubbleGroup align="end" aria-label="Mensajes de Luis">
 * 	<UIBubble align="end" variant="primary">Ya salgo.</UIBubble>
 * 	<UIBubble align="end" variant="primary">Llego en diez minutos.</UIBubble>
 * </UIBubbleGroup>
 * ```
 */
export type UIBubbleGroupProps = Omit<ElementAttributes<'div'>, 'class' | 'role'> &
	UIThemeProps<
		typeof bubbleGroupTheme,
		{
			/** Lado del autor: `start` o `end`; `"start"` por defecto. */
			readonly align?: UIBubbleAlign
			/** Clases adicionales del `<div>`. */
			readonly class?: string
		}
	>
