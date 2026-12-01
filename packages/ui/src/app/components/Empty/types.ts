import type { UIThemeProps } from '../../types/theme'
import type { emptyTheme } from './theme'

/** Estado vacío con snippet de acciones. @example `<UIEmpty title="Sin resultados" layout="panel" />` */
export type UIEmptyProps = UIThemeProps<
	typeof emptyTheme,
	{
		/** Título; usa los mensajes de UI por defecto. */
		title?: string
		/** Ayuda para continuar. */
		description?: string
		/**
		 * Disposición: dentro del contenido (`inline`, por defecto) o como panel (`panel`).
		 *
		 * @since 1.12.0 sustituye a `variant`, que queda para el tratamiento visual del catálogo.
		 */
		layout?: 'inline' | 'panel'
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>
