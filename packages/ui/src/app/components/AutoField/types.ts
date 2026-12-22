import type { ElementAttributes } from '@meekojs/meeko'

import type { UIFormField } from '../../types/forms'
import type { AutoFieldControl } from '../../utils/form-control'
import type { UIFieldProps } from '../Field/types'

export type { AutoFieldControl as UIAutoFieldControl }

/**
 * Props de `<UIAutoField>`: un `<UIField>` de un campo de `useForm` que monta también su control, el que dice `control`
 * o, sin él, el que corresponde al valor inicial del campo: texto (o `null`), `input`; número, `number`; booleano,
 * `checkbox`. Con otro valor (una lista, una fecha) hay que decir `control`. Reúne la etiqueta, la ayuda, el error y el
 * control en una sola etiqueta; para un control propio o con más opciones que éstas, `<UIField>` con su snippet. Con
 * `checkbox` y `switch` la etiqueta del campo va encima y la del control queda como su nombre accesible. `label`,
 * `description`, `hint`, `counter`, `error`, `required`, `width` y `class` son los de `<UIField>`; el `error` del campo sale solo.
 *
 * @since 2.0.0
 * @example
 * ```html
 * <UIAutoField bind:field="form.field('email')" label="Correo" type="email" autocomplete="email" />
 * <UIAutoField bind:field="form.field('age')" label="Edad" />
 * <UIAutoField bind:field="form.field('plan')" label="Plan" control="select" bind:options="plans" />
 * ```
 */
export type UIAutoFieldProps = Pick<UIFieldProps, 'label' | 'description' | 'hint' | 'counter' | 'error' | 'required' | 'width' | 'class' | 'ui'> & {
	/** El campo de `useForm` (`form.field('x')`): da el `id`, el `name`, el valor y el error. */
	readonly field: UIFormField<unknown>
	/** El control; sin él, el que corresponde al tipo del valor inicial del campo (`input` si no es un número ni un booleano). */
	readonly control?: AutoFieldControl
	/** Con `input`, su `type` (`text` por defecto). */
	readonly type?: 'email' | 'password' | 'search' | 'tel' | 'text' | 'url'
	/**
	 * El atributo `autocomplete` del control (`email`, `name`, `tel`, `new-password`…), para el autorrelleno del navegador y el criterio 1.3.5 de
	 * WCAG. Con `input`, `textarea` y `number`; sin él, el control no lo escribe.
	 *
	 * @since 2.7.0
	 */
	readonly autocomplete?: ElementAttributes<'input'>['autocomplete']
	/** Texto de ayuda dentro del control vacío, con `input`, `textarea`, `number` y `select`. */
	readonly placeholder?: string
	/** Con `select`, sus opciones. */
	readonly options?: readonly unknown[]
	/** Deshabilita el control. */
	readonly disabled?: boolean
}
