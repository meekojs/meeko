import type { UIThemeProps } from '../../types/theme'
import type { tableOfContentsTheme } from './theme'

/**
 * Una entrada de `<UITableOfContents>`: el `id` de un encabezado de la página.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const entry: UITableOfContentsEntry = { id: 'instalacion', text: 'Instalación', level: 2 }
 * ```
 */
export interface UITableOfContentsEntry {
	/** `id` del encabezado. */
	readonly id: string
	/** Texto del enlace. */
	readonly text: string
	/** Nivel del encabezado, de 2 a 4: los niveles 3 y 4 se sangran. */
	readonly level: number
}

/**
 * Vista de `<UITableOfContents>`: `aside` para la columna lateral de `<UILayoutDocs>` y `collapsible`, un
 * `<details>` para la columna de contenido, que `<UILayoutDocs>` sólo muestra cuando el lateral se oculta.
 *
 * @since 1.8.0
 * @since 1.12.0 se llama `UITableOfContentsLayout`; antes, `UITableOfContentsVariant`.
 * @example
 * ```ts
 * const layout: UITableOfContentsLayout = 'collapsible'
 * ```
 */
export type UITableOfContentsLayout = 'aside' | 'collapsible'

/**
 * Props de `<UITableOfContents>`: el índice de la página. Los enlaces funcionan sin JavaScript. La
 * entrada activa la marca `aria-current="location"`, que mantiene en todos los navegadores un
 * `IntersectionObserver` mínimo tras hidratar. `active` lo sustituye. `ui` añade
 * clases a sus slots: `base` (el `<nav>`), `title`, `list`, `link`, y en la vista `collapsible`,
 * `collapsible` (el `<details>`, que recibe `class`), `summary`, `chevron` y `panel`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UITableOfContents bind:entries="toc" />
 * <UITableOfContents bind:entries="toc" layout="collapsible" />
 * ```
 */
export type UITableOfContentsProps = UIThemeProps<
	typeof tableOfContentsTheme,
	{
		/** Entradas, en el orden de la página. */
		readonly entries: readonly UITableOfContentsEntry[]
		/** `id` de la entrada activa, si la controla la aplicación; desactiva el seguimiento del scroll. */
		readonly active?: string
		/**
		 * Vista; `"aside"` por defecto.
		 *
		 * @since 1.12.0 sustituye a `variant`, que queda para el tratamiento visual del catálogo.
		 */
		readonly layout?: UITableOfContentsLayout
		/** Título y `aria-label`. */
		readonly label?: string
		/** Clases adicionales del elemento raíz: el `<nav>` (`ui.base`) o, en la vista `collapsible`, el `<details>` (`ui.collapsible`). */
		readonly class?: string
	}
>
