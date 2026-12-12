import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { pageHeaderTheme } from './theme'

/**
 * Aspecto de `<UIPageHeader>`: `docs`, con una línea bajo la descripción; `dashboard`, compacto, para un panel; y
 * `landing`, con el título grande de una portada.
 *
 * @since 2.0.0
 */
export type UIPageHeaderLayout = 'docs' | 'dashboard' | 'landing'

/**
 * Props de `<UIPageHeader>`, el encabezado con el único `<h1>` de una página. Sus snippets son
 * `title`, `breadcrumb`, `actions` y `default`, éste bajo la descripción. `title` permite
 * títulos con marcado, como los de una portada traducida. `ui` añade clases a sus slots: `base`, `row`,
 * `text`, `title`, `description` y `actions`. Los demás atributos (`id`, `data-*`, `lang`…) llegan a la raíz.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIPageHeader title="Fuentes" description="Lo que se publica en la documentación." layout="dashboard">
 * 	<snippet name="actions"><UIButton>Añadir</UIButton></snippet>
 * </UIPageHeader>
 * ```
 */
export type UIPageHeaderProps = Omit<ElementAttributes<'header'>, 'class' | 'title'> &
	UIThemeProps<
		typeof pageHeaderTheme,
		{
			/** Título de la página; puede sustituirse por el snippet `title`. */
			readonly title?: string
			/** Identificador del título, para enlazarlo con aria-labelledby. */
			readonly headingId?: string
			/** Texto bajo el título. */
			readonly description?: string
			/** Disposición de la página, que fija el tamaño del título y el borde; `"docs"` por defecto. */
			readonly layout?: UIPageHeaderLayout
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
