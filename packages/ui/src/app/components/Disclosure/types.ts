import type { UIThemeProps } from '../../types/theme'
import type { disclosureTheme } from './theme'

/**
 * Contenido plegable con `<details>` nativo: se abre con el teclado y sin JavaScript. Su contenido se
 * conserva en el documento, así que un formulario envía sus campos aunque esté plegado.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIDisclosure summary="Añadir un comentario" bind:open="Boolean(comment.value)">
 * 	<UITextarea model="comment" />
 * </UIDisclosure>
 * ```
 */
export type UIDisclosureProps = UIThemeProps<
	typeof disclosureTheme,
	{
		/** Texto del elemento que lo abre. */
		summary: string
		/** Abierto; el lector puede cambiarlo después. */
		open?: boolean
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>
