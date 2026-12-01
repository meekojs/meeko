import type { Snippet } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { UIMessageColor, UIMessageVariant } from '../Alert/theme'
import type { toastTheme } from './theme'

/**
 * Notificación breve presentada por el host de UIApp, con los `variant` y `color` de `UIAlert` (receta `toastTheme`).
 * Sin ellos es `soft` y `neutral`, la superficie elevada.
 *
 * @since 1.12.0 `variant` y `color` sustituyen a `tone`.
 * @example `<UIToast text="Cambios guardados" color="success" />`
 */
export type UIToastProps = UIThemeProps<
	typeof toastTheme,
	{
		/** Mensaje de la notificación. */
		text: string
		/** Acciones opcionales del aviso. */
		actions?: Snippet<[]>
		/** Tratamiento visual: `soft`, `surface`, `outline` o `solid`; `"soft"` por defecto. */
		variant?: UIMessageVariant
		/** Color semántico; `"neutral"` por defecto. `danger` se anuncia con `role="alert"`. */
		color?: UIMessageColor
		/** Milisegundos hasta cerrar; cero conserva el aviso. Se pausa con hover o foco. */
		duration?: number
		/** Nombre accesible del cierre. */
		closeLabel?: string
	}
>

/** Entrada del host de notificaciones. @example const entry: UIToastEntry = { id: 1, text: 'Guardado' } */
export interface UIToastEntry extends UIToastProps {
	/** Identidad estable asignada por el host. */
	id: number
}

/** Acciones de notificación dentro de UIApp. @example const id = useToast().add({ text: 'Guardado' }) */
export interface UIToastContext {
	/** Añade una notificación; devuelve su ID. */
	add(props: UIToastProps): number
	/** Cierra una notificación. */
	remove(id: number): void
	/** Cierra todas las notificaciones. */
	clear(): void
}
