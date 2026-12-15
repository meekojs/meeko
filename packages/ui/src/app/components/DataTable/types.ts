import type { UIDensity } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { TableCellValue, TableRowKey } from '../Table/types'
import type { dataTableTheme } from './theme'

/**
 * El valor con que una columna se ordena: un número, un texto, una fecha o un booleano; `null` y `undefined` van siempre
 * al final.
 *
 * @since 1.15.0 `on:rowClick` y `ui.bodyRow`, desde 2.2.0.
 * @example
 * ```ts
 * const value: DataTableSortValue = new Date('2026-12-04')
 * ```
 */
export type DataTableSortValue = string | number | bigint | boolean | Date | null | undefined

/**
 * Columna de `<UIDataTable>` vinculada a una propiedad real de la fila, como la de `<UITable>`, con su cabecera, si se
 * ordena y si se puede ocultar. `format` recibe el valor de esa propiedad con su tipo.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const columns: DataTableColumn<{ name: string; age: number }>[] = [
 * 	{ key: 'name', header: 'Nombre', sortable: true },
 * 	{ key: 'age', header: 'Edad', sortable: true, numeric: true, hideable: true },
 * ]
 * ```
 */
export type DataTableColumn<T extends object> = {
	[K in Extract<keyof T, string>]-?: {
		/** La propiedad de la fila que pinta; también identifica la columna en `sort` y en `hidden`. */
		key: K
		/** Texto de la cabecera, que es también el nombre de la columna en el menú de columnas. */
		header: string
		/** La cabecera es un botón que ordena por esta columna: ascendente, descendente y sin orden. */
		sortable?: boolean
		/**
		 * El valor por el que se ordena la columna, si no es el de la propiedad: una fecha en lugar de su texto, o un
		 * número calculado. No cambia lo que se pinta ni lo que busca el filtro, que es el texto de la celda.
		 */
		accessor?: (row: T) => DataTableSortValue
		/** La columna aparece en el menú de columnas y se puede ocultar; sin ninguna columna así, no hay menú. */
		hideable?: boolean
		/** Alinea datos numéricos al extremo final, como en `<UITable>`. */
		numeric?: boolean
		/** Usa esta columna como encabezado de fila. */
		rowHeader?: boolean
		/** No parte el texto de sus celdas; por defecto, `true` en una columna `numeric`. */
		nowrap?: boolean
		/** Ancho mínimo de la columna, una longitud CSS (`'12rem'`). */
		minWidth?: string
		/** Texto de la celda a partir del valor de la propiedad; también es el texto que busca el filtro. */
		format?: (value: T[K], row: T) => TableCellValue
	}
}[Extract<keyof T, string>]

/**
 * El orden de `<UIDataTable>`, el valor de su modelo `sort`: la clave de una columna y la dirección.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const sort: DataTableSort<{ name: string }> = { key: 'name', direction: 'desc' }
 * ```
 */
export interface DataTableSort<T extends object = object> {
	/** La clave de la columna ordenada. */
	readonly key: Extract<keyof T, string>
	/** `asc` o `desc`. */
	readonly direction: 'asc' | 'desc'
}

/**
 * Identificador de una fila, el que da `rowKey`: el valor del modelo `selected`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const chosen: DataTableRowId[] = [1, 'a-7']
 * ```
 */
export type DataTableRowId = string | number

/**
 * Props de `<UIDataTable>`, una tabla de datos sobre `<UITable>`: ordenación, filtro de texto, selección de filas,
 * paginación y columnas ocultables. Los estados son modelos: `model:sort` (`{ key, direction }` o `null`), `model:filter`
 * (el texto), `model:selected` (los ids de `rowKey`), `model:page` (desde 1) y `model:hidden` (las claves de las columnas
 * ocultas). Con `manual`, la tabla no ordena, filtra ni pagina nada: pinta `rows` tal cual, usa `total` para el recuento y
 * deja que quien la usa reaccione a los modelos, por ejemplo con una consulta al servidor. `ui` añade clases a sus slots:
 * `base`, `toolbar`, `filter`, `tools`, `table`, `bodyRow`, `rowButton`, `sortButton`, `sortIcon`, `selectLabel`, `select`, `columns`, `column`,
 * `footer`, `selection` y `pagination`.
 *
 * Sus snippets son los de `<UITable>` con las claves de la fila: `cell-<clave>` y `header-<clave>` pintan la celda o el
 * texto de la cabecera de una columna (el valor tiene el tipo de su propiedad), `cell` y `header` los de cualquier
 * columna, `actions` pinta una última columna con las acciones de cada fila, `toolbar` añade controles a la barra,
 * `empty` y `caption` son los de `<UITable>` y `loading` sustituye a las filas esqueleto que se pintan sin filas mientras `loading`.
 * Con `on:rowClick` cada fila se pulsa, como en `<UITable>`: un botón en la celda del encabezado de fila, estirado sobre ella.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIDataTable
 * 	rowKey="id"
 * 	filterable
 * 	selectable
 * 	caption="Personas"
 * 	bind:rows="people"
 * 	bind:columns="columns"
 * 	model:sort="sort"
 * 	model:selected="selected"
 * />
 * ```
 */
