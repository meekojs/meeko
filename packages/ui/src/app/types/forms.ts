import type { ElementAttributes, ReadonlySignal, Signal } from '@meekojs/meeko'

import type { badgeTheme, UIBadgeColor, UIBadgeRadius, UIBadgeVariant } from '../theme/components/badge'
import type { checkboxTheme } from '../theme/components/checkbox'
import type { fieldTheme } from '../theme/components/field'
import type { inputTheme, UIInputColor, UIInputRadius, UIInputSize, UIInputVariant } from '../theme/components/input'
import type { radioGroupTheme } from '../theme/components/radio-group'
import type { segmentedControlTheme } from '../theme/components/segmented-control'
import type { sliderTheme } from '../theme/components/slider'
import type { switchTheme } from '../theme/components/switch'
import type { textareaTheme } from '../theme/components/textarea'
import type { UIThemeProps } from './theme'

/** Densidad de controles y superficies. @example const density: UIDensity = 'compact' */
export type UIDensity = 'compact' | 'normal' | 'comfortable'

/**
 * Lo que los componentes de formulario leen de `form.field('x')` de `useForm`: el `id` y el `name` del control,
 * la señal del valor, el mensaje de error, `invalid` y `describedBy`. Un `FormField` lo cumple. Con `bind:field`,
 * el control toma de aquí lo que no recibe por sus props: `id`, `name`, `invalid`, `describedBy` y `error`
 * explícitos ganan al campo, y la señal del campo sustituye al modelo.
 * @typeParam Value Valor del campo.
 * @since 1.15.0
 * @example
 * ```html
 * <UIInput bind:field="form.field('email')" type="email" />
 * ```
 */
export interface UIFormField<Value> {
	/** `id` del control, para el `<label for>` del campo. */
	readonly id: string
	/** `name` con el que el control se envía al `<form>`. */
	readonly name: string
	/** La señal del campo, que sustituye al modelo. */
	readonly value: Signal<Value>
	/** Primer mensaje de error del campo, o `undefined`; lo muestra `<UIField>`. */
	readonly error: ReadonlySignal<string | undefined>
	/** `true` si el campo tiene un error: `aria-invalid="true"`. */
	readonly invalid: ReadonlySignal<boolean>
	/** `aria-describedby` del control: el mensaje de error mientras lo hay. */
	readonly describedBy: ReadonlySignal<string | undefined>
}

export type { UIBadgeColor, UIBadgeRadius, UIBadgeVariant, UIInputColor, UIInputRadius, UIInputSize, UIInputVariant }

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
			 * Tratamiento visual: `outline` (el campo de siempre), `surface`, `soft` o `ghost` (sólo la línea inferior);
			 * `"outline"` por defecto.
			 */
			variant?: UIInputVariant
			/**
			 * Color semántico del fondo y del texto: `primary`, `secondary`, `neutral`, `success`, `info`, `warning` o
			 * `danger`; `"neutral"` por defecto. El borde sigue siendo el de los controles.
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
			 * Con `type="password"`, un botón (`type="button"`, con `aria-pressed`) al final del campo que lo cambia
			 * entre contraseña y texto. Espera invisible hasta hidratar. Con otro `type` no hace nada.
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

/** Props propias de una casilla y de un interruptor. */
interface UIChoiceOwnProps {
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

/**
 * Interruptor con el mismo contrato booleano que Checkbox. `ui` añade clases a sus slots: `base`, `input`,
 * `content` y `description`.
 * @example `<UISwitch label="Notificaciones" />`
 */
export type UISwitchProps = Omit<ElementAttributes<'input'>, 'type' | 'checked' | 'class'> & UIThemeProps<typeof switchTheme, UIChoiceOwnProps>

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
			/** Clases adicionales del `<fieldset>`; equivale a `ui.base`. */
			class?: string
		}
	>

/** Lo que nombra a un `<UISegmentedControl>`: una leyenda, visible u oculta, o un `aria-label`. */
type UISegmentedControlName =
	| {
			/** Leyenda del grupo, su nombre accesible. Con `hideLegend`, sólo la leen los lectores de pantalla. */
			legend: string
			/** Oculta la leyenda a la vista sin quitársela a los lectores de pantalla; `false` por defecto. */
			hideLegend?: boolean
			ariaLabel?: never
	  }
	| {
			/** Nombre accesible del grupo cuando no tiene leyenda: el `aria-label` del `<fieldset>`. */
			ariaLabel: string
			legend?: never
			hideLegend?: never
	  }

