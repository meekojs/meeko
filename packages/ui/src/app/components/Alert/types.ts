import type { ElementAttributes, Snippet } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { alertTheme, UIMessageColor, UIMessageVariant } from './theme'

/**
 * Aviso con acciones y cierre opcionales, con la receta `alertTheme` de `@meekojs/ui/theme`: tratamiento (`variant`) y
 * color semántico (`color`). Sin ellas es `soft` y `neutral`, la superficie de la página con su borde.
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
			/** Color semántico: `primary`, `secondary`, `neutral`, `success`, `info`, `warning` o `danger`; `"neutral"` por defecto. */
			color?: UIMessageColor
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
