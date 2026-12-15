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
	/**
	 * Segunda línea bajo la etiqueta, en texto atenuado (un precio, un plazo): el radio de la opción la enlaza con
	 * `aria-describedby`. No se muestra con `layout="segmented"`.
	 *
	 * @since 2.2.0
	 */
	description?: string
}

/**
 * Snippets de `<UIRadioGroup>`: `option` pinta el contenido de cada opción, que recibe como parámetro, en lugar de su
 * `label`; la descripción de la opción sigue debajo.
 *
 * @since 2.2.0
 * @example
 * ```html
 * <UIRadioGroup legend="Entrega" model="delivery" layout="cards" bind:options="options">
 *   <snippet name="option" params="option"><strong>{option.label}</strong></snippet>
 * </UIRadioGroup>
 * ```
 */
export interface RadioGroupSnippets {
	/** Contenido de cada opción, junto a su radio; sin él, su `label`. */
	option?: [option: UIRadioOption]
}

/**
 * Grupo de radios nativos, con `model` y navegación de flechas del navegador. `ui` añade clases a sus slots:
 * `base` (el `<fieldset>`), `legend`, `options`, `option` (cada `<label>`), `input`, `content` (el texto de la opción),
 * `optionDescription` (su descripción), `description` y `error`.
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
			/** Selección obligatoria; la leyenda lleva un asterisco. */
			required?: boolean
			/**
			 * Ayuda del grupo, debajo de las opciones.
			 *
			 * @since 2.1.0
			 */
			description?: string
			/**
			 * Mensaje de validación, al final del grupo; marca el grupo como inválido. Sin él se muestra el de `field`,
			 * salvo con `aria-describedby`, que indica que el mensaje ya está en otro sitio.
			 *
			 * @since 2.1.0
			 */
			error?: string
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
			 * Disposición: una lista de radios (`default`, por defecto), una rejilla de tarjetas (`cards`) o un control
			 * segmentado (`segmented`).
			 *
			 * @since 1.12.0 sustituye a `variant`, que queda para el tratamiento visual del catálogo.
			 * @since 2.2.0 `cards`.
			 */
			layout?: 'default' | 'cards' | 'segmented'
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
