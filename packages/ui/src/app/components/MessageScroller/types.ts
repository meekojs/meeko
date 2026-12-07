import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { messageScrollerTheme, UIMessageScrollerPosition } from './theme'

export type { UIMessageScrollerPosition }

/**
 * Snippets de `<UIMessageScroller>`: `item` pinta cada elemento de `items`, y `default` es el contenido de un
 * desplazador sin `items`, donde cada hijo directo es un mensaje.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIMessageScroller bind:items="messages" label="Chat">
 * 	<snippet name="item" params="message"><p>{message.text}</p></snippet>
 * </UIMessageScroller>
 * ```
 */
export interface MessageScrollerSnippets<Item = unknown> {
	/** Un mensaje por elemento de `items`; recibe el elemento y su posición. */
	item?: [item: Item, index: number]
	/** Los mensajes escritos a mano, un hijo directo por mensaje; cada uno lleva `data-message-id` para poder saltar a él. */
	default?: []
	/**
	 * Lo que se ve cuando `items` está vacío (y no se está cargando): un texto o unas sugerencias, centrados en la caja. Va
	 * fuera del `role="log"`, así que un lector de pantalla no lo anuncia como un mensaje.
	 *
	 * @since 1.16.0
	 */
	empty?: []
}

/**
 * Opciones de `scrollToMessage`.
 *
 * @since 1.15.0
 * @example `scroller.value?.scrollToMessage('m-12', { highlight: false })`
 */
export interface MessageScrollerJumpOptions {
	/** Resalta el mensaje un momento al llegar a él; `true` por defecto. */
	readonly highlight?: boolean
	/** `smooth` o `auto`; por defecto, `smooth` salvo con `prefers-reduced-motion: reduce`. */
	readonly behavior?: 'auto' | 'smooth'
}

/**
 * Lo que `<UIMessageScroller>` expone a su padre por una `ref:`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const scroller = useElementRef('scroller')
 * const jump = () => scroller.value?.scrollToMessage('m-12')
 * ```
 */
export interface MessageScrollerExposed {
	/**
	 * Lleva el mensaje con ese `id` (el valor de `by` de su elemento, o el `data-message-id` de un hijo) al centro de la
	 * vista, lo resalta un momento y le pasa el foco. Devuelve `false` si ese mensaje no está en el documento.
	 */
	scrollToMessage(id: string, options?: MessageScrollerJumpOptions): boolean
	/** Va al último mensaje y vuelve a pegar el desplazador al final. */
	scrollToEnd(behavior?: 'auto' | 'smooth'): void
	/** Va al primer mensaje cargado. */
	scrollToStart(behavior?: 'auto' | 'smooth'): void
}

/**
 * Props de `<UIMessageScroller>`, el contenedor con desplazamiento de una conversación: un `role="log"` (un `aria-live="polite"`
 * implícito: los lectores de pantalla anuncian los mensajes nuevos, no los que ya estaban) con `aria-label` (por defecto, el
 * mensaje `messageScroller.label`) y `tabindex="0"`, para que el teclado lo desplace. Los mensajes son los `items` con el
 * snippet `item`, o los hijos directos del snippet por defecto; cada uno lleva `data-message-id` con su clave (`by`, `id` por
 * defecto) para `scrollToMessage`.
 *
 * Con `position="end"` (por defecto) el desplazador es una caja `column-reverse` con un solo hijo, la lista: el navegador
 * hace del final el origen del desplazamiento, así que sin JavaScript la página sale ya en el último mensaje, una
 * conversación corta queda abajo y lo que se añade arriba no mueve lo que se lee. Con `position="start"` empieza arriba.
 * Con JavaScript, si el lector estaba al final (a menos de unos píxeles), sigue las respuestas que crecen o llegan
 * (`ResizeObserver`); si subió a leer, no salta y un botón flotante «Ir al final» (`UIIconButton`, con el contador de
 * mensajes nuevos si `counter`) lo devuelve al final. Al llegar arriba emite `top` (con `IntersectionObserver`) para
 * cargar más historial, y la posición visual se conserva sin saltos: el anclaje de desplazamiento del navegador y, si éste no
 * corrige, un ajuste manual sobre el primer mensaje a la vista. `loading` pausa `top`, anuncia la carga y silencia el
 * `aria-live` mientras se insertan los mensajes antiguos; `hasMore="false"` deja de pedir historial.
 *
 * Su aspecto es la receta `messageScrollerTheme` de `@meekojs/ui/theme` y la barra, la fina de `UIScrollArea`. `ui` añade clases a
 * sus slots: `base`, `scroller`, `list`, `sentinel`, `controls`, `button`, `count`, `loading`, `empty` e `indicator`. Por una `ref:` expone
 * `scrollToMessage(id)`, `scrollToEnd()` y `scrollToStart()`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIMessageScroller class="h-96" label="Conversación" bind:items="messages" model:atEnd="atEnd" on:top="loadOlder">
 * 	<snippet name="item" params="message"><p>{message.text}</p></snippet>
 * </UIMessageScroller>
 * ```
 */
export type UIMessageScrollerProps<Item = unknown> = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof messageScrollerTheme,
		{
			/** Los mensajes, que pinta el snippet `item`. Sin ellos, los hijos del snippet por defecto son los mensajes. */
			items?: readonly Item[]
			/** Qué hace de clave de cada elemento: el nombre de una propiedad (`"id"` por defecto) o una función que la devuelve. */
			by?: string | ((item: Item, index: number) => string | number)
			/**
			 * Dónde empieza: `end` (por defecto), en el último mensaje, con una caja `column-reverse` que lo logra sin
			 * JavaScript; o `start`, en el primero.
			 */
			position?: UIMessageScrollerPosition
			/**
			 * Alto máximo de la escala de tokens de `UIScrollArea`: `sm`, `md`, `lg`, `xl` o `none`, que llena a su contenedor
			 * (`h-full`: necesita que éste tenga alto) o toma el de una clase; `"none"` por defecto.
			 */
			maxHeight?: 'none' | 'sm' | 'md' | 'lg' | 'xl'
			/** Nombre accesible del registro (`aria-label`); por defecto, el mensaje `messageScroller.label`. */
			label?: string
			/** `aria-labelledby` del registro, si un título visible ya lo nombra; sustituye a `label`. */
			labelledBy?: string
			/** Hay un historial que cargar: se está pidiendo. Pausa el evento `top`, muestra un indicador y silencia el anuncio de lo que se inserta. */
			loading?: boolean
			/**
			 * Una respuesta se está escribiendo: pone `aria-busy` en el registro mientras dura, para que el lector de pantalla
			 * anuncie el texto final una vez en vez del primer fragmento. A diferencia de `loading`, no pausa `top` ni muestra
			 * el indicador.
			 *
			 * @since 1.16.0
			 */
			busy?: boolean
			/** `false` si ya no hay mensajes más antiguos: deja de emitir `top`; `true` por defecto. */
			hasMore?: boolean
			/** Cuenta los mensajes que llegan mientras el lector está arriba y la muestra en el botón «Ir al final»; `true` por defecto. */
			counter?: boolean
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			class?: string
		}
	>
