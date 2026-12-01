import type { UINavigationLink } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { breadcrumbTheme } from './theme'

/**
 * Un paso de `<UIBreadcrumb>`. Sin destino, es sólo texto.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const items: UIBreadcrumbItem[] = [{ label: 'Inicio', to: '/' }, { label: 'useSignal' }]
 * ```
 */
export type UIBreadcrumbItem =
	| UINavigationLink
	| {
			/** Texto visible. */
			readonly label: string
			/** Marca el paso como página actual; por defecto, el último. */
			readonly current?: boolean
			readonly href?: undefined
			readonly to?: undefined
	  }

/**
 * Props de `<UIBreadcrumb>`: una lista ordenada dentro de un `<nav>`, con el último paso como página
 * actual. `ui` añade clases a sus slots: `base`, `list`, `item`, `link` y `current` (un paso sin enlace).
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIBreadcrumb bind:items="[{ label: 'Referencia', to: '/docs/reference' }, { label: 'useSignal' }]" />
 * ```
 */
export type UIBreadcrumbProps = UIThemeProps<
	typeof breadcrumbTheme,
	{
		/** Pasos, del más general al actual. */
		readonly items: readonly UIBreadcrumbItem[]
		/** `aria-label` de la navegación. */
		readonly label?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
>
