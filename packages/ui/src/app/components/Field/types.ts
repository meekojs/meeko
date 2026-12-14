import type { UIFormField } from '../../types/forms'
import type { UIThemeProps } from '../../types/theme'
import type { fieldTheme } from './theme'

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
 * `label`, `content` (el control y sus mensajes), `description`, `error`, `meta` (la fila de ayuda y contador), `hint` y `counter`. El snippet `default` recibe
 * `(id, describedBy, invalid)`: el `id` del control, lo que lo describe y si el campo tiene un mensaje de error (`error` o el de
 * `field`), para pasarlo a su `aria-invalid` (`invalid`, desde 1.16.0).
 * @example `<UIField id="comment" label="Comentario" hint="Opcional" counter="10/200" />`
 * @example `<UIField bind:field="form.field('email')" label="Correo" />`
 */
export type UIFieldProps = UIThemeProps<typeof fieldTheme, UIFieldOwnProps & UIFieldSource>
