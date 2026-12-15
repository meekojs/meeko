import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { UIIconName } from '../IconButton/types'
import type { stepsTheme, UIStepsColor, UIStepsOrientation, UIStepsSize, UIStepsStatus, UIStepsVariant } from './theme'

export type { UIStepsColor, UIStepsOrientation, UIStepsSize, UIStepsStatus, UIStepsVariant }

/**
 * Un paso de `<UISteps>`: su título y, opcionalmente, descripción, fecha, icono y estado.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * const steps: readonly UIStepsItem[] = [
 * 	{ title: 'Diseño', description: 'Alcance y presupuesto', status: 'complete' },
 * 	{ title: 'Desarrollo', date: 'Marzo', icon: 'globe' },
 * ]
 * ```
 */
export interface UIStepsItem {
	/** Título visible del paso. */
	readonly title: string
	/** Texto secundario bajo el título. */
	readonly description?: string
	/** Fecha o momento visible del paso, pensado para la variante `timeline`. */
	readonly date?: string
	/**
	 * Icono del indicador en las variantes `numbered` y `timeline`: el nombre de un icono del paquete o el trazo `d` de
	 * un `<path>` en una rejilla de 16 por 16. Un paso completado muestra siempre la marca de verificación.
	 */
	readonly icon?: UIIconName | (string & {})
	/** Estado explícito: `complete`, `current` o `upcoming`. Si se omite, se deriva de `current` de la lista. */
	readonly status?: UIStepsStatus
}

/**
 * Snippets de `<UISteps>`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UISteps variant="list" bind:items="steps">
 * 	<snippet name="aside" params="item, index"><UIBadge>Paso {index + 1}</UIBadge></snippet>
 * </UISteps>
 * ```
 */
export interface StepsSnippets {
	/** Contenido al final de cada paso (por ejemplo, un `<UIBadge>`); en `list`, la tercera columna desde `sm`. Recibe el paso y su posición. */
	aside?: [item: UIStepsItem, index: number]
	/**
	 * Contenido propio bajo el título y la descripción de cada paso, dentro de la columna del texto (insignias, fechas, una nota
	 * larga). Recibe el paso y su posición, como `aside`.
	 *
	 * @since 2.2.0
	 */
	content?: [item: UIStepsItem, index: number]
}

/**
 * Props de `<UISteps>`, una lista ordenada de pasos: un proceso, un asistente o una línea de tiempo. Con la receta
 * `stepsTheme` de `@meekojs/ui/theme`: presentación (`variant`), dirección (`orientation`), tamaño (`size`) y color
 * (`color`). Sin ellas, es una lista `numbered` `primary` de tamaño `md`, horizontal desde `md`. `current` es el
 * índice del paso actual: los anteriores quedan completados y los siguientes pendientes; un paso con `status` propio
 * lo ignora. Sin `current`, si algún paso trae su `status`, el actual es el primero que no está completado. Es un `<ol>` (el orden importa): el estado de cada paso es también un texto oculto tras su título (el
 * paso actual lleva además `aria-current="step"`), y los indicadores y conectores son decorativos. Nómbralo con
 * `aria-label` o `aria-labelledby`. Los demás atributos llegan al `<ol>`. `ui` añade clases a sus slots: `base`,
 * `item`, `connector`, `indicator`, `icon`, `dot`, `numeral`, `content`, `date`, `title`, `description` y `aside`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UISteps aria-label="Proceso" bind:current="1" bind:items="[{ title: 'Datos' }, { title: 'Pago' }, { title: 'Envío' }]" />
 * ```
 */
export type UIStepsProps = Omit<ElementAttributes<'ol'>, 'class'> &
	UIThemeProps<
		typeof stepsTheme,
		{
			/** Pasos, en orden. */
			items: readonly UIStepsItem[]
			/**
			 * Índice (desde 0) del paso actual; los anteriores quedan completados y los siguientes pendientes. Sin él, todos están
			 * pendientes, salvo que algún paso traiga su `status`: entonces el primero que no esté completado es el actual.
			 *
			 * @since 1.18.0
			 */
			current?: number
			/**
			 * Presentación: `numbered` (indicador con número), `dots` (indicador con punto), `timeline` (vertical, con fecha) o
			 * `list` (lista de proceso con numeral grande, que en un paso completado es el check, filas separadas y el snippet `aside` en una tercera columna);
			 * `"numbered"` por defecto.
			 *
			 * @since 1.18.0 En `list`, el numeral de un paso completado es el check.
			 */
			variant?: UIStepsVariant
			/** Dirección de `numbered` y `dots`, desde `md`; `timeline` y `list` son siempre verticales, y en pantallas estrechas todas lo son; `"horizontal"` por defecto. */
			orientation?: UIStepsOrientation
			/** Tamaño del indicador o, en `list`, del numeral y del título: `sm` o `md`; `"md"` por defecto. */
			size?: UIStepsSize
			/** Color de los pasos completados y actuales y, en `list`, del numeral: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`; `"primary"` por defecto. */
			color?: UIStepsColor
			/** Clases adicionales del `<ol>`; equivale a `ui.base`. */
			class?: string
		}
	>
