import type { ElementAttributes } from '@meekojs/meeko'

import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { InputOTPType } from '../../utils/input-otp'
import type { inputOtpTheme, UIInputOTPSize } from './theme'

export type { InputOTPType, UIInputOTPSize }

/**
 * Props de `<UIInputOTP>`, un código de un solo uso (de seis cifras por defecto) mostrado como casillas. El control es
 * **un único `<input>` real** (`autocomplete="one-time-code"`, `inputmode`, `maxlength`, `pattern` y `name`) puesto
 * sobre las casillas, que sólo son dibujo (`aria-hidden`): pegar un código, el autocompletado de un SMS, el envío
 * nativo del formulario y los lectores de pantalla funcionan como en cualquier campo. `model:value` es el texto del
 * código; `complete` se emite con el valor cuando quien escribe o pega lo llena. La casilla del cursor muestra el
 * anillo de foco y un cursor parpadeante; una selección marca las casillas que cubre. Con `<UIField>` toma su etiqueta,
 * su error y `aria-describedby` (`id`, `invalid` y `describedBy`), y con `bind:field` el campo de `useForm`. Antes de
 * hidratar, las casillas esperan invisibles y el `<input>` se ve como un campo normal del mismo ancho. `ui` añade
 * clases a sus slots: `base`, `groups`, `group`, `separator`, `slot`, `caret` e `input`.
 *
 * @since 1.15.0
 * @example `<UIInputOTP model:value="code" name="code" on:complete="verify" />`
 * @example `<UIInputOTP bind:groups="[3, 3]" type="alphanumeric" bind:invalid="failed.value" />`
 * @example `<UIField bind:field="form.field('code')" label="Código"><snippet name="default" params="id, describedBy"><UIInputOTP bind:field="form.field('code')" /></snippet></UIField>`
 */
export type UIInputOTPProps = Omit<ElementAttributes<'input'>, 'type' | 'value' | 'class' | 'maxlength' | 'pattern' | 'inputmode' | 'size'> &
	Omit<
		UIThemeProps<
			typeof inputOtpTheme,
			{
				/** Número de casillas del código; `6` por defecto, o la suma de `groups` si sólo se da ésta. */
				length?: number
				/**
				 * De qué se compone el código: `numeric` (cifras, con el teclado numérico) o `alphanumeric` (letras y
				 * cifras); `"numeric"` por defecto. Lo que no encaja se descarta al escribir y al pegar.
				 */
				type?: InputOTPType
				/**
				 * Expresión regular de un solo carácter del código (`[A-Z0-9]`), que sustituye a la de `type`. También es el
				 * `pattern` nativo del campo: `length` caracteres que la cumplen. Si no es una expresión válida se usa `type`.
				 */
				pattern?: string
				/**
				 * Tamaños de los grupos de casillas, con una línea entre ellos (`[3, 3]` para `123–456`). Lo que la lista
				 * no cubre forma un último grupo; sin ella, un solo grupo.
				 */
				groups?: readonly number[]
				/** Tamaño de las casillas: `sm`, `md` o `lg`, sobre las alturas de control; `"md"` por defecto. */
				size?: UIInputOTPSize
				/** Marca el código como inválido: `aria-invalid` y los bordes de peligro. */
				invalid?: boolean
				/** Identificadores de los mensajes de ayuda (`aria-describedby`). */
				describedBy?: string
				/**
				 * El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`,
				 * `aria-invalid` y `aria-describedby` que no lleguen por props.
				 */
				field?: UIFormField<string>
				/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
				class?: string
			}
		>,
		'ready'
	>
