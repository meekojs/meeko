import type { ElementAttributes } from '@meekojs/meeko'

import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { radioGroupTheme, UIRadioGroupRadius } from './theme'

/** Opción de un grupo de radios. @example const option: UIRadioOption = { value: 'week', label: 'Semana' } */
export interface UIRadioOption {
	/** Valor enviado por el formulario. */
	value: string
	/** Etiqueta visible. */
	label: string
	/** Desactiva esta opción. */
	disabled?: boolean
}

/**
 * Grupo de radios nativos, con `model` y navegación de flechas del navegador. `ui` añade clases a sus slots:
 * `base` (el `<fieldset>`), `legend`, `options`, `option` (cada `<label>`) e `input`.
 * @example `<UIRadioGroup legend="Periodo" bind:options="periods" layout="segmented" />`
 */
export type UIRadioGroupProps = Omit<ElementAttributes<'fieldset'>, 'class'> &
	UIThemeProps<
		typeof radioGroupTheme,
		{
			/** Etiqueta del grupo. */
			legend: string
			/** Opciones en orden de lectura. */
			options: readonly UIRadioOption[]
			/** Nombre común; sin él, el de `field` o uno generado. */
			name?: string
			/** Selección obligatoria. */
			required?: boolean
			/**
			 * Estado de validación: pone `aria-invalid` en los radios y pinta su borde de inválido (el del grupo
			 * segmentado, su pista), como el campo de `field` cuando es inválido.
			 *
			 * @since 1.18.0
			 */
			invalid?: boolean
			/**
			 * El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `name` de los radios
			 * (salvo con `name`), su `aria-invalid` y el `aria-describedby` del `<fieldset>`.
			 *
			 * @since 1.15.0
			 */
			field?: UIFormField<string>
			/**
			 * Disposición: una lista de radios (`default`, por defecto) o un control segmentado (`segmented`).
			 *
			 * @since 1.12.0 sustituye a `variant`, que queda para el tratamiento visual del catálogo.
			 */
			layout?: 'default' | 'segmented'
			/**
			 * Radio de la pista con `layout="segmented"`, de `none` a `full`, que heredan los segmentos; `"lg"` por defecto.
			 *
			 * @since 1.18.0
			 */
			radius?: UIRadioGroupRadius
			/** Clases adicionales del `<fieldset>`; equivale a `ui.base`. */
			class?: string
		}
	>
