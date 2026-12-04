import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { resizableTheme, UIResizableOrientation } from './theme'

export type { UIResizableOrientation }

/**
 * Un panel de `<UIResizable>`. Los tamaños son porcentajes del grupo entero; si los `defaultSize` no suman 100 se
 * escalan hasta sumarlos.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const panels: UIResizablePanel[] = [
 * 	{ id: 'files', defaultSize: 25, minSize: 15, maxSize: 40, collapsible: true },
 * 	{ id: 'editor', defaultSize: 75 },
 * ]
 * ```
 */
export interface UIResizablePanel {
	/** Identifica el panel: es el nombre de su snippet, `panel-<id>`, y la base de su `id` en el documento. Único en el grupo. */
	readonly id: string
	/** Tamaño inicial, en porcentaje del grupo. */
	readonly defaultSize: number
	/** Tamaño mínimo mientras está abierto, en porcentaje; `0` por defecto. */
	readonly minSize?: number
	/** Tamaño máximo, en porcentaje; `100` por defecto. */
	readonly maxSize?: number
	/**
	 * Puede plegarse del todo: arrastrar su separador por debajo de la mitad de `minSize`, o pulsar `Enter` sobre él, lo
	 * lleva a cero; arrastrar o usar las flechas en el otro sentido, o `Enter` de nuevo, lo abre.
	 */
	readonly collapsible?: boolean
	/** Nombre del panel para el nombre accesible de su separador («Redimensionar {label}»); sin él, su `id`. */
	readonly label?: string
}

/**
 * Snippets de `<UIResizable>`: `panel-<id>` es el contenido del panel con ese `id` y `panel`, el de los que no tienen el
 * suyo. Ambos reciben el panel y su tamaño actual en porcentaje.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIResizable bind:panels="panels">
 * 	<snippet name="panel-files">Archivos</snippet>
 * 	<snippet name="panel" params="panel, size">{panel.id}: {Math.round(size)} %</snippet>
 * </UIResizable>
 * ```
 */
export interface ResizableSnippets {
	/** El contenido del panel con ese `id`. */
	[panel: `panel-${string}`]: [panel: UIResizablePanel, size: number]
	/** Contenido de los paneles sin su propio `panel-<id>`. */
	panel?: [panel: UIResizablePanel, size: number]
}

/**
 * Props de `<UIResizable>`, paneles que se redimensionan arrastrando los separadores que hay entre ellos. Es el
 * patrón *window splitter* de WAI-ARIA: cada separador es un `role="separator"` enfocable con `aria-valuenow`,
 * `aria-valuemin`, `aria-valuemax` y `aria-controls`, que se mueve con las flechas (`step`), `Inicio` y `Fin`, y con
 * `Enter` pliega o despliega el panel si es plegable; con el puntero se arrastra (Pointer Events y
 * `setPointerCapture`, también con el dedo). Los tamaños son porcentajes y el modelo `model:sizes` es la lista, en el
 * orden de `panels`. Es una rejilla CSS, así que sin JavaScript los paneles se ven con sus tamaños por defecto (o los
 * del modelo, que el servidor ya conoce). Un separador mueve sólo el par de paneles que toca. El grupo necesita una
 * altura, de su clase o de su contenedor, con `orientation="vertical"`. Con `storageKey` los tamaños se guardan en
 * `localStorage` al soltar, y se restauran al hidratar: no se pueden aplicar antes en el servidor, así que con un valor
 * guardado distinto del inicial la maquetación salta una vez al hidratar. `ui` añade clases a sus slots: `base`,
 * `panel`, `handle` y `grip`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIResizable model:sizes="sizes" bind:panels="panels" class="h-80 rounded-md border">
 * 	<snippet name="panel-files">Archivos</snippet>
 * 	<snippet name="panel-editor">Editor</snippet>
 * </UIResizable>
 * ```
 */
export type UIResizableProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof resizableTheme,
		{
			/** Los paneles, en orden. Con uno solo no hay separadores. */
			readonly panels: readonly UIResizablePanel[]
			/**
			 * Disposición: `horizontal` (por defecto), los paneles uno al lado de otro con separadores verticales, o
			 * `vertical`, uno encima de otro. Es la dirección en la que se reparten los paneles, no la del separador.
			 */
			readonly orientation?: UIResizableOrientation
			/** Cuánto mueve el separador cada flecha, en porcentaje; `5` por defecto. */
			readonly step?: number
			/**
			 * Clave de `localStorage` donde se guardan los tamaños al soltar el separador o usar el teclado, y de donde
			 * se leen al hidratar. Un valor que no encaja con los paneles se ignora.
			 */
			readonly storageKey?: string
			/** Dibuja una pastilla en el centro de cada separador, para que se vea que se puede arrastrar. */
			readonly grip?: boolean
			/** Los separadores no se pueden arrastrar ni enfocar. */
			readonly disabled?: boolean
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
