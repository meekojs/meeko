import type { Form, FormField } from './useForm'

/**
 * El estado de un campo de un formulario de {@link useForm}: su señal, sus mensajes, `touched`,
 * `dirty`, `validating`, los atributos para su control y `blur`, `validate`, `reset` y `setError`
 * (véase {@link FormField}). Devuelve el mismo objeto que `form.field(name)`, siempre el mismo para
 * el mismo nombre, y se puede llamar en cualquier parte, no sólo en el script de un componente.
 * El formulario se pasa siempre explícito, y `name` se comprueba contra los campos del formulario.
 * Se autoimporta en los `.meeko`.
 *
 * Con `validateOn: 'blur'`, un `<input>` con `bind="email.attrs.value"` basta: al perder el foco,
 * el `focusout` automático reconoce su `id`.
 *
 * @param form El formulario que devolvió `useForm`.
 * @param name Nombre de un campo de primer nivel de `initial`.
 * @returns El {@link FormField} del campo.
 * @throws {TypeError} Si el formulario no tiene ese campo.
 * @since 1.15.0
 * @example
 * ```html
 * <script lang="ts">
 * import * as v from "valibot";
 * const form = useForm({
 *   schema: v.object({ email: v.pipe(v.string(), v.email("Escribe un correo válido.")) }),
 *   initial: { email: "" },
 *   validateOn: "blur",
 *   submit: (values) => api.newsletter.post({ body: values }),
 * });
 * const email = useField(form, "email");
 * </script>
 * <template>
 *   <form on:submit="form.submit" novalidate>
 *     <label bind:for="email.id">Correo</label>
 *     <input model="email.value" bind="email.attrs.value">
 *     <p if:when="email.touched.value && email.error.value" bind:id="email.errorId">{email.error.value}</p>
 *     <button>Suscribirme</button>
 *   </form>
 * </template>
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-api.md#estado-de-un-campo-usefield
 */
export function useField<Values, Result, K extends keyof Values & string>(form: Form<Values, Result>, name: K): FormField<Values[K]> {
	if (form === null || typeof form !== 'object' || typeof form.field !== 'function') throw new TypeError('useField() expects the form that useForm() returns')
	return form.field(name)
}
