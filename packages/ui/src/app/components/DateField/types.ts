import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { DateFieldIssue, DateSegmentKind } from '../../utils/date-field'
import type { UIInputColor, UIInputRadius, UIInputSize, UIInputVariant } from '../Input/theme'
import type { dateFieldTheme } from './theme'

export type { DateFieldIssue, DateSegmentKind }

/**
 * Props de `<UIDateField>`, un campo de fecha propio, igual en todos los navegadores: el día, el mes y el año son
 * segmentos (`role="spinbutton"`) en el orden y con los separadores del idioma del documento (`dd/mm/aaaa` en español,
 * `mm/dd/yyyy` en inglés de EE. UU.). Se escribe con números, que pasan solos al segmento siguiente, las flechas suben
 * y bajan el segmento con el foco, `Inicio` y `Fin` lo llevan a su primer y último valor, `Retroceso` borra y se puede
 * pegar una fecha. El valor es un texto `YYYY-MM-DD` (o `''` mientras falta un segmento), el mismo formato que
 * `<UICalendar>`, `<UIDatePicker>` y `<UIDateRange>`, y se enlaza con `model`. Se envía con `name` y valida `required`,
 * `min` y `max` en el formulario, con un mensaje que dice por qué; con `bind:field` de `useForm` funciona como
 * `<UIInput>`. El servidor pinta la fecha y los segmentos se editan al hidratar. Para elegirla en un calendario,
 * `<UIDatePicker>`.
 *
 * @since 1.16.0
 * @example
 * ```html
 * <UIDateField name="birthday" model="birthday" max="2026-12-31" required />
 * <UIField label="Entrega" bind:field="form.field('delivery')">
 *   <snippet name="default" params="id, describedBy">
 *     <UIDateField bind:field="form.field('delivery')" bind:describedBy="describedBy" min="2026-01-01" />
 *   </snippet>
 * </UIField>
 * ```
 */
export type UIDateFieldProps = UIThemeProps<
	typeof dateFieldTheme,
	{
		/** `id` del grupo. Dentro de `UIField`, el grupo toma su nombre de la etiqueta del campo (`aria-labelledby="<id>-label"`) y pulsarla lleva el foco al campo. */
		id?: string
		/** `name` con el que la fecha (`YYYY-MM-DD`) se envía al formulario. */
		name?: string
		/** `form` de la fecha, si el campo no está dentro de su formulario. */
		form?: string
		/** La fecha es obligatoria: el formulario no se envía vacío. */
		required?: boolean
		/** Desactiva el campo: no se enfoca, no se edita ni se envía. */
		disabled?: boolean
		/** El campo se enfoca y se envía, pero no se edita. */
		readonly?: boolean
		/** Primera fecha admitida (`YYYY-MM-DD`): una anterior es inválida y lo dice. */
		min?: string
		/** Última fecha admitida (`YYYY-MM-DD`). */
		max?: string
		/** Nombre accesible del grupo, si no hay etiqueta visible; por defecto, la de `UIField` o el mensaje `dateField.label`. */
		label?: string
		/** `id` de un texto visible que nombra al campo (`aria-labelledby`), en lugar de `label`. */
		labelledBy?: string
		/** Marca el campo como inválido, por una validación propia. */
		invalid?: boolean
		/** Identificadores de los mensajes de ayuda, para cada segmento. */
		describedBy?: string
		/** El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`, `aria-invalid` y `aria-describedby` que no lleguen por props. */
		field?: UIFormField<string>
		/** Tratamiento visual del campo: `outline` (por defecto), `surface`, `soft` o `ghost`, como en `<UIInput>`. */
		variant?: UIInputVariant
		/** Color del campo, como en `<UIInput>`; `"neutral"` por defecto. */
		color?: UIInputColor
		/** Alto del campo, de `xs` a `xl`; `"md"` por defecto. */
		size?: UIInputSize
		/** Radio del contorno, de `none` a `full`; `"md"` por defecto. */
		radius?: UIInputRadius
		/** Clases adicionales del campo; equivale a `ui.field`. */
		class?: string
	}
>

/**
 * Snippets de `<UIDateField>`.
 *
 * @since 1.16.0
 */
export interface DateFieldSnippets {
	/** Lo que va al final del campo, dentro de su caja: el botón que abre el calendario de `<UIDatePicker>`. */
	end?: []
}
