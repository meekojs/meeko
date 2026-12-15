import type { ElementAttributes } from '@meekojs/meeko'

import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { UIInputColor, UIInputRadius, UIInputSize, UIInputVariant } from '../Input/theme'
import type { numberInputTheme } from './theme'

/**
 * Qué guarda el modelo de `<UINumberInput>`: `number` (por defecto) o `string`.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * const modelAs: UINumberInputModelAs = 'string'
 * ```
 */
export type UINumberInputModelAs = 'number' | 'string'

/**
 * El modelo de `<UINumberInput>` según `modelAs`: `number | null` con `"number"` y `string` con `"string"`, donde la
 * cadena vacía es el campo vacío.
 *
 * @since 1.18.0
 * @example
 * ```ts
 * const empty: NumberInputModel<'string'> = ''
 * ```
 */
export type NumberInputModel<As extends UINumberInputModelAs = 'number'> = As extends 'string' ? string : null | number

/**
 * Props de `<UINumberInput>`, un campo numérico con botones para disminuir y aumentar. Es un `<input type="number">`
 * nativo (se envía con `name`, valida `min`, `max`, `step` y `required`, y las flechas del teclado cambian su valor
 * en `step`) con dos botones al final del campo. A diferencia del `model` de `<UIInput type="number">`, que es el texto
 * del control, el valor es un `number`, o `null` si el campo está vacío o a medio escribir («-», «1e»), y se enlaza con
 * `model`; con `modelAs="string"` el modelo (y el campo de `useForm`) es la cadena del número y `""` es el campo vacío,
 * para un valor guardado como texto sin convertirlo en cada cambio. Los botones no entran en el orden del tabulador (el campo ya se maneja con el teclado), no quitan el foco del
 * campo al pulsarlos con un puntero preciso, se desactivan al llegar a `min` o `max`, y esperan invisibles hasta hidratar
 * porque sin JavaScript no podrían hacer nada. Dentro de `<UIField>` o con `useForm`, funciona como `<UIInput>`:
 * `bind:field` da el `id`, el `name`, el valor, `aria-invalid` y `aria-describedby`. Su aspecto es la receta `inputTheme`
 * (`variant`, `color`, `size` y `radius`), así que mide lo mismo que un `<UIInput>` del mismo tamaño y también va dentro
 * de `<UIInputGroup>`. `class` llega al `<input>`; `ui` añade clases a sus slots: `base` (la caja, para el ancho),
 * `input`, `stepper` (la pareja de botones) y `button`.
 *
 * @since 1.18.0
 * @example
 * ```html
 * <UINumberInput name="quantity" model="quantity" bind:min="0" bind:max="10" />
 * <UIField label="Edad" bind:field="form.field('age')">
 *   <snippet name="default" params="id, describedBy">
 *     <UINumberInput bind:field="form.field('age')" bind:describedBy="describedBy" bind:min="0" bind:max="99" />
 *   </snippet>
 * </UIField>
 * ```
 */
export type UINumberInputProps<As extends UINumberInputModelAs = 'number'> = Omit<ElementAttributes<'input'>, 'class' | 'inputmode' | 'max' | 'min' | 'step' | 'type' | 'value'> &
	UIThemeProps<
		typeof numberInputTheme,
		{
			/** Valor mínimo; desactiva «Disminuir» al alcanzarlo. */
			min?: number
			/** Valor máximo; desactiva «Aumentar» al alcanzarlo. */
			max?: number
			/** Incremento de los botones y de las flechas del teclado, y la rejilla de valores válidos; `1` por defecto. */
			step?: number
			/** Teclado virtual sugerido: `decimal` o `numeric`; `"decimal"` por defecto. */
			inputmode?: 'decimal' | 'numeric'
			/** Tratamiento visual del campo: `outline` (por defecto), `surface`, `soft` o `ghost`, como en `<UIInput>`. */
			variant?: UIInputVariant
			/** Color del campo, como en `<UIInput>`; `"neutral"` por defecto. */
			color?: UIInputColor
			/** Alto del campo y lado de los botones, de `xs` a `xl`, como en `<UIInput>`; `"md"` por defecto. */
			size?: UIInputSize
			/** Radio del contorno, de `none` a `full`; `"md"` por defecto. */
			radius?: UIInputRadius
			/**
			 * Dónde van los botones: juntos al final del campo (`end`, por defecto) o uno a cada lado del número, centrado
			 * (`split`), como la cantidad de un carrito.
			 *
			 * @since 2.2.0
			 */
			buttons?: 'end' | 'split'
			/** Marca el campo como inválido. */
			invalid?: boolean
			/** Identificadores de los mensajes de ayuda. */
			describedBy?: string
			/**
			 * Qué guarda el modelo: `"number"` (por defecto), un `number` o `null` con el campo vacío, o `"string"`, el texto del
			 * número, donde `""` es el campo vacío. Decide también el tipo del campo de `useForm` de `field`.
			 *
			 * @since 1.18.0
			 */
			modelAs?: As
			/** El campo de `useForm` (`form.field('x')`): su señal, de `number | null` (o `string` con `modelAs="string"`), sustituye al modelo, y da el `id`, el `name`, `aria-invalid` y `aria-describedby` que no lleguen por props. */
			field?: UIFormField<NumberInputModel<As>>
			/** Nombre accesible del botón que disminuye el valor; por defecto, el mensaje `numberInput.decrease`. */
			decreaseLabel?: string
			/** Nombre accesible del botón que aumenta el valor; por defecto, el mensaje `numberInput.increase`. */
			increaseLabel?: string
			/** Clases adicionales del `<input>`; equivale a `ui.input`. */
			class?: string
		}
	>