export type UIDataTableProps<T extends object> = UIThemeProps<
	typeof dataTableTheme,
	{
		/** Filas de datos; con `manual`, sólo las de la página actual. */
		rows: readonly T[]
		/** Columnas correlacionadas con la fila. */
		columns: readonly DataTableColumn<T>[]
		/** Identidad estable de cada fila: una propiedad string o number, o una función. Es el id del modelo `selected`. */
		rowKey: TableRowKey<T>
		/** Nombre visible y accesible de la tabla. */
		caption?: string
		/** Nombre accesible de la región que desplaza la tabla cuando no hay `caption`; el de `<UITable>`. @since 1.16.0 */
		label?: string
		/** Oculta el título a la vista, cuando un encabezado ya lo dice; sigue nombrando la tabla. */
		hideCaption?: boolean
		/** Densidad de las celdas, como en `<UITable>`. */
		density?: UIDensity
		/** Distribución nativa o en cuadrícula, como en `<UITable>`. */
		layout?: 'grid' | 'native'
		/** Texto sin filas; con un filtro activo, por defecto, el de «ningún resultado». */
		emptyText?: string
		/**
		 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) para la tabla; véase
		 * `UITable`.
		 *
		 * @example `<UIDataTable surface="#7c3aed" … />`
		 */
		surface?: string
		/** Filas por página; `10` por defecto. */
		pageSize?: number
		/** Pagina las filas; `true` por defecto. Con `false`, la tabla pinta todas y no hay pie de páginas. */
		paginate?: boolean
		/** Añade una casilla por fila y la casilla de la cabecera, que marca las filas de la página; el modelo es `selected`. */
		selectable?: boolean
		/** Pinta un campo de búsqueda sobre la tabla, ligado al modelo `filter`. Sin él, ata tu propio campo al modelo. */
		filterable?: boolean
		/** Nombre accesible del campo de filtro integrado. */
		filterLabel?: string
		/** Texto de ayuda del campo de filtro integrado. */
		filterPlaceholder?: string
		/**
		 * Milisegundos que espera el campo integrado, tras la última tecla, antes de cambiar el modelo `filter`: `0` por
		 * defecto y `300` con `manual`, para no pedir una consulta por letra.
		 */
		filterDelay?: number
		/** Modo servidor: la tabla no ordena, filtra ni pagina, sólo emite los modelos y pinta `rows` como llegan. */
		manual?: boolean
		/** Con `manual`, el total de filas para el recuento y el número de páginas; por defecto, `rows.length`. */
		total?: number
		/**
		 * Hay una carga en curso (con `manual`): la tabla se anuncia ocupada (`aria-busy`), lleva `data-loading`, atenúa sus
		 * filas sin mover el diseño y la paginación ignora los clics. Si además no hay filas, no dice que está vacía: pinta
		 * filas esqueleto (o el snippet `loading`) y un `role="status"` con el texto de carga, sólo para lectores de pantalla.
		 */
		loading?: boolean
		/**
		 * El nombre de una fila: el de su casilla («Seleccionar Ana») y el de su botón con `on:rowClick` («Ver Ana»,
		 * si lo escribes así); por defecto, el texto de su primera columna visible.
		 *
		 * @since 2.2.0 también nombra el botón de la fila.
		 */
		rowLabel?: (row: T) => string
		/** Cabecera, sólo para lectores de pantalla, de la columna del snippet `actions`. */
		actionsLabel?: string
		/** Texto del botón del menú de columnas. */
		columnsLabel?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>
