import type { ElementAttributes } from '@meekojs/meeko'

import type { UIBrand, UINavigationLink } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { UIContainerGutter, UIContainerSize } from '../Container/types'
import type { UIDrawerSide } from '../Drawer/types'
import type { headerTheme } from './theme'

/**
 * Un enlace de `<UIHeader>`: el de la barra y el del menú de las pantallas estrechas, con un icono opcional
 * ante el texto.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * const item: UIHeaderItem = { label: 'Blog', to: '/blog', icon: 'M3 3h10v10H3z' }
 * ```
 */
export type UIHeaderItem = UINavigationLink & {
	/**
	 * Trazo SVG del icono, en una rejilla de 16 por 16, ante el texto en la barra y en el menú. El snippet `icon`
	 * lo sustituye: con él, `icon` puede ser cualquier texto que el snippet entienda, como el nombre de un icono.
	 *
	 * @since 1.16.0
	 */
	readonly icon?: string
}

/**
 * Cómo se abre el menú de las pantallas estrechas de un `<UIHeader>`: `dropdown` es un desplegable nativo (`popover`)
 * bajo la barra, que no retiene el foco; `drawer` es un panel modal (`<UIDrawer>`) que lo retiene, con título y botón
 * de cerrar.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * const menuMode: UIHeaderMenuMode = 'drawer'
 * ```
 */
export type UIHeaderMenuMode = 'dropdown' | 'drawer'

/**
 * Props de `<UIHeader>`: una barra de altura fija (`--ui-header-height`) con marca, enlaces y
 * acciones. En una pantalla estrecha los enlaces pasan a un menú nativo con `popover`, sin JavaScript
 * y sin mover la página, o, con `menuMode="drawer"`, a un panel modal. Sus snippets son `brand`, `nav`, `actions`, `menu` e `icon` (el icono de un
 * enlace, con el enlace y si se pinta en el menú). `ui` añade clases a sus slots: `base`, `bar`, `nav`,
 * `link` (cada enlace de la barra y del menú), `actions`, `toggle`, `menu` y `menuNav`, y, con `menuMode="drawer"`,
 * los del panel: `menuHeading`, `menuTitle`, `menuClose` y `menuBody`. Desde `1.16`, los
 * demás atributos (`id`, `data-*`, `aria-*`…) llegan al `<header>`: `data-theme="dark"` hace de la barra y de
 * su menú una isla del tema oscuro.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIHeader bind:brand="brand" bind:items="items" bind:current="route.path.value">
 * 	<snippet name="actions"><UIThemeToggle /></snippet>
 * </UIHeader>
 * ```
 */
export type UIHeaderProps = Omit<ElementAttributes<'header'>, 'class'> &
	UIThemeProps<
		typeof headerTheme,
		{
			/** Marca; el snippet `brand` la sustituye. */
			readonly brand?: UIBrand
			/** Enlaces principales; el snippet `nav` los sustituye en pantallas anchas. */
			readonly items?: readonly UIHeaderItem[]
			/** Ruta actual, para marcar el enlace con `aria-current="page"`. */
			readonly current?: string
			/** `aria-label` de la navegación. */
			readonly label?: string
			/** `aria-label` del botón del menú en pantallas estrechas; con `menuMode="drawer"`, también el título del panel. */
			readonly menuLabel?: string
			/**
			 * Cómo se abre el menú de las pantallas estrechas: `"dropdown"` (por defecto) es un desplegable bajo la barra,
			 * que no retiene el foco ni lleva botón de cerrar; `"drawer"` lo abre en un `<UIDrawer>` modal que retiene el foco,
			 * con título (`menuLabel`), botón de cerrar (texto `header.close` de `ui.messages`) y cierre con Escape o al
			 * pulsar fuera; `menuSide` elige el lado. En un panel, las clases de `ui.menu` van al `<dialog>`, `ui.menuHeading`, `ui.menuTitle`,
			 * `ui.menuClose` y `ui.menuBody`, a sus partes, y `ui.menuNav` y
			 * `ui.link` se aplican como en el desplegable. Admite `ui.defaults.header.menuMode`.
			 *
			 * @since 1.18.0
			 * @example `<UIHeader menuMode="drawer" bind:items="items" />`
			 */
			readonly menuMode?: UIHeaderMenuMode
			/**
			 * Lado por el que entra el panel con `menuMode="drawer"`: `"end"` (por defecto, el del botón del menú) o
			 * `"start"`, como `side` de `<UISidebar>`.
			 *
			 * @since 1.18.0
			 * @example `<UIHeader menuMode="drawer" menuSide="end" bind:items="items" />`
			 */
			readonly menuSide?: UIDrawerSide
			/** Se queda fija arriba al desplazarse; `true` por defecto. */
			readonly sticky?: boolean
			/** Ancho máximo del contenido, como en `<UIContainer>`; `"2xl"` por defecto, el de `<UILayoutDocs>`. */
			readonly width?: UIContainerSize
			/**
			 * Nombre anterior de `width`; `width` gana.
			 *
			 * @deprecated Usa `width`; `size` desaparece en la 3.0.
			 */
			readonly size?: UIContainerSize
			/**
			 * Margen lateral del contenido, como en `<UIContainer>`; `"md"` por defecto. `"none"` deja el margen a
			 * las clases de `ui.bar`.
			 *
			 * @since 1.18.0
			 * @example `<UIHeader width="full" gutter="sm" bind:items="items" />`
			 */
			readonly gutter?: UIContainerGutter
			/**
			 * Superficie de un color cualquiera (un color CSS: `#0f172a`, `oklch(…)`, `var(--marca)`): la barra y el menú
			 * pasan a ser un sólido de ese color, con el texto que más contraste le da, y sus enlaces, botones y campos
			 * toman colores derivados de él. Sin ella la barra pinta la superficie de su contexto (la de la página) y el
			 * menú es una superficie elevada. Va en `--ui-surface-source`, con la clase `ui-surface`.
			 *
			 * @since 1.15.0
			 * @example `<UIHeader surface="#0f172a" bind:items="items" />`
			 */
			readonly surface?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			readonly class?: string
		}
	>
