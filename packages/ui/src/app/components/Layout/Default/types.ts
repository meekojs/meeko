import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { layoutDefaultTheme } from './theme'

/**
 * Props de `<UILayoutDefault>`, el armazón de una aplicación a todo el ancho de la ventana: la zona
 * `header`, la zona `sidebar` (opcional: la fila de una `<UISidebar>` y el contenido, que se apilan en una pantalla estrecha), el
 * contenido, con un enlace para saltar a él, y la zona `footer`, que queda abajo aunque la página sea corta. El contenido
 * es la `<UIPage>` de cada página, que pinta el único `<main>`. Las zonas son `<div>`: el landmark lo pone lo que
 * llevan dentro, como `<UIHeader>` y `<UIFooter>`, que pintan su propio `<header>` y `<footer>`. Cada página
 * decide el ancho de su contenido, con `<UIContainer>` por ejemplo. Los demás atributos, como `lang` y `dir`,
 * llegan a la raíz. `ui` añade clases a sus slots: `base`, `skip`, `header`, `body` (la fila de la zona `sidebar` y el contenido), `main` (la zona del contenido) y `footer`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UILayoutDefault>
 * 	<snippet name="header"><UIHeader bind:brand="brand" /></snippet>
 * 	<snippet name="sidebar"><UISidebar bind:groups="groups" /></snippet>
 * 	<MeekoOutlet />
 * 	<snippet name="footer"><UIFooter bind:groups="groups" /></snippet>
 * </UILayoutDefault>
 * ```
 */
export type UILayoutDefaultProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof layoutDefaultTheme,
		{
			/** `id` de la `<UIPage>` de cada página, destino del enlace para saltar; `"contenido"` por defecto. */
			readonly mainId?: string
			/** Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. */
			readonly skipLabel?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
