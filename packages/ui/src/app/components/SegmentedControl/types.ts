import type { ElementAttributes } from '@meekojs/meeko'

import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { UIRadioOption } from '../RadioGroup/types'
import type { segmentedControlTheme, UISegmentedControlRadius } from './theme'

/** Lo que nombra a un `<UISegmentedControl>`: una leyenda, visible u oculta, o un nombre (`label`). */
type UISegmentedControlName =
	| {
			/** Leyenda del grupo, su nombre accesible. Con `hideLegend`, sólo la leen los lectores de pantalla. */
			legend: string
			/** Oculta la leyenda a la vista sin quitársela a los lectores de pantalla; `false` por defecto. */
			hideLegend?: boolean
			label?: never
			ariaLabel?: never
	  }
	| {
			/**
			 * Nombre accesible del grupo cuando no tiene leyenda: el `aria-label` del `<fieldset>`.
			 *
			 * @since 2.0.0
			 */
			label: string
			/**
			 * Nombre anterior de `label`; `label` gana.
			 *
			 * @deprecated Usa `label`; `ariaLabel` desaparece en la 3.0.
			 */
			ariaLabel?: string
			legend?: never
			hideLegend?: never
	  }
	| {
			label?: never
			ariaLabel: string
			legend?: never
			hideLegend?: never
	  }

/**
 * Selección única compacta, como un periodo de 7, 30 o 90 días: radios nativos con el aspecto de un control
 * segmentado, así que las flechas, el envío del formulario y la validación son los del navegador, también sin
 * JavaScript. El valor se enlaza con `model`. Si las opciones no caben, el control se desplaza en horizontal
 * dentro de su ancho, sin partir ninguna opción ni ensanchar la página. Necesita un nombre: `legend` (que
 * `hideLegend` deja sólo para lectores de pantalla) o `label`. `ui` añade clases a sus slots: `base` (el
 * `<fieldset>`), `legend`, `options` (la pista que se desplaza), `option` (cada `<label>`) e `input`.
 * @since 1.10.0
 * @example `<UISegmentedControl legend="Periodo" hideLegend size="sm" model="days" bind:options="[{ value: '7', label: '7 días' }, { value: '30', label: '30 días' }, { value: '90', label: '90 días' }]" />`
 */
export type UISegmentedControlProps = Omit<ElementAttributes<'fieldset'>, 'class' | 'aria-label'> &
	UIThemeProps<
		typeof segmentedControlTheme,
		{
			/** Opciones en orden de lectura. */
			options: readonly UIRadioOption[]
			/** Nombre común de los radios en el formulario; sin él, el de `field` o uno generado. */
			name?: string
			/** Selección obligatoria. */
			required?: boolean
			/**
			 * Estado de validación: pone `aria-invalid="true"` en los radios y pinta el borde de inválido de la pista,
			 * como el campo de `field` cuando es inválido.
			 *
			 * @since 1.18.0
			 */
			invalid?: boolean
			/**
			 * Identificadores de los mensajes de ayuda: el `aria-describedby` del `<fieldset>`; gana al atributo y al de `field`.
			 *
			 * @since 1.18.0
			 */
			describedBy?: string
			/**
			 * El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `name` de los radios
			 * (salvo con `name`), su `aria-invalid` y el `aria-describedby` del `<fieldset>`.
			 *
			 * @since 1.15.0
			 */
			field?: UIFormField<string>
			/** Altura y texto, los de un control de ese tamaño; `"md"` por defecto. */
			size?: 'sm' | 'md'
			/**
			 * Radio de la pista, de `none` a `full`, que heredan los segmentos; `"lg"` por defecto.
			 *
			 * @since 1.18.0
			 */
			radius?: UISegmentedControlRadius
			/** Clases adicionales del `<fieldset>`; equivale a `ui.base`. */
			class?: string
		}
	> &
	UISegmentedControlName
