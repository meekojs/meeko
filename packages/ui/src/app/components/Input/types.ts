import type { ElementAttributes } from '@meekojs/meeko'

import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { inputTheme, UIInputColor, UIInputRadius, UIInputSize, UIInputVariant } from './theme'

export type { UIInputColor, UIInputRadius, UIInputSize, UIInputVariant }

/**
 * Campo de texto nativo; el valor se enlaza con `model`. Con `type="password"` y `reveal`, un botón al final
 * del campo muestra u oculta la contraseña. Su aspecto es la receta `inputTheme` de `@meekojs/ui/theme`:
 * `variant`, `color`, `size` y `radius`, y sin ellas (ni `ui.defaults.input`) es el campo de siempre, `outline` y
 * `neutral`, de tamaño `md` y radio `md`. El borde es siempre el de los controles, salvo con `invalid`.
 * @example `<UIInput type="date" name="date" />`
 * @example `<UIInput type="password" name="password" autocomplete="current-password" reveal />`
 * @example `<UIInput name="q" variant="soft" color="primary" size="lg" radius="full" />`
 */
export type UIInputProps = Omit<ElementAttributes<'input'>, 'type' | 'value' | 'class'> &
	UIThemeProps<
		typeof inputTheme,
		{
			/**
			 * Tipo nativo del campo. Con `number`, `time` y `month`, el modelo sigue siendo el texto del control
			 * (`'42'`, `'09:30'`, `'2026-11'`, o `''` vacío o a medio escribir), como el `model` de un `<input>`:
			 * conviértelo donde lo uses. `min`, `max`, `step` e `inputmode` son los atributos nativos.
			 *
			 * @since 1.10.0 admite `number`, `time` y `month`.
			 */
			type?: 'text' | 'email' | 'password' | 'search' | 'url' | 'tel' | 'number' | 'date' | 'datetime-local' | 'time' | 'month'
			/**
			 * Tratamiento visual: `outline` (el campo de siempre), `surface`, `soft` o `ghost` (sin caja hasta el puntero o el foco);
			 * `"outline"` por defecto.
			 */
			variant?: UIInputVariant
			/**
			 * Color del fondo y del texto: `primary`, `secondary`, `neutral`, `success`, `info`, `warning`, `danger` o
			 * `auto`, el acento de la superficie en la que está el campo; `"neutral"` por defecto. El borde sigue siendo
			 * el de los controles de su contexto.
			 */
			color?: UIInputColor
			/**
			 * Alto y relleno del control, de `xs` a `xl`, sobre los tokens `--ui-control-*`; `"md"` por defecto.
			 */
			size?: UIInputSize
			/**
			 * Radio del contorno, de `none` a `full`; `"md"` por defecto.
			 */
			radius?: UIInputRadius
			/** Marca el campo como inválido. */
			invalid?: boolean
			/** Identificadores de los mensajes de ayuda. */
			describedBy?: string
			/**
			 * El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`,
			 * `aria-invalid` y `aria-describedby` que no lleguen por props.
			 *
			 * @since 1.15.0
			 */
			field?: UIFormField<string>
			/**
			 * Con `type="password"`, un botón (`type="button"`) al final del campo que lo cambia entre contraseña y texto;
			 * su nombre accesible cambia con el estado y no lleva `aria-pressed`. Espera invisible hasta hidratar. Con otro `type` no hace nada.
			 *
			 * @since 1.10.0
			 */
			reveal?: boolean
			/**
			 * Nombre accesible del botón de `reveal` con la contraseña oculta; por defecto, el mensaje `input.show`.
			 *
			 * @since 1.10.0
			 */
			showLabel?: string
			/**
			 * Nombre accesible del botón de `reveal` con la contraseña a la vista; por defecto, el mensaje `input.hide`.
			 *
			 * @since 1.10.0
			 */
			hideLabel?: string
			/** Clases adicionales del `<input>`. */
			class?: string
		}
	>
