import type { UIBrand, UILinkTarget } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { UIDrawerSide } from '../Drawer/types'
import type { UIItemIcon } from '../IconButton/types'
import type { UIMenuEntry } from '../Menu/types'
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
	/** Trazo SVG de su icono, en una rejilla de 16 por 16, o el nombre de un icono del paquete. */
	readonly icon: UIItemIcon | (string & {})
	/** Se llama al pulsarlo. */
	readonly onSelect?: () => void
}

/** Lo que tienen en común todos los ítems de `<UISidebar>`. */
interface UISidebarItemBase {
	/** Texto visible; con la barra plegada es el nombre accesible del icono y el texto de su tooltip. */
	readonly label: string
	/**
	 * Trazo SVG de un icono decorativo, en una rejilla de 16 por 16, o el nombre de un icono del paquete (`close`). Sin él,
	 * la barra plegada pinta la inicial del texto. Con el snippet `icon` es lo que ese snippet entienda, por ejemplo el
	 * nombre de un icono de `<UIIcon>` (`lucide:pencil`): sin ese snippet, un nombre de colección no se pinta y, en
	 * desarrollo, avisa en la consola. Admite cualquier cadena; para que el compilador rechace un nombre mal escrito, tipa
	 * tus datos con {@link UIItemIcon}.
	 *
	 * @since 1.18.0
	 */
	readonly icon?: UIItemIcon | (string & {})
	/** Recuento o etiqueta corta al final de la fila: «12», «Nuevo». Se oculta con la barra plegada. */
	readonly badge?: string | number
	/** Marca (`true`) o desmarca (`false`) el ítem como página actual, por encima de la ruta activa y de la prop `current`. */
	readonly current?: boolean
	/** Un botón al final de la fila. */
	readonly action?: UISidebarAction
}

/**
 * Un enlace o un botón de `<UISidebar>`, lo que puede ir tanto en un grupo como en un submenú: un enlace con `href`, o
 * con `to` para una ruta de la aplicación (con `params`, `search` y `match` tipados), que lleva `aria-current="page"`
 * si es la actual; o, sin destino, un botón que llama a `onSelect`.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * const children: UISidebarLeaf[] = [
 * 	{ label: 'Facturas', to: '/billing/invoices' },
 * 	{ label: 'Exportar', onSelect: () => exportAll() },
 * ]
 * ```
 */
export type UISidebarLeaf = UISidebarItemBase &
	(
		| (UILinkTarget & {
				readonly children?: undefined
				readonly open?: undefined
		  })
		| {
				readonly href?: undefined
				readonly to?: undefined
				/** Sin destino, el ítem es un botón y esto es lo que hace al pulsarlo. */
				readonly onSelect?: (item: UISidebarItem) => void
				readonly children?: undefined
				readonly open?: undefined
		  }
	)

/**
 * Un submenú de `<UISidebar>`: un ítem sin destino con `children`, los enlaces o botones que despliega (un nivel).
 * Desplegada la barra, es un `<details>` nativo que se abre con `open` o cuando contiene la página actual; plegada a
 * iconos, su icono abre un panel flotante con sus hijos. No lleva `action`.
 *
 * @since 1.16.0
 * @example
 * ```ts
 * const billing: UISidebarSubmenu = {
 * 	label: 'Facturación',
 * 	icon: icons.card,
 * 	children: [
 * 		{ label: 'Facturas', to: '/billing/invoices' },
 * 		{ label: 'Métodos de pago', to: '/billing/methods' },
 * 	],
 * }
 * ```
 */
export type UISidebarSubmenu = Omit<UISidebarItemBase, 'action'> & {
	/** Los enlaces o botones del submenú, en orden. */
	readonly children: readonly UISidebarLeaf[]
	/** Abierto al cargar; también se abre, sin él, si contiene la página actual. */
	readonly open?: boolean
	readonly action?: undefined
	readonly href?: undefined
	readonly to?: undefined
	readonly onSelect?: undefined
}

/**
 * Un ítem de `<UISidebar>`: un enlace con `href`, o con `to` para una ruta de la aplicación (con `params` y `search`
 * tipados), que lleva `aria-current="page"` si es la actual; sin destino, un botón que llama a `onSelect`; o, desde
 * 1.16.0, un submenú con `children` ({@link UISidebarSubmenu}).
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const items: UISidebarItem[] = [
 * 	{ label: 'Inicio', to: '/', icon: icons.home },
 * 	{ label: 'Proyectos', to: '/projects', badge: 12, match: 'prefix' },
 * 	{ label: 'Ajustes', children: [{ label: 'Perfil', to: '/settings/profile' }] },
 * 	{ label: 'Salir', onSelect: () => logout() },
 * ]
 * ```
 */
export type UISidebarItem = UISidebarLeaf | UISidebarSubmenu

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
	/**
	 * Dónde se muestra el grupo: `"bar"` sólo en la barra de las pantallas anchas, `"drawer"` sólo en el cajón de las
	 * estrechas; sin él, en los dos.
	 *
	 * @since 1.18.0
	 */
	readonly only?: 'bar' | 'drawer'
}

