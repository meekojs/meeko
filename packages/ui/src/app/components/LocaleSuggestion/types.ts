import type { UIThemeProps } from '../../types/theme'
import type { UILocaleItem } from '../LocaleSwitcher/types'
import type { localeSuggestionTheme } from './theme'

/**
 * Props de `<UILocaleSuggestion>`: un aviso flotante que ofrece otro idioma, escrito en ese idioma, sin
 * mover la página. La aplicación decide cuándo pintarlo (tras montar, para no desajustar la hidratación)
 * y atiende el evento `stay`, porque recordar la elección no es cosa de UI. `ui` añade clases a sus
 * slots: `base`, `icon`, `message`, `actions`, `go` y `stay`.
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UILocaleSuggestion if:when="suggestion.value" bind:items="items" bind:suggested="suggestion.value" on:stay="stay" />
 * ```
 */
export type UILocaleSuggestionProps = UIThemeProps<
	typeof localeSuggestionTheme,
	{
		/** Idiomas. */
		readonly items: readonly UILocaleItem[]
		/** Código del idioma que se ofrece; por defecto, el primero que no es el actual. */
		readonly suggested?: string
		/** `aria-label` del aviso. */
		readonly label?: string
		/** Texto del aviso. */
		readonly message?: string
		/** Texto del enlace. */
		readonly goLabel?: string
		/** Texto del botón para quedarse. */
		readonly stayLabel?: string
		/**
		 * Superficie de un color cualquiera (un color CSS: `#7c3aed`, `oklch(…)`, `var(--marca)`): el aviso es un
		 * sólido de ese color, con el texto que más contraste le da, y lo que lleva dentro toma colores derivados de
		 * él, en lugar de los de la superficie elevada. Va en `--ui-surface-source`, con la clase `ui-surface`.
		 *
		 * @since 1.15.0
		 * @example `<UILocaleSuggestion surface="#7c3aed" … />`
		 */
		readonly surface?: string
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		readonly class?: string
	}
>
