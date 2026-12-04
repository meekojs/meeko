import type { UILinkTarget } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { UIDrawerSide } from '../Drawer/types'
import type { sidebarTheme } from './theme'

/**
 * Cómo se pliega un `<UISidebar>`: `icon` lo deja en una columna de iconos (con el texto de cada ítem en un
 * tooltip), `offcanvas` lo oculta del todo y `none` no se pliega.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const collapsible: UISidebarCollapsible = 'offcanvas'
 * ```
 */
export type UISidebarCollapsible = 'icon' | 'offcanvas' | 'none'

/**
 * Acción secundaria de un ítem de `<UISidebar>`: un botón al final de su fila (añadir, más opciones) que no está
 * dentro del enlace. Se oculta con la barra plegada.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const action: UISidebarAction = { label: 'Nuevo proyecto', icon: 'M8 3v10M3 8h10', onSelect: () => createProject() }
 * ```
 */
export interface UISidebarAction {
	/** Nombre accesible del botón. */
	readonly label: string
	/** Trazo SVG de su icono, en una rejilla de 16 por 16. */
	readonly icon: string
	/** Se llama al pulsarlo. */
	readonly onSelect?: () => void
}

/** Lo que tienen en común todos los ítems de `<UISidebar>`. */
interface UISidebarItemBase {
	/** Texto visible; con la barra plegada es el nombre accesible del icono y el texto de su tooltip. */
	readonly label: string
	/** Trazo SVG de un icono decorativo, en una rejilla de 16 por 16. Sin él, la barra plegada pinta la inicial del texto. */
	readonly icon?: string
	/** Recuento o etiqueta corta al final de la fila: «12», «Nuevo». Se oculta con la barra plegada. */
	readonly badge?: string | number
	/** Marca (`true`) o desmarca (`false`) el ítem como página actual, por encima de la ruta activa y de la prop `current`. */
	readonly current?: boolean
	/** Un botón al final de la fila. */
	readonly action?: UISidebarAction
}

/**
 * Un ítem de `<UISidebar>`: un enlace con `href`, o con `to` para una ruta de la aplicación (con `params` y `search`
 * tipados), que lleva `aria-current="page"` si es la actual; o, sin destino, un botón que llama a `onSelect`.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const items: UISidebarItem[] = [
 * 	{ label: 'Inicio', to: '/', icon: icons.home },
 * 	{ label: 'Proyectos', to: '/projects', badge: 12, match: 'prefix' },
 * 	{ label: 'Salir', onSelect: () => logout() },
 * ]
 * ```
 */
export type UISidebarItem = UISidebarItemBase &
	(
		| UILinkTarget
		| {
				readonly href?: undefined
				readonly to?: undefined
				/** Sin destino, el ítem es un botón y esto es lo que hace al pulsarlo. */
				readonly onSelect?: (item: UISidebarItem) => void
		  }
	)

/**
 * Un grupo de ítems de `<UISidebar>`, con un título opcional. Plegada la barra, el título deja paso a una línea.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const group: UISidebarGroup = { title: 'Espacio de trabajo', items: [{ label: 'Inicio', to: '/' }] }
 * ```
 */
export interface UISidebarGroup {
	/** Título del grupo; es el nombre de su lista. */
	readonly title?: string
	/** Los ítems del grupo. */
	readonly items: readonly UISidebarItem[]
}

/**
 * Snippets de `<UISidebar>`: `header` y `footer` son las zonas fijas de arriba y de abajo (la marca, el usuario) y
 * `default` va tras los grupos, dentro de la zona que se desplaza; todos reciben si la barra está plegada. `item` pinta
 * el interior de un ítem, y `trigger` el botón que abre el panel en una pantalla estrecha. `header`, `default`, `footer` e
 * `item` se pintan también dentro del panel de las pantallas estrechas: no les pongas un `id`, que se repetiría.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UISidebar bind:groups="groups">
 * 	<snippet name="header" params="collapsed"><UIBrand … /></snippet>
 * 	<snippet name="footer" params="collapsed"><UIAvatar name="Ana" /></snippet>
 * </UISidebar>
 * ```
 */