/**
 * Una cuenta (empresa, equipo, espacio de trabajo) de `accounts` en `<UISidebar>`. Con `href`, o con `to` para una ruta de
 * la aplicación, elegirla es seguir un enlace; sin destino, llama a `onSelect` de {@link UISidebarAccounts}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * const account: UISidebarAccount = { value: 'acme', label: 'Acme', description: 'Plan Pro', image: '/acme.png' }
 * ```
 */
export type UISidebarAccount = {
	/** Identificador de la cuenta. */
	readonly value: string
	/** Nombre visible. */
	readonly label: string
	/** Segunda línea: el plan, el rol. */
	readonly description?: string
	/** URL de su logotipo; sin ella, sus iniciales. */
	readonly image?: string
	/** Se ve en la lista, pero no se puede elegir. */
	readonly disabled?: boolean
} & (UILinkTarget | { readonly href?: undefined; readonly to?: undefined })

/**
 * Las cuentas de `<UISidebar>` y la elegida. Con más de una, o con `actions`, la fila abre un menú para cambiar; con una
 * sola, sólo dice cuál es.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * const accounts: UISidebarAccounts = {
 * 	items: [{ value: 'acme', label: 'Acme' }, { value: 'globex', label: 'Globex' }],
 * 	current: 'acme',
 * 	onSelect: (account) => switchAccount(account.value),
 * 	actions: [{ label: 'Crear cuenta', to: '/accounts/new' }],
 * }
 * ```
 */
export interface UISidebarAccounts {
	/** Las cuentas, en orden. */
	readonly items: readonly UISidebarAccount[]
	/** `value` de la cuenta en uso; sin ella, la primera. */
	readonly current?: string
	/**
	 * Cambia de cuenta: se llama al elegir otra que no tiene destino. Si devuelve una promesa, la fila enseña que está
	 * cambiando hasta que termina. La aplicación actualiza `current`, y avisa si falla.
	 */
	readonly onSelect?: (account: UISidebarAccount) => void | Promise<void>
	/** Otras entradas del menú, tras las cuentas: crear una, administrarlas. */
	readonly actions?: readonly UIMenuEntry[]
	/** Para qué es el menú; por defecto, `sidebar.account` de los mensajes («Cambiar de cuenta»). */
	readonly label?: string
}

/**
 * Quien usa la aplicación, al pie de `<UISidebar>`: con `menu`, la fila abre un menú (perfil, ajustes, cerrar sesión);
 * sin él, sólo dice quién es.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * const user: UISidebarUser = {
 * 	name: 'Ana Pérez',
 * 	description: 'ana@example.com',
 * 	menu: [{ label: 'Ajustes', to: '/settings' }, { separator: true }, { label: 'Cerrar sesión', onSelect: () => logout() }],
 * }
 * ```
 */
export interface UISidebarUser {
	/** Nombre visible; da las iniciales si no hay `image`. */
	readonly name: string
	/** Segunda línea: el correo, el rol. */
	readonly description?: string
	/** URL de su foto. */
	readonly image?: string
	/** Entradas de su menú. */
	readonly menu?: readonly UIMenuEntry[]
	/** Para qué es el menú; por defecto, `sidebar.user` de los mensajes («Tu cuenta»). */
	readonly label?: string
}

/**
 * Snippets de `<UISidebar>`: `header` y `footer` son las zonas fijas de arriba y de abajo (la marca, el usuario) y
 * `default` va tras los grupos, dentro de la zona que se desplaza; todos reciben si la barra está plegada. `item` pinta
 * el interior de un ítem, y `trigger` el botón que abre el panel en una pantalla estrecha. `header`, `default`, `footer` e
 * `item` se pintan también dentro del panel de las pantallas estrechas: no les pongas un `id`, que se repetiría. Desde
 * 1.16.0, `icon` pinta sólo el icono de cada ítem que lleva `icon`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UISidebar bind:groups="groups">
 * 	<snippet name="header" params="collapsed"><Logo bind:small="collapsed" /></snippet>
 * 	<snippet name="footer" params="collapsed"><StorageMeter /></snippet>
 * </UISidebar>
 * ```
 */
export interface UISidebarSnippets {
	/** La zona fija de arriba, junto al botón que pliega; sustituye a `brand` y a `accounts`. */
	header?: [collapsed: boolean]
	/** Contenido propio tras los grupos, en la zona que se desplaza. */
	default?: [collapsed: boolean]
	/** La zona fija de abajo, encima de `user`. */
	footer?: [collapsed: boolean]
	/** El interior de un ítem, en lugar de su icono, su texto y su recuento. */
	item?: [item: UISidebarItem, current: boolean]
	/** El botón que abre el panel en una pantalla estrecha; recibe el `id` del panel para `commandfor`. */
	trigger?: [id: string]
	/**
	 * El icono de un ítem (o de un submenú) que lleva `icon`, en lugar del trazo SVG: recibe el ítem, y su `icon` es lo
	 * que el snippet entienda, como el nombre de un icono de `<UIIcon>`. El texto y el recuento siguen siendo los suyos.
	 *
	 * @since 1.18.0
	 * @example
	 * ```html
	 * <snippet name="icon" params="item"><UIIcon bind:name="iconName(item)" /></snippet>
	 * ```
	 */
	icon?: [item: UISidebarItem]
}