/**
 * Selección única compacta, como un periodo de 7, 30 o 90 días: radios nativos con el aspecto de un control
 * segmentado, así que las flechas, el envío del formulario y la validación son los del navegador, también sin
 * JavaScript. El valor se enlaza con `model`. Si las opciones no caben, el control se desplaza en horizontal
 * dentro de su ancho, sin partir ninguna opción ni ensanchar la página. Necesita un nombre: `legend` (que
 * `hideLegend` deja sólo para lectores de pantalla) o `ariaLabel`. `ui` añade clases a sus slots: `base` (el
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
			 * El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `name` de los radios
			 * (salvo con `name`), su `aria-invalid` y el `aria-describedby` del `<fieldset>`.
			 *
			 * @since 1.15.0
			 */
			field?: UIFormField<string>
			/** Altura y texto, los de un control de ese tamaño; `"md"` por defecto. */
			size?: 'sm' | 'md'
			/** Clases adicionales del `<fieldset>`; equivale a `ui.base`. */
			class?: string
		}
	> &
	UISegmentedControlName

/**
 * Rango nativo con `model` numérico. `ui` añade clases a sus slots: `base` (el `<label>`) e `input`.
 * @example `<UISlider label="Volumen" min="0" max="100" step="1" />`
 */
export type UISliderProps = Omit<ElementAttributes<'input'>, 'type' | 'value' | 'class'> &
	UIThemeProps<
		typeof sliderTheme,
		{
			/** Nombre visible del rango. */
			label: string
			/**
			 * El campo de `useForm` (`form.field('x')`): su señal sustituye al modelo, y da el `id`, el `name`,
			 * `aria-invalid` y `aria-describedby` que no lleguen por props.
			 *
			 * @since 1.15.0
			 */
			field?: UIFormField<number>
			/** Clases adicionales del `<label>`; equivale a `ui.base`. */
			class?: string
		}
	>

/** Props de `<UIField>` comunes a sus dos formas, con `id` o con `field`. */
interface UIFieldOwnProps {
	/** Etiqueta visible. */
	label: string
	/** Descripción del campo. */
	description?: string
	/** Ayuda adicional, conservada al mostrar un error. */
	hint?: string
	/** Contador presentado por la aplicación. */
	counter?: string | number
	/** Mensaje de validación; gana al de `field`. */
	error?: string
	/** Indicación visual de obligatoriedad. */
	required?: boolean
	/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
	class?: string
}

/** Cómo sabe `<UIField>` el `id` de su control: por `id`, o por el campo de `useForm`. */
type UIFieldSource =
	| {
			/** ID del control. */
			id: string
			/**
			 * El campo de `useForm` (`form.field('x')`): su `id`, si no hay `id`, y su mensaje de error, si no hay `error`.
			 *
			 * @since 1.15.0
			 */
			field?: UIFormField<unknown>
	  }
	| {
			/** ID del control; sin él, el de `field`. */
			id?: string
			/**
			 * El campo de `useForm` (`form.field('x')`): su `id`, si no hay `id`, y su mensaje de error, si no hay `error`.
			 *
			 * @since 1.15.0
			 */
			field: UIFormField<unknown>
	  }

/**
 * Etiqueta, ayuda, error y contador de un campo. El `id` del control llega por `id` o, desde `1.15`, por `field`
 * (`form.field('x')` de `useForm`), que también da el mensaje de error. `ui` añade clases a sus slots: `base`,
 * `label`, `description`, `error`, `meta` (la fila de ayuda y contador), `hint` y `counter`.
 * @example `<UIField id="comment" label="Comentario" hint="Opcional" counter="10/200" />`
 * @example `<UIField bind:field="form.field('email')" label="Correo" />`
 */
export type UIFieldProps = UIThemeProps<typeof fieldTheme, UIFieldOwnProps & UIFieldSource>

/**
 * Props de una etiqueta de estado, con la receta `badgeTheme` de `@meekojs/ui/theme`: tratamiento (`variant`),
 * color semántico (`color`) y radio. Sin ellas, se usan los valores de `ui.defaults` y, después, una píldora
 * `soft` y `neutral` de radio `full`. `ui` añade clases a sus slots: `base` y `dot`.
 *
 * @since 1.12.0 `variant`, `color` y `radius` sustituyen a `tone` (`accent` es `color="primary"`) y a `appearance`.
 * @example `<UIBadge color="success" dot>Publicado</UIBadge>`
 */
export type UIBadgeProps = UIThemeProps<
	typeof badgeTheme,
	{
		/** Tratamiento visual: `soft`, `solid`, `surface` u `outline`; `"soft"` por defecto. */
		variant?: UIBadgeVariant
		/** Color semántico: `primary`, `secondary`, `neutral`, `success`, `info`, `warning` o `danger`; `"neutral"` por defecto. */
		color?: UIBadgeColor
		/** Radio del contorno, de `none` a `full`; `"full"` por defecto. */
		radius?: UIBadgeRadius
		/** Indicador circular decorativo. */
		dot?: boolean
		/** Clases adicionales del elemento raíz; equivale a `ui.base`. */
		class?: string
	}
>
