import type { ElementAttributes } from '@meekojs/meeko'

import type { UILinkTarget } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { conversationsTheme } from './theme'

/**
 * Una conversación de `<UIConversations>`. Con `href`, o con `to` para una ruta de la aplicación, la fila es un enlace; sin
 * destino, un botón que la elige.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * const conversation: UIConversation = {
 * 	value: 'ana',
 * 	label: 'Ana Pérez',
 * 	preview: '¿Nos vemos a las cinco?',
 * 	time: '2026-12-12T14:03:00Z',
 * 	unread: 2,
 * }
 * ```
 */
export type UIConversation = {
	/** Identificador, el valor del modelo cuando se elige. */
	readonly value: string
	/** Nombre de la persona o del grupo; da las iniciales si no hay `image`. */
	readonly label: string
	/** URL de su foto. */
	readonly image?: string
	/** El último mensaje, en una línea. */
	readonly preview?: string
	/**
	 * Cuándo llegó, en ISO 8601 o como `Date`. Se escribe la hora si es de hoy, «ayer», el día de la semana en los últimos
	 * seis días y, antes, la fecha.
	 */
	readonly time?: string | Date
	/** Mensajes sin leer. */
	readonly unread?: number
	/** Está escribiendo: lo dice en lugar del último mensaje. */
	readonly typing?: boolean
	/** Está en línea: un punto en su foto. */
	readonly online?: boolean
	/** Fijada: lleva una marca. El orden es el de `items`. */
	readonly pinned?: boolean
	/** Silenciada: lleva una marca y su recuento no destaca. */
	readonly muted?: boolean
} & (UILinkTarget | { readonly href?: undefined; readonly to?: undefined })

/**
 * Snippets de `<UIConversations>`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UIConversations filterable bind:items="conversations">
 * 	<snippet name="filters"><UISegmentedControl model="only" ariaLabel="Mostrar" bind:options="options" /></snippet>
 * 	<snippet name="actions" params="item"><UIMenu bind:items="actionsFor(item)" /></snippet>
 * </UIConversations>
 * ```
 */
export interface UIConversationsSnippets {
	/** Bajo el campo de búsqueda, fijo: todas, sin leer, grupos. */
	filters?: []
	/** Lo que se ve sin conversaciones, en lugar de `emptyText`. */
	empty?: []
	/**
	 * Las acciones de cada fila, como un menú con «Cambiar el nombre» y «Borrar»: recibe la conversación. Van al final de la
	 * fila, a su lado y no dentro del botón o enlace que la elige, y usarlas no elige la conversación ni emite `select`.
	 * Se ven al apuntar a la fila o con el foco dentro, y siempre en una pantalla táctil.
	 *
	 * @since 2.4.0
	 */
	actions?: [item: UIConversation]
}

/**
 * Props de `<UIConversations>`, la lista de conversaciones de un chat. Cada fila lleva la foto, el nombre, la hora, el
 * último mensaje y los mensajes sin leer, y es entera un enlace o un botón. La elegida, con `aria-current`, es el modelo
 * (`model`), que cambian los botones; sin él, la de la ruta activa. Cada vez que se pulsa una fila, aunque ya sea la
 * elegida, emite `select` con la conversación. Llena la
 * altura de su padre: la búsqueda queda fija y se desplaza la lista. Va en el snippet `list` de `<UILayoutChat>`.
 *
 * `filterable` añade un campo que busca en el nombre y en el último mensaje, sin distinguir mayúsculas ni tildes; su texto es
 * el modelo `filter`. Con `manual` la lista no filtra: la aplicación busca con ese modelo y pasa los `items`. `loading`, sin
 * `items`, pinta unas filas de carga. El servidor escribe las horas como fecha en UTC (o en `timeZone`) y el navegador las
 * corrige al hidratar. El snippet `actions` pinta, al final de cada fila y fuera de su control, las acciones de esa
 * conversación; `hidePicture` quita la foto. Los demás atributos llegan a la raíz. `ui` añade clases a sus slots: `base`, `search`, `list`, `item`,
 * `row`, `actions`, `picture`, `online`, `text`, `line`, `name`, `time`, `preview`, `marks`, `mark` y `empty`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UIConversations
 * 	filterable
 * 	label="Conversaciones"
 * 	model="current"
 * 	bind:items="conversations"
 * 	on:select="() => (detail.value = true)"
 * />
 * ```
 */
export type UIConversationsProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof conversationsTheme,
		{
			/** Las conversaciones, en orden. */
			readonly items: readonly UIConversation[]
			/** `aria-label` de la lista; por defecto, `conversations.label` de los mensajes. */
			readonly label?: string
			/** Pinta un campo de búsqueda sobre la lista, ligado al modelo `filter`; `false` por defecto. */
			readonly filterable?: boolean
			/** Nombre accesible y texto de ayuda del campo de búsqueda; por defecto, `conversations.filter` de los mensajes. */
			readonly filterLabel?: string
			/** La lista no filtra: la aplicación busca con el modelo `filter` y pasa los `items`; `false` por defecto. */
			readonly manual?: boolean
			/** Hay una carga en curso: la lista se anuncia ocupada y, sin `items`, pinta unas filas de carga; `false` por defecto. */
			readonly loading?: boolean
			/** Texto sin conversaciones; por defecto, `conversations.empty` de los mensajes, o `conversations.noResults` con una búsqueda. */
			readonly emptyText?: string
			/**
			 * Quita la foto de cada fila, con el punto de quien está en línea, que sigue dicho a un lector de pantalla: en un chat con
			 * un solo asistente las iniciales no dicen nada; `false` por defecto.
			 *
			 * @since 2.4.0
			 */
			readonly hidePicture?: boolean
			/** Zona horaria IANA de las horas; por defecto, la del navegador. */
			readonly timeZone?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
