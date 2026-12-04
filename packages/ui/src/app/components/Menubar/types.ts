import type { UILinkTarget } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { UIMenuItemColor } from '../Menu/theme'
import type { menubarTheme } from './theme'

/**
 * Lo que comparten todos los ítems de `<UIMenubar>`: texto, color, estado, icono y atajo.
 *
 * @since 1.15.0
 */
interface UIMenubarItemBase {
	/** Texto visible, que también sirve para saltar al ítem escribiendo su primera letra. */
	readonly label: string
	/** Identificador libre del ítem, para reconocerlo en el evento `select`. */
	readonly value?: string
	/** `"danger"` para una acción destructiva, `"auto"` para el acento de la superficie y `"neutral"` por defecto, como en `<UIMenu>`. */
	readonly color?: UIMenuItemColor
	/** Desactiva el ítem: se ve, pero las flechas lo saltan y no se puede elegir. */
	readonly disabled?: boolean
	/** Trazo SVG de un icono decorativo, en una rejilla de 16 por 16. */
	readonly icon?: string
	/**
	 * Atajo de teclado que se muestra al final del ítem con `<UIKbd>`, como recordatorio: la barra no lo escucha, es la
	 * aplicación quien lo implementa. Una lista da una tecla por elemento (`['Ctrl', 'N']`) y un texto es una sola tecla (`'F2'`).
	 */
	readonly shortcut?: string | readonly string[]
	readonly separator?: never
	readonly group?: never
}

/**
 * Una acción de `<UIMenubar>`: un `<button role="menuitem">` que llama a `onSelect` al elegirse.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const save: UIMenubarAction = { label: 'Guardar', shortcut: ['Ctrl', 'S'], onSelect: () => save() }
 * ```
 */
export type UIMenubarAction = UIMenubarItemBase & {
	/** Se llama al elegir la acción, antes del evento `select`, con el propio ítem. */
	readonly onSelect?: (item: UIMenubarLeaf) => void
	readonly type?: undefined
	readonly items?: never
	readonly href?: never
	readonly to?: never
}

/**
 * Un enlace de `<UIMenubar>`: un `<a role="menuitem">` con `href`, o con `to` para una ruta de la aplicación, que navega
 * con `<MeekoLink>`. Funciona sin JavaScript.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const docs: UIMenubarLink = { label: 'Documentación', to: '/docs' }
 * ```
 */
export type UIMenubarLink = UIMenubarItemBase &
	UILinkTarget & {
		readonly onSelect?: never
		readonly type?: undefined
		readonly items?: never
	}

/**
 * Un ítem de casilla, `role="menuitemcheckbox"`: su estado es `checked[name]`, el modelo `model:checked` de la barra.
 * Elegirlo lo invierte.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const grid: UIMenubarCheckbox = { type: 'checkbox', name: 'grid', label: 'Mostrar cuadrícula' }
 * ```
 */
export type UIMenubarCheckbox = UIMenubarItemBase & {
	readonly type: 'checkbox'
	/** Clave del ítem en el modelo `checked`. */
	readonly name: string
	/** Se llama al elegirlo, antes del evento `select`. */
	readonly onSelect?: (item: UIMenubarLeaf) => void
	readonly items?: never
	readonly href?: never
	readonly to?: never
}

/**
 * Un ítem de radio, `role="menuitemradio"`: los ítems con el mismo `name` forman un grupo, y el modelo `model:radio`
 * guarda en `radio[name]` el `value` del elegido. Elegirlo lo marca y desmarca a los demás del grupo.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const zoom: UIMenubarRadio[] = [
 * 	{ type: 'radio', name: 'zoom', value: '100', label: '100 %' },
 * 	{ type: 'radio', name: 'zoom', value: '200', label: '200 %' },
 * ]
 * ```
 */
export type UIMenubarRadio = UIMenubarItemBase & {
	readonly type: 'radio'
	/** Nombre del grupo de radios: la clave en el modelo `radio`. */
	readonly name: string
	/** Valor que toma `radio[name]` al elegirlo. */
	readonly value: string
	/** Se llama al elegirlo, antes del evento `select`. */
	readonly onSelect?: (item: UIMenubarLeaf) => void
	readonly items?: never
	readonly href?: never
	readonly to?: never
}

/**
 * Un ítem que se elige: una acción, un enlace, una casilla o un radio.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const leaf: UIMenubarLeaf = { label: 'Nuevo', shortcut: ['Ctrl', 'N'], onSelect: create }
 * ```
 */
export type UIMenubarLeaf = UIMenubarAction | UIMenubarLink | UIMenubarCheckbox | UIMenubarRadio

/**
 * Una línea entre dos grupos de ítems, con `role="separator"`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const line: UIMenubarSeparator = { separator: true }
 * ```
 */
export interface UIMenubarSeparator {
	readonly separator: true
	readonly group?: never
	readonly items?: never
	readonly label?: never
}

