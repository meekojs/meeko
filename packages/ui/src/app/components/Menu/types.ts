import type { UILinkTarget } from '../../types/navigation'
import type { UIVariantSlots } from '../../types/theme'
import type { UIButtonColor, UIButtonSize, UIButtonVariant } from '../Button/theme'
import type { UIItemIcon } from '../IconButton/types'
import type { PopoverPlacement, PopoverTrigger } from '../Popover/types'
import type { menuTheme, UIMenuItemColor } from './theme'

export type { UIMenuItemColor }

/**
 * Lo que comparten la acción y el enlace de un menú: texto, color, estado, icono y atajo.
 * @since 1.10.0
 */
interface UIMenuItemBase {
	/** Texto visible, que también sirve para saltar al ítem escribiendo su primera letra. */
	readonly label: string
	/** Identificador libre del ítem, para reconocerlo en el evento `select`. */
	readonly value?: string
	/**
	 * `"danger"` para una acción destructiva o que no se puede deshacer, `"auto"` para el acento de la superficie
	 * del menú (`primary` en un menú normal) y `"neutral"` por defecto. Un ítem `danger` o `auto` usa la escala de
	 * su tono: sus pasos 11 (texto) y 3 (fondo al apuntar).
	 *
	 * @since 1.12.0 sustituye a `tone`.
	 */
	readonly color?: UIMenuItemColor
	/** Desactiva el ítem: se ve, pero las flechas lo saltan y no se puede elegir. */
	readonly disabled?: boolean
	/**
	 * Icono decorativo: un trazo SVG en una rejilla de 16 por 16 o el nombre de un icono del paquete (`close`). El nombre
	 * de un icono de una colección (`lucide:pencil`) sólo lo pinta el snippet `icon`; sin él no se dibuja nada y, en
	 * desarrollo, avisa en la consola. Admite cualquier cadena; para que el compilador rechace un nombre mal escrito, tipa
	 * tus datos con {@link UIItemIcon}.
	 */
	readonly icon?: UIItemIcon | (string & {})
	/**
	 * Atajo de teclado que se muestra tras el texto, como recordatorio. El menú no lo escucha: es la
	 * aplicación quien lo implementa.
	 */
	readonly shortcut?: string
	/**
	 * Segunda línea, más tenue, bajo el texto.
	 *
	 * @since 2.0.0
	 */
	readonly description?: string
	/**
	 * Convierte el ítem en una opción de un grupo en el que se elige una (`role="menuitemradio"`): `true` es la elegida,
	 * con una marca al final de la fila, y `false` las demás. Elegirla cierra el menú, como cualquier ítem.
	 *
	 * @since 2.0.0
	 * @example `{ label: 'Acme', checked: account === 'acme', onSelect: () => change('acme') }`
	 */
	readonly checked?: boolean
	readonly separator?: never
}

/**
 * Una acción de `<UIMenu>`: un `<button role="menuitem">` que llama a `onSelect` al elegirse.
 * @since 1.10.0
 * @example
 * ```ts
 * const rename: UIMenuAction = { label: 'Renombrar', shortcut: 'F2', onSelect: () => startRename() }
 * ```
 */
export type UIMenuAction = UIMenuItemBase & {
	/** Se llama al elegir la acción, antes del evento `select`, con el propio ítem. */
	readonly onSelect?: (item: UIMenuItem) => void
	readonly href?: never
	readonly to?: never
}

/**
 * Un enlace de `<UIMenu>`: un `<a role="menuitem">` con `href`, o con `to` para una ruta de la aplicación,
 * que navega con `<MeekoLink>`. Funciona sin JavaScript.
 * @since 1.10.0
 * @example
 * ```ts
 * const settings: UIMenuLink = { label: 'Ajustes', to: '/settings' }
 * const docs: UIMenuLink = { label: 'Documentación', href: 'https://meekojs.com', target: '_blank' }
 * ```
 */
export type UIMenuLink = UIMenuItemBase &
	UILinkTarget & {
		readonly onSelect?: never
	}

/**
 * Un ítem elegible de `<UIMenu>`: una acción o un enlace.
 * @since 1.10.0
 * @example
 * ```ts
 * const remove: UIMenuItem = { label: 'Eliminar', color: 'danger', onSelect: () => removeRow() }
 * ```
 */
export type UIMenuItem = UIMenuAction | UIMenuLink

/**
 * Una línea entre dos grupos de ítems, con `role="separator"`.
 * @since 1.10.0
 * @example
 * ```ts
 * const line: UIMenuSeparator = { separator: true }
 * ```
 */
export interface UIMenuSeparator {
	readonly separator: true
}

/**
 * Una entrada de `items` de `<UIMenu>`: un ítem o un separador.
 * @since 1.10.0
 * @example
 * ```ts
 * const items: UIMenuEntry[] = [{ label: 'Duplicar', onSelect: duplicate }, { separator: true }, { label: 'Eliminar', color: 'danger', onSelect: remove }]
 * ```
 */
export type UIMenuEntry = UIMenuItem | UIMenuSeparator

