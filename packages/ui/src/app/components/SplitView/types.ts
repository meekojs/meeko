import type { UIThemeProps } from '../../types/theme'
import type { splitViewTheme, UISplitViewColumns } from './theme'

export type { UISplitViewColumns }

/**
 * Espacio de las cabeceras, el cuerpo del detalle y el pie de `<UISplitView>`: el `padding` de su `<UICard>`, que fija
 * `--card-padding`.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * const padding: UISplitViewPadding = 'sm'
 * ```
 */
export type UISplitViewPadding = 'sm' | 'md' | 'lg'

/**
 * Snippets de `<UISplitView>`: el contenido de sus dos paneles. `list` y `listHeader` son la lista; `detailHeader`,
 * `detail` y `detailFooter`, lo elegido, que se pintan con `selected`; `empty`, el detalle sin nada elegido; y
 * `loading`, el detalle mientras carga.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UISplitView listLabel="Mensajes" detailLabel="Mensaje" bind:selected="chosen.value !== null">
 * 	<snippet name="list"><UIItemGroup>…</UIItemGroup></snippet>
 * 	<snippet name="detail"><p>{chosen.value?.text}</p></snippet>
 * 	<snippet name="empty"><UIEmpty title="Elige un mensaje" /></snippet>
 * </UISplitView>
 * ```
 */
export interface UISplitViewSnippets {
	/** Las filas de la lista, de borde a borde y en la zona que se desplaza. */
	list?: []
	/** La cabecera fija de la lista: un título, filtros o acciones. */
	listHeader?: []
	/** El contenido del detalle, en la zona que se desplaza; `ui.detailBody` ajusta su relleno (`p-0` para uno propio). */
	detail?: []
	/** La cabecera fija del detalle, bajo el botón que vuelve a la lista. */
	detailHeader?: []
	/** El pie fijo del detalle, por ejemplo un formulario de respuesta. */
	detailFooter?: []
	/** El detalle sin nada elegido (`selected` en `false`), por ejemplo un `<UIEmpty>`. */
	empty?: []
	/** El detalle mientras carga (`loading`), en lugar de los marcadores de `<UISkeleton>`. */
	loading?: []
}

/**
 * Props de `<UISplitView>`, una lista y el detalle de lo elegido en ella, sobre una `<UICard>`. Desde `lg` los dos
 * paneles están uno junto al otro (`columns` reparte el ancho); por debajo se ve uno solo, el que dice el modelo
 * `detail` (`model:detail`): la página lo pone en `true` al elegir una fila y el botón «volver» del detalle lo devuelve a
 * `false`, y el foco sigue al panel que aparece. Cada panel es una `<section>` con nombre (`listLabel` y `detailLabel`);
 * el detalle lleva `aria-busy` mientras carga (`loading`). Dale altura con `class` (`h-[…]`, `flex-1`): sus cuerpos se
 * desplazan y sus cabeceras y su pie quedan fijos. `ui` añade clases a sus slots: `base` y `body` (los de la card),
 * `list`, `listHeader`, `listBody`, `detail`, `detailHeader`, `detailBody`, `detailFooter`, `empty` y `back`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UISplitView
 * 	listLabel="Conversaciones"
 * 	detailLabel="Conversación elegida"
 * 	class="h-[36rem]"
 * 	model:detail="showDetail"
 * 	bind:loading="loading.value"
 * 	bind:selected="chosen.value !== null"
 * >
 * 	<snippet name="list">…</snippet>
 * 	<snippet name="detail">…</snippet>
 * </UISplitView>
 * ```
 */
export type UISplitViewProps = Omit<
	UIThemeProps<
		typeof splitViewTheme,
		{
			/** Nombre accesible del panel de la lista, una `<section>`. */
			readonly listLabel: string
			/** Nombre accesible del panel del detalle, una `<section>`. */
			readonly detailLabel: string
			/** Texto del botón que vuelve a la lista cuando sólo se ve un panel; por defecto, el texto `splitView.back` de los mensajes. */
			readonly backLabel?: string
			/**
			 * Muestra sólo la flecha del botón que vuelve a la lista, con el texto de `backLabel` como nombre accesible y como
			 * `title`. Sirve en una pantalla estrecha, donde el texto quita sitio a la cabecera del detalle. `false` por defecto.
			 *
			 * @since 2.0.0
			 * @example `<UISplitView backLabel="Volver a los chats" backIconOnly listLabel="Chats" detailLabel="Chat abierto">…</UISplitView>`
			 */
			readonly backIconOnly?: boolean
			/** Hay algo elegido: el detalle pinta `detailHeader`, `detail` y `detailFooter`. Con `false`, pinta `empty`. `true` por defecto. */
			readonly selected?: boolean
			/** El detalle está cargando: lleva `aria-busy` y pinta el snippet `loading` o, sin él, unos marcadores de `<UISkeleton>`. */
			readonly loading?: boolean
			/** Reparto del ancho desde `lg`: `"balanced"`, `"list-narrow"` (por defecto) o `"list-wide"`. */
			readonly columns?: UISplitViewColumns
			/** Espacio de las cabeceras, el cuerpo del detalle y el pie: `"sm"`, `"md"` o `"lg"`, el `padding` de la card; por defecto, el de la card (`"md"`, o el de `ui.defaults.card`). */
			readonly padding?: UISplitViewPadding
			/** Clases adicionales del elemento raíz, la card, como su altura; equivale a `ui.base`. */
			readonly class?: string
		}
	>,
	// The pane that is shown is a model, `detail`, and whether the detail has a header of its own is the snippet's.
	'detail' | 'headed'
>
