import type { ElementAttributes } from '@meekojs/meeko'
import type { RouteId } from '@meekojs/meeko/framework'

import type { UIThemeProps } from '../../types/theme'
import type { barListTheme, UIBarListColor, UIBarListSize, UIBarListVariant } from './theme'

export type { UIBarListColor, UIBarListSize, UIBarListVariant }

/**
 * Fila de una `<UIBarList>`. Con `to` o `href`, la etiqueta es un enlace.
 *
 * @since 2.4.0
 * @example `const item: UIBarListItem = { key: 'direct', label: 'Directo', value: 4200, note: 'Sin campaña' }`
 */
export interface UIBarListItem {
	/** Identificador único de la fila dentro de la lista. */
	readonly key: string
	/** Nombre de la fila. */
	readonly label: string
	/** Cantidad de la fila. Un valor que no es finito o es negativo dibuja la barra vacía, y se escribe como `—` si no es finito. */
	readonly value: number
	/** Texto de apoyo bajo la etiqueta y el valor. */
	readonly note?: string
	/** Ruta de la aplicación a la que enlaza la etiqueta, con `<MeekoLink>`. */
	readonly to?: RouteId
	/** URL a la que enlaza la etiqueta, para un destino que no es una ruta de la aplicación; `to` gana. */
	readonly href?: string
}

/**
 * Props de `<UIBarList>`, una lista que reparte un total en filas: la etiqueta, una nota opcional, el valor escrito y una
 * barra tan larga como el valor frente al mayor (o frente a `max`). Es una lista (`<ul>`) con el nombre `label`, y cada fila
 * se lee como texto («Directo: 4.200»): la barra es decorativa (`aria-hidden`) y el valor no depende del color. Con la
 * receta `barListTheme` de `@meekojs/ui/theme`: `color`, `size` y `variant`, los de `<UIProgress>`. Una lista sin filas no
 * pinta nada. Con `prefers-reduced-motion` las barras no crecen con transición. `ui` añade clases a sus slots: `base`,
 * `item`, `label`, `link`, `value`, `note`, `bar` e `indicator`. Los demás atributos llegan al `<ul>`.
 *
 * @since 2.4.0
 * @example
 * ```html
 * <UIBarList label="Ventas por canal" bind:items="[{ key: 'web', label: 'Web', value: 4200 }, { key: 'tienda', label: 'Tienda', value: 1800, note: 'Madrid' }]" />
 * ```
 */
export type UIBarListProps = Omit<ElementAttributes<'ul'>, 'class' | 'aria-label'> &
	UIThemeProps<
		typeof barListTheme,
		{
			/** Filas en orden de lectura; cada una necesita una `key` única. */
			items: readonly UIBarListItem[]
			/** Nombre accesible de la lista: «Ventas por canal». */
			label: string
			/**
			 * Cómo se escribe cada valor. Sin ella, `Intl.NumberFormat` con el idioma del documento.
			 *
			 * @example `<UIBarList label="Ingresos" bind:items="rows" bind:format="(value) => value + ' €'" />`
			 */
			format?: (value: number) => string
			/** Valor que corresponde a la barra llena. Sin él (o con uno que no es mayor que 0), el de la fila mayor; un valor por encima se queda en el final de la barra. */
			max?: number
			/** Color de las barras: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`; `"primary"` por defecto. */
			color?: UIBarListColor
			/** Altura de las barras, de `--ui-progress-height`: `sm` (la mitad), `md` o `lg` (una vez y media); `"md"` por defecto. */
			size?: UIBarListSize
			/** Tratamiento: `solid` (pista y barra de los pasos 4 y 9 del tono) o `soft` (3 y 8); `"solid"` por defecto. */
			variant?: UIBarListVariant
			/** Clases adicionales de la lista; equivale a `ui.base`. */
			class?: string
		}
	>
