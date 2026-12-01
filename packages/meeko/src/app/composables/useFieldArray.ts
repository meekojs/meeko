import type { ArrayItem, ArrayPaths, FieldArray, Form, RowLevels } from './useForm'

import { fieldArrayOf } from './useForm'

/**
 * Las filas de un array de un formulario de {@link useForm}: operaciones (`push`, `remove`, `move`…)
 * y filas estables que se pintan con `each`. Devuelve siempre el mismo objeto para la misma ruta, y
 * se puede llamar en cualquier parte, no sólo en el script de un componente. El formulario se pasa
 * siempre explícito, y `path` se comprueba contra los campos del formulario. Se autoimporta en los
 * `.meeko`.
 *
 * - **Estado por fila.** Cada operación escribe un array nuevo y lleva con cada fila sus mensajes
 *   (del schema, de un `400` del servidor o de `setError`), `touched` y `dirty`: mover, intercambiar,
 *   insertar o quitar filas no borra ni cambia de fila ningún mensaje. Quitar una fila descarta su
 *   estado y libera sus campos. Los `issues` que llegan después por índice (`items.2.name`) van a la
 *   fila que ocupa ese índice entonces.
 * - **Claves.** Las filas que existen cuando se crea el array reciben `r0`, `r1`… en orden (las mismas
 *   en SSR y al hidratar), y las nuevas siguen el contador. Con `options.key` la clave es la del
 *   elemento (`String(key(item))`, única: una repetida lanza un `TypeError` en desarrollo), y las
 *   filas conservan su identidad tras `load`, `reset` o `replace`; sin ella, esos tres crean filas
 *   nuevas con claves nuevas.
 * - **IDs y `name`.** El `id` de un campo de fila sigue a su clave (no cambia al reordenar, así que
 *   el `<label for>` y el foco sobreviven), y el `focusout` automático lo reconoce. Su `name`
 *   (`items.0.name`) lleva el índice, como necesita el envío nativo, y cambia cuando la fila se mueve.
 * - **Límites.** `path` es una ruta (de primer nivel o anidada, como `order.items`) cuyo valor es un
 *   array y que no cruza ningún índice: un array dentro de una fila no se pide con
 *   `useFieldArray(form, 'sections.0.items')` (es un error de tipos, porque su índice cambiaría al
 *   reordenar) sino con `row.array('items')`, que sigue a su fila. Una escritura que no pasa por las
 *   operaciones (`form.fields.items.value = […]`) no mueve estado: las claves siguen a la posición, o
 *   a `key`.
 * - Si el array muestra un error propio (por ejemplo «al menos un elemento»), cada operación lo
 *   revalida.
 *
 * @param form El formulario que devolvió `useForm`.
 * @param path Ruta del array, con puntos, sin índices.
 * @param options `key`: la clave de cada elemento, para filas con su propio `id`.
 * @returns El {@link FieldArray}, con el tipo del elemento sacado de la ruta.
 * @throws {TypeError} Si el formulario no tiene ese campo, si su valor no es un array o si la ruta cruza un índice.
 * @since 1.15.0
 * @example
 * ```html
 * <script lang="ts">
 * import * as v from "valibot";
 * const form = useForm({
 *   schema: v.object({ items: v.pipe(v.array(v.object({ name: v.pipe(v.string(), v.minLength(1, "Escribe un nombre.")) })), v.minLength(1, "Añade al menos un elemento.")) }),
 *   initial: { items: [{ name: "" }] },
 *   submit: (values) => api.orders.post({ body: values }),
 * });
 * const items = useFieldArray(form, "items");
 * </script>
 * <template>
 *   <form on:submit="form.submit" novalidate>
 *     <p if:when="items.error.value">{items.error.value}</p>
 *     <fieldset each:of="items.rows.value" each:as="row" each:key="row.key">
 *       <input model="row.field('name').value" bind="row.field('name').attrs.value">
 *       <p if:when="row.field('name').error.value">{row.field('name').error.value}</p>
 *       <button type="button" on:click="row.remove">Quitar</button>
 *     </fieldset>
 *     <button type="button" on:click="() => items.push({ name: '' })">Añadir</button>
 *   </form>
 * </template>
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework-api.md#filas-de-un-array-usefieldarray
 */
export function useFieldArray<Values, Result, P extends ArrayPaths<Values>>(form: Form<Values, Result>, path: P, options?: { readonly key?: (item: ArrayItem<Values, P>) => string | number }): FieldArray<ArrayItem<Values, P>, RowLevels<P>> {
	return fieldArrayOf<ArrayItem<Values, P>>(form, path, options) as unknown as FieldArray<ArrayItem<Values, P>, RowLevels<P>>
}
