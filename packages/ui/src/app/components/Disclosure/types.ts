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
		/**
		 * Abierto; el lector puede cambiarlo después. Es un modelo (`model:open`): al abrir o cerrar el `<details>`, o al
		 * cerrarlo el navegador porque se abre otro de su `name`, el modelo se actualiza; sin modelo, y como prop suelta,
		 * sigue valiendo como estado inicial.
		 *
		 * @since 1.16.0 (modelo; la prop existe desde 1.8.0)
		 * @example `<UIDisclosure summary="Envío" model:open="open" />`
		 */
		open?: boolean
		/**
		 * Nombre del grupo exclusivo del `<details>` nativo: al abrir uno, el navegador cierra los demás con el mismo
		 * `name` de la página, sin JavaScript. Sirve para componer a mano un acordeón; `<UIAccordion>` ya lo hace.
		 *
		 * @since 1.15.0
		 * @example `<UIDisclosure summary="Envío" name="faq" />`
		 */
		name?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>