/**
 * Un grupo con etiqueta: un `role="group"` cuyo nombre es `group`, que se ve como una línea de texto sobre sus ítems.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const view: UIMenubarGroup = { group: 'Vista', items: [{ label: 'Acercar', onSelect: zoomIn }] }
 * ```
 */
export interface UIMenubarGroup {
	/** Etiqueta visible del grupo, que es también su nombre accesible. */
	readonly group: string
	/** Los ítems del grupo. */
	readonly items: readonly UIMenubarLeaf[]
	readonly separator?: never
	readonly label?: never
}

/**
 * Un ítem que abre un submenú de un nivel con la flecha derecha (la izquierda lo cierra) o con el puntero: lleva
 * `aria-haspopup="menu"` y un chevron, y no se elige él mismo. Los ítems del submenú no abren otros.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const share: UIMenubarSubmenu = { label: 'Compartir', items: [{ label: 'Copiar enlace', onSelect: copyLink }, { label: 'Por correo', href: 'mailto:' }] }
 * ```
 */
export type UIMenubarSubmenu = UIMenubarItemBase & {
	/** Los ítems del submenú: ítems, separadores y grupos, pero no otro submenú. */
	readonly items: readonly (UIMenubarLeaf | UIMenubarSeparator | UIMenubarGroup)[]
	readonly onSelect?: never
	readonly type?: undefined
	readonly href?: never
	readonly to?: never
}

/**
 * Una entrada de `items` de un menú de `<UIMenubar>`: un ítem, un submenú, un grupo o un separador.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const entries: UIMenubarEntry[] = [{ label: 'Nuevo', onSelect: create }, { separator: true }, { label: 'Salir', color: 'danger', onSelect: quit }]
 * ```
 */
export type UIMenubarEntry = UIMenubarLeaf | UIMenubarSubmenu | UIMenubarGroup | UIMenubarSeparator

/**
 * Un menú de la barra: su texto, que es un `role="menuitem"` de la barra, y la lista que abre.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const file: UIMenubarMenu = { label: 'Archivo', items: [{ label: 'Nuevo', shortcut: ['Ctrl', 'N'], onSelect: create }] }
 * ```
 */
export interface UIMenubarMenu {
	/** Texto del menú en la barra. */
	readonly label: string
	/** Identificador libre del menú. */
	readonly value?: string
	/** Desactiva el menú: se ve, pero no se abre y las flechas de la barra lo saltan. */
	readonly disabled?: boolean
	/** Las entradas de la lista, en orden. */
	readonly items: readonly UIMenubarEntry[]
}

/**
 * Lo que una barra recuerda de las casillas: `true` o `false` por `name`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const checked: MenubarChecked = { grid: true, ruler: false }
 * ```
 */
export type MenubarChecked = Readonly<Record<string, boolean>>

/**
 * Lo que una barra recuerda de los radios: el `value` elegido de cada `name`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const radio: MenubarRadio = { zoom: '100' }
 * ```
 */
export type MenubarRadio = Readonly<Record<string, string>>

/**
 * Props de `<UIMenubar>`, la barra de menús de una aplicación con el patrón *Menubar* del APG: un `role="menubar"` de
 * `menuitem` que abren cada uno una lista con `role="menu"` en la capa superior, la del atributo `popover` nativo, con el
 * aspecto de `<UIMenu>`. `←` y `→` pasan de un menú de la barra al vecino (con uno abierto, lo abren), `↓` y `↑` abren el
 * menú y recorren sus ítems, `Inicio` y `Fin` van a los extremos, una letra salta al ítem que empieza por ella, `→`
 * abre un submenú y `←` lo cierra, `Esc` cierra y devuelve el foco a la barra, y `Tab` sale de ella. La barra es una sola
 * parada de `Tab`. Con el puntero, un menú abierto abre el vecino al apuntarlo. Los menús se abren con un clic sin
 * JavaScript; el teclado y los modelos lo necesitan. `ui` añade clases a sus slots: `base`, `wrapper`, `trigger`, `menu`, `submenu`, `item`, `icon`,
 * `label`, `shortcut`, `separator`, `group`, `groupLabel`, `indicator` y `chevron`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIMenubar
 *   label="Aplicación"
 *   model:checked="checked"
 *   model:radio="radio"
 *   bind:menus="[
 *     { label: 'Archivo', items: [{ label: 'Nuevo', shortcut: ['Ctrl', 'N'], onSelect: create }, { separator: true }, { label: 'Salir', color: 'danger', onSelect: quit }] },
 *     { label: 'Ver', items: [{ type: 'checkbox', name: 'grid', label: 'Cuadrícula' }] },
 *   ]"
 * />
 * ```
 */
export type UIMenubarProps = UIThemeProps<
	typeof menubarTheme,
	{
		/** Los menús de la barra, en orden. */
		readonly menus: readonly UIMenubarMenu[]
		/** `aria-label` de la barra; por defecto el texto `menubar.label` de los mensajes («Menú de la aplicación»). */
		readonly label?: string
		/** Clases adicionales de la barra; equivale a `ui.base`. */
		readonly class?: string
	}
>
