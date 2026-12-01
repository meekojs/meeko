import type { UIThemeProps } from '../../types/theme'
import type { diffTheme } from './theme'

/**
 * Tipo de línea de un `<UIDiff>`.
 *
 * @since 1.8.0
 * @example
 * ```ts
 * const kind: UIDiffLineKind = 'hunk'
 * ```
 */
export type UIDiffLineKind = 'add' | 'context' | 'file' | 'hunk' | 'remove'

/**
 * Props de `<UIDiff>`: un diff unificado, con cada línea marcada por su tipo en color y para los
 * lectores de pantalla. `ui` añade clases a sus slots: `base` (el `<pre>`), `line` y `empty` (el mensaje
 * sin cambios).
 *
 * @since 1.8.0
 * @example
 * ```html
 * <UIDiff bind:diff="patch" label="Cambios en la guía" />
 * ```
 */
export type UIDiffProps = UIThemeProps<
	typeof diffTheme,
	{
		/** El diff unificado, tal cual. */
		readonly diff: string
		/** Nombre accesible del bloque. */
		readonly label: string
		/** Mensaje sin cambios. */
		readonly emptyText?: string
		/** Texto para lectores de pantalla ante cada tipo de línea. */
		readonly lineLabels?: Readonly<Partial<Record<UIDiffLineKind, string>>>
		/** Clases adicionales del elemento raíz, el `<pre>` o el mensaje sin cambios; equivale a `ui.base`. */
		readonly class?: string
	}
>
