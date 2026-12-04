import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../../types/theme'
import type { itemGroupTheme } from './theme'

/**
 * Props de `<UIItemGroup>`, la lista de filas `<UIItem>`: un `<ul role="list">` cuyas filas son `<li>`, con las líneas
 * entre ellas. Cada fila lleva `as="li"`: lo que un componente pone en un snippet se crea donde lo declara la página, así
 * que la lista no puede decírselo. `layout` elige `divided`, filas separadas por líneas; `card`, esas filas dentro de una caja con borde, o
 * `spaced`, filas con un hueco entre ellas, cada una con su `variant`. En `divided` y `card` las filas pierden el
 * radio, para que la lista sea un solo bloque. Los demás atributos, como `id` o `aria-label`, llegan al `<ul>`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIItemGroup layout="card" aria-label="Equipo">
 * 	<UIItem as="li" title="Ana Pérez" description="Diseño" />
 * 	<UIItem as="li" title="Luis Gómez" description="Ingeniería" />
 * </UIItemGroup>
 * ```
 */
export type UIItemGroupProps = Omit<ElementAttributes<'ul'>, 'class'> &
	UIThemeProps<
		typeof itemGroupTheme,
		{
			/** Disposición: `divided`, filas separadas por líneas, `card`, dentro de una caja con borde, o `spaced`, con un hueco; `"divided"` por defecto. */
			readonly layout?: 'divided' | 'card' | 'spaced'
			/** Clases adicionales del `<ul>`. */
			readonly class?: string
		}
	>
