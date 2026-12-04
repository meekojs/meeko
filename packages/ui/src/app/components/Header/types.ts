import type { UIBrand, UINavigationLink } from '../../types/navigation'
import type { UIThemeProps } from '../../types/theme'
import type { UIContainerSize } from '../Container/types'
import type { headerTheme } from './theme'

/**
 * Props de `<UIHeader>`: una barra de altura fija (`--ui-header-height`) con marca, enlaces y
 * acciones. En una pantalla estrecha los enlaces pasan a un menú nativo con `popover`, sin JavaScript
 * y sin mover la página. Sus snippets son `brand`, `nav`, `actions` y `menu`. `ui` añade clases a sus
 * slots: `base`, `bar`, `nav`, `link` (cada enlace de la barra y del menú), `actions`, `toggle`, `menu` y
 * `menuNav`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIHeader bind:brand="brand" bind:items="items" bind:current="route.path.value">
 * 	<snippet name="actions"><UIThemeToggle /></snippet>
 * </UIHeader>
 * ```
 */
export type UIHeaderProps = UIThemeProps<
	typeof headerTheme,
	{
		/** Marca; el snippet `brand` la sustituye. */
		readonly brand?: UIBrand
		/** Enlaces principales; el snippet `nav` los sustituye en pantallas anchas. */
		readonly items?: readonly UINavigationLink[]
		/** Ruta actual, para marcar el enlace con `aria-current="page"`. */
		readonly current?: string
		/** `aria-label` de la navegación. */
		readonly label?: string
		/** `aria-label` del botón del menú en pantallas estrechas. */
		readonly menuLabel?: string
		/** Se queda fija arriba al desplazarse; `true` por defecto. */
		readonly sticky?: boolean
		/** Ancho máximo del contenido, como en `<UIContainer>`; `"2xl"` por defecto, el de `<UIPage>`. */
		readonly size?: UIContainerSize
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