export interface UISidebarSnippets {
	/** La zona fija de arriba, junto al botón que pliega. */
	header?: [collapsed: boolean]
	/** Contenido propio tras los grupos, en la zona que se desplaza. */
	default?: [collapsed: boolean]
	/** La zona fija de abajo. */
	footer?: [collapsed: boolean]
	/** El interior de un ítem, en lugar de su icono, su texto y su recuento. */
	item?: [item: UISidebarItem, current: boolean]
	/** El botón que abre el panel en una pantalla estrecha; recibe el `id` del panel para `commandfor`. */
	trigger?: [id: string]
}

/**
 * Props de `<UISidebar>`, la barra lateral de una aplicación: una cabecera, una zona que se desplaza con los grupos de
 * ítems y un pie. Se pliega a una columna de iconos (`collapsible="icon"`, el tooltip de cada ítem lleva su texto) o se
 * oculta (`"offcanvas"`); su estado es el modelo `collapsed` (`model:collapsed`). Bajo el punto de ruptura `sidebar`
 * el panel se sustituye por una barra con el botón de un `<UIDrawer>` que lo lleva (modelo `open`). Con `persist`
 * guarda el estado en una cookie, que el servidor puede leer para pintarlo bien desde el primer byte; con `shortcut`,
 * `Ctrl`/`Cmd` + `B` lo pliega. Colócala en una fila (`flex`, o la zona `sidebar` de `<UILayoutDefault>`): su ancho es lo
 * que cambia. `ui` añade clases a sus slots: `base`, `panel`, `header`, `toggle`, `body`, `nav`, `group`, `groupTitle`,
 * `list`, `item`, `link`, `icon`, `initial`, `label`, `badge`, `action`, `footer` y `bar`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UISidebar
 * 	label="Principal"
 * 	shortcut
 * 	persist
 * 	bind:groups="groups"
 * 	model:collapsed="collapsed"
 * />
 * ```
 */
export type UISidebarProps = Omit<
	UIThemeProps<
		typeof sidebarTheme,
		{
			/** Grupos de ítems, en orden. */
			readonly groups?: readonly UISidebarGroup[]
			/** Ruta o URL de la página actual, para los ítems con `href` que no llevan `current`; los de `to` siguen a la ruta activa. */
			readonly current?: string
			/** `aria-label` de la navegación; por defecto, el texto `sidebar.label` de los mensajes. */
			readonly label?: string
			/** Título del panel de las pantallas estrechas; por defecto, `label`. */
			readonly title?: string
			/** Lado en que está la barra: `"start"` (por defecto) o `"end"`; es también el del panel de las pantallas estrechas. */
			readonly side?: UIDrawerSide
			/** Cómo se pliega: `"icon"` (por defecto), `"offcanvas"` o `"none"`. */
			readonly collapsible?: UISidebarCollapsible
			/**
			 * Guarda el estado plegado en una cookie al cambiarlo, con el nombre que se pase o, con `true`, `ui-sidebar`; su
			 * valor es `collapsed` o `expanded`. Para que el servidor pinte la barra bien, léela en la petición y pásala al
			 * modelo `collapsed`. Si no, la barra la lee al montarse, y se ve un cambio.
			 */
			readonly persist?: boolean | string
			/**
			 * Atajo de teclado que la pliega y despliega (en una pantalla estrecha, abre y cierra el panel): `true` es
			 * `Ctrl`/`Cmd` + `B`, y una letra es `Ctrl`/`Cmd` + esa letra. No actúa dentro de un elemento `contenteditable`, que usa esas teclas.
			 */
			readonly shortcut?: boolean | string
			/** `id` del panel; por defecto, uno generado. Es el `aria-controls` del botón que la pliega. */
			readonly id?: string
			/** Texto del botón que abre el panel en una pantalla estrecha. */
			readonly openLabel?: string
			/** Nombre del botón que pliega la barra. */
			readonly collapseLabel?: string
			/** Nombre del botón que despliega la barra. */
			readonly expandLabel?: string
			/**
			 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): la barra y su panel de
			 * las pantallas estrechas son un sólido de ese color. Va en `--ui-surface-source`, con la clase `ui-surface`.
			 *
			 * @example `<UISidebar surface="#7c3aed" bind:groups="groups" />`
			 */
			readonly surface?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>,
	// The state of the panel is a model, `collapsed`, and not a prop of the recipe.
	'collapsed'
>
