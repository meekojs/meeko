import type { UINavigationLink } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { pageNavigationTheme } from './theme'

/**
 * Props de `<UIPageNavigation>`: los enlaces a la página anterior y a la siguiente de un documento.
 * Para una lista larga, `<UIPagination>`. `ui` añade clases a sus slots: `base`, `link`, `hint` (el texto
 * sobre el enlace), `label` e `icon`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIPageNavigation bind:previous="{ label: 'Inicio', to: '/' }" bind:next="{ label: 'Rutas', to: '/routes' }" />
 * ```
 */
export type UIPageNavigationProps = UIThemeProps<
	typeof pageNavigationTheme,
	{
		/** Página anterior. */
		readonly previous?: UINavigationLink
		/** Página siguiente. */
		readonly next?: UINavigationLink
		/** `aria-label` de la navegación. */
		readonly label?: string
		/** Texto sobre el enlace anterior. */
		readonly previousLabel?: string
		/** Texto sobre el enlace siguiente. */
		readonly nextLabel?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
>
