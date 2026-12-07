import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { codeTheme, UICodeColor, UICodeSize, UICodeVariant } from './theme'

export type { UICodeColor, UICodeSize, UICodeVariant }

/**
 * Snippets de `<UICode>`.
 *
 * @since 1.16.0
 * @example
 * ```meeko
 * <UICode><snippet name="default">meeko.config.ts</snippet></UICode>
 * ```
 */
export interface CodeSnippets {
	/** El código del fragmento. */
	default?: []
}

/**
 * Props de `<UICode>`, un fragmento de código dentro de un texto: un `<code>` para un nombre de archivo, un
 * identificador o un valor. Por defecto tiene los colores del código de UI, los del código en línea de `UIProse`; con
 * `color` pinta con un tono del catálogo y con `variant` elige fondo (`soft`), borde (`outline`) o sólo la familia
 * monoespaciada (`plain`). Su tamaño es relativo al del texto que lo rodea, así que sigue a un título o a un párrafo.
 * Para un bloque de código está `UICodeBlock`. Los demás atributos, como `id`, `title` o `lang`, llegan al `<code>`. Su
 * aspecto es la receta `codeTheme` de `@meekojs/ui/theme`.
 *
 * @since 1.16.0
 * @example
 * ```meeko
 * <p>Edita <UICode>meeko.config.ts</UICode> y reinicia el servidor.</p>
 * <UICode variant="outline" color="primary">GET /api/orders</UICode>
 * ```
 */
export type UICodeProps = Omit<ElementAttributes<'code'>, 'class' | 'color'> &
	UIThemeProps<
		typeof codeTheme,
		{
			/** Tratamiento: `soft` (fondo), `outline` (borde) o `plain` (sólo la familia monoespaciada); `"soft"` por defecto. */
			variant?: UICodeVariant
			/**
			 * Color: `code` (los colores del código de UI, por defecto) o un tono del catálogo (`primary`, `secondary`,
			 * `neutral`, `success`, `info`, `warning`, `danger` o `auto`). En `neutral` el texto es el del contexto.
			 */
			color?: UICodeColor
			/** Tamaño: `inherit` (`--ui-prose-code-size` del texto que lo rodea, por defecto), `xs`, `sm` o `md`. */
			size?: UICodeSize
			/** Clases adicionales, fusionadas con Tailwind Merge: ganan a las de la receta. */
			class?: string
		}
	>