/**
 * Props de `<UISidebar>`, la barra lateral de una aplicación: una cabecera, una zona que se desplaza con los grupos de
 * ítems y un pie. Se pliega a una columna de iconos (`collapsible="icon"`, el tooltip de cada ítem lleva su texto) o se
 * oculta (`"offcanvas"`); su estado es el modelo `collapsed` (`model:collapsed`). Bajo el punto de ruptura `sidebar`
 * el panel se sustituye por una barra con el botón de un `<UIDrawer>` que lo lleva (modelo `open`). Con `persist`
 * guarda el estado en una cookie, que el servidor puede leer para pintarlo bien desde el primer byte; con `shortcut`,
 * `Ctrl`/`Cmd` + `B` lo pliega. Colócala en una fila (`flex`, o la zona `sidebar` de `<UILayoutDefault>` o de `<UILayoutDashboard>`): su ancho es lo
 * que cambia. `ui` añade clases a sus slots: `base`, `panel`, `header`, `toggle`, `body`, `nav`, `group`, `groupTitle`,
 * `list`, `item`, `link`, `icon`, `initial`, `label`, `badge`, `action`, `footer` y `bar` y, desde 1.16.0, a los del
 * submenú: `submenu` (el `<details>`), `summary`, `chevron`, `sublist`, `flyout` (el panel flotante de la barra plegada)
 * y `flyoutTitle`; y, desde 2.0.0, a los de `brand`, `accounts` y `user`: `brand`, `accounts` (la fila de la cuenta en la barra plegada),
 * `identity`, `identityText`, `identityName`, `identityDescription`, `identityIcon` e `identityMenu`. Con `bar` en `false` la barra de las pantallas estrechas desaparece y el panel se abre desde fuera.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UISidebar
 * 	label="Principal"
 * 	shortcut
 * 	persist
 * 	bind:brand="{ name: 'Acme', to: '/' }"
 * 	bind:groups="groups"
 * 	bind:user="{ name: 'Ana Pérez', menu }"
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
			/**
			 * La marca, en la cabecera de la barra: un enlace con logotipo y nombre, como el de `<UIHeader>`. Con `accounts`
			 * sólo se ve su logotipo, si lo tiene; plegada la barra, no se ve.
			 *
			 * @since 2.0.0
			 */
			readonly brand?: UIBrand
			/**
			 * Las cuentas entre las que se puede cambiar, en la cabecera de la barra. Plegada a iconos, la cuenta en uso queda
			 * encima de los grupos.
			 *
			 * @since 2.0.0
			 */
			readonly accounts?: UISidebarAccounts
			/**
			 * Quien usa la aplicación, al pie de la barra, con su menú.
			 *
			 * @since 2.0.0
			 */
			readonly user?: UISidebarUser
			/** Ruta o URL de la página actual, para los ítems con `href` que no llevan `current`; los de `to` siguen a la ruta activa. */
			readonly current?: string
			/** `aria-label` de la navegación; por defecto, el texto `sidebar.label` de los mensajes. */
			readonly label?: string
			/** Título del panel de las pantallas estrechas; por defecto, `label`. */
			readonly title?: string
			/** Lado en que está la barra: `"start"` (por defecto) o `"end"`; es también el del panel de las pantallas estrechas. */
			readonly side?: UIDrawerSide
			/**
			 * Cómo se pliega: `"icon"` (por defecto), `"offcanvas"` o `"none"`. Con `"offcanvas"` el botón que la pliega está
			 * dentro del panel, y plegada ya no hay con qué desplegarla: la aplicación debe dar `shortcut` o un control
			 * propio que escriba el modelo `collapsed` (en desarrollo, la consola avisa si falta `shortcut`).
			 */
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
			 * Pinta, en una pantalla estrecha, la barra con el botón que abre el panel; `true` por defecto. Con `false`, por
			 * debajo del punto de ruptura `sidebar` la barra lateral no ocupa sitio en la fila y el panel se abre desde fuera:
			 * con el modelo `open` (`model:open`) o con un botón `command="show-modal"` cuyo `commandfor` es el `id` de la
			 * barra seguido de `-drawer`. Sirve para poner ese botón en la cabecera de la aplicación.
			 *
			 * @since 1.16.0
			 * @example `<UISidebar id="menu" bind:bar="false" model:open="menuOpen" bind:groups="groups" />`
			 */
			readonly bar?: boolean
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
