import type { ElementAttributes, ReadonlySignal } from '@meekojs/meeko'

import type { UIThemeProps } from '../../types/theme'
import type { formErrorsTheme } from './theme'

/**
 * Lo que `<UIFormErrors>` lee de `useForm`: los mensajes, el mensaje general, cuántos envíos hubo y el `id` de cada
 * campo. Cualquier `Form` lo cumple.
 *
 * @since 2.1.0
 * @example
 * ```ts
 * const form: UIErrorsForm = useForm({ initial: { email: '' }, submit: save })
 * ```
 */
export interface UIErrorsForm {
	/** Mensaje que no es de ningún campo. */
	readonly error: ReadonlySignal<null | string>
	/** Primer mensaje de cada campo, por su ruta. */
	readonly errors: ReadonlySignal<Readonly<Record<string, string | undefined>>>
	/** Envíos que llegaron a validarse. */
	readonly submitCount: ReadonlySignal<number>
	/** El campo de una ruta. */
	field(path: string): { readonly id: string }
}

/**
 * Props de `<UIFormErrors>`, el resumen de los errores de un formulario de `useForm`: un aviso con un enlace por campo
 * que lleva el foco a su control, y el mensaje general del formulario. Aparece después de un envío fallido, no mientras
 * se rellena por primera vez, y cada línea desaparece al corregir su campo. `ui` añade clases a sus slots: `base` (el
 * `<UIAlert>`), `list` y `link`.
 *
 * @since 2.1.0
 * @example
 * ```html
 * <form novalidate on:submit="form.submit">
 *   <UIFormErrors bind:form="form" bind:labels="{ email: 'Correo' }" />
 *   <UIAutoField label="Correo" bind:field="form.field('email')" />
 * </form>
 * ```
 */
export type UIFormErrorsProps = Omit<ElementAttributes<'section'>, 'class' | 'form' | 'role' | 'title'> &
	UIThemeProps<
		typeof formErrorsTheme,
		{
			/** El formulario de `useForm`. */
			form: UIErrorsForm
			/** Título del aviso cuando hay campos por revisar; por defecto, el mensaje `formErrors.title`. */
			title?: string
			/** Nombre de cada campo por su ruta, que se escribe delante de su mensaje; sin él, sólo el mensaje. */
			labels?: Readonly<Record<string, string>>
			/** Clases adicionales del aviso; equivale a `ui.base`. */
			class?: string
		}
	>
