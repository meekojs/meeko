import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { layoutDefaultTheme } from './theme'

/**
 * Props de `<UILayoutDefault>`, el armazón de una web normal a todo el ancho de la ventana (la portada, los servicios,
 * el contacto): la zona `header`, con la barra de navegación, la zona `sidebar` (opcional: la fila de una `<UISidebar>` y
 * el contenido, que se apilan en una pantalla estrecha), el contenido, con un enlace para saltar a él, y la zona `footer`, que queda abajo aunque la página sea corta. El contenido
 * es la `<UIPage>` de cada página, que pinta el único `<main>`. Las zonas son `<div>`: el landmark lo pone lo que
 * llevan dentro, como `<UIHeader>` y `<UIFooter>`, que pintan su propio `<header>` y `<footer>`. Cada página
 * decide el ancho de su contenido, con `<UIContainer>` o `<UISection>`.
 *
 * Desde 2.0.0, `sticky` (por defecto) deja la zona `header` arriba al desplazarse; la fija el propio layout, así que sirve
 * igual con `<UIHeader>` que con un `<header>` propio. `overlay` quita la cabecera del flujo y la pone, transparente y sin
 * borde, encima del principio del contenido (el hero): sin `sticky` se va con la página, y con `sticky` queda fija,
 * transparente mientras la página está arriba y con su fondo y borde normales en cuanto se desplaza (el estado es el
 * atributo `data-scrolled` de la raíz, que se pone al hidratar; sin JavaScript queda transparente). Con `overlay`, la
 * primera sección reserva el alto de la cabecera (`offsetHeader` de `<UISection>`) y, si el hero es oscuro,
 * `<UIHeader data-theme="dark">` da el texto claro.
 *
 * Los demás atributos, como `lang` y `dir`,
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
			/**
			 * La zona `header` se queda arriba al desplazarse; `true` por defecto.
			 *
			 * @since 2.0.0
			 */
			readonly sticky?: boolean
			/**
			 * La cabecera no ocupa sitio y queda, transparente y sin borde, encima del principio del contenido; `false` por
			 * defecto. La primera sección reserva su alto con `offsetHeader` de `<UISection>`; sobre un hero oscuro,
			 * `<UIHeader data-theme="dark">` da el texto claro. Con `sticky` es fija y recupera su fondo al desplazarse.
			 *
			 * @since 2.0.0
			 */
			readonly overlay?: boolean
			/** `id` de la `<UIPage>` de cada página, destino del enlace para saltar; `"contenido"` por defecto. */
			readonly mainId?: string
			/** Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. */
			readonly skipLabel?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
