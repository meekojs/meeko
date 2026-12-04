import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { bubbleTheme, UIBubbleAlign, UIBubbleVariant } from './theme'

export type { UIBubbleAlign, UIBubbleVariant }

/**
 * Snippets de `<UIBubble>`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIBubble>
 * 	Hola
 * 	<snippet name="reactions"><UIBadge variant="outline">👍 2</UIBadge></snippet>
 * </UIBubble>
 * ```
 */
export interface BubbleSnippets {
	/** El mensaje: texto o un `<UIProse>` con Markdown ya renderizado. */
	default?: []
	/** Chips pequeñas (un emoji con su contador) colocadas sobre el borde inferior, medio dentro y medio fuera. */
	reactions?: []
}

/**
 * Props de `<UIBubble>`, la superficie visible de un mensaje de una conversación. `variant` la pinta: `default` es un
 * relleno neutro con borde, `primary` un sólido del color principal para los mensajes propios, `soft` y `danger`
 * rellenos suaves, `outline` sólo el borde y `ghost` nada. Una burbuja con color es una superficie (`ui-paint-*` y
 * `ui-context-*`): el texto, los enlaces y el código de dentro conservan su contraste. `align` cuadra la esquina inferior
 * del lado del autor (la cola): `start` para los demás, `end` para el propio mensaje. El contenido es texto o un
 * `<UIProse>`; el snippet `reactions` cuelga chips del borde inferior. Con `collapsible`, un contenido más largo que
 * `maxLines` líneas se pliega con puntos suspensivos y un botón «Ver más» (`aria-expanded` y `aria-controls`); sin
 * JavaScript, o si cabe, se ve entero y sin botón. Es un `<div>`: la semántica del mensaje la pone `<UIMessage>`. Los
 * demás atributos, como `id` o `aria-*`, llegan a la raíz. `ui` añade clases a sus slots: `base`, `content`, `toggle` y
 * `reactions`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIBubble variant="primary" align="end">¿Nos vemos a las cinco?</UIBubble>
 * <UIBubble collapsible bind:maxLines="4"><UIProse bind:html="html" /></UIBubble>
 * ```
 */
export type UIBubbleProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof bubbleTheme,
		{
			/** Tratamiento visual: `default`, `primary`, `soft`, `outline`, `ghost` o `danger`; `"default"` por defecto. */
			readonly variant?: UIBubbleVariant
			/** Lado del autor, cuya esquina inferior queda cuadrada: `start` o `end`; `"start"` por defecto. */
			readonly align?: UIBubbleAlign
			/** Pliega un contenido más largo que `maxLines` líneas, con un botón para desplegarlo. */
			readonly collapsible?: boolean
			/** Líneas visibles con `collapsible`; por defecto, las de `--ui-bubble-lines` (6). */
			readonly maxLines?: number
			/** Texto del botón que despliega; por defecto, `bubble.more`. */
			readonly moreLabel?: string
			/** Texto del botón que pliega; por defecto, `bubble.less`. */
			readonly lessLabel?: string
			/** Clases adicionales de la raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
