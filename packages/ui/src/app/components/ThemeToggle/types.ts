import type { ThemeChoice, ThemeToggleMessages } from '@meekojs/meeko/framework'

import type { UIVariantSlots } from '../../types/theme'
import type { themeToggleTheme, ThemeToggleThemeProps } from './theme'

/**
 * Props de `<UIThemeToggle>`, el selector de tema claro/oscuro: un botón que pasa al tema siguiente
 * (`mode="cycle"`) o un grupo de radios (`mode="select"`). Necesita `theme` en `meeko.config.ts` y
 * cambia el tema sin JavaScript con el formulario de `POST /_meeko/theme`. `variant`, `color`, `size` y `radius`
 * son los de `<UIIconButton>`; sin ellos tiene el aspecto de un control de formulario. `ui` añade clases
 * a sus partes: `base` (el `<form>`), `button` (el botón o cada radio), `group` (el grupo de radios) e
 * `icon` (cada icono).
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIThemeToggle mode="select" bind:labels="{ light: 'Light', dark: 'Dark', system: 'System' }" />
 * <UIThemeToggle icons variant="ghost" size="sm" />
 * ```
 */
export interface UIThemeToggleProps extends UIVariantSlots<typeof themeToggleTheme> {
	/** `"cycle"` (por defecto), un botón que pasa al tema siguiente; `"select"`, un grupo de radios. */
	readonly mode?: 'cycle' | 'select'
	/**
	 * Tratamiento visual: `control`, el de un control de formulario, o uno de `<UIIconButton>`: `solid`, `soft`,
	 * `surface`, `outline`, `subtle` o `ghost`; `"control"` por defecto. Con `mode="select"` pinta el grupo, y
	 * `solid`, la elección marcada.
	 *
	 * @since 2.1.0
	 */
	readonly variant?: ThemeToggleThemeProps['variant']
	/**
	 * Color: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o `auto`, el acento de la
	 * superficie en la que está; `"neutral"` por defecto.
	 *
	 * @since 2.1.0
	 */
	readonly color?: ThemeToggleThemeProps['color']
	/**
	 * Tamaño del control, de `xs` a `xl`; `"md"` por defecto.
	 *
	 * @since 2.1.0
	 */
	readonly size?: ThemeToggleThemeProps['size']
	/**
	 * Radio del contorno, de `none` a `full`; `"md"` por defecto.
	 *
	 * @since 2.1.0
	 */
	readonly radius?: ThemeToggleThemeProps['radius']
	/**
	 * Qué pinta el botón de `mode="cycle"`: el tema `"current"` (por defecto) o el `"next"`, al que pasa al pulsarlo (un sol
	 * en el tema oscuro). El nombre accesible dice siempre los dos, el actual y el siguiente. `mode="select"` pinta todas las elecciones y lo ignora.
	 *
	 * @since 2.2.0
	 * @example
	 * ```html
	 * <UIThemeToggle icons shows="next" />
	 * ```
	 */
	readonly shows?: 'current' | 'next'
	/** Elecciones y su orden; por defecto, los temas de la configuración y `"system"` si está activo. */
	readonly themes?: readonly ThemeChoice[]
	/** Nombres de cada elección; por defecto, los de `themeToggle.labels` en `ui.messages` y el nombre de los demás temas. */
	readonly labels?: Partial<Record<ThemeChoice, string>>
	/** Textos accesibles del botón y del grupo; ganan sobre los de `themeToggle` en `ui.messages`. */
	readonly messages?: ThemeToggleMessages
	/**
	 * Pinta un icono de `light`, `dark` y `system` en lugar de su nombre, que sigue en el `aria-label`. Con
	 * `mode="select"`, desde 2.1.0. Un snippet con el nombre de la elección gana sobre el icono, y otro tema muestra su nombre.
	 *
	 * @since 1.8.0
	 * @example
	 * ```html
	 * <UIThemeToggle icons />
	 * ```
	 */
	readonly icons?: boolean
	/** Clases del elemento raíz, el `<form>`. */
	readonly class?: string
	/** `id` del elemento raíz, el `<form>`. */
	readonly id?: string
}
