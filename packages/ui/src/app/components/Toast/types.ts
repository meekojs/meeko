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
		/**
		 * Mensaje de la notificación: atajo de `title`. Si llegan `text` y `title`, gana `title` y `text` se ignora.
		 * Hace falta `text` o `title`.
		 */
		text?: string
		/**
		 * Título de la notificación, en negrita cuando lleva `description`. Se anuncia junto a la descripción, en un
		 * mismo mensaje.
		 *
		 * @since 2.4.0
		 * @example `useToast().add({ title: 'Plan activado', description: 'Ya puedes invitar a tu equipo', color: 'success' })`
		 */
		title?: string
		/**
		 * Texto secundario bajo el título. Se anuncia con él, en un mismo mensaje.
		 *
		 * @since 2.4.0
		 */
		description?: string
		/** Acciones opcionales del aviso. */
		actions?: Snippet<[]>
		/** Tratamiento visual: `soft`, `surface`, `outline` o `solid`; `"soft"` por defecto. */
		variant?: UIMessageVariant
		/**
		 * Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`; `"neutral"` por
		 * defecto. `danger` se anuncia con `role="alert"`. El host de `UIApp` pinta la notificación, así que `auto` es el
		 * acento del contexto de la app, no el de donde se llamó a `useToast().add()`.
		 */
		color?: UIMessageColor
		/**
		 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): la notificación es
		 * un sólido de ese color, con el texto que más contraste le da. Gana a `variant` y `color`. Va en
		 * `--ui-surface-source`: la notificación se pinta como `variant="solid"` con el tono `tone-custom`.
		 *
		 * @since 1.15.0
		 * @example `useToast().add({ text: 'Plan activado', surface: '#7c3aed' })`
		 */
		surface?: string
		/**
		 * Milisegundos hasta cerrar; cero conserva el aviso. Se pausa con hover, con foco y mientras la pestaña está
		 * oculta. Sin `duration` son 5000, o 10000 si lleva `actions` o `color="danger"`; una `duration` explícita gana siempre.
		 *
		 * @since 1.16.0 el valor por defecto es mayor con acciones o `danger`, y el tiempo se detiene con la pestaña oculta.
		 */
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
	/**
	 * Añade una notificación; devuelve su ID. Admite las props de `<UIToast>` (`title`, `description`, `variant`, `color`, `surface`, `duration`…); `text` es el atajo de `title`.
	 * El host de `UIApp` la pinta, así que `color: 'auto'` se resuelve con el contexto de la app y no con el de la
	 * superficie desde la que se llama; para llevar otro contexto, pasa `surface` (un color CSS) o un `color` explícito.
	 * El host muestra 5 a la vez como máximo (`toastMax` de `UIApp` lo cambia): al pasar de ahí cierra la más antigua que no sea persistente (`duration: 0`).
	 *
	 * @example `useToast().add({ text: 'Plan activado', surface: '#7c3aed' })`
	 */
	add(props: UIToastProps): number
	/** Cierra una notificación. */
	remove(id: number): void
	/** Cierra todas las notificaciones. */
	clear(): void
}
