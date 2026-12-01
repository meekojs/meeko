import type { ElementAttributes } from '@meekojs/meeko'

import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { checkboxTheme } from './theme'

/** Props propias de una casilla y de un interruptor. */
export interface UIChoiceOwnProps {
	/** Etiqueta visible y accesible. */
	label: string
	/** Ayuda asociada al control. */
	description?: string
	/** Estado de validación. */
	invalid?: boolean
	/** Identificadores de ayuda adicionales. */
	describedBy?: string
	/**
	 * El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`,
	 * `aria-invalid` y `aria-describedby` que no lleguen por props. Admite el campo de una clave opcional
	 * (`boolean | undefined`), que se pinta desmarcado mientras vale `undefined`.
	 *
	 * @since 1.15.0
	 */
	field?: UIFormField<boolean | undefined>
	/** Clases adicionales del elemento raíz (`<label>`); equivale a `ui.base`. */
	class?: string
}

/**
 * Casilla nativa con modelo booleano. `ui` añade clases a sus slots: `base`, `input`, `content` y `description`.
 * @example `<UICheckbox label="Aceptar" name="accepted" />`
 */
export type UICheckboxProps = Omit<ElementAttributes<'input'>, 'type' | 'checked' | 'class'> & UIThemeProps<typeof checkboxTheme, UIChoiceOwnProps>
