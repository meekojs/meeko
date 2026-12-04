import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { attachmentGroupTheme } from './theme'

/**
 * Props de `<UIAttachmentGroup>`, la lista de adjuntos `<UIAttachment>`: un `<ul role="list">` cuyos adjuntos son `<li>`.
 * `layout` elige `list` (una columna), `grid` (una rejilla de columnas de `--ui-attachment-grid-min` o más, en la que
 * las tarjetas ocupan toda su columna) o `scroll` (una fila que se desplaza hacia los lados dentro de un
 * `<UIScrollArea>`, con cada adjunto de `--ui-attachment-scroll-width`; el teclado la desplaza porque dentro hay
 * botones y enlaces, o con las flechas si el navegador hace enfocables las cajas que desplazan). Cada adjunto lleva
 * `as="li"`. Los demás atributos, como `id` o `aria-label`, llegan al `<ul>`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIAttachmentGroup layout="scroll" aria-label="Archivos adjuntos">
 * 	<UIAttachment as="li" name="informe.pdf" bind:bytes="482304" removable />
 * 	<UIAttachment as="li" name="foto.jpg" bind:bytes="1204000" removable />
 * </UIAttachmentGroup>
 * ```
 */
export type UIAttachmentGroupProps = Omit<ElementAttributes<'ul'>, 'class'> &
	UIThemeProps<
		typeof attachmentGroupTheme,
		{
			/** Disposición: `list`, una columna, `grid`, una rejilla, o `scroll`, una fila que desplaza; `"list"` por defecto. */
			readonly layout?: 'list' | 'grid' | 'scroll'
			/** Clases adicionales del `<ul>`. */
			readonly class?: string
		}
	>
