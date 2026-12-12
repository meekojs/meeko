import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { layoutDocsTheme } from './theme'

/**
 * Props de `<UILayoutDocs>`, el armazón de una documentación: un enlace para saltar al contenido, la navegación, el
 * artículo y su índice. El contenido es la `<UIPage>` de cada página, que pinta el único `<main>`. Sus snippets son
 * `header`, `notices` (avisos bajo la cabecera), `bar`, `sidebar`, `aside` y `footer`. `sidebar` y `aside` se ocultan en
 * pantallas estrechas: `bar` es la barra que entonces lleva el `<UIDrawer>`. Los demás atributos, como `lang` y `dir`,
 * llegan a la raíz. `ui` añade clases a sus slots: `base`, `skip`, `notices`, `bar`, `body`, `sidebar`, `main` (la
 * columna del artículo) y `aside`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UILayoutDocs>
 * 	<snippet name="header"><SiteNavbar /></snippet>
 * 	<snippet name="sidebar"><UINavigationTree bind:groups="groups" /></snippet>
 * 	<MeekoOutlet />
 * </UILayoutDocs>
 * ```
 */
export type UILayoutDocsProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof layoutDocsTheme,
		{
			/** `id` de la `<UIPage>` de cada página, destino del enlace para saltar; `"contenido"` por defecto. */
			readonly mainId?: string
			/** Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. */
			readonly skipLabel?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
