import type { UIThemeProps } from '../../types/theme'
import type { skeletonTheme } from './theme'

/** Marcador de carga decorativo; el estado se anuncia una vez. @example `<UISkeleton bind:lines="3" bind:widths="['full', 'long', 'short']" />` */
export type UISkeletonProps = UIThemeProps<
	typeof skeletonTheme,
	{
		/** Número de líneas; tres por defecto. */
		lines?: number
		/** Anchos de la escala UI por línea, sin CSS arbitrario. */
		widths?: readonly ('full' | 'long' | 'short')[]
		/** Nombre accesible; usa los mensajes de UI por defecto. */
		label?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>
