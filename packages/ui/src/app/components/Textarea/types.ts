import type { ElementAttributes } from '@meekojs/meeko'

import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { textareaTheme } from './theme'

/** Área de texto nativa con `model`. @example `<UITextarea name="comment" rows="4" />` */
export type UITextareaProps = Omit<ElementAttributes<'textarea'>, 'value' | 'class'> &
	UIThemeProps<
		typeof textareaTheme,
		{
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
