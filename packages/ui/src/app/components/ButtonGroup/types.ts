import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { buttonGroupTheme } from './theme'

/**
 * Props de `<UIButtonGroup>`, un `role="group"` que une sus hijos como una sola pieza: `<UIButton>`,
 * `<UIIconButton>`, `<UICopyButton>`, el disparador de un `<UIMenu>` o de un `<UIPopover>`, un `<UIInput>` o
 * cualquier `<button>` o `<input>`. Les quita el radio de los lados que se tocan, los solapa un píxel para que
 * compartan un solo borde y sube el que tiene el foco o el puntero por encima de sus vecinos; los hijos no saben que
 * están en un grupo y conservan sus propios `variant`, `color` y `size`. Un campo ocupa el ancho que dejan los
 * botones. Lo flotante de un `<UIMenu>` o de un `<UITooltip>`, que es hermano de su disparador, no cuenta como
 * hijo. Con `orientation="vertical"` los apila. Los tratamientos sin borde (`solid`, `soft`, `ghost`) quedarían
 * fundidos: `divided` dibuja una línea entre ellos. Un `<UISelect>` o un `<UICombobox>` no son hijos que se
 * puedan unir (su raíz es una caja que contiene el disparador); para un campo con complementos, `<UIInputGroup>`.
 * Dale un nombre con `label` o `labelledBy` cuando el grupo signifique algo (los botones de una misma acción);
 * un grupo sólo decorativo no lo necesita. Para botones que se pulsan y se sueltan, `<UIToggleGroup>`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIButtonGroup label="Paginación">
 *   <UIButton variant="outline" color="neutral">Anterior</UIButton>
 *   <UIButton variant="outline" color="neutral">Siguiente</UIButton>
 * </UIButtonGroup>
 * <UIButtonGroup>
 *   <UIInput name="q" aria-label="Buscar" />
 *   <UIButton variant="solid">Buscar</UIButton>
 * </UIButtonGroup>
 * ```
 */
export type UIButtonGroupProps = Omit<ElementAttributes<'div'>, 'aria-label' | 'aria-labelledby' | 'class' | 'role'> &
	UIThemeProps<
		typeof buttonGroupTheme,
		{
			/** Nombre accesible del grupo: su `aria-label`. */
			readonly label?: string
			/** `id` de un título visible que nombra al grupo: su `aria-labelledby`. */
			readonly labelledBy?: string
			/** Dirección: `horizontal` (por defecto) o `vertical`. */
			readonly orientation?: 'horizontal' | 'vertical'
			/** Dibuja una línea entre los hijos que no tienen borde propio (`solid`, `soft`, `subtle`, `ghost`). */
			readonly divided?: boolean
			/** Clases adicionales del elemento raíz, fusionadas tras las de la receta: ganan en un conflicto. */
			readonly class?: string
		}
	>
