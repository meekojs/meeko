import type { UIThemeProps } from '../../types/theme'
import type { UIPageLayout } from '../Page/types'
import type { pageHeaderTheme } from './theme'

/**
 * Props de `<UIPageHeader>`, el encabezado con el único `<h1>` de una página. Sus snippets son
 * `title`, `breadcrumb`, `actions` y `default`, éste bajo la descripción. `title` permite
 * títulos con marcado, como los de una portada traducida. `ui` añade clases a sus slots: `base`, `row`,
 * `text`, `title`, `description` y `actions`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIPageHeader title="Fuentes" description="Lo que se publica en la documentación." layout="dashboard">
 * 	<snippet name="actions"><UIButton>Añadir</UIButton></snippet>
 * </UIPageHeader>
 * ```
 */
export type UIPageHeaderProps = UIThemeProps<
	typeof pageHeaderTheme,
	{
		/** Título de la página; puede sustituirse por el snippet `title`. */
		readonly title?: string
		/** Identificador del título, para enlazarlo con aria-labelledby. */
		readonly headingId?: string
		/** Texto bajo el título. */
		readonly description?: string
		/** Disposición de la página, que fija el tamaño del título y el borde; `"docs"` por defecto. */
		readonly layout?: UIPageLayout
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
>
