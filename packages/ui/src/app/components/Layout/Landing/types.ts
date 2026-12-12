import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { layoutLandingTheme } from './theme'

/**
 * Props de `<UILayoutLanding>`, el armazón estándar de una landing o un sitio de marketing a todo el ancho de la
 * ventana: la zona `header`, el contenido a sangre, con un enlace para saltar a él, y la zona `footer`, que queda abajo aunque la página sea corta. Las zonas son `<div>`: el landmark lo pone
 * lo que llevan dentro, como `<UIHeader>` y `<UIFooter>`, o un `<header>` y un `<footer>` propios. El
 * contenido es la `<UIPage>` de cada página, que pinta el único `<main>`. No tiene ancho máximo ni relleno: cada sección decide el suyo con `<UISection>`, la banda a sangre con su relleno vertical y su
 * `<UIContainer>` dentro.
 *
 * `sticky` (por defecto) deja la zona `header` arriba al desplazarse; la fija el propio layout, así que sirve igual
 * con `<UIHeader>` que con un `<header>` propio. `overlay` quita la cabecera del flujo y la pone, transparente y sin
 * borde, encima del principio del contenido (el hero): sin `sticky` se va con la página, y con `sticky` queda fija,
 * transparente mientras la página está arriba y con su fondo y borde normales en cuanto se desplaza (el estado es el
 * atributo `data-scrolled` de la raíz, que se pone al hidratar; sin JavaScript queda transparente). Con `overlay`, la
 * primera sección debe reservar el alto de la cabecera (`offsetHeader` de `<UISection>`, que lo suma a su relleno) y, si el hero es
 * oscuro, `<UIHeader data-theme="dark">` da el texto claro.
 *
 * Los demás atributos, como `lang` y `dir`, llegan a la raíz. `ui` añade clases a sus slots: `base`, `skip`,
 * `header`, `main` (la zona del contenido) y `footer`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UILayoutLanding overlay>
 * 	<snippet name="header"><UIHeader data-theme="dark" bind:brand="brand" bind:items="items" /></snippet>
 * 	<UIPage><UISection offsetHeader>…</UISection></UIPage>
 * 	<snippet name="footer"><UIFooter bind:groups="groups" /></snippet>
 * </UILayoutLanding>
 * ```
 */
export type UILayoutLandingProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof layoutLandingTheme,
		{
			/** La zona `header` se queda arriba al desplazarse; `true` por defecto. */
			readonly sticky?: boolean
			/**
			 * La cabecera no ocupa sitio y queda, transparente y sin borde, encima del principio del contenido; `false` por
			 * defecto. La primera sección reserva su alto con `offsetHeader` de `<UISection>`; sobre un hero oscuro,
			 * `<UIHeader data-theme="dark">` da el texto claro. Con `sticky` es fija y recupera su fondo al desplazarse.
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
