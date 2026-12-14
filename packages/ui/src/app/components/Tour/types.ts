import type { UIThemeProps } from '../../types/theme'
import type { PopoverPlacement } from '../Popover/types'
import type { tourTheme } from './theme'

/**
 * Un paso de `<UITour>`: el elemento que resalta y lo que cuenta de él.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * const items: readonly UITourItem[] = [
 * 	{ title: 'Te damos la bienvenida', description: 'Un vistazo de un minuto.' },
 * 	{ target: '#new-project', title: 'Crea tu primer proyecto', placement: 'right' },
 * ]
 * ```
 */
export interface UITourItem {
	/** Selector CSS del elemento que se resalta. Sin él, el panel va en el centro: una bienvenida o un cierre. */
	readonly target?: string
	/** Título del paso y nombre accesible del diálogo mientras se ve. */
	readonly title: string
	/** Texto bajo el título; para un contenido con formato, el snippet `step`. */
	readonly description?: string
	/** Dónde va el panel respecto al elemento; `"bottom"` por defecto. Si no cabe, pasa a otro lado. */
	readonly placement?: PopoverPlacement
}

/**
 * Cómo terminó un `<UITour>`: `finish` (el botón del último paso), `skip` (el botón Omitir) o `dismiss` (Escape o el gesto
 * de volver).
 *
 * @since 2.1.0
 */
export type UITourCloseReason = 'finish' | 'skip' | 'dismiss'

/**
 * Snippets de `<UITour>`.
 *
 * @since 2.1.0
 * @example
 * ```html
 * <UITour model="open" bind:items="items">
 * 	<snippet name="step" params="item, index"><img bind:src="images[index]" alt="" /><p>{item.description}</p></snippet>
 * </UITour>
 * ```
 */
export interface UITourSnippets {
	/** Contenido de cada paso, en lugar de su `description`. Recibe el paso y su posición en `items`. */
	step?: [item: UITourItem, index: number]
}

/**
 * Props de `<UITour>`, un recorrido guiado que resalta, uno tras otro, elementos de la pantalla. Es un `<dialog>` modal:
 * el resto de la página queda inerte y se oscurece, salvo el elemento del paso, que se lleva a la vista si hace falta.
 * `model` lo abre y `model:step` es el paso actual, su posición en `items`; al cerrarse vuelve a `0`. Al abrirse deja fuera
 * los pasos cuyo elemento no está o no se ve (una barra lateral plegada en el móvil), y si no queda ninguno no se abre.
 * `close` dice cómo terminó y en qué paso. El título de cada paso recibe el foco, Escape lo cierra y un clic fuera no.
 * Los textos de los botones son `tour` de `ui.messages`. Su aspecto es la receta `tourTheme` y `ui` añade clases a sus
 * slots: `base`, `highlight`, `panel`, `title`, `description`, `footer`, `progress` y `actions`.
 *
 * @since 2.1.0
 * @example
 * ```html
 * <UITour storageKey="tour-inicio" bind:items="[{ target: '#new-project', title: 'Crea tu primer proyecto' }]" />
 * ```
 */
export type UITourProps = UIThemeProps<
	typeof tourTheme,
	{
		/** Los pasos, en orden. */
		readonly items: readonly UITourItem[]
		/**
		 * Clave de `localStorage` donde se anota que ya se vio: con ella, el recorrido se abre solo la primera vez y no vuelve
		 * a hacerlo en ese navegador, se termine o se omita. Para recordarlo por cuenta, guárdalo en `close` y abre con `model`.
		 */
		readonly storageKey?: string
		/** Clases adicionales del `<dialog>`; equivale a `ui.base`. */
		readonly class?: string
	}
>
