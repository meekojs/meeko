import type { ElementAttributes } from '@meekojs/meeko'

import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { UIInputColor, UIInputRadius, UIInputSize, UIInputVariant } from '../Input/theme'
import type { textareaTheme } from './theme'

/**
 * Área de texto nativa con `model`. Su aspecto es el de `UIInput` (receta `textareaTheme` de `@meekojs/ui/theme`):
 * `variant`, `color`, `size` y `radius`, y sin ellas (ni `ui.defaults.textarea`) es el campo de siempre, `outline` y
 * `neutral`, de tamaño `md` y radio `md`. El tamaño da el relleno y el texto de un campo de ese tamaño, no su alto: ése
 * lo dan `rows` o `min-h-24`, y el usuario puede alargarla, salvo con `autoGrow`, que la hace crecer con su texto.
 * @example `<UITextarea name="comment" rows="4" />`
 * @example `<UITextarea name="comment" variant="soft" size="sm" radius="lg" />`
 */
export type UITextareaProps = Omit<ElementAttributes<'textarea'>, 'value' | 'class'> &
	UIThemeProps<
		typeof textareaTheme,
		{
			/**
			 * Tratamiento visual: `outline` (el campo de siempre), `surface`, `soft` o `ghost` (sin caja hasta el puntero o el foco);
			 * `"outline"` por defecto.
			 *
			 * @since 1.18.0
			 */
			variant?: UIInputVariant
			/**
			 * Color del fondo y del texto: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o
			 * `auto`, el acento de la superficie en la que está el campo; `"neutral"` por defecto. El borde sigue siendo
			 * el de los controles de su contexto.
			 *
			 * @since 1.18.0
			 */
			color?: UIInputColor
			/**
			 * Relleno y texto de un campo de ese tamaño, de `xs` a `xl`, sobre los tokens `--ui-control-*`, sin su alto;
			 * `"md"` por defecto.
			 *
			 * @since 1.18.0
			 */
			size?: UIInputSize
			/**
			 * Radio del contorno, de `none` a `full`; `"md"` por defecto.
			 *
			 * @since 1.18.0
			 */
			radius?: UIInputRadius
			/**
			 * Hace que el área crezca con su texto, sin barra de desplazamiento, y que no pueda alargarse a mano. Usa
			 * `field-sizing: content` donde el navegador lo conoce y, donde no, mide el texto con script; `rows` y
			 * `min-h-*` siguen dando el alto mínimo y `max-h-*` el máximo, a partir del cual se desplaza; `false` por defecto.
			 *
			 * @since 1.18.0
			 */
			autoGrow?: boolean
			/**
			 * Con `autoGrow`, las líneas a las que deja de crecer; a partir de ahí se desplaza. Un entero de al menos uno;
			 * sin él, el alto sólo lo limita un `max-h-*`.
			 *
			 * @since 2.0.0
			 */
			maxRows?: number
			/** Estado de validación. */
			invalid?: boolean
			/** Identificadores de ayuda. */
			describedBy?: string
			/**
			 * El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`,
			 * `aria-invalid` y `aria-describedby` que no lleguen por props.
			 *
			 * @since 1.15.0
			 */
			field?: UIFormField<string>
			/** Clases adicionales. */
			class?: string
		}
	>
