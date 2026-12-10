import type { ElementAttributes } from '@meekojs/meeko'

import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { UIChoiceSize } from '../Checkbox/theme'
import type { sliderTheme } from './theme'

/**
 * Rango nativo con `model` numérico. `ui` añade clases a sus slots: `base` (el `<label>`) e `input`.
 * @example `<UISlider label="Volumen" min="0" max="100" step="1" />`
 */
export type UISliderProps = Omit<ElementAttributes<'input'>, 'type' | 'value' | 'class' | 'size'> &
	UIThemeProps<
		typeof sliderTheme,
		{
			/** Nombre visible del rango. */
			label: string
			/**
			 * Estado de validación: pone `aria-invalid="true"` en el rango, como el campo de `field` cuando es inválido.
			 *
			 * @since 1.18.0
			 */
			invalid?: boolean
			/**
			 * Identificadores de los mensajes de ayuda: el `aria-describedby` del rango; gana al atributo y al de `field`.
			 *
			 * @since 1.18.0
			 */
			describedBy?: string
			/**
			 * El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`,
			 * `aria-invalid` y `aria-describedby` que no lleguen por props.
			 *
			 * @since 1.15.0
			 */
			field?: UIFormField<number>
			/**
			 * Altura de la fila y del rango, y grosor de la pista y el pulgar, de `xs` a `xl`, sobre los tokens `--ui-control-*`; `"md"` por defecto.
			 *
			 * @since 1.18.0
			 */
			size?: UIChoiceSize
			/** Clases adicionales del `<label>`; equivale a `ui.base`. */
			class?: string
		}
	>
