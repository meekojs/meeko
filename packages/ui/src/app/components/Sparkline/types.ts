import type { UIThemeProps } from '../../types/theme'
import type { sparklineTheme, UISparklineColor } from './theme'

export type { UISparklineColor }

/**
 * Una serie de números dibujada como línea, con un área opcional, en un `<svg>` sin dependencias. Ocupa el
 * ancho de su contenedor y la altura de `--ui-sparkline-height`, sin depender de JavaScript: el trazo no
 * se deforma al estirarse. Es una imagen (`role="img"`) cuyo nombre resume la serie (mínimo, máximo y
 * último valor, con el formato del idioma del documento) o es `label`. La línea se dibuja una vez al
 * aparecer, salvo con `prefers-reduced-motion`. `ui` añade clases a sus slots: `base`, `area` y `line` y, con `interactive`, `frame`, `svg`, `dot` y `tooltip`.
 *
 * @since 1.10.0
 * @since 1.12.0 `color` sustituye a `tone` (`accent` es `color="primary"`).
 * @example `<UISparkline bind:values="[3, 5, 4, 8, 7]" area color="success" />`
 */
export type UISparklineProps = UIThemeProps<
	typeof sparklineTheme,
	{
		/** Valores en orden, del más antiguo al más reciente; los que no son números finitos se omiten. */
		values: readonly number[]
		/** Rellena el área bajo la línea, en el mismo color con poca opacidad. */
		area?: boolean
		/** Color de la línea, el paso 11 de su escala (`neutral`, el texto suave; `auto`, el acento de la superficie en la que está); sin él, `currentColor`. */
		color?: UISparklineColor
		/** Mínimo del eje vertical, como `0`; por defecto, el menor valor. */
		min?: number
		/** Máximo del eje vertical; por defecto, el mayor valor. */
		max?: number
		/** Nombre accesible; por defecto, el resumen del mensaje `sparkline.label`. */
		label?: string
		/** Formato de los números del resumen, como `{ style: 'currency', currency: 'EUR' }`. */
		format?: Intl.NumberFormatOptions
		/**
		 * Marca con un punto el valor más cercano al puntero y lo muestra en un tooltip, con el formato de `format`; con el
		 * teclado (el sparkline recibe el foco al tabular, tras hidratar), las flechas, Inicio y Fin mueven el punto, un lector
		 * de pantalla oye su valor y Escape lo quita. Con `interactive` la raíz es un `<span>` que contiene el `<svg>`; sin ella, el `<svg>`
		 * de siempre. Los valores que no son números finitos se omiten: sin ninguno, o con un solo valor, también funciona.
		 *
		 * @default false
		 * @since 2.4.0
		 */
		interactive?: boolean
		/**
		 * Un texto por punto, el día o la hora de cada valor, que el tooltip y el lector de pantalla leen antes del valor. Van en
		 * el orden de `values`: la etiqueta de un valor omitido no se usa.
		 *
		 * @since 2.4.0
		 */
		pointLabels?: readonly string[]
		/** Clases adicionales del `<svg>` (con `interactive`, del `<span>` que lo contiene); equivale a `ui.base`. */
		class?: string
	}
>
