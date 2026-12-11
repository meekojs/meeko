import type { UILinkTarget, UINavigationLink } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { navigationMenuTheme } from './theme'

/**
 * Un enlace de un panel de `<UINavigationMenu>`: un título con una descripción opcional, que es toda la fila.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const entry: UINavigationMenuEntry = { label: 'Componentes', description: 'Más de sesenta, con teclado y sin JavaScript.', to: '/components' }
 * ```
 */
export type UINavigationMenuEntry = UILinkTarget & {
	/** Título de la fila: el texto del enlace. */
	readonly label: string
	/** Línea de texto bajo el título. */
	readonly description?: string
	/** Trazo SVG de un icono decorativo, en una rejilla de 16 por 16, al principio de la fila. */
	readonly icon?: string
	/** Marca (`true`) o desmarca (`false`) el enlace como página actual, por encima de la ruta activa y de la prop `current`. */
	readonly current?: boolean
}

/**
 * Un elemento de `<UINavigationMenu>` con panel: un `<button>` con `aria-expanded` y `aria-controls` que muestra una
 * rejilla de enlaces, sin destino propio.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const panel: UINavigationMenuPanel = { label: 'Producto', columns: 2, items: [{ label: 'Componentes', to: '/components' }, { label: 'Temas', to: '/themes' }] }
 * ```
 */
export interface UINavigationMenuPanel {
	/** Texto del botón. */
	readonly label: string
	/** Los enlaces del panel, en orden. */
	readonly items: readonly UINavigationMenuEntry[]
	/** Columnas del panel: `1`, `2` o `3`; `1` por defecto. En una pantalla estrecha siempre es una. */
	readonly columns?: 1 | 2 | 3
	readonly href?: never
	readonly to?: never
}

/**
 * Un elemento de la barra de `<UINavigationMenu>`: un enlace de primer nivel (`href` o `to`, con `current`) o un panel.
 *
 * @since 1.15.0
 * @example
 * ```ts
 * const items: UINavigationMenuItem[] = [{ label: 'Inicio', to: '/' }, { label: 'Guía', columns: 2, items: [{ label: 'Empezar', to: '/docs' }] }]
 * ```
 */
export type UINavigationMenuItem = (UINavigationLink & { readonly items?: never; readonly columns?: never }) | UINavigationMenuPanel

/**
 * Snippets de `<UINavigationMenu>`: `panel` sustituye la rejilla de enlaces de un panel por un contenido propio, por
 * ejemplo un destacado, y recibe el elemento.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UINavigationMenu bind:items="items">
 *   <snippet name="panel" params="item"><UICard>{item.label}</UICard></snippet>
 * </UINavigationMenu>
 * ```
 */
export interface NavigationMenuSnippets {
	/** El contenido de cada panel, en lugar de la rejilla de `items`. */
	panel?: [item: UINavigationMenuPanel]
}

/**
 * Props de `<UINavigationMenu>`, la navegación principal de un sitio con enlaces y paneles: un `<nav>` con una lista cuyos
 * elementos son un enlace o un `<button aria-expanded aria-controls>` que muestra un panel de enlaces, con títulos y
 * descripciones. Es el patrón *disclosure navigation* del APG, no un `role="menu"`: `Tab` recorre la barra y, con un
 * panel abierto, sus enlaces; `Intro` y `Espacio` abren y cierran el panel, `↓` lo abre y va a su primer enlace, `Esc` lo
 * cierra y devuelve el foco al botón, y pulsar fuera, elegir un enlace o salir del elemento con el foco lo cierran. El
 * panel es un `popover` nativo anclado al botón, así que se abre con un clic sin JavaScript, y los enlaces de primer
 * nivel funcionan siempre. Con `openOnHover` se abre también al señalarlo, con retraso. `aria-current="page"` marca el
 * enlace de la página actual, también dentro de un panel. `ui` añade clases a sus slots: `base`, `list`, `item`, `link`,
 * `trigger`, `chevron`, `panel`, `grid`, `entry`, `icon`, `title` y `description`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UINavigationMenu
 *   openOnHover
 *   bind:items="[
 *     { label: 'Inicio', to: '/' },
 *     { label: 'Producto', columns: 2, items: [{ label: 'Componentes', description: 'Con teclado y sin JavaScript.', to: '/components' }] },
 *   ]"
 * />
 * ```
 */
export type UINavigationMenuProps = UIThemeProps<
	typeof navigationMenuTheme,
	{
		/** Los elementos de la barra: enlaces y paneles, en orden. */
		readonly items: readonly UINavigationMenuItem[]
		/** `aria-label` de la navegación; por defecto el texto `navigationMenu.label` de los mensajes («Navegación principal»). */
		readonly label?: string
		/** Ruta actual, para marcar con `aria-current="page"` los enlaces con `href` que coinciden con ella. Los de `to` siguen a la ruta activa. */
		readonly current?: string
		/** Abre el panel al señalar su botón con el ratón, tras `openDelay`, y lo cierra al salir, tras `closeDelay`, si no se pulsó. */
		readonly openOnHover?: boolean
		/**
		 * Milisegundos que espera `openOnHover` antes de abrir; `150` por defecto.
		 *
		 * @since 1.18.0 sustituye a `delay`.
		 * @example `<UINavigationMenu openOnHover bind:openDelay="100" bind:items="items" />`
		 */
		readonly openDelay?: number
		/**
		 * Alias obsoleto de `openDelay`; si se dan los dos, gana `openDelay`.
		 *
		 * @deprecated Usa `openDelay`; `delay` desaparece en la 2.0.
		 */
		readonly delay?: number
		/** Milisegundos que espera `openOnHover` antes de cerrar, para cruzar el hueco hasta el panel; `200` por defecto. */
		readonly closeDelay?: number
		/** Clases adicionales del `<nav>`; equivale a `ui.base`. Con `<UIHeader>`, `max-tablet:hidden` la oculta en una pantalla estrecha. */
		readonly class?: string
	}
>
