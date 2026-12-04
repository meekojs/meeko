import type { UIThemeProps } from '../../types/theme'
import type { kbdTheme, UIKbdSize } from './theme'

export type { UIKbdSize }

/**
 * Snippets de `<UIKbd>`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIKbd><snippet name="default">Esc</snippet></UIKbd>
 * ```
 */
export interface KbdSnippets {
	/** La tecla, cuando no se pasa `keys`. */
	default?: []
}

/**
 * Props de `<UIKbd>`, una tecla o una combinación con la semántica de `<kbd>`. Con el snippet por defecto pinta una
 * tecla; con `keys`, una combinación: un `<kbd>` que contiene un `<kbd>` por tecla y un separador visual entre ellas
 * (oculto a los lectores de pantalla). La caja es la de la tecla de `UICommandPalette`: un panel de la superficie en la
 * que está, así que se ve igual en un texto, un botón o un tooltip. `ui` añade clases a sus slots: `base`, `key` y
 * `separator`.
 *
 * @since 1.15.0
 * @example `<UIKbd bind:keys="['Ctrl', 'K']" />`
 */
export type UIKbdProps = Omit<
	UIThemeProps<
		typeof kbdTheme,
		{
			/** Las teclas de una combinación, por ejemplo `['⌘', 'K']`. Sustituyen al snippet por defecto. */
			keys?: readonly string[]
			/** Tamaño del texto: `sm` o `md`; `"md"` por defecto. */
			size?: UIKbdSize
			/** Texto entre las teclas de una combinación; `"+"` por defecto. */
			separator?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			class?: string
		}
	>,
	'combo'
>
