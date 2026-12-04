import type { UIThemeProps } from '../../types/theme'
import type { separatorTheme, UISeparatorOrientation } from './theme'

export type { UISeparatorOrientation }

/**
 * Snippets de `<UISeparator>`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UISeparator><snippet name="default">o continúa con</snippet></UISeparator>
 * ```
 */
export interface SeparatorSnippets {
	/** El texto centrado entre las dos líneas, en lugar de `label`. */
	default?: []
}

/**
 * Props de `<UISeparator>`, una línea que separa contenido, horizontal o vertical. Es decorativa por defecto
 * (`role="none"`); con `bind:decorative="false"` es un `role="separator"` con `aria-orientation`. Con `label` o el
 * snippet por defecto lleva un texto centrado entre dos líneas. La línea lee `--ui-border` del contexto. `ui` añade
 * clases a sus slots: `base` y `label`.
 *
 * @since 1.15.0
 * @example `<UISeparator label="o continúa con" />`
 */
export type UISeparatorProps = Omit<
	UIThemeProps<
		typeof separatorTheme,
		{
			/** Dirección de la línea: `horizontal` (ocupa el ancho) o `vertical` (ocupa el alto del contenedor flexible); `"horizontal"` por defecto. */
			orientation?: UISeparatorOrientation
			/** Si es `true` (por defecto) no se expone a los lectores de pantalla; con `false` es un `role="separator"`. */
			decorative?: boolean
			/** Texto centrado entre las dos líneas. El snippet por defecto lo sustituye. */
			label?: string
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			class?: string
		}
	>,
	'labeled'
>
