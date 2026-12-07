import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { textTheme, UITextAlign, UITextColor, UITextFont, UITextSize, UITextWeight, UITextWrap } from './theme'

export type { UITextAlign, UITextColor, UITextFont, UITextSize, UITextWeight, UITextWrap }

/**
 * Etiqueta de `<UIText as>`: las de texto y las de los bloques de texto (párrafo, títulos, cita, leyenda, término y
 * definición…), no las de estructura, que son de `UIContainer`.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * import type { UITextTag } from '@meekojs/ui/runtime'
 *
 * const tag: UITextTag = 'h2'
 * ```
 */
export type UITextTag = 'abbr' | 'blockquote' | 'caption' | 'cite' | 'code' | 'dd' | 'del' | 'div' | 'dt' | 'em' | 'figcaption' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'ins' | 'label' | 'legend' | 'li' | 'mark' | 'output' | 'p' | 'pre' | 'q' | 's' | 'small' | 'span' | 'strong' | 'sub' | 'sup' | 'time'

/**
 * Snippets de `<UIText>`.
 *
 * @since 1.16.0
 * @example
 * ```meeko
 * <UIText as="p"><snippet name="default">Texto del párrafo.</snippet></UIText>
 * ```
 */
export interface TextSnippets {
	/** El texto, con su marcado en línea. */
	default?: []
}

/**
 * Props de `<UIText>`, un texto con el elemento que pide su contenido (`as`: un párrafo, un título, una etiqueta, una
 * fecha…) y la escala tipográfica de UI. Sin props es un `<span>` que hereda el tamaño, el color, el peso y la familia
 * del texto que lo rodea; cada prop fija sólo lo suyo. `size` es un paso de la escala (`xs`… `6xl`, con el interlineado
 * y el interletrado de cada uno) o un papel (`body`, `lead`, `heading-sm`… `heading-xl`, `display`) que lee sus tokens
 * `--ui-text-<papel>-size`, `-line-height` y `-tracking`, así que la aplicación da su escala a todos los textos a la vez.
 * El tamaño no depende de la etiqueta: un `<h2>` puede tener el tamaño de un `heading-sm`. Los demás atributos, como
 * `id`, `for` o `datetime`, llegan al elemento. Su aspecto es la receta `textTheme` de `@meekojs/ui/theme`.
 *
 * @since 1.16.0
 * @example
 * ```meeko
 * <UIText as="h2" size="heading-md" weight="semibold" wrap="balance">Productos</UIText>
 * <UIText as="p" size="md" color="muted">Actualizado hace 3 minutos.</UIText>
 * <UIText as="time" bind:datetime="iso" color="muted">{label}</UIText>
 * ```
 */
export type UITextProps = Omit<ElementAttributes<UITextTag>, 'align' | 'class' | 'color' | 'wrap'> &
	UIThemeProps<
		typeof textTheme,
		{
			/** Elemento HTML del texto, el que da semántica a su contenido; `"span"` por defecto. */
			as?: UITextTag
			/**
			 * Tamaño: un paso de la escala (`xs`, `sm`, `md`, `lg`, `xl`, `2xl`, `3xl`, `4xl`, `5xl`, `6xl`) o un papel (`body`,
			 * `lead`, `heading-sm`, `heading-md`, `heading-lg`, `heading-xl`, `display`) con sus tokens `--ui-text-<papel>-*`. Sin
			 * él, el del texto que lo rodea.
			 */
			size?: UITextSize
			/**
			 * Color: `default` (el texto del contexto), `muted` (el texto atenuado) o el paso 11 de un tono (`auto`, el acento de
			 * la superficie, `primary`, `secondary`, `success`, `info`, `warning` o `danger`). Sin él, el del texto que lo rodea.
			 */
			color?: UITextColor
			/** Peso: `normal`, `medium`, `semibold` o `bold`. Sin él, el del texto que lo rodea. */
			weight?: UITextWeight
			/** Familia: `sans`, `mono` o `display` (`--ui-font-display`, la de los títulos de marca). Sin ella, la del texto que lo rodea. */
			font?: UITextFont
			/** Alineación: `start`, `center`, `end` o `justify`. Sin ella, la del bloque que lo contiene. */
			align?: UITextAlign
			/** Reparto de las líneas: `normal` (por defecto), `balance` (líneas de longitud parecida, para títulos) o `pretty` (sin viudas, para párrafos). */
			wrap?: UITextWrap
			/** Corta el texto en una línea con puntos suspensivos. Necesita un elemento de bloque o con ancho, como un `<p>`. */
			truncate?: boolean
			/** Clases adicionales, fusionadas con Tailwind Merge: ganan a las de la receta. */
			class?: string
		}
	>
