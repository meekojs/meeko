import type { ElementAttributes, Snippet } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { alertTheme, UIMessageColor, UIMessageVariant } from './theme'

/**
 * Aviso con acciones y cierre opcionales, con la receta `alertTheme` de `@meekojs/ui/theme`: tratamiento (`variant`) y
 * color (`color`). Sin ellas es `soft` y `neutral`, una superficie neutra con su borde. Un aviso con fondo (`soft`,
 * `surface`, `solid`) es una superficie: su contenido (un `<UIButton color="auto">`, un enlace) toma sus colores;
 * `outline` toma los de la superficie en la que está.
 *
 * @since 1.12.0 `variant` y `color` sustituyen a `tone`.
 * @example `<UIAlert color="warning" title="Sin conexión" description="Vuelve a intentarlo." />`
 */
export type UIAlertProps = Omit<ElementAttributes<'section'>, 'title' | 'role' | 'class'> &
	UIThemeProps<
		typeof alertTheme,
		{
			/** Tratamiento visual: `soft`, `surface`, `outline` o `solid`; `"soft"` por defecto. */
			variant?: UIMessageVariant
			/**
			 * Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la
			 * superficie en la que está; `"neutral"` por defecto.
			 */
			color?: UIMessageColor
			/**
			 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): el aviso es un
			 * sólido de ese color, con el texto que más contraste le da. Gana a `variant` y `color`, que no pintan el
			 * fondo. Va en `--ui-surface-source`: el aviso se pinta como `variant="solid"` con el tono `tone-custom`.
			 *
			 * @since 1.15.0
			 * @example `<UIAlert surface="#7c3aed" title="Novedad" />`
			 */
			surface?: string
			/**
			 * Disposición: `box`, una caja con borde y esquinas redondeadas, o `banner`, una franja de lado a lado con sólo el
			 * borde inferior, cuyo contenido (icono, texto y cierre) va en un contenedor del ancho de la página (`ui.container`);
			 * `"box"` por defecto.
			 *
			 * @since 2.2.0
			 * @example `<UIAlert layout="banner" color="info" title="Servidor de pruebas" />`
			 */
			layout?: 'banner' | 'box'
			/** Título visible. */
			title?: string
			/** Contenido breve del aviso. */
			description?: string
			/** Snippet de icono decorativo, sin depender de una biblioteca. */
			icon?: Snippet<[]>
			/** Permite cerrar el aviso y emite `dismiss`. */
			dismiss?: boolean
			/** Nombre accesible del cierre; usa los mensajes de UI por defecto. */
			closeLabel?: string
			/** Semántica; el color `danger` usa alert y los demás note por defecto. `none`, dentro de una región viva que ya existía. */
			role?: 'alert' | 'status' | 'note' | 'none'
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			class?: string
		}
	>

export type { UIMessageColor, UIMessageVariant }
