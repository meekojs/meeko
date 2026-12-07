import type { UIThemeProps } from '../../types/theme'
import type { UIMenuEntry, UIMenuItem } from '../Menu/types'
import type { contextMenuTheme } from './theme'

/**
 * Snippets de `<UIContextMenu>`: `default` es la zona que abre el menú y `item` pinta el interior de cada ítem de
 * `items` (por defecto, su icono, su texto y su atajo con `<UIKbd>`).
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIContextMenu bind:items="items">
 *   <p>Haz clic derecho aquí</p>
 *   <snippet name="item" params="item"><strong>{item.label}</strong></snippet>
 * </UIContextMenu>
 * ```
 */
export interface ContextMenuSnippets {
	/** La zona: lo que rodea el menú. Un clic derecho o `Mayús+F10` dentro de ella lo abre. */
	default?: []
	/** El interior de un ítem de `items`, en lugar de su icono, su texto y su atajo. */
	item?: [item: UIMenuItem]
}

/**
 * Lo que `<UIContextMenu>` expone a una `ref:` del padre: abrir el menú en unas coordenadas y cerrarlo desde código.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const menu = useElementRef("menu");
 * function openAtOrigin(): void { menu.value?.openAt(0, 0); }
 * ```
 */
export interface ContextMenuExposed {
	/** Abre el menú con su esquina superior izquierda en las coordenadas de la ventana (`clientX`, `clientY`). */
	openAt(x: number, y: number): void
	/** Cierra el menú y devuelve el foco a donde estaba. */
	close(): void
}

/**
 * Props de `<UIContextMenu>`, un menú contextual: la lista de `<UIMenu>` (los mismos `items`, grupos, separadores,
 * atajos, `role="menu"` y teclado) que se abre sobre una zona con el clic derecho (el evento `contextmenu`) o con la
 * tecla Menú o `Mayús+F10`, o, en una pantalla táctil, con un toque largo de 0,5 s sin mover el dedo (como el de Android, también donde el
 * navegador no emite `contextmenu`), y aparece en el puntero (o, con el teclado, en el elemento enfocado), en la capa superior,
 * recolocada si no cabe. Las flechas recorren los ítems, una letra salta al que empieza por ella, `Esc` cierra y
 * devuelve el foco a donde estaba, y elegir un ítem lo cierra. Un clic derecho en un campo de texto de la zona
 * conserva el menú del navegador. Es un atajo: la zona debe seguir siendo usable sin el menú, y cada acción tiene que
 * existir también en otro sitio, porque el toque largo se confunde con el desplazamiento y no es descubrible. Con el modelo (por
 * defecto, la apertura) se abre y se cierra desde fuera. `ui` añade clases a sus slots: `base` (la zona), `anchor` y
 * `menu` (la lista).
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIContextMenu bind:items="[
 *   { label: 'Renombrar', shortcut: 'F2', onSelect: rename },
 *   { separator: true },
 *   { label: 'Eliminar', color: 'danger', onSelect: remove },
 * ]">
 *   <p>Haz clic derecho aquí</p>
 * </UIContextMenu>
 * ```
 */
export type UIContextMenuProps = UIThemeProps<
	typeof contextMenuTheme,
	{
		/** Ítems y separadores, en orden: los mismos que los de `<UIMenu>`. */
		items?: readonly UIMenuEntry[]
		/** `aria-label` de la lista; por defecto, el texto `contextMenu.label` de los mensajes («Menú contextual»). */
		label?: string
		/** Con `true`, el menú no se abre y el clic derecho conserva el del navegador. */
		disabled?: boolean
		/** Con `true`, la zona entra en el orden de tabulación (`tabindex="0"`) y muestra el foco, para llegar al menú con el teclado aunque su contenido no tenga nada enfocable. */
		focusable?: boolean
		/**
		 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la
		 * superficie elevada de la lista; véase `UIMenu`.
		 */
		surface?: string
		/** Clases adicionales de la zona; equivale a `ui.base`. */
		class?: string
	}
>
