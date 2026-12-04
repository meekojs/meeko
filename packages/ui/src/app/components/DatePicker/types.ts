import type { ElementAttributes } from '@meekojs/meeko'

import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { FirstWeekday } from '../../utils/calendar'
import type { UIInputColor, UIInputRadius, UIInputSize, UIInputVariant } from '../Input/theme'
import type { PopoverPlacement } from '../Popover/types'
import type { datePickerTheme } from './theme'

/**
 * Props de `<UIDatePicker>`, un campo de fecha con un calendario propio. Es un `<input type="date">` nativo (se envía con
 * `name`, valida `min`, `max` y `required`, funciona sin JavaScript y en un móvil abre el selector del sistema) más, al
 * final del campo, un botón que abre un `<UICalendar>` en un `<UIPopover>`. Ese botón sólo está con JavaScript y con un
 * puntero preciso: con un puntero grueso (un teléfono) el campo conserva el selector del sistema. El valor es un texto
 * `YYYY-MM-DD` (o `''`), el mismo formato que el de `<UICalendar>` y `<UIDateRange>`, y se enlaza con `model`. Elegir una
 * fecha en el calendario la escribe en el campo, cierra el popover y devuelve el foco al botón; `Esc` lo cierra y también
 * lo devuelve. Dentro de `<UIField>` o con `useForm`, funciona como `<UIInput>`: `bind:field` da el `id`, el `name`, el valor,
 * `aria-invalid` y `aria-describedby`. El aspecto del campo es la receta `inputTheme` (`variant`, `color`, `size` y `radius`).
 * Para un rango, `<UIDateRange>` o `<UICalendar mode="range">`.
 *
 * @since 1.15.0
 * @example
 * ```html
 * <UIDatePicker name="birthday" model="birthday" max="2026-12-31" />
 * <UIField label="Entrega" bind:field="form.field('delivery')">
 *   <snippet name="default" params="id, describedBy">
 *     <UIDatePicker bind:field="form.field('delivery')" bind:describedBy="describedBy" min="2026-01-01" />
 *   </snippet>
 * </UIField>
 * ```
 */
export type UIDatePickerProps = Omit<ElementAttributes<'input'>, 'type' | 'value' | 'class'> &
	UIThemeProps<
		typeof datePickerTheme,
		{
			/** Tratamiento visual del campo: `outline` (por defecto), `surface`, `soft` o `ghost`, como en `<UIInput>`. */
			variant?: UIInputVariant
			/** Color del campo, como en `<UIInput>`; `"neutral"` por defecto. */
			color?: UIInputColor
			/** Alto del campo y ancho del botón, de `xs` a `xl`; `"md"` por defecto. */
			size?: UIInputSize
			/** Radio del contorno, de `none` a `full`; `"md"` por defecto. */
			radius?: UIInputRadius
			/** Marca el campo como inválido. */
			invalid?: boolean
			/** Identificadores de los mensajes de ayuda. */
			describedBy?: string
			/** El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`, `aria-invalid` y `aria-describedby` que no lleguen por props. */
			field?: UIFormField<string>
			/**
			 * «Hoy» (`YYYY-MM-DD`) del calendario: la fecha con `aria-current="date"` y el mes en que se abre si el campo está vacío.
			 * Pásalo desde el servidor si quieres el mismo día en el HTML; sin él, el calendario usa la fecha local al montar.
			 */
			today?: string
			/** Fechas que el calendario no deja elegir, además de las de `min` y `max`: recibe `YYYY-MM-DD`. El campo nativo las acepta si se escriben. */
			isDisabled?: (date: string) => boolean
			/** Meses que muestra el calendario, uno o dos; `1` por defecto. */
			numberOfMonths?: 1 | 2
			/** Primer día de la semana del calendario, de `1` (lunes) a `7` (domingo); por defecto, el del idioma. */
			firstDay?: FirstWeekday
			/** Dónde se abre el calendario respecto al botón; `"bottom-end"` por defecto. */
			placement?: PopoverPlacement
			/** Nombre accesible del botón que abre el calendario; por defecto, el mensaje `datePicker.open`. */
			openLabel?: string
			/** Nombre accesible del calendario del popover; por defecto, el mensaje `datePicker.calendar`. */
			calendarLabel?: string
			/** Clases adicionales del `<input>`; equivale a `ui.input`. */
			class?: string
		}
	>
