import type { UIBrand, UINavigationLink } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { UIContainerSize } from '../Container/types'
import type { footerTheme } from './theme'

/**
 * Una columna de enlaces de `<UIFooter>`.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const group: UIFooterGroup = { title: 'Recursos', items: [{ label: 'Guía', to: '/docs' }] }
 * ```
 */
export interface UIFooterGroup {
	/** Título de la columna. */
	readonly title: string
	/** Enlaces de la columna. */
	readonly items: readonly UINavigationLink[]
}

/**
 * Props de `<UIFooter>`: marca y descripción, columnas de enlaces (`groups`), una fila de enlaces
 * (`items`) y una línea legal. Sus snippets son `brand`, `about`, `actions` y `legal`. `ui` añade clases a
 * sus slots: `base`, `inner`, `about`, `actions`, `groups`, `title`, `list`, `link` (cada enlace de las
 * columnas y de la fila), `legal` y `legalNav`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIFooter bind:brand="brand" description="Un framework con SSR." bind:groups="groups">
 * 	<snippet name="legal">MIT</snippet>
 * </UIFooter>
 * ```
 */
export type UIFooterProps = UIThemeProps<
	typeof footerTheme,
	{
		/** Marca; el snippet `brand` la sustituye. */
		readonly brand?: UIBrand
		/** Texto bajo la marca; el snippet `about` lo sustituye. */
		readonly description?: string
		/** Columnas de enlaces. */
		readonly groups?: readonly UIFooterGroup[]
		/** Fila de enlaces, sin columnas. */
		readonly items?: readonly UINavigationLink[]
		/** `aria-label` de la navegación. */
		readonly label?: string
		/** Ancho máximo del contenido, como en `<UIContainer>`; `"2xl"` por defecto, el de `<UIPage>`. */
		readonly size?: UIContainerSize
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
>
