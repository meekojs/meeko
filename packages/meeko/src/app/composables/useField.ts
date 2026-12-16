import type { DeepPath, Form, FormField, Paths, PathValue } from './useForm'

/**
 * El estado de un campo de un formulario de {@link useForm}: su señal, sus mensajes, `touched`,
 * `dirty`, `validating`, los atributos para su control y `blur`, `validate`, `reset` y `setError`
 * (véase {@link FormField}). Devuelve el mismo objeto que `form.field(name)`, siempre el mismo para
 * la misma ruta, y se puede llamar en cualquier parte, no sólo en el script de un componente.
 * El formulario se pasa siempre explícito, y `path` se comprueba contra los campos del formulario.
 * Se autoimporta en los `.meeko`.
 *
 * Desde `1.15`, `path` puede ser una ruta anidada (`"address.city"`, `"items.0.name"`, hasta cuatro
 * niveles bajo la clave de primer nivel). El `value` de ese campo es una lente sobre la señal de
 * primer nivel: leerlo sólo avisa cuando cambia ese valor, y escribirlo (o usarlo con `model`)
 * guarda en la señal una copia que duplica sólo los niveles de la ruta y comparte el resto. Un
 * índice de array fuera de rango (o sin array) lanza un `RangeError` en desarrollo y no escribe.
 * Sus mensajes, `touched`, `dirty`, `reset()`, `setError()`, `validate()` y `blur()` son los de
 * esa ruta, y su `name` es la ruta con puntos.
 *
 * Con `validateOn: 'blur'`, un `<input>` con `bind="email.attrs.value"` basta: al perder el foco,
 * el `focusout` automático reconoce su `id`.
 *
 * @param form El formulario que devolvió `useForm`.
 * @param path Una clave de primer nivel de `initial` o una ruta bajo ella, con puntos.
 * @returns El {@link FormField} del campo, con el tipo del valor de la ruta.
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
 * @see https://meekojs.com/docs/framework-api#estado-de-un-campo-usefield
 */
export function useField<Values, Result, P extends Paths<Values>>(form: Form<Values, Result>, path: P): FormField<PathValue<Values, P>>
export function useField<Values, Result, P extends string>(form: Form<Values, Result>, path: DeepPath<Values, P>): FormField<PathValue<Values, P>>
export function useField(form: Form<unknown, unknown>, path: string): FormField<unknown> {
	if (form === null || typeof form !== 'object' || typeof form.field !== 'function') throw new TypeError('useField() expects the form that useForm() returns')
	return (form.field as (path: string) => FormField<unknown>)(path)
}
