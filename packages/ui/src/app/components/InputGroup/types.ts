import type { ElementAttributes } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { inputGroupTheme, UIInputGroupRadius, UIInputGroupSize } from './theme'

export type { UIInputGroupRadius, UIInputGroupSize }

/**
 * Snippets de `<UIInputGroup>`: `default` es el control; `start` y `end` son los complementos de sus lados (el texto
 * `https://`, `€`, un icono, un `<UIButton>` o un `<UIIconButton>` pequeño); `top` y `bottom`, una fila encima o
 * debajo que ocupa todo el ancho (la barra de acciones de un `<UITextarea>`).
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIInputGroup>
 *   <snippet name="start">https://</snippet>
 *   <UIInput name="site" />
 *   <snippet name="end"><UIIconButton label="Copiar" icon="copy" size="xs" /></snippet>
 * </UIInputGroup>
 * ```
 */
export interface InputGroupSnippets {
	/** El control: un `<UIInput>`, un `<UITextarea>`, un `<select>` o un `<UISelect>`. */
	default: []
	/** Complemento antes del control (al inicio de la línea). */
	start?: []
	/** Complemento después del control (al final de la línea). */
	end?: []
	/** Fila encima del control, de todo el ancho. */
	top?: []
	/** Fila debajo del control, de todo el ancho. */
	bottom?: []
}

/**
 * Props de `<UIInputGroup>`, un campo con complementos antes y después. El grupo es el campo: pinta el borde, el
 * fondo, el anillo del foco (cuando lo tiene el control, no un botón de un complemento), el borde inválido
 * (`aria-invalid="true"` del control), el tinte del autorrelleno y el estado deshabilitado, y el control de su
 * interior (`<UIInput>`, `<UITextarea>`, un `<select>` nativo o el disparador de `<UISelect>`) deja los suyos, sin
 * saber que está en un grupo. No cambia el nombre accesible: lo pone el `<UIField>` que lo envuelve, que apunta al
 * `id` del control, y el texto de un complemento no forma parte de él; para que lo lea un lector de pantalla al
 * entrar en el campo, dale un `id` y pásalo en `describedBy` del control. `size` es el de los complementos y debe
 * ser el mismo que el del control. Un icono decorativo lleva `aria-hidden="true"`, y un botón, su nombre. Para
 * botones y campos sueltos pegados en fila, `<UIButtonGroup>`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIField label="Sitio web" bind:id="'site'">
 *   <snippet name="default" params="id, describedBy">
 *     <UIInputGroup>
 *       <snippet name="start"><span id="site-prefix">https://</span></snippet>
 *       <UIInput bind:id="id" name="site" bind:describedBy="'site-prefix'" />
 *     </UIInputGroup>
 *   </snippet>
 * </UIField>
 * ```
 */
export type UIInputGroupProps = Omit<ElementAttributes<'div'>, 'class'> &
	UIThemeProps<
		typeof inputGroupTheme,
		{
			/** Tamaño de los complementos, de `xs` a `xl`; `"md"` por defecto. Usa el mismo en el control. */
			size?: UIInputGroupSize
			/** Radio del contorno, de `none` a `full`; `"md"` por defecto. */
			radius?: UIInputGroupRadius
			/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
			class?: string
		}
	>
