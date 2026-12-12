import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { layoutLandingTheme } from './theme'

/**
 * Snippets de `<UILayoutLanding>`.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UILayoutLanding>
 * 	<MeekoOutlet />
 * 	<snippet name="action"><UILink href="#comprar">Comprar</UILink></snippet>
 * </UILayoutLanding>
 * ```
 */
export interface UILayoutLandingSnippets {
	/** El contenido a sangre: la `<UIPage>` de la página. */
	default: []
	/** La acción de la página (comprar, reservar), en una barra siempre a mano al pie de la ventana. */
	action?: []
	/** El pie: lo legal, el contacto. */
	footer?: []
}

/**
 * Props de `<UILayoutLanding>`, el armazón de una página de venta o de publicidad, a todo el ancho de la ventana. No tiene
 * cabecera ni navegación, para que nada saque a quien la lee de su única acción: el contenido va a sangre, con un enlace
 * para saltar a él, y la zona `footer` queda abajo aunque la página sea corta. Para una web con su barra de navegación,
 * también sobre un hero, está `<UILayoutDefault>`.
 *
 * El snippet `action` es la acción de la página en una barra que se queda al pie de la ventana y, al final, descansa sobre
 * el pie. El contenido es la `<UIPage>` de la página, que pinta el único `<main>`, y no tiene ancho máximo ni relleno: cada
 * sección decide el suyo con `<UISection>`. La zona `footer` es un `<div>`: el landmark lo pone lo que lleva dentro, como
 * `<UIFooter>`.
 *
 * Los demás atributos, como `lang` y `dir`, llegan a la raíz. `ui` añade clases a sus slots: `base`, `skip`, `main` (la
 * zona del contenido), `action` y `footer`.
 *
 * @since 1.16.0
 * @since 2.0.0 sin zona `header`, `sticky` ni `overlay`, que son de `<UILayoutDefault>`.
 * @example
 * ```html
 * <UILayoutLanding>
 * 	<UIPage><UISection padding="xl">…</UISection></UIPage>
 * 	<snippet name="action"><UILink href="#comprar">Comprar por 29 €</UILink></snippet>
 * 	<snippet name="footer"><UIFooter bind:items="legal" /></snippet>
 * </UILayoutLanding>
 * ```
 */
export type UILayoutLandingProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof layoutLandingTheme,
		{
			/** `id` de la `<UIPage>` de cada página, destino del enlace para saltar; `"contenido"` por defecto. */
			readonly mainId?: string
			/** Texto del enlace para saltar al contenido; por defecto, el de `ui.messages` en el idioma del documento. */
			readonly skipLabel?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
