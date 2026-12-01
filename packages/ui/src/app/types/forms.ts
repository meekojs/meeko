import type { ReadonlySignal, Signal } from '@meekojs/meeko'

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
