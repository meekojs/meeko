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
		/**
		 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): el estado vacío
		 * es un sólido de ese color, con el texto que más contraste le da, también con `layout="inline"`. Va en
		 * `--ui-surface-source`, con la clase `ui-surface`. `layout="panel"` es una superficie neutra.
		 *
		 * @since 1.15.0
		 * @example `<UIEmpty layout="panel" surface="#7c3aed" title="Nada por aquí" />`
		 */
		surface?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>
