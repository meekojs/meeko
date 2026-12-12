import type { UIThemeProps } from '../../types/theme'
import type { ChartOrientation, ChartType } from '../../utils/chart'
import type { chartTheme, UIChartSize } from './theme'

export type { ChartOrientation, ChartType, UIChartSize }

/**
 * Color de una serie: un color de UI de la paleta de gráficos (`--ui-chart-<color>`), el paso 9 de su escala a una
 * luminosidad que llega a 3:1 sobre la página en los dos temas. Sin él, cada serie toma el siguiente de la paleta
 * categórica `--ui-chart-1…8`.
 */
export type UIChartColor = 'primary' | 'secondary' | 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'cyan' | 'orange'

/** Las claves de `T` cuyo valor es un número: las que puede dibujar una serie. */
export type ChartNumericKey<T> = { [K in keyof T]-?: T[K] extends number | null | undefined ? K : never }[keyof T]

/**
 * Una serie del gráfico: la clave numérica de cada fila que dibuja, su nombre en la leyenda, el tooltip y la
 * tabla, y su color opcional.
 */
export interface UIChartSeries<T> {
	/** Propiedad numérica de cada fila de `data`; un valor que falta o no es un número finito deja un hueco. */
	readonly key: ChartNumericKey<T>
	/** Nombre visible de la serie. */
	readonly label: string
	/** Color de la serie; por defecto, el siguiente de la paleta categórica. */
	readonly color?: UIChartColor
}

/**
 * Un gráfico de barras (verticales u horizontales, agrupadas o apiladas), líneas, áreas (apiladas si se pide) o
 * circular (o de anillo con `donut`), dibujado en SVG en el servidor: se ve completo sin JavaScript. Ocupa el
 * ancho de su contenedor y la altura de `size`; el texto de los ejes es HTML y nunca se estira. Los ejes llevan
 * marcas redondas (1, 2 o 5 por una potencia de diez) y los números y fechas se escriben con `Intl` en el idioma
 * del documento. Es una imagen (`role="img"`) con un resumen por nombre, y la tabla de sus datos queda en un
 * `<UIDisclosure>` «Ver datos». Al hidratar, el cursor y las flechas del teclado muestran los valores de cada
 * categoría en un tooltip, y la leyenda resalta la serie que señala el puntero. Las líneas se distinguen también
 * por su trazo y sus marcadores. La entrada respeta `prefers-reduced-motion`. Sin valores que dibujar muestra
 * `emptyText` (o el snippet `empty`, `@since 1.16.0`) en lugar de los ejes, y con `loading` un esqueleto de la misma altura. Con
 * un toque, el punto elegido sigue visible al levantar el dedo hasta tocar fuera del área, pulsar Escape o tocar otro punto. `ui` añade clases a sus slots (véase
 * `chartTheme`).
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIChart
 * 	type="bar"
 * 	x="month"
 * 	bind:data="sales"
 * 	bind:series="[{ key: 'revenue', label: 'Ingresos' }, { key: 'costs', label: 'Gastos' }]"
 * 	bind:valueFormat="{ style: 'currency', currency: 'EUR', notation: 'compact' }"
 * />
 * ```
 */
export type UIChartProps<T extends object> = UIThemeProps<
	typeof chartTheme,
	{
		/** Filas de datos, una por categoría, en el orden en que se dibujan. */
		data: readonly T[]
		/** Propiedad de cada fila con su categoría: un texto, un número o una `Date` (que se escribe con `xFormat`, en UTC). */
		x: keyof T
		/** Series que se dibujan, cada una con su clave numérica, su nombre y su color opcional. Un gráfico circular usa la primera. */
		series: readonly UIChartSeries<T>[]
		/** Tipo de gráfico: `bar` (por defecto), `line`, `area` o `pie`. */
		type?: ChartType
		/** Apila las series de barras o áreas: las positivas hacia arriba y las negativas hacia abajo. */
		stacked?: boolean
		/** Barras verticales (`vertical`, por defecto) u horizontales, con las categorías en el eje izquierdo. */
		orientation?: ChartOrientation
		/** Con `type="pie"`, un anillo en lugar de un círculo lleno. */
		donut?: boolean
		/** Altura del área del gráfico, de los tokens `--ui-chart-height-*`: `sm`, `md` (por defecto) o `lg`. */
		size?: UIChartSize
		/** Mínimo del eje de valores; por defecto, el menor valor redondeado (y 0 en barras y áreas). */
		min?: number
		/** Máximo del eje de valores; por defecto, el mayor valor redondeado. */
		max?: number
		/** Número aproximado de intervalos del eje de valores; 5 por defecto. */
		ticks?: number
		/** Formato de los valores, opciones de `Intl.NumberFormat`, como `{ style: 'currency', currency: 'EUR' }`. */
		valueFormat?: Intl.NumberFormatOptions
		/**
		 * Idioma (etiqueta BCP 47, como `es-BO`) con el que se escriben los números, los porcentajes y las fechas del gráfico
		 * (`valueFormat` y `xFormat`); por defecto, el idioma de la app. Importa cuando el símbolo de una moneda depende de
		 * la región: con `es`, `BOB` sale como `250 BOB` y con `es-BO`, como `Bs 250`. No cambia los textos del gráfico.
		 *
		 * @since 2.0.0
		 */
		locale?: string
		/** Formato de las categorías: opciones de `Intl.DateTimeFormat` si son fechas (`{ month: 'short' }`) o de `Intl.NumberFormat` si son números. */
		xFormat?: Intl.DateTimeFormatOptions | Intl.NumberFormatOptions
		/** Muestra la leyenda; por defecto, con dos series o más, y siempre en un gráfico circular. */
		legend?: boolean
		/** Dibuja la rejilla de los valores; `true` por defecto. */
		grid?: boolean
		/** Marca cada punto de las líneas; por defecto, con varias series o hasta 16 puntos. */
		markers?: boolean
		/** Ofrece la tabla de los datos en un `<UIDisclosure>` bajo el gráfico; `true` por defecto. */
		table?: boolean
		/** Cabecera de la columna de las categorías en la tabla; por defecto, el mensaje `chart.category`. */
		xLabel?: string
		/**
		 * Texto visible cuando no hay valores que dibujar, en lugar de los ejes; por defecto, el mensaje `chart.noData`. El
		 * snippet `empty` lo sustituye por contenido propio.
		 *
		 * @since 1.16.0
		 */
		emptyText?: string
		/**
		 * Carga los datos: dibuja un esqueleto de la altura del área, sin ejes, leyenda ni tabla, y marca el gráfico con
		 * `aria-busy`. Cargar no es estar vacío: con `loading` no se muestra el texto de «sin datos». Respeta `prefers-reduced-motion`.
		 *
		 * @since 1.16.0
		 */
		loading?: boolean
		/** Nombre accesible; por defecto, un resumen con el tipo, las series, las categorías y el rango de valores. */
		label?: string
		/** Clases adicionales del `<figure>`; equivale a `ui.base`. */
		class?: string
	}
>
