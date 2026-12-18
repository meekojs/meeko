import type { UIThemeProps } from '../../types/theme'
import type { skeletonTheme } from './theme'

/**
 * Marcador de carga: por defecto, líneas de texto; con `shape`, un círculo (un avatar) o un rectángulo (una imagen).
 * Cada uno es un `role="status"`; en una lista de muchos, ponles `decorative` y anuncia la carga una sola vez desde el contenedor.
 *
 * @example `<UISkeleton bind:lines="3" bind:widths="['full', 'long', 'short']" />`
 */
export type UISkeletonProps = UIThemeProps<
	typeof skeletonTheme,
	{
		/**
		 * Forma: `text` (por defecto) dibuja `lines` líneas; `line` dibuja `lines` líneas (una por defecto) que miden lo que una
		 * línea de texto (`1lh`, la del texto que lo rodea) y se tocan entre sí, para que la pantalla no se mueva al llegar el
		 * dato; `circle` y `rect` dibujan un único bloque (de los tokens `--ui-skeleton-circle-size` y `--ui-skeleton-rect-height`;
		 * cámbialo con `ui.line`) e ignoran `lines` y `widths`.
		 *
		 * @since 1.16.0
		 */
		shape?: 'text' | 'line' | 'circle' | 'rect'
		/**
		 * Lo oculta a los lectores de pantalla (`aria-hidden`, sin `role` ni nombre), dentro de un contenedor que ya anuncia la carga.
		 *
		 * @since 1.16.0
		 */
		decorative?: boolean
		/**
		 * Número de líneas con `shape="text"` o `shape="line"`. Tres con `text`, salvo que `class` o `ui.base` fijen una altura (`h-6`):
		 * entonces una sola barra que la llena. Una con `line`.
		 */
		lines?: number
		/** Anchos de la escala UI por línea, sin CSS arbitrario. */
		widths?: readonly ('full' | 'long' | 'short')[]
		/** Nombre accesible; usa los mensajes de UI por defecto. */
		label?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>
