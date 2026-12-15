import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { carouselTheme, UICarouselOrientation } from './theme'

export type { UICarouselOrientation }

/** Cuántas diapositivas caben a la vez en un `UICarousel` ancho: una, dos o tres. */
export type UICarouselPerView = 1 | 2 | 3

/**
 * Snippets de `<UICarousel>`: `item` pinta cada elemento de `items` dentro de su diapositiva, `default` es el
 * contenido de un carrusel sin `items`, donde cada hijo directo es una diapositiva, e `indicator` sustituye el punto
 * de cada indicador por contenido propio (una miniatura, un número).
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UICarousel bind:items="photos">
 * 	<snippet name="item" params="photo, index"><img bind:src="photo.src" bind:alt="photo.alt" /></snippet>
 * </UICarousel>
 * ```
 */
export interface CarouselSnippets<Item = unknown> {
	/** Una diapositiva por elemento de `items`; recibe el elemento y su posición. */
	item?: [item: Item, index: number]
	/** Las diapositivas escritas a mano, un elemento por diapositiva. */
	default?: []
	/**
	 * El contenido de cada indicador, en lugar del punto: recibe el elemento de `items` (sin `items`, `undefined`), la
	 * posición de la diapositiva y si es la que se ve. El indicador sigue siendo un botón con su nombre accesible; el
	 * contenido es decorativo, así que una imagen lleva `alt=""`. Sólo se pinta con `indicators`.
	 *
	 * @since 2.2.0
	 */
	indicator?: [item: Item, index: number, active: boolean]
}

/**
 * Props de `<UICarousel>`, un carrusel con CSS scroll-snap nativo: sin JavaScript se desplaza con el dedo, la rueda y la
 * barra, y la diapositiva se queda alineada. Con el script, los botones anterior y siguiente (`<UIIconButton>`)
 * desplazan una diapositiva y se deshabilitan en los extremos, y los indicadores (`indicators`) llevan a cada una; todos
 * esperan invisibles hasta hidratar. Sigue el patrón de carrusel de WAI-ARIA: una región con
 * `aria-roledescription="carrusel"` y diapositivas `role="group"` con `aria-roledescription="diapositiva"` y
 * `aria-label="3 de 8"` (los textos están en `carousel` de `ui.messages`, en español e inglés). No se reproduce solo: no hay
 * reproducción automática. Las diapositivas son los `items` con el snippet `item`, o los hijos directos del snippet
 * por defecto, que reciben su `role` y sus etiquetas al hidratar. `perView` fija cuántas caben (dos y tres bajan a una y a dos
 * en pantallas estrechas) y `orientation="vertical"` apila las diapositivas en una caja de la altura de
 * `--ui-carousel-vertical-height`. `loop` no duplica nodos: al llegar a un extremo, el botón vuelve al otro recorriendo
 * todas las diapositivas. La diapositiva en la que está va en el modelo `index` (`model:index`, desde 0): asignarlo desplaza
 * hasta ella (sin animación si se pide menos movimiento, y al hidratar) y desplazarse, con el dedo, la rueda, los botones o los
 * indicadores, lo actualiza; un valor fuera de rango se queda en el extremo. Sólo cuenta las posiciones en las que puede detenerse:
 * con `perView` 3, las últimas diapositivas comparten parada. El snippet `indicator` pinta una miniatura en lugar del punto. `ui` añade clases a sus slots: `base`, `viewport`, `slide`, `controls`, `button`,
 * `indicators` e `indicator`; `slide` sólo llega a las diapositivas de `items`.
 *
 * @since 1.15.0 `model:index` y el snippet `indicator`, desde 2.2.0.
 * @example `<UICarousel bind:items="photos" label="Fotos"><snippet name="item" params="photo"><img bind:src="photo" alt="" /></snippet></UICarousel>`
 * @example `<UICarousel bind:perView="3" indicators loop bind:items="products" label="Productos"><snippet name="item" params="product">{product.name}</snippet></UICarousel>`
 */
export type UICarouselProps<Item = unknown> = Omit<ElementAttributes<'div'>, 'class'> &
	Omit<
		UIThemeProps<
			typeof carouselTheme,
			{
				/** Los elementos del carrusel, uno por diapositiva, que pinta el snippet `item`. Sin ellos, los hijos son las diapositivas. */
				items?: readonly Item[]
				/**
				 * Qué hace de clave de cada diapositiva: el nombre de una propiedad del elemento (`"id"`) o una función que la
				 * devuelve. Con una clave, reordenar o quitar elementos mueve las diapositivas con su contenido (un campo escrito,
				 * un vídeo en marcha); sin ella, la clave es la posición y las diapositivas se reciclan por sitio. Un elemento sin
				 * esa propiedad usa su posición. Las claves deben ser únicas.
				 *
				 * @since 1.16.0
				 * @example `<UICarousel bind:items="products" by="id" label="Productos">…</UICarousel>`
				 */
				by?: string | ((item: Item, index: number) => string | number)
				/** Nombre accesible de la región (`aria-label`); por defecto, el mensaje `carousel.label`. */
				label?: string
				/** `aria-labelledby` de la región, si un título visible ya la nombra; sustituye a `label`. */
				labelledBy?: string
				/** Disposición: `horizontal` (por defecto) o `vertical`, con los botones al lado. */
				orientation?: UICarouselOrientation
				/** Los botones llevan de un extremo al otro: al final, el de siguiente vuelve a la primera diapositiva. Sin duplicar nodos. */
				loop?: boolean
				/** Dibuja un indicador por cada posición del carrusel, que lleva a ella; el activo lleva `aria-current`. */
				indicators?: boolean
				/** `false` quita los botones anterior y siguiente; `true` por defecto. */
				buttons?: boolean
				/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
				class?: string
			}
		>,
		'perView'
	> & {
		/**
		 * Cuántas diapositivas caben a la vez: `1` (por defecto), `2` o `3`. Con `2` y `3`, una pantalla estrecha
		 * muestra una, y una media, dos.
		 *
		 * @since 2.2.0 también acepta la cadena (`perView="3"`).
		 */
		perView?: UICarouselPerView | `${UICarouselPerView}`
	}
