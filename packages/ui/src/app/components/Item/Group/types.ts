import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { itemGroupTheme } from './theme'

/**
 * Props de `<UIItemGroup>`, la lista de filas `<UIItem>`: un `<ul role="list">` (un `<ol>` con `as="ol"`) cuyas filas son
 * `<li>`, con las líneas entre ellas. Cada fila lleva `as="li"`: lo que un componente pone en un snippet se crea donde lo
 * declara la página, así que la lista no puede decírselo. `layout` elige `divided`, filas separadas por líneas; `card`,
 * esas filas dentro de una caja con borde, o `spaced`, filas con un hueco entre ellas, cada una con su `variant`. En
 * `divided` y `card` las filas pierden el radio, para que la lista sea un solo bloque. `columns` reparte las filas en
 * una rejilla, `bordered` cierra la lista con una línea arriba y otra abajo y `flush` alinea las filas con el texto de
 * alrededor. `label` es su nombre accesible. Los demás atributos, como `id` o `aria-labelledby`, llegan a la lista.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIItemGroup layout="card" label="Equipo">
 * 	<UIItem as="li" title="Ana Pérez" description="Diseño" />
 * 	<UIItem as="li" title="Luis Gómez" description="Ingeniería" />
 * </UIItemGroup>
 * <UIItemGroup bordered flush bind:columns="3">
 * 	<UIItem as="li" each:of="features" each:as="feature" each:key="feature.id" size="lg" bind:headingLevel="3" bind:title="feature.title" bind:description="feature.text" />
 * </UIItemGroup>
 * ```
 */
export type UIItemGroupProps = Omit<ElementAttributes<'ul'>, 'class'> &
	UIThemeProps<
		typeof itemGroupTheme,
		{
			/** Disposición: `divided`, filas separadas por líneas, `card`, dentro de una caja con borde, o `spaced`, con un hueco; `"divided"` por defecto. */
			readonly layout?: 'divided' | 'card' | 'spaced'
			/**
			 * Columnas de la rejilla: `1`, `2` desde `md`, o `3`, dos desde `md` y tres desde `lg`; `1` por defecto. En
			 * `divided` cada celda abre con su línea. Pensado para `divided` y `spaced`.
			 *
			 * @since 1.16.0
			 */
			readonly columns?: 1 | 2 | 3
			/**
			 * Añade una línea encima de la primera fila y otra debajo de la última, para una lista entre secciones. Pensado
			 * para `divided` y `spaced`.
			 *
			 * @since 1.16.0
			 */
			readonly bordered?: boolean
			/**
			 * Quita el relleno lateral de las filas (`--ui-item-padding-x: 0`): su texto se alinea con el de alrededor, y
			 * las líneas siguen yendo de borde a borde.
			 *
			 * @since 1.16.0
			 */
			readonly flush?: boolean
			/**
			 * Elemento de la lista: `ul` u `ol`, cuando el orden de las filas importa; `"ul"` por defecto.
			 *
			 * @since 1.16.0
			 */
			readonly as?: 'ul' | 'ol'
			/**
			 * Nombre accesible de la lista (`aria-label`). Sin él, nómbrala con `aria-labelledby` si hay un encabezado visible.
			 *
			 * @since 1.16.0
			 */
			readonly label?: string
			/** Clases adicionales de la lista. */
			readonly class?: string
		}
	>