/**
 * Snippets de `<UIMenu>`: `trigger` es el contenido del botón disparador, `anchor` lo sustituye por un
 * disparador propio (como en `<UIPopover>`), `item` pinta el interior de cada ítem de `items`, `icon` sólo su icono y `default`
 * añade ítems propios tras los de `items`, con `role="menuitem"`.
 * @since 1.10.0
 * @example
 * ```html
 * <UIMenu bind:items="items">
 *   <snippet name="item" params="item"><strong>{item.label}</strong></snippet>
 *   <button type="button" role="menuitem">Otra acción</button>
 * </UIMenu>
 * ```
 */
export interface MenuSnippets {
	/** Ítems propios tras los de `items`: elementos con `role="menuitem"` o `role="separator"`. */
	default?: []
	/** El contenido del botón disparador, en lugar de `triggerLabel` o del icono de puntos. */
	trigger?: []
	/** Un disparador propio: recibe sus atributos en {@link PopoverTrigger}. */
	anchor?: [trigger: PopoverTrigger]
	/** El interior de un ítem de `items`, en lugar de su icono, su texto y su atajo. */
	item?: [item: UIMenuItem]
	/**
	 * El icono de cada ítem de `items` que lleva `icon`, en lugar del trazo SVG: su `icon` es lo que el snippet entienda,
	 * como el nombre de un icono de `<UIIcon>`. El texto y el atajo siguen siendo los suyos.
	 *
	 * @since 2.0.0
	 */
	icon?: [item: UIMenuItem]
}

/**
 * Props de `<UIMenu>`, un menú de acciones con el patrón *Menu Button* del APG: un botón disparador con
 * `aria-haspopup="menu"` y una lista con `role="menu"` en la capa superior, la de `<UIPopover role="menu">`.
 * Las flechas recorren los ítems, `Inicio` y `Fin` van a los extremos, una letra salta al ítem que empieza
 * por ella, `Esc` cierra, `Tab` sale y el foco vuelve al disparador al cerrar. El modelo por defecto es la
 * apertura. Sin `triggerLabel` ni snippet `trigger`, el disparador es un botón de sólo icono, con tres puntos,
 * para el menú de una fila. `ui` añade clases a sus slots: `base` (la lista), `trigger`, `chevron`, `item`,
 * `icon`, `label`, `shortcut` y `separator` y, desde 2.0.0, `description` y `check`.
 * @since 1.10.0
 * @example
 * ```html
 * <UIMenu triggerLabel="Acciones" bind:items="[
 *   { label: 'Renombrar', onSelect: rename },
 *   { label: 'Ajustes', to: '/settings' },
 *   { separator: true },
 *   { label: 'Eliminar', color: 'danger', onSelect: remove },
 * ]" on:select="(item) => log(item.label)" />
 * ```
 */
// The `color` of the recipe is the one of an item, in `items`; the prop `color` is the one of the trigger.
export type UIMenuProps = UIVariantSlots<typeof menuTheme> & {
	/** Ítems y separadores, en orden; los del snippet `default` van detrás. */
	readonly items?: readonly UIMenuEntry[]
	/** Texto del botón disparador, seguido de un chevron. */
	readonly triggerLabel?: string
	/**
	 * Nombre accesible del disparador. Sin `triggerLabel` ni snippet `trigger`, por defecto el texto
	 * `menu.trigger` de los mensajes («Más acciones»).
	 */
	readonly ariaLabel?: string
	/** `aria-label` de la lista. Sin ella, el menú se nombra con su disparador. */
	readonly label?: string
	/** Tratamiento del disparador, el de `<UIButton>`: `"surface"` por defecto, `"ghost"` en el de sólo icono. */
	readonly variant?: UIButtonVariant
	/** Color del disparador, el de `<UIButton>`; `"neutral"` por defecto. */
	readonly color?: UIButtonColor
	/** Tamaño del disparador; `"md"` por defecto. */
	readonly size?: UIButtonSize
	/** Desactiva el disparador. */
	readonly disabled?: boolean
	/**
	 * Texto de un tooltip en el disparador, el de `<UIPopover tooltip>`: también con el snippet `anchor`, cuyo disparador
	 * debe llevar `aria-describedby` e `interestfor`. No sustituye a `ariaLabel`, que es el nombre accesible.
	 *
	 * @since 2.0.0
	 * @example `<UIMenu tooltip="Más acciones" bind:items="items" />`
	 */
	readonly tooltip?: string
	/** Dónde se abre el tooltip del disparador; `"top"` por defecto. */
	readonly tooltipPlacement?: PopoverPlacement
	/** Dónde se abre respecto al disparador; `"bottom-start"` por defecto. */
	readonly placement?: PopoverPlacement
	/** Separación en píxeles entre el disparador y la lista; `4` por defecto. */
	readonly offset?: number
	/** `id` del disparador; por defecto, uno de `useId`. Con el snippet `anchor`, el `id` que lleva. */
	readonly triggerId?: string
	/**
	 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`) en lugar de la
	 * superficie elevada de la lista. Va en `--ui-surface-source`; véase `UIPopover`. Los ítems `danger` y
	 * `auto` toman la escala del tono, que no cambia con ella: úsala con `neutral`.
	 *
	 * @since 1.15.0
	 * @example `<UIMenu surface="#7c3aed" triggerLabel="Acciones" bind:items="items" />`
	 */
	readonly surface?: string
	/** Clases adicionales de la lista, el elemento con `popover`; equivale a `ui.base`. */
	readonly class?: string
}
