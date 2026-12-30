import type { ReadonlySignal, Signal } from '../../core/reactivity'
import type { FormAction, GeneratedFormActions } from '../../framework'
import type { ValidationIssue } from '../../shared/clients'
import type { FormFlash } from '../../shared/form-flash'
import type { HotStateful } from '../runtime/hot-state'

import { batch, computed, createRoot, currentEffectOwner, effect, findContext, isDevelopment, lensSignal, signal, switchOwner, untrack } from '../../core/reactivity'
import { ClientError, requestApi } from '../../shared/clients'
import { actionPathname, formStateKey, parseFormFlash } from '../../shared/form-flash'
/**
 * `useForm`: render-scoped form state for SSR and hydration. One writable signal per field, client
 * validation with a Standard Schema, the server's `400` issues mapped onto the same fields, a
 * form-level message, `pending`, `dirty`, `reset` and `load`.
 */
import { createBrowserClientOptions } from '../runtime/browser-clients'
import { componentErrorReporter } from '../runtime/component-errors'
import { createDevtoolsFormWatch, devtoolsOutcome } from '../runtime/devtools-forms'
import { formFlashKey } from '../runtime/form-flash'
import { registerHotState } from '../runtime/hot-state'
import { setupPhase, whenMounted } from '../runtime/lifecycle'
import { watchPresses } from '../runtime/presses'
import { findState } from '../runtime/state'
import { useId } from './useId'
import { currentBrowser } from './useStorage'

type SchemaResult<O> = { value: O; issues?: undefined } | { issues: readonly unknown[] }

/** The Standard Schema v1 subset that `useForm` runs in the browser, as Valibot implements it. */
interface FormSchema<I = unknown, O = I> {
	readonly '~standard': {
		readonly version: 1
		readonly validate: (value: unknown) => SchemaResult<O> | Promise<SchemaResult<O>>
		readonly types?: { readonly input: I; readonly output: O } | undefined
	}
}

type SchemaInput<S> = S extends FormSchema<infer I, unknown> ? I : never
type SchemaOutput<S> = S extends FormSchema<unknown, infer O> ? O : never

/**
 * Every key of `T` as a required property. An optional key keeps `undefined` in its type: the
 * key set is not `keyof T` syntactically, so the mapped type does not copy the `?` modifiers.
 */
type Complete<T> = { [K in KeysOf<T>]: T[K] }
type KeysOf<T> = keyof T extends infer K ? K & keyof T : never

type Leaf = string | number | boolean | bigint | symbol | null | undefined | Date | RegExp | ((...args: never[]) => unknown)
type Previous = [never, 0, 1, 2, 3]
/** Field paths joined with `.`, as the server's `issues` name them, down to four levels below the top-level key. */
export type Paths<T, Depth extends number = 4> = [Depth] extends [never] ? never : T extends Leaf ? never : T extends readonly (infer Item)[] ? `${number}` | `${number}.${Paths<NonNullable<Item>, Previous[Depth]>}` : T extends object ? { [K in keyof T & string]-?: K | `${K}.${Paths<NonNullable<T[K]>, Previous[Depth]>}` }[keyof T & string] : never

/** What one segment of a path reaches: an array item for an index, a property otherwise, `undefined` below a missing parent. */
type Step<T, K extends string> = T extends null | undefined ? undefined : T extends readonly (infer Item)[] ? (K extends `${number}` ? Item : never) : K extends keyof T ? T[K] : never

/**
 * The type of the value at `Path` in `T`: `PathValue<{ address: { city: string } }, 'address.city'>`
 * is `string`, and `PathValue<{ items: { price: number }[] }, 'items.0.price'>` is `number`. Below an
 * optional parent it includes `undefined`. `Path` is one of the {@link Paths} of the form.
 */
export type PathValue<T, Path extends string> = Path extends `${infer Head}.${infer Rest}` ? PathValue<Step<T, Head>, Rest> : Step<T, Path>

/** What one segment reaches in a path checked at any depth: only arrays (by index) and objects have children, and an optional parent does not hide its child. */
type Child<T, K extends string> = NonNullable<T> extends infer U ? (U extends Leaf ? never : U extends readonly (infer Item)[] ? (K extends `${number}` ? Item : never) : K extends keyof U ? U[K] : never) : never
type Reach<T, Path extends string> = Path extends `${infer Head}.${infer Rest}` ? Reach<Child<T, Head>, Rest> : Child<T, Path>

/**
 * `Path` itself when it names a field of `T` at any depth, `never` otherwise. It is how `form.field`
 * accepts the paths that go past the four levels of {@link Paths}, such as `'products.0.tiers.1.prices.2'`,
 * without listing them all: the path is read segment by segment instead.
 */
export type DeepPath<T, Path extends string> = [Reach<T, Path>] extends [never] ? never : Path

/**
 * The paths of `T` whose value is an array and which cross no array index: `'items'` and
 * `'order.items'` for `{ order: { items: Item[] } }`, but not `'items.0.tags'`. They are the ones
 * {@link useFieldArray} accepts, down to the same depth as {@link Paths}.
 */
export type ArrayPaths<T, Depth extends number = 4> = [Depth] extends [never] ? never : T extends Leaf ? never : T extends readonly unknown[] ? never : T extends object ? { [K in keyof T & string]-?: ([NonNullable<T[K]>] extends [readonly unknown[]] ? K : never) | `${K}.${ArrayPaths<NonNullable<T[K]>, Previous[Depth]>}` }[keyof T & string] : never

/** The element type of the array at `Path` in `T`. */
export type ArrayItem<T, Path extends string> = NonNullable<PathValue<T, Path>> extends readonly (infer Item)[] ? Item : never

/** The paths inside one array item that {@link FieldRow.field} accepts: properties of the item, not elements of another array. */
export type RowPaths<T, Depth extends number = 3> = [Depth] extends [never] ? never : T extends Leaf ? never : T extends readonly unknown[] ? never : T extends object ? { [K in keyof T & string]-?: K | `${K}.${RowPaths<NonNullable<T[K]>, Previous[Depth]>}` }[keyof T & string] : never

/**
 * How many path segments a row of an array can still add below its own index before the path leaves
 * {@link Paths} (five segments): `3` for a row of a top-level array, `2` for one of `order.items`, `1`
 * for a row of `row.array('items')`, which has room for a leaf and no more.
 */
export type RowLevels<P extends string> = P extends `${string}.${string}.${string}` ? 1 : P extends `${string}.${string}` ? 2 : 3

/** The depth of {@link RowPaths} for a row with `Levels` segments left: the paths of the rows of a field array nested in a row are held to {@link Paths}. */
type RowFieldDepth<Levels extends number> = Levels extends 2 | 3 ? 3 : Levels extends 1 ? 0 : never

/**
 * The array paths inside one array item that {@link FieldRow.array} accepts: properties of the item
 * that hold an array, without crossing another index, whose rows still fit in {@link Paths}. With
 * `Levels` of `3` they are one or two segments (`'items'`, `'address.lines'`); with `2`, one; below
 * that, none (a row of a nested array cannot hold another).
 */
export type RowArrayPaths<T, Levels extends number> = Levels extends 3 ? ArrayPaths<T, 1> : Levels extends 2 ? ArrayPaths<T, 0> : never

/** The `Levels` of the rows of the array that `row.array(Sub)` makes: what the row had, less the segments of `Sub` and the index. */
type NestedLevels<Levels extends number, Sub extends string> = Sub extends `${string}.${string}` ? Previous[Previous[Previous[Levels]]] : Previous[Previous[Levels]]

/**
 * Estado de un formulario que devuelve {@link useForm}. `fields` son señales escribibles, una por
 * campo; las demás propiedades son señales de sólo lectura.
 *
 * @typeParam Values Valores de los campos: la entrada del schema o, sin schema, el tipo de `initial`.
 * @typeParam Result Lo que devuelve `submit` cuando el envío termina bien.
 * @since 1.2.0
 * @example
 * ```html
 * <!-- app/components/NameField.meeko: un campo que recibe el formulario del padre -->
 * <script lang="ts">
 * import type { Form } from "@meekojs/meeko/framework";
 * const props = defineProps<{ form: Form<{ name: string }, unknown> }>();
 * </script>
 * <template>
 *   <input model="props.form.fields.name" bind:aria-invalid="props.form.errors.value.name ? 'true' : null">
 *   <p if="props.form.errors.value.name">{props.form.errors.value.name}</p>
 * </template>
 * ```
 * @see https://meekojs.com/docs/framework#formularios-useform
 */
export interface Form<Values, Result> {
	/** Una señal escribible por campo, con el valor de `initial`; se usa con `model` y `model:value`. */
	readonly fields: { readonly [K in keyof Values]: Signal<Values[K]> }
	/**
	 * Primer mensaje de cada campo con un error, por ruta (`"name"`, `"items.0.name"`): de la
	 * validación del navegador o de los `issues` de un `400` del servidor. Un campo sin error no
	 * tiene clave.
	 */
	readonly errors: ReadonlySignal<{ readonly [P in Paths<Values>]?: string }>
	/**
	 * Mensaje del formulario completo, o `null`: un issue con ruta `""` o de un campo que el
	 * formulario no tiene, o el texto de un error que no es de validación (véase `errorMessage`).
	 */
	readonly error: ReadonlySignal<string | null>
	/** Error original del último envío fallido (también el `ClientError` de un `400`), o `null`. */
	readonly failure: ReadonlySignal<Error | null>
	/**
	 * `true` mientras `trySubmit` está en curso: la validación asíncrona del schema y `submit`. No
	 * cambia al escribir en un campo; para eso, `validating`.
	 */
	readonly pending: ReadonlySignal<boolean>
	/**
	 * `true` si algún campo está `touched`: perdió el foco al menos una vez, o hubo un envío o una
	 * llamada a `validate()`. `reset` y `load` lo borran; `commit` lo conserva.
	 * @since 1.15.0
	 */
	readonly touched: ReadonlySignal<boolean>
	/**
	 * Cuántos envíos llegaron a validar (los que `trySubmit` resuelve como `"skipped"` no cuentan).
	 * Con la flash de un envío nativo (`action`) vale `1`. `reset` y `load` lo ponen a `0`.
	 * @since 1.15.0
	 */
	readonly submitCount: ReadonlySignal<number>
	/**
	 * `true` mientras hay una validación asíncrona en curso: la de un envío, la de la revalidación
	 * al escribir, la de `blur` y la de `validate()`. Con un schema síncrono no llega a valer `true`.
	 * @since 1.15.0
	 */
	readonly validating: ReadonlySignal<boolean>
	/**
	 * `true` mientras se ejecuta `submit` (no la validación): el estado que quiere un botón de envío
	 * para no repetir la petición.
	 * @since 1.15.0
	 */
	readonly submitting: ReadonlySignal<boolean>
	/** `true` cuando el último envío terminó bien; vuelve a `false` al enviar de nuevo y con `reset`. */
	readonly submitted: ReadonlySignal<boolean>
	/** `true` si algún campo difiere (comparando arrays y objetos por contenido) de los valores iniciales. */
	readonly dirty: ReadonlySignal<boolean>
	/**
	 * Envía el formulario: llama a `event.preventDefault()`, valida con el schema, ejecuta `submit`
	 * con su salida (el envío por defecto a `action` manda en cambio la entrada) y lleva los errores a `errors` y `error`. Resuelve con lo que devuelve `submit`,
	 * o con `undefined` si los datos no son válidos, si el envío falla o si ya hay uno en curso (se
	 * ignora). Nunca rechaza. En SSR no hace nada.
	 */
	readonly submit: (event?: Event) => Promise<Result | undefined>
	/**
	 * Vuelve a `initial`, o a `initial` combinado con `values`. Borra los errores y el estado del
	 * último envío. También sirve como handler de `reset` en un `<form>` nativo.
	 */
	readonly reset: { (values?: Partial<Values>): void; (event: Event): void }
	/**
	 * Vuelve a la referencia de `dirty`: `initial`, o lo último que dejaron `load` o `commit`. Es el
	 * «Deshacer» de un formulario de edición, donde `reset` desharía también lo ya guardado. Como
	 * `reset`, borra los errores, `touched` y el estado del último envío, y sirve como handler de
	 * `reset` en un `<form>` nativo.
	 *
	 * @example
	 * ```html
	 * <button type="button" bind:disabled="!form.dirty.value" on:click="form.revert">Deshacer</button>
	 * ```
	 */
	readonly revert: (event?: Event) => void
	/**
	 * Carga valores en los campos (por ejemplo, un registro para editar). Las claves omitidas
	 * conservan su valor actual. Los valores cargados son la nueva referencia de `dirty`, a la que
	 * vuelve `revert`, pero `reset()` siempre vuelve al `initial` declarado. Limpia errores y estado del último envío.
	 */
	readonly load: (values: Partial<Values>) => void
	/**
	 * Envía el formulario como `submit`, pero resuelve con un {@link FormSubmission} que dice cómo
	 * terminó: `{ ok: true, result }`, o `{ ok: false, reason }` con `"invalid"`, `"error"` o
	 * `"skipped"`. Nunca rechaza.
	 * @since 1.5.0
	 */
	readonly trySubmit: (event?: Event) => Promise<FormSubmission<Result>>
	/**
	 * Escribe `values` en sus campos y toma los valores de todos los campos como los nuevos valores
	 * iniciales de `dirty`: `dirty` vuelve a `false`. A diferencia de `reset`, no
	 * borra `submitted`, `errors`, `error` ni `failure`. Sirve tras guardar, para que lo guardado sea
	 * la nueva referencia sin perder el «Guardado».
	 * @since 1.5.0
	 */
	readonly commit: (values?: Partial<Values>) => void
	/**
	 * Las piezas de un campo para cablearlo en un componente propio: su señal, su mensaje, si es
	 * inválido, su `name` y unos `id` estables entre SSR e hidratación (véase {@link FormField}).
	 * Devuelve siempre el mismo objeto para la misma ruta; `useField(form, path)` es la forma que
	 * recomienda la documentación. Desde 1.15 acepta rutas anidadas (`"address.city"`,
	 * `"items.0.name"`): su `value` es una lente sobre la señal de primer nivel.
	 * Las rutas de más de cuatro niveles (una matriz dentro de una lista,
	 * `"products.0.tiers.1.prices.2"`) se comprueban segmento a segmento: una ruta que no existe es un
	 * error de tipos, y el valor tiene el tipo que esa ruta alcanza.
	 * @since 1.5.0
	 */
	readonly field: {
		<P extends Paths<Values>>(path: P): FormField<PathValue<Values, P>>
		<P extends string>(path: DeepPath<Values, P>): FormField<PathValue<Values, P>>
	}
	/**
	 * Valida todo el formulario sin enviarlo: muestra los mensajes del schema, marca todos los campos
	 * `touched` y resuelve con `true` si no queda ningún mensaje (tampoco uno del servidor o de
	 * `setErrors`, que no borra). Sin schema sólo comprueba esos mensajes. En SSR no hace nada y
	 * resuelve con `false`. Nunca rechaza: un schema que lanza llega al observador de errores y
	 * resuelve con `false`.
	 * @since 1.15.0
	 * @example
	 * ```ts
	 * if (await form.validate()) step.value = 2;
	 * ```
	 */
	readonly validate: () => Promise<boolean>
	/**
	 * Sustituye todos los mensajes por estos, como los `issues` de un `400` del servidor: sólo los
	 * borra un cambio del propio campo. Acepta `{ path, message }[]` o `{ [ruta]: mensaje }`. Una
	 * ruta vacía o de un campo que el formulario no tiene va a `error`. Con `[]` o `{}` borra todos
	 * los mensajes. No cambia `failure`.
	 * @since 1.15.0
	 * @example
	 * ```ts
	 * form.setErrors({ email: "Ese correo ya existe.", "": "Revisa los datos." });
	 * form.setErrors([]);
	 * ```
	 */
	readonly setErrors: (issues: readonly ValidationIssue[] | Readonly<Record<string, string>>) => void
	/**
	 * Token CSRF de la sesión para el campo oculto `_csrf` de un formulario nativo, o `undefined`
	 * sin sesión: en SSR, el de la petición; en el navegador, el de la meta `meeko-csrf-token`. Un
	 * envío con JavaScript no lo necesita, porque lo envía en la cabecera.
	 * @since 1.7.0
	 */
	readonly csrfToken: string | undefined
	/**
	 * Atributos para `<form bind="form.formAttrs.value">` de un formulario que funciona también sin
	 * JavaScript. Con `action`: `method: "post"`, `action` (la ruta tal como se declaró) y
	 * `enctype: "multipart/form-data"`, siempre, porque el servidor lee el formulario multipart en
	 * cualquier ruta con `form` y omite los `<input type="file">` vacíos. Con `schema`: `novalidate`,
	 * para que las burbujas nativas del navegador no tapen los mensajes del schema. Sin `action` ni
	 * `schema`, un objeto vacío. Nunca lleva manejadores de eventos: `on:submit` se escribe a mano.
	 * @since 1.15.0
	 * @example
	 * ```html
	 * <form bind="form.formAttrs.value" on:submit="form.submit">
	 *   <input type="hidden" name="_csrf" bind:value="form.csrfToken">
	 * </form>
	 * ```
	 */
	readonly formAttrs: ReadonlySignal<{ readonly method?: 'post'; readonly action?: string; readonly enctype?: 'multipart/form-data'; readonly novalidate?: true }>
}

/**
 * Cómo terminó un envío de {@link Form.trySubmit}:
 *
 * - `{ ok: true, result }`: `submit` terminó bien y devolvió `result`.
 * - `{ ok: false, reason: "invalid" }`: los datos no superaron el schema del navegador, o el
 *   servidor respondió con `issues` (un `400`, o un `ApiError` con `issues`); `errors` y `error`
 *   son los mensajes que muestra el formulario, y `failure`, el `ClientError` del servidor (`null`
 *   si validó el navegador).
 * - `{ ok: false, reason: "error" }`: el envío falló sin `issues`, como un `409` o un fallo de red;
 *   `error` es el texto de `errorMessage` (`null` si un `reset` lo descartó).
 * - `{ ok: false, reason: "skipped" }`: no se envió nada, porque ya había un envío en curso, porque
 *   el script se ejecuta sólo para producir HTML (SSR) o porque un `reset` descartó los valores
 *   mientras el schema validaba.
 *
 * @typeParam Result Lo que devuelve `submit` cuando el envío termina bien.
 * @since 1.5.0
 * @example
 * ```ts
 * async function save(event: SubmitEvent): Promise<void> {
 *   const outcome = await form.trySubmit(event);
 *   if (outcome.ok) lastSaved.value = outcome.result.updatedAt;
 *   else if (outcome.reason === "error") console.warn(outcome.failure);
 * }
 * ```
 */
export type FormSubmission<Result> =
	| {
			/** El envío terminó bien. */
			readonly ok: true
			/** Lo que devolvió `submit`. */
			readonly result: Result
	  }
	| {
			/** El envío no terminó bien. */
			readonly ok: false
			/** Los datos no superaron el schema, o el servidor respondió con `issues`. */
			readonly reason: 'invalid'
			/** Los mensajes por ruta que muestra `form.errors`. */
			readonly errors: Readonly<Record<string, string>>
			/** El mensaje del formulario que muestra `form.error`, o `null`. */
			readonly error: string | null
			/** El `ClientError` del servidor, o `null` si validó el navegador. */
			readonly failure: Error | null
	  }
	| {
			/** El envío no terminó bien. */
			readonly ok: false
			/** El envío falló sin `issues`: un error del servidor o de red. */
			readonly reason: 'error'
			/** El texto de `errorMessage` que muestra `form.error`, o `null` si un `reset` lo descartó. */
			readonly error: string | null
			/** El error original. */
			readonly failure: Error
	  }
	| {
			/** No se envió nada. */
			readonly ok: false
			/** Había un envío en curso, el script sólo producía HTML o un `reset` descartó los valores. */
			readonly reason: 'skipped'
	  }

/**
 * Un campo de un {@link Form}, como lo devuelve `form.field(name)`: lo necesario para que un
 * componente de campo propio enlace su control, su etiqueta y su mensaje sin recibir el formulario
 * entero. `id` y los demás IDs salen de `useId`, así que coinciden entre SSR e hidratación y no se
 * repiten entre formularios.
 *
 * @typeParam Value Tipo del valor del campo.
 * @since 1.5.0
 * @example
 * ```html
 * <!-- app/components/AppField.meeko -->
 * <script lang="ts">
 * import type { FormField } from "@meekojs/meeko/framework";
 * const props = defineProps<{ field: FormField<string>; label: string; type?: string; hint?: string }>();
 * const describedBy = computed(() => [props.hint ? props.field.hintId : "", props.field.describedBy.value ?? ""].filter(Boolean).join(" ") || null);
 * </script>
 * <template>
 *   <label bind:for="props.field.id">{props.label}</label>
 *   <input bind:id="props.field.id" bind:name="props.field.name" bind:type="props.type ?? 'text'" model="props.field.value"
 *     bind:aria-invalid="props.field.invalid.value ? 'true' : null" bind:aria-describedby="describedBy.value">
 *   <p if="props.hint" bind:id="props.field.hintId">{props.hint}</p>
 *   <p if="props.field.error.value" bind:id="props.field.errorId">{props.field.error.value}</p>
 * </template>
 * ```
 * ```html
 * <AppField bind:field="form.field('email')" label="Correo" type="email" />
 * ```
 * @see https://meekojs.com/docs/framework#componentes-de-campo-formfield
 */
export interface FormField<Value> {
	/** Ruta del campo en el formulario (`"email"`, `"address.city"`), para el atributo `name` del control. */
	readonly name: string
	/** ID del control, para su `id` y el `for` de su `<label>`. */
	readonly id: string
	/** ID del mensaje de error (`${id}-error`). */
	readonly errorId: string
	/** ID de un texto de ayuda (`${id}-hint`), para `aria-describedby`. */
	readonly hintId: string
	/**
	 * La misma señal escribible que `form.fields[name]`, para `model`. Con una ruta anidada
	 * (`"address.city"`) es una lente sobre la señal de primer nivel: leerla sólo avisa cuando cambia
	 * ese valor, y escribirla guarda en la señal una copia que duplica sólo los niveles de la ruta.
	 * Un índice de array fuera de rango lanza un `RangeError` en desarrollo y no escribe.
	 */
	readonly value: Signal<Value>
	/** Primer mensaje de error del campo (o de una ruta anidada, como `items.0.name`), o `undefined`. */
	readonly error: ReadonlySignal<string | undefined>
	/** `true` si el campo tiene algún error. */
	readonly invalid: ReadonlySignal<boolean>
	/** `errorId` mientras el campo tiene un error, o `undefined`: el valor de `aria-describedby`. */
	readonly describedBy: ReadonlySignal<string | undefined>
	/**
	 * Todos los mensajes del campo y de sus rutas anidadas (`items.0.name`), en el orden del schema;
	 * `error` es el primero.
	 * @since 1.15.0
	 */
	readonly errors: ReadonlySignal<readonly string[]>
	/**
	 * `true` cuando el control perdió el foco al menos una vez (`blur()`, o el `focusout` automático),
	 * o cuando hubo un envío, `form.validate()` o `validate()`. Una ruta con otras bajo ella lo está si
	 * alguna de ellas lo está. `reset()` y `form.reset()` lo borran.
	 * @since 1.15.0
	 */
	readonly touched: ReadonlySignal<boolean>
	/**
	 * `true` si el valor difiere de su referencia, la misma de `form.dirty` (`initial`, `load` o
	 * `commit`), comparando arrays y objetos por contenido.
	 * @since 1.15.0
	 */
	readonly dirty: ReadonlySignal<boolean>
	/**
	 * `true` mientras una validación asíncrona que incluye este campo está en curso: la de un envío,
	 * la de una revalidación, la de `blur()` o la de `validate()`.
	 * @since 1.15.0
	 */
	readonly validating: ReadonlySignal<boolean>
	/**
	 * Atributos para `bind="campo.attrs.value"`: `id` y `name`, más `aria-invalid="true"` y
	 * `aria-describedby` (el `errorId`) mientras el campo tiene un error; sin error, esas dos claves no
	 * existen. Nunca lleva manejadores de eventos (`bind` rechaza las claves `on*`): la pérdida de foco
	 * llega por el `focusout` automático, que reconoce el `id`.
	 * @since 1.15.0
	 */
	readonly attrs: ReadonlySignal<{ readonly id: string; readonly name: string; readonly 'aria-invalid'?: 'true'; readonly 'aria-describedby'?: string }>
	/**
	 * Los atributos de una opción de un grupo de radios: el mismo `name`, `value` como texto y un `id`
	 * propio, `${id}__${valor}` (con el valor reducido a letras, números y `-`), que el `focusout`
	 * automático reconoce como del campo. Con un error añade `aria-invalid="true"`. Léelo dentro de la
	 * plantilla para que siga al error.
	 * @since 1.15.0
	 */
	readonly optionAttrs: (value: string | number | boolean) => { readonly id: string; readonly name: string; readonly value: string; readonly 'aria-invalid'?: 'true' }
	/**
	 * Marca el campo `touched` y, con `validateOn: 'blur'` o `'change'`, lo valida y muestra sus
	 * mensajes. Con `'submit'` sólo lo marca. Lo llama el `focusout` automático; sirve para un
	 * `on:blur` en un control sin el `id` del campo. Actúa al momento: sólo el automático espera a
	 * que termine la pulsación que se llevó el foco.
	 * @since 1.15.0
	 */
	readonly blur: () => void
	/**
	 * Valida este campo ahora, como al salir de él, muestra sus mensajes y lo marca `touched`.
	 * Resuelve con `true` si no queda ningún mensaje del campo (tampoco uno del servidor o de
	 * `setError`). En SSR no hace nada y resuelve con `false`.
	 * @since 1.15.0
	 */
	readonly validate: () => Promise<boolean>
	/**
	 * Devuelve el campo a su valor de referencia y borra sus mensajes (también los del servidor) y
	 * `touched`.
	 * @since 1.15.0
	 */
	readonly reset: () => void
	/**
	 * Pone un mensaje en el campo, o con `undefined` borra los suyos. Se comporta como uno del
	 * servidor: sólo lo quita un cambio del propio campo (ni `blur()` ni `validate()` lo borran).
	 * @since 1.15.0
	 * @example
	 * ```ts
	 * useField(form, "email").setError("Ese correo ya está en uso.");
	 * ```
	 */
	readonly setError: (message?: string) => void
}

/**
 * Una fila de un {@link FieldArray}: un objeto estable por clave, que sigue a su fila cuando se
 * mueve en el array. Sus campos (`field(sub)`) llevan mensajes, `touched` y `dirty` de esa fila, y
 * se liberan cuando la fila se quita.
 *
 * @typeParam Item Tipo del elemento del array.
 * @typeParam Levels Cuántos segmentos de ruta caben aún bajo la fila sin salir de {@link Paths}; lo calcula `useFieldArray`.
 * @since 1.15.0
 * @example
 * ```html
 * <fieldset each:of="items.rows.value" each:as="row" each:key="row.key">
 *   <input model="row.field('name').value" bind="row.field('name').attrs.value">
 *   <button type="button" on:click="row.remove">Quitar</button>
 * </fieldset>
 * ```
 */
export interface FieldRow<Item, Levels extends number = 3> {
	/** Clave estable de la fila: `r0`, `r1`… o, con la opción `key` del array, la del elemento. Para `each:key`. */
	readonly key: string
	/** Posición actual de la fila en el array: cambia al mover, insertar o quitar otras filas. */
	readonly index: ReadonlySignal<number>
	/** Lente del elemento (una señal escribible, para `model`): lee y escribe el elemento que ocupa la fila ahora. */
	readonly value: Signal<Item>
	/**
	 * El {@link FormField} de una subruta del elemento (`'name'`, `'address.city'`; para un array
	 * dentro de la fila, {@link FieldRow.array}). Devuelve siempre el mismo objeto para la misma fila y
	 * subruta. Su `id` es estable al reordenar (`<formId>-<array>-_R<clave>-<subruta>`), su `name` lleva
	 * el índice (`items.0.name`) y cambia con él (léelo dentro de la plantilla, o con `attrs`, para que
	 * lo siga), y sus mensajes, `touched` y `dirty` son los de la fila. `dirty` compara con la fila de
	 * la misma clave en la referencia. Tras quitar la fila, el campo ya no escribe ni se actualiza.
	 */
	readonly field: <S extends RowPaths<Item, RowFieldDepth<Levels>>>(sub: S) => FormField<PathValue<Item, S>>
	/**
	 * El {@link FieldArray} de un array dentro del elemento (`'items'`, `'address.lines'`), con las
	 * mismas operaciones y garantías que {@link useFieldArray}: devuelve siempre el mismo objeto para la
	 * misma fila y subruta, y sus filas llevan claves `r0`, `r1`… propias, iguales en SSR y al
	 * hidratar (o las de `options.key`). El array pertenece a la fila: cuando ésta se mueve, se lleva
	 * el array, sus filas y todo su estado; cuando se quita, se liberan. Los `id` de sus campos son
	 * `<formId>-<array>-_R<clave>-<subruta>-_R<clave hija>-<campo>`, y los `name` llevan los dos
	 * índices (`sections.0.items.2.name`). La profundidad es la de {@link Paths}: un array dentro de
	 * una fila de primer nivel y un campo corto en sus filas (`row.array('items')`, y de ahí
	 * `child.field('name')`); un array más hondo es un error de tipos. Una subruta que no es un array,
	 * o que cruza un índice, lanza un `TypeError`.
	 *
	 * @since 1.15.0
	 */
	readonly array: <S extends RowArrayPaths<Item, Levels>>(sub: S, options?: { readonly key?: (item: ArrayItem<Item, S>) => string | number }) => FieldArray<ArrayItem<Item, S>, NestedLevels<Levels, S>>
	/** Quita esta fila del array (como `remove(index)`, pero siguiéndola aunque se haya movido). */
	readonly remove: () => void
	/** Primer mensaje de la fila o de cualquiera de sus campos (también uno de un `v.check` sobre el elemento), o `undefined`. */
	readonly error: ReadonlySignal<string | undefined>
	/** Todos los mensajes de la fila y de lo que hay bajo ella. */
	readonly errors: ReadonlySignal<readonly string[]>
	/** `true` si algún campo de la fila está `touched`. */
	readonly touched: ReadonlySignal<boolean>
	/** `true` si la fila difiere de la fila de la misma clave en la referencia (una fila nueva lo está). */
	readonly dirty: ReadonlySignal<boolean>
}

/**
 * Un array de filas de un {@link Form}, como lo devuelve {@link useFieldArray} (o, dentro de una
 * fila, {@link FieldRow.array}): sus operaciones (`push`, `remove`, `move`…) y las filas estables que
 * se pintan con `each`. Cada operación escribe un array nuevo y lleva con cada fila sus mensajes
 * (del schema y del servidor), `touched` y `dirty`.
 *
 * @typeParam Item Tipo del elemento del array.
 * @typeParam Levels Cuántos segmentos de ruta caben aún bajo cada fila sin salir de {@link Paths}; lo calcula `useFieldArray`.
 * @since 1.15.0
 * @example
 * ```ts
 * const items = useFieldArray(form, "items");
 * items.push({ name: "" });
 * items.move(0, items.length.value - 1);
 * items.remove(1);
 * ```
 */
export interface FieldArray<Item, Levels extends number = 3> {
	/** Las filas actuales, para `each:of="items.rows.value" each:key="row.key"`. */
	readonly rows: ReadonlySignal<readonly FieldRow<Item, Levels>[]>
	/** Número de filas. */
	readonly length: ReadonlySignal<number>
	/** Añade un elemento al final. */
	readonly push: (item: Item) => void
	/** Añade un elemento al principio. */
	readonly prepend: (item: Item) => void
	/** Inserta un elemento en `index` (de `0` a `length`). Un índice fuera de rango lanza un `RangeError` en desarrollo y no hace nada. */
	readonly insert: (index: number, item: Item) => void
	/** Quita la fila de `index`, o las de varios índices. Un índice fuera de rango lanza un `RangeError` en desarrollo y se ignora. */
	readonly remove: (index: number | readonly number[]) => void
	/** Mueve la fila de `from` para que quede en `to`. */
	readonly move: (from: number, to: number) => void
	/** Intercambia las filas de `a` y `b`. */
	readonly swap: (a: number, b: number) => void
	/** Sustituye el elemento de `index`: la fila conserva su clave, y sus mensajes se vuelven a validar si cambió su valor. */
	readonly update: (index: number, item: Item) => void
	/** Sustituye todos los elementos. Sin la opción `key`, todas las filas son nuevas; con ella, siguen siendo las de su clave. */
	readonly replace: (items: readonly Item[]) => void
	/** Primer mensaje que lleva la ruta del propio array (como «al menos un elemento»), o `undefined`. */
	readonly error: ReadonlySignal<string | undefined>
	/** Todos los mensajes cuya ruta es exactamente la del array; los de sus filas son de cada fila. */
	readonly errors: ReadonlySignal<readonly string[]>
	/** `true` si el array, o algún campo de una fila, está `touched`. */
	readonly touched: ReadonlySignal<boolean>
	/** `true` si el array difiere de su referencia: también cuando sólo cambió el orden. */
	readonly dirty: ReadonlySignal<boolean>
}

/** Lo que comparten las opciones con `submit` propio y las que lo omiten, sin `submit` ni `action`. */
/** When a field shows the messages of the schema that it does not have yet. */
type ValidateMode = 'submit' | 'blur' | 'change'

interface FormBaseOptions<Values, Result> {
	/** Valor inicial de cada campo. Con schema, uno por cada clave de su entrada. */
	readonly initial: Values
	/**
	 * Texto de `error` para un fallo sin issues de validación, como un `ClientError` `409` o un fallo
	 * de red. Por defecto, su `message` (el `code` en un `ClientError`).
	 */
	readonly errorMessage?: (failure: unknown) => string
	/**
	 * Se ejecuta tras un envío correcto, con `submitted` ya en `true`, con el resultado y el propio
	 * formulario: por ejemplo, `(saved, form) => form.commit({ name: saved.name })`. Un error que
	 * lance llega al observador de errores del componente y no cambia el resultado del envío.
	 * @since 1.5.0
	 */
	readonly onSuccess?: (result: Result, form: Form<Values, Result>) => void
	/**
	 * Con `true`, tras un envío con errores en los campos (del schema o del servidor), mueve el foco
	 * al primer control inválido del `<form>` del evento, una vez pintados los mensajes. Busca, en el
	 * orden del documento, un control cuyo `name` o cuyo `id` (de `form.field`) sea el de un campo con
	 * error, o con `aria-invalid="true"`. Sin evento, lo busca en todo el documento.
	 * @since 1.5.0
	 */
	readonly focusInvalid?: boolean
	/**
	 * Cuándo muestra el navegador los mensajes del schema de un campo que aún no tiene ninguno:
	 *
	 * - `'submit'` (por defecto): nunca antes del primer envío.
	 * - `'blur'`: al salir del campo (`blur()`, también el `focusout` automático, que al salir
	 *   apretando el puntero espera al `click` o a soltar, para que lo pulsado no se mueva antes).
	 * - `'change'`: en cada cambio de un campo ya `touched`; al salir de uno nuevo, igual que `'blur'`.
	 *
	 * En los tres modos, un campo que ya muestra un error se revalida en cada cambio, y los demás
	 * campos con errores del schema también. Un mensaje del servidor, de `setError` o de `setErrors`
	 * sólo lo quita un cambio de su campo.
	 * @since 1.15.0
	 */
	readonly validateOn?: ValidateMode
	/**
	 * El `validateOn` de campos concretos, por ruta (`'email'`, `'address.city'`, `'items'`). Un campo
	 * usa el modo de su ruta o, si no tiene, el del antecesor configurado más cercano, y sin ninguno
	 * `validateOn`: `{ items: 'change' }` vale para todas las filas `items.N.x`, también tras
	 * `move`, porque cada fila se resuelve por su índice actual, y `{ 'items.0.name': 'blur' }`
	 * gana sobre `items` en esa ruta. Sólo acepta rutas del formulario. Sin esta opción, `validateOn`
	 * se aplica a todos los campos, como hasta ahora.
	 * @since 1.15.0
	 * @example
	 * ```ts
	 * const form = useForm({
	 *   schema,
	 *   initial: { email: '', password: '', items: [{ name: '' }] },
	 *   submit,
	 *   validateOn: 'submit',
	 *   fieldValidateOn: { email: 'blur', items: 'change' },
	 * })
	 * ```
	 */
	readonly fieldValidateOn?: { readonly [P in Paths<Values>]?: ValidateMode }
}

interface FormOptions<Values, Output, Result> extends FormBaseOptions<Values, Result> {
	/**
	 * Envía los datos válidos (la salida del schema) y devuelve el resultado, o rechaza. Aunque haya
	 * `action`, un `submit` propio recibe siempre la salida: sólo el envío por defecto manda la entrada.
	 */
	readonly submit: (values: Output) => Result | PromiseLike<Result>
	/**
	 * Ruta del endpoint de API con `form` al que el `<form method="post">` se envía sin JavaScript,
	 * como `"/api/feedback"`. Cuando el navegador vuelve de ese envío, el SSR pinta su resultado:
	 * `errors`, `error` y `failure` de un error, o `submitted` de un envío correcto, y los valores de
	 * los campos que el endpoint lista en `form.echo` (por defecto ninguno: los demás campos parten
	 * de `initial`), convertidos como al validar, con `false` en una casilla que llegó sin marcar y
	 * `[]` en una lista sin nada elegido. Lo mismo vuelve en una casilla o lista que el formulario no
	 * pinta o que está `disabled`, porque un envío nativo no las distingue. La hidratación los conserva. Desde 1.15 se tipa con las rutas de API que
	 * declaran `form` ({@link FormAction}): el editor la completa y `meeko check` rechaza una ruta
	 * que no existe o que no acepta formularios nativos.
	 * @since 1.7.0
	 */
	readonly action?: FormAction
}

/** Las opciones de un formulario con `action` y sin `submit`, que envía la ruta por defecto. */
interface ActionFormOptions<Values, Action extends FormAction> extends FormBaseOptions<Values, DefaultResult<Action>> {
	/**
	 * Ruta del endpoint de API con `form`, como en un formulario con `submit`. Sin `submit`, también
	 * es adonde el envío con JavaScript manda `POST` con los valores de los campos tal como están
	 * (la entrada del schema, sin sus `transform`, recortes ni valores por defecto) como cuerpo JSON
	 * y la cabecera CSRF; el resultado se tipa con el de esa ruta. El navegador valida con el schema
	 * sólo para mostrar los errores: la ruta lo ejecuta de nuevo con el mismo `body` y es quien
	 * transforma, una sola vez. Viajan todos los campos de `initial`, también los que el schema
	 * descarta de su salida: un `body` estricto los rechaza. Desde 2.0, un campo obligatorio del
	 * `body` que el formulario no tiene, o con otro tipo, es un error de tipos. Una ruta con `contentType: "response"`
	 * exige `submit`, que recibe la salida del schema.
	 * @since 1.7.0
	 */
	readonly action: Action
	/** Se omite: el envío por defecto es un `POST` JSON a `action` con los valores de los campos. Desde 1.15. */
	readonly submit?: undefined
}

/** A route of `GeneratedFormActions` with each `[param]` or `[...rest]` as `${string}`. */
type ActionPattern<K extends string> = K extends `${infer Head}[${string}]${infer Tail}` ? `${Head}${string}${ActionPattern<Tail>}` : K
/** The generated routes that the concrete `action` (with or without a query) matches. */
type MatchingRoutes<A extends string> = { [K in keyof GeneratedFormActions & string]: A extends ActionPattern<K> | `${ActionPattern<K>}?${string}` ? K : never }[keyof GeneratedFormActions & string]
type StaticRoute<K> = K extends `${string}[${string}` ? never : K
/** The route an `action` stands for: a static one wins over a dynamic one that also matches. */
type RouteOf<A> = A extends string ? ([StaticRoute<MatchingRoutes<A>>] extends [never] ? MatchingRoutes<A> : StaticRoute<MatchingRoutes<A>>) : never
type RouteResult<K> = K extends keyof GeneratedFormActions ? (GeneratedFormActions[K] extends { readonly result: infer R } ? R : unknown) : never
/** What the default `submit` resolves with: the `result` of the route the `action` matches. */
type DefaultResult<A> = [keyof GeneratedFormActions] extends [never] ? unknown : [RouteOf<A>] extends [never] ? unknown : RouteResult<RouteOf<A>>
/** Whether the route answers with a `Response`, which the default `submit` (it reads JSON) cannot return. */
type ReturnsResponse<A> = [keyof GeneratedFormActions] extends [never] ? false : 0 extends 1 & DefaultResult<A> ? false : [Extract<DefaultResult<A>, Response>] extends [never] ? false : true
/** A route that answers with a `Response` makes `submit` mandatory: it becomes a required `never`. */
type DefaultSubmitGuard<A> = ReturnsResponse<A> extends true ? { readonly submit: never } : unknown

/** The options of any overload, as the implementation reads them. */
type AnyFormOptions = Omit<FormOptions<Record<string, unknown>, unknown, unknown>, 'submit' | 'action'> & { readonly submit?: ((values: unknown) => unknown) | undefined; readonly action?: string | undefined; readonly schema?: FormSchema | undefined }

type IsAny<T> = 0 extends 1 & T ? true : false
/** The `body` input of the route the `action` matches; `unknown` without generated types or without a body. */
type ActionBody<A> = RouteOf<A> extends infer K extends keyof GeneratedFormActions ? (GeneratedFormActions[K] extends { readonly body: infer B } ? (B extends object ? B : unknown) : unknown) : unknown
/** How a value travels in the JSON body. */
type Sent<T> = T extends Date ? string : T
/** Whether the input `V` that a schema declares may be sent as `B`. */
type InputFits<V, B> = IsAny<V> extends true ? true : [V] extends [B] ? true : [Sent<V>] extends [B] ? true : false
/**
 * Whether a field that starts with a `V` may be sent as `B`. The type of an initial value says less
 * than a schema: a `null` that the user replaces and a `''` for one of several literals are fine.
 */
type InitialFits<V, B> = InputFits<NonNullable<V>, B> extends true ? true : [NonNullable<B>] extends [string | number | boolean | bigint] ? ([NonNullable<B>] extends [V] ? true : false) : NonNullable<V> extends readonly (infer Item)[] ? (NonNullable<B> extends readonly (infer Expected)[] ? InitialFits<Item, Expected> : false) : NonNullable<V> extends object ? ([MismatchedFields<NonNullable<V>, NonNullable<B>, false>] extends [never] ? true : false) : false
/**
 * The fields of the body `B` that a form with the values `V` lacks or fills with another type. A
 * field that only the form has is fine: its interface may need it, and only a strict body rejects it.
 */
type MissingFields<V, B, Declared extends boolean> = { [K in keyof B]-?: string extends K ? never : K extends keyof V ? ((Declared extends true ? InputFits<V[K], B[K]> : InitialFits<V[K], B[K]>) extends true ? never : K) : undefined extends B[K] ? never : K }[keyof B]
/** {@link MissingFields}, or none when one member of a union body takes the form. */
type MismatchedFields<V, B, Declared extends boolean> = true extends (B extends object ? ([MissingFields<V, B, Declared>] extends [never] ? true : false) : true) ? never : B extends object ? MissingFields<V, B, Declared> : never
/** Names, in the type error of `action`, the fields whose value its route does not take from this form. */
interface FieldsNotAcceptedByAction<Fields> {
	readonly fields: Fields
}
type BodyGuard<V, A, Declared extends boolean> = IsAny<V> extends true ? unknown : unknown extends ActionBody<A> ? unknown : [MismatchedFields<V, ActionBody<A>, Declared>] extends [never] ? unknown : { readonly action: FieldsNotAcceptedByAction<`${MismatchedFields<V, ActionBody<A>, Declared> & string}`> }
/** Without `submit`, what the form sends is the body of the route: a mismatch is an error of `action`. */
type ActionBodyGuard<S, Values, A> = S extends FormSchema ? BodyGuard<SchemaInput<S>, A, true> : BodyGuard<Values, A, false>
/** The values of a form without `submit`: the input of its schema or, without one, `initial`. */
type ActionValues<S, Values> = S extends FormSchema ? Complete<SchemaInput<S>> : Values

/**
 * Crea el estado de un formulario: una señal por campo para `model`, validación con un Standard
 * Schema (Valibot) al enviar, los `issues` de un `400` del servidor llevados a cada campo, un
 * mensaje del formulario, `pending`, `submitted`, `dirty`, `reset` y `load`. Se autoimporta en los `.meeko`.
 *
 * Tras un error, un campo se vuelve a validar cada vez que cambia, y su mensaje desaparece en cuanto
 * es válido. Desde `1.5`, cualquier cambio vuelve a validar también los demás campos que ya muestran
 * un error del schema, así que una confirmación (`v.forward(v.partialCheck(...))`) se corrige al
 * cambiar la contraseña. Un fallo que no es un `ClientError` (un error de red o de su `submit`) también llega al
 * observador de errores del componente (`provideErrorHandler` u `onError`) con la fuente `"event"`.
 * Los campos son estado del componente que no viaja en el payload: el navegador los crea de nuevo
 * con `initial`, así que `initial` debe depender sólo de props, datos de la ruta y estado.
 *
 * Desde `1.15`, `validateOn` elige cuándo aparecen los mensajes de un campo que aún no tiene
 * ninguno (`'submit'`, `'blur'` o `'change'`) y `useField(form, name)` da el estado de cada campo
 * (`touched`, `dirty`, `errors`, `attrs`…); `fieldValidateOn` lo cambia en campos concretos por ruta.
 * Mientras el componente que llamó a `useForm` está
 * montado, el navegador marca `touched` al perder el foco un control cuyo `id` es el de un campo.
 *
 * @param options `schema` (opcional), `initial`, `submit` y, opcionales, `errorMessage`, `onSuccess`, `focusInvalid`, `action`, `validateOn` y `fieldValidateOn`.
 * @returns El {@link Form}, con los tipos de los campos tomados de la entrada del schema y los
 * valores de `submit`, de su salida.
 * @since 1.2.0
 * @example
 * ```html
 * <script lang="ts">
 * import * as v from "valibot";
 * const categoryInput = v.object({ name: v.pipe(v.string(), v.trim(), v.minLength(1, "Escribe un nombre.")) });
 * const form = useForm({
 *   schema: categoryInput,
 *   initial: { name: "" },
 *   submit: (values) => api.menu.categories.post({ body: values }),
 * });
 * </script>
 * <template>
 *   <form on:submit="form.submit">
 *     <p if="form.error.value" role="alert">{form.error.value}</p>
 *     <input model="form.fields.name">
 *     <p if="form.errors.value.name">{form.errors.value.name}</p>
 *     <button bind:disabled="form.pending.value">Guardar</button>
 *   </form>
 * </template>
 * ```
 * @see https://meekojs.com/docs/framework#formularios-useform
 */
export function useForm<S extends FormSchema<object, unknown>, Result = unknown>(
	options: FormOptions<Complete<SchemaInput<S>>, SchemaOutput<S>, Result> & {
		/** Standard Schema que valida los campos antes de `submit`, como un `v.object(...)` de Valibot. */
		readonly schema: S
	},
): Form<Complete<SchemaInput<S>>, Result>
/**
 * Crea el estado de un formulario sin schema: los campos y los valores de `submit` tienen el tipo
 * de `initial`, y sólo el servidor valida. Sus `issues` llegan igualmente a `errors`.
 *
 * @param options `initial`, `submit` y, opcionales, `errorMessage`, `onSuccess`, `focusInvalid`, `validateOn` y `fieldValidateOn`.
 * @returns El {@link Form}.
 * @since 1.2.0
 * @example
 * ```ts
 * const form = useForm({
 *   initial: { email: "", password: "" },
 *   submit: (values) => api.session.post({ body: values }),
 *   errorMessage: (failure) => failure instanceof ClientError && failure.code === "INVALID_CREDENTIALS"
 *     ? "El correo o la contraseña no coinciden."
 *     : "No se pudo conectar. Inténtalo de nuevo.",
 * });
 * ```
 */
export function useForm<Values extends object, Result = unknown>(options: FormOptions<Values, Values, Result> & { readonly schema?: undefined }): Form<Values, Result>
/**
 * Crea el estado de un formulario que no escribe `submit`: con `action`, el envío por defecto
 * valida con el `schema`, si lo hay, en el navegador (para mostrar los errores) y manda la entrada,
 * los valores de los campos sin transformar, como cuerpo JSON de un `POST` a esa ruta, con la
 * cabecera CSRF; la ruta ejecuta su schema, así que un `transform` se aplica una sola vez, en el
 * servidor. Sin `schema`, sólo valida el servidor. Lleva a los campos los `issues` de su `400`. El tipo del resultado sale de la ruta que `action`
 * nombra en `GeneratedFormActions`; `unknown` sin tipos generados. Una ruta con
 * `contentType: "response"` exige `submit`, porque el envío por defecto sólo lee JSON.
 *
 * Desde `2.0`, el editor, `meeko check` y `meeko build` comparan la entrada del formulario (la del
 * `schema` o, sin él, `initial`) con el `body` de la ruta: un campo obligatorio que falta o con otro
 * tipo es un error de `action` que nombra los campos. Un campo que sólo tiene el formulario se acepta,
 * porque puede ser de la interfaz: si el `body` es estricto, la ruta lo rechaza al enviar.
 *
 * @param options `initial`, `action` y, opcionales, `schema`, `errorMessage`, `onSuccess`, `focusInvalid`, `validateOn` y `fieldValidateOn`.
 * @returns El {@link Form}; con `schema` o `action`, su `formAttrs` sirve para `<form bind="form.formAttrs.value">`.
 * @since 1.15.0
 * @example
 * ```html
 * <script lang="ts">
 * const form = useForm({ schema: feedbackInput, initial: { comment: "" }, action: "/api/feedback" });
 * </script>
 * <template>
 *   <form bind="form.formAttrs.value" on:submit="form.submit">
 *     <input type="hidden" name="_csrf" bind:value="form.csrfToken">
 *     <input name="comment" model="form.fields.comment">
 *   </form>
 * </template>
 * ```
 */
export function useForm<Action extends FormAction, S extends FormSchema<object, unknown> | undefined = undefined, Values extends object = object>(
	options: ActionFormOptions<ActionValues<S, Values>, Action> &
		DefaultSubmitGuard<Action> &
		ActionBodyGuard<S, Values, Action> & {
			/** Standard Schema que valida los campos antes del envío, como un `v.object(...)` de Valibot. */
			readonly schema?: S
		},
): Form<ActionValues<S, Values>, DefaultResult<Action>>
export function useForm(declared: object): Form<Record<string, unknown>, unknown> {
	const options = declared as AnyFormOptions
	const { schema, initial } = options
	// Meeko DevTools follows the form in development only. `import.meta.env?.DEV` is the exact text a
	// bundler replaces, so a production build drops the watch, every `watch?.` call and its module.
	const watch = ((import.meta as { env?: { DEV?: boolean } }).env?.DEV ?? isDevelopment()) ? createDevtoolsFormWatch() : undefined
	const validateOn = options.validateOn ?? 'submit'
	// The configured mode of each path of `fieldValidateOn`; anything else is not a mode.
	const fieldModes = new Map<string, ValidateMode>()
	for (const [path, mode] of Object.entries(options.fieldValidateOn ?? {})) if (mode === 'submit' || mode === 'blur' || mode === 'change') fieldModes.set(path, mode)
	/** The mode of `path`: its own, else its nearest configured ancestor's, else `validateOn`. */
	const modeOf = (path: string): ValidateMode => {
		if (fieldModes.size === 0) return validateOn
		for (let end = path.length; end > 0; end = path.lastIndexOf('.', end - 1)) {
			const mode = fieldModes.get(path.slice(0, end))
			if (mode !== undefined) return mode
		}
		return validateOn
	}
	const keys = Object.keys(initial)
	// The outcome of a native submission of this form, when the browser came back from one.
	const native = nativeForm(options.action)
	const flash = native.flash
	const fields: Record<string, Signal<unknown>> = Object.create(null)
	for (const key of keys) fields[key] = signal(flash ? echoedField(flash, key, initial[key]) : initial[key])
	// Keep the declared defaults independent of loaded values and saved edits.
	const origin = copyValues(initial)
	const baseline = signal<Record<string, unknown>>(copyValues(initial))
	// Every message by path; `errors` shows the first of each.
	const store = signal<Messages>(noMessages)
	const errors = computed(() => firstMessages(store.value))
	const error = signal<string | null>(null)
	const failure = signal<Error | null>(null)
	const pending = signal(false)
	const submitting = signal(false)
	const submitted = signal(false)
	const submitCount = signal(0)
	// Which paths the user left (or tried to submit): browser state, never part of the payload.
	const touchedPaths = signal<ReadonlySet<string>>(noPaths)
	// Each touched path with its ancestors: a field is touched if it or a path under it is.
	const touchedReach = computed(() => {
		const reach = new Set<string>()
		for (const path of touchedPaths.value) for (let end = path.length; end > 0; end = path.lastIndexOf('.', end - 1)) reach.add(path.slice(0, end))
		return reach
	})
	const touched = computed(() => touchedPaths.value.size > 0)
	// The asynchronous validations in flight and the fields each one covers.
	const runs = signal<readonly ValidationRun[]>([])
	const validating = computed(() => runs.value.length > 0)
	const dirty = computed(() => {
		const base = baseline.value
		return keys.some((key) => !sameValue(fields[key]!.value, base[key]))
	})
	const report = componentErrorReporter('event')
	const fieldSet = new Set(keys)
	// In a component script, the same ID in SSR and hydration; the fields' IDs derive from it.
	const formId = useId()
	let running = false
	// A submission or a reset makes the results of earlier validations and submissions stale.
	let epoch = 0
	// Only the latest revalidation applies; it covers every field changed since the last one applied.
	let revision = 0
	// The paths whose own value changed since the last validation applied: a path that shows a
	// message (or is touched, in a path with the `'change'` mode) joins it when its value differs, not
	// when only a sibling under the same top-level key did.
	const changed = new Set<string>()
	// Paths left since the last validation applied: it refreshes their schema messages only.
	const blurred = new Set<string>()
	// Paths whose message came from the server: no browser rule of another field can clear them.
	const serverPaths = new Set<string>()
	// Whether `error` holds a message of the browser schema, which a later revalidation may update.
	let schemaFormError = false

	const values = (): Record<string, unknown> =>
		untrack(() => {
			const result: Record<string, unknown> = {}
			for (const key of keys) result[key] = fields[key]!.value
			return result
		})

	/** Path messages by field, and the form-level message for `""` and paths outside the form. */
	const sortIssues = (issues: readonly ValidationIssue[]): { byPath: Record<string, string[]>; form: string | null } => {
		const byPath: Record<string, string[]> = Object.create(null)
		let form: string | null = null
		for (const issue of issues) {
			if (issue.path !== '' && fieldSet.has(rootOf(issue.path))) {
				if (Object.hasOwn(byPath, issue.path)) byPath[issue.path]!.push(issue.message)
				else byPath[issue.path] = [issue.message]
			} else {
				form ??= issue.message
			}
		}
		return { byPath, form }
	}

	/** Shows a failed submission; true when it carried validation issues. */
	const showFailure = (cause: unknown): boolean => {
		const issues = issuesOf(cause)
		if (issues?.length) {
			const sorted = sortIssues(issues)
			serverPaths.clear()
			for (const path of Object.keys(sorted.byPath)) serverPaths.add(path)
			schemaFormError = false
			batch(() => {
				store.value = Object.freeze(sorted.byPath)
				error.value = sorted.form
				failure.value = toError(cause)
			})
			return true
		}
		let message: string
		try {
			message = options.errorMessage ? options.errorMessage(cause) : messageOf(cause)
		} catch (messageError) {
			report(messageError)
			message = messageOf(cause)
		}
		schemaFormError = false
		batch(() => {
			error.value = message
			failure.value = toError(cause)
		})
		// A server's public error is an expected answer; anything else must not go unnoticed.
		if (!isClientError(cause)) report(cause)
		return false
	}

	/** The paths, other than the changed ones, that show a browser message their rules may update. */
	const dependentsNow = (): Set<string> => {
		const dependents = new Set<string>()
		if (schema) for (const path of Object.keys(untrack(() => store.value))) if (!serverPaths.has(path) && !changed.has(path)) dependents.add(path)
		return dependents
	}

	const beginRun = (all: boolean, covered: ReadonlySet<string>): ValidationRun => {
		const entry: ValidationRun = { all, fields: covered }
		runs.value = [...untrack(() => runs.value), entry]
		return entry
	}

	const endRun = (entry: ValidationRun): void => {
		runs.value = untrack(() => runs.value).filter((candidate) => candidate !== entry)
	}

	/**
	 * Runs the schema on the whole form and applies the messages of the paths it covers: the changed
	 * ones (`changed`, exactly: a message from the server does not survive its own path changing,
	 * and a changed top-level key also shows what the schema now finds under it), the dependents of
	 * the ones that show an error, and the ones left or asked for (`soft`, each with the paths under
	 * it, and which keep a server message). Only the latest run applies; every one settles with the issues it saw, or
	 * `undefined` if the schema threw.
	 */
	const execute = (extra: { readonly soft?: Iterable<string>; readonly everything?: boolean }): Settled | Promise<Settled> => {
		const started = epoch
		const latest = ++revision
		const dependents = dependentsNow()
		const soft = new Set(extra.soft)
		if (extra.everything) for (const key of keys) soft.add(key)
		const formMessage = schema !== undefined && (schemaFormError || (extra.everything === true && untrack(() => error.value) === null))
		const apply = (issues: readonly ValidationIssue[]): Settled => {
			if (started !== epoch || latest !== revision) return { issues }
			const sorted = sortIssues(issues)
			const own = new Set(changed)
			changed.clear()
			for (const key of blurred) soft.add(key)
			blurred.clear()
			const replaced = (path: string): boolean => own.has(path) || ((covered(dependents, path) || covered(soft, path)) && !serverPaths.has(path))
			const next: Record<string, readonly string[]> = Object.create(null)
			for (const [path, messages] of Object.entries(store.value)) {
				if (replaced(path)) serverPaths.delete(path)
				else next[path] = messages
			}
			for (const [path, messages] of Object.entries(sorted.byPath)) {
				if ((own.has(path) || own.has(rootOf(path)) || covered(dependents, path) || covered(soft, path)) && !Object.hasOwn(next, path)) next[path] = messages
			}
			batch(() => {
				store.value = Object.freeze(next)
				if (formMessage && (schemaFormError || (extra.everything === true && error.value === null))) {
					error.value = sorted.form
					schemaFormError = sorted.form !== null
				}
			})
			return { issues }
		}
		if (!schema) return apply([])
		let result: SchemaResult<unknown> | Promise<SchemaResult<unknown>>
		try {
			result = schema['~standard'].validate(values())
		} catch (validationError) {
			report(validationError)
			return { issues: undefined }
		}
		if (!isThenable(result)) return apply(publicIssues(result.issues))
		const entry = beginRun(extra.everything === true, new Set([...changed, ...blurred, ...soft, ...dependents]))
		return result.then(
			(settled) => {
				endRun(entry)
				return apply(publicIssues(settled.issues))
			},
			(validationError: unknown) => {
				endRun(entry)
				report(validationError)
				return { issues: undefined }
			},
		)
	}

	/** Validates again what changed or was left, unless there is nothing to show or refresh. */
	const schedule = (): void => {
		if (changed.size === 0 && blurred.size === 0 && !(schema !== undefined && schemaFormError) && dependentsNow().size === 0) return
		void execute({})
	}

	/**
	 * Validates again after the top-level `key` changed from `before` to `after`. Each path under it
	 * that shows a message (or, with the `'change'` mode, is touched) counts as changed only if
	 * its own value differs, so editing `address.city` keeps the message of `address.zip`; the
	 * top-level path itself counts whenever its signal changes. The browser messages of the other
	 * paths are refreshed too, since their rules may read the changed value (a confirmation that
	 * `v.forward` sends to its field). The schema always runs on the whole form, so this costs
	 * nothing more. Otherwise, a field without an error never gets one before the next submission
	 * or blur.
	 */
	const revalidate = (key: string, before: unknown, after: unknown, forced: Iterable<string> = noSegments): void => {
		const candidates = new Set<string>()
		for (const path of Object.keys(untrack(() => store.value))) if (belongsTo(path, key)) candidates.add(path)
		for (const path of untrack(() => touchedPaths.value)) if (belongsTo(path, key) && modeOf(path) === 'change') candidates.add(path)
		for (const path of candidates) {
			if (path === key) {
				changed.add(path)
				continue
			}
			const rest = path.slice(key.length + 1).split('.')
			if (!sameValue(valueAtPath(before, rest), valueAtPath(after, rest))) changed.add(path)
		}
		for (const path of forced) changed.add(path)
		schedule()
	}

	// The array operations that wrote a top-level key and whose change `revalidate` must read against
	// the rows aligned with the new ones (see `useFieldArray`), not against the old indexes.
	const arrayWrites = new Map<string, { readonly before: unknown; readonly forced: readonly string[] }>()
	// The field arrays made so far: what `reset`, `load` and `commit` tell them about their new reference.
	const arrayCache = new Map<string, FieldArray<unknown>>()
	const arrayHooks = new Set<ArrayHooks>()

	for (const key of keys) {
		let first = true
		let previous: unknown
		effect(() => {
			const next = fields[key]!.value
			if (first) {
				first = false
				previous = next
				return
			}
			const before = previous
			previous = next
			const array = arrayWrites.get(key)
			if (array) {
				// An operation of a field array: its rows moved with their state, so only what changed
				// in place (an updated item, the array itself) counts as a change.
				arrayWrites.delete(key)
				untrack(() => revalidate(key, array.before, next, array.forced))
				return
			}
			untrack(() => revalidate(key, before, next))
		})
	}

	const markTouched = (paths: Iterable<string>): void => {
		const current = untrack(() => touchedPaths.value)
		let next: Set<string> | undefined
		for (const path of paths) {
			if ((next ?? current).has(path)) continue
			next ??= new Set(current)
			next.add(path)
		}
		if (next) touchedPaths.value = next
	}

	/** Forgets the touched state of `path` and of the paths under it. */
	const clearTouched = (path: string): void => {
		const current = untrack(() => touchedPaths.value)
		let next: Set<string> | undefined
		for (const candidate of current) {
			if (!belongsTo(candidate, path)) continue
			next ??= new Set(current)
			next.delete(candidate)
		}
		if (next) touchedPaths.value = next.size === 0 ? noPaths : next
	}

	/** Every field is touched: each top-level key and every path under the values it holds now. */
	const touchAll = (): void => {
		const current = values()
		const all: string[] = []
		for (const key of keys) {
			all.push(key)
			collectPaths(current[key], key, 1, all)
		}
		markTouched(all)
	}

	/** The control of `path` lost the focus: touched, and validated unless the form validates on submit. */
	const blurField = (path: string): void => {
		markTouched([path])
		if (modeOf(path) === 'submit' || !schema) return
		blurred.add(path)
		schedule()
	}

	/** Whether the field has neither a browser issue nor a message from the server or `setError`. */
	const fieldIsValid = (path: string, issues: readonly ValidationIssue[]): boolean => !issues.some((issue) => issue.path !== '' && belongsTo(issue.path, path)) && ![...serverPaths].some((message) => belongsTo(message, path))

	const validateField = async (path: string): Promise<boolean> => {
		// A render that only produces HTML validates nothing.
		if (setupPhase() === 'render') return false
		markTouched([path])
		const settled = await execute({ soft: [path] })
		return settled.issues !== undefined && fieldIsValid(path, settled.issues)
	}

	const validate = async (): Promise<boolean> => {
		if (setupPhase() === 'render') return false
		touchAll()
		const settled = await execute({ everything: true })
		return settled.issues !== undefined && settled.issues.length === 0 && serverPaths.size === 0
	}

	/** Replaces every message with these issues, as the ones of a server `400`. */
	const setErrors = (next: readonly ValidationIssue[] | Readonly<Record<string, string>>): void => {
		const issues: ValidationIssue[] = []
		const entries = Array.isArray(next) ? (next as readonly ValidationIssue[]) : Object.entries(next as Readonly<Record<string, string>>).map(([path, message]): ValidationIssue => ({ path, message }))
		for (const issue of entries) if (typeof issue?.path === 'string' && typeof issue.message === 'string' && issue.message !== '') issues.push({ path: issue.path, message: issue.message })
		const sorted = sortIssues(issues)
		serverPaths.clear()
		for (const path of Object.keys(sorted.byPath)) serverPaths.add(path)
		schemaFormError = false
		batch(() => {
			store.value = Object.keys(sorted.byPath).length === 0 ? noMessages : Object.freeze(sorted.byPath)
			error.value = sorted.form
		})
	}

	/** Sets the one message of a field, as if the server sent it, or removes its messages. */
	const setFieldError = (key: string, message: string | undefined): void => {
		const next: Record<string, readonly string[]> = Object.create(null)
		for (const [path, messages] of Object.entries(untrack(() => store.value))) {
			if (belongsTo(path, key)) serverPaths.delete(path)
			else next[path] = messages
		}
		if (message) {
			next[key] = [message]
			serverPaths.add(key)
		}
		store.value = Object.keys(next).length === 0 ? noMessages : Object.freeze(next)
	}

	/** Restores the value of `key` (a path) with `write`, and forgets its messages and touched state. */
	const resetField = (key: string, write: (next: unknown) => void, restored: () => unknown): void => {
		for (const scopes of [changed, blurred]) for (const scope of scopes) if (belongsTo(scope, key)) scopes.delete(scope)
		const next: Record<string, readonly string[]> = Object.create(null)
		for (const [path, messages] of Object.entries(untrack(() => store.value))) {
			if (belongsTo(path, key)) serverPaths.delete(path)
			else next[path] = messages
		}
		batch(() => {
			// The messages and `touched` go first, so that the write below has nothing to validate.
			store.value = Object.keys(next).length === 0 ? noMessages : Object.freeze(next)
			clearTouched(key)
			write(copyValue(restored()))
		})
	}

	const invalid = (cause: Error | null): FormSubmission<unknown> => ({
		ok: false,
		reason: 'invalid',
		errors: untrack(() => errors.value),
		error: untrack(() => error.value),
		failure: cause,
	})

	/**
	 * Calls the `submit` option with the schema output, or posts the form values to `action` as JSON
	 * when there is none. The route runs the schema again, once, so it receives the input: a
	 * transform (`Number`, a date) must not run twice.
	 */
	const send = (output: unknown, input: unknown): unknown => {
		if (options.submit) return options.submit(output)
		if (options.action === undefined) throw new TypeError('useForm(): `submit` is required when there is no `action`')
		return postJson(options.action, input)
	}

	const run = async (): Promise<FormSubmission<unknown>> => {
		const started = ++epoch
		// A submission that reaches validation counts, and every field is touched from then on.
		batch(() => {
			submitCount.value = untrack(() => submitCount.value) + 1
			touchAll()
		})
		const current = values()
		let output: unknown = current
		if (schema) {
			let result = schema['~standard'].validate(current)
			if (isThenable(result)) {
				pending.value = true
				const entry = beginRun(true, noFields)
				try {
					result = await result
				} finally {
					endRun(entry)
				}
				// A reset while the schema ran discarded these values: they are not sent.
				if (started !== epoch) return skipped
			}
			if (result.issues) {
				const sorted = sortIssues(publicIssues(result.issues))
				serverPaths.clear()
				changed.clear()
				blurred.clear()
				schemaFormError = sorted.form !== null
				batch(() => {
					store.value = Object.freeze(sorted.byPath)
					error.value = sorted.form
					failure.value = null
					submitted.value = false
				})
				return invalid(null)
			}
			output = result.value
		}
		serverPaths.clear()
		changed.clear()
		blurred.clear()
		schemaFormError = false
		batch(() => {
			pending.value = true
			submitting.value = true
			store.value = noMessages
			error.value = null
			failure.value = null
			submitted.value = false
		})
		let value: unknown
		try {
			value = await send(output, current)
		} catch (cause) {
			if (started !== epoch) return skipped
			if (showFailure(cause)) return invalid(toError(cause))
			return { ok: false, reason: 'error', error: untrack(() => error.value), failure: toError(cause) }
		}
		if (started !== epoch) return skipped
		submitted.value = true
		if (options.onSuccess) {
			try {
				untrack(() => options.onSuccess!(value, form))
			} catch (successError) {
				report(successError)
			}
		}
		return { ok: true, result: value }
	}

	const trySubmit = async (event?: Event): Promise<FormSubmission<unknown>> => {
		event?.preventDefault()
		// A render that only produces HTML (SSR, or a navigation's dry pass) never submits.
		if (running || setupPhase() === 'render') return skipped
		// Read before awaiting: `currentTarget` is null once the event has been dispatched.
		const container = options.focusInvalid ? formOf(event) : undefined
		running = true
		let outcome: FormSubmission<unknown>
		try {
			outcome = await run()
		} catch (cause) {
			// A schema that throws instead of returning issues.
			outcome = showFailure(cause) ? invalid(toError(cause)) : { ok: false, reason: 'error', error: untrack(() => error.value), failure: toError(cause) }
		} finally {
			running = false
			batch(() => {
				pending.value = false
				submitting.value = false
			})
		}
		watch?.outcome(devtoolsOutcome(outcome))
		if (options.focusInvalid && !outcome.ok && outcome.reason === 'invalid') focusFirstInvalid(container ?? null)
		return outcome
	}

	const submit = async (event?: Event): Promise<unknown> => {
		const outcome = await trySubmit(event)
		return outcome.ok ? outcome.result : undefined
	}

	/** The values of the argument of `reset` or `revert`, unless it is the event of a handler, which they cancel. */
	const overridesOf = (next: unknown): Partial<Record<string, unknown>> | undefined => {
		if (next && typeof next === 'object' && 'preventDefault' in next && typeof next.preventDefault === 'function') {
			next.preventDefault()
			return undefined
		}
		return next as Partial<Record<string, unknown>> | undefined
	}

	/** Puts `restored` in the fields as their new reference, without messages, `touched` or the last submission. */
	const restore = (restored: Record<string, unknown>): void => {
		epoch++
		serverPaths.clear()
		changed.clear()
		blurred.clear()
		schemaFormError = false
		batch(() => {
			// Errors and `touched` go first, so that the field writes below have nothing to revalidate.
			store.value = noMessages
			touchedPaths.value = noPaths
			submitCount.value = 0
			watch?.outcome(null)
			error.value = null
			failure.value = null
			submitted.value = false
			// The reference keeps its own copy: an edit of a value in place never reaches it.
			baseline.value = copyValues(restored)
			for (const key of keys) fields[key]!.value = restored[key]
			// A row of a field array that has no `key` is a new row after a reset or a revert.
			for (const hook of arrayHooks) {
				hook.renew()
				hook.rebase()
			}
		})
	}

	const reset = (next?: Partial<Record<string, unknown>> | Event): void => {
		const overrides = overridesOf(next)
		const restored = copyValues(origin)
		if (overrides) for (const key of keys) if (Object.hasOwn(overrides, key)) restored[key] = copyValue(overrides[key])
		restore(restored)
	}

	const revert = (event?: Event): void => {
		overridesOf(event)
		restore(copyValues(untrack(() => baseline.value)))
	}

	const load = (next: Partial<Record<string, unknown>>): void => {
		epoch++
		const loaded = copyValues(values())
		for (const key of keys) if (Object.hasOwn(next, key)) loaded[key] = copyValue(next[key])
		serverPaths.clear()
		changed.clear()
		blurred.clear()
		schemaFormError = false
		batch(() => {
			store.value = noMessages
			touchedPaths.value = noPaths
			submitCount.value = 0
			watch?.outcome(null)
			error.value = null
			failure.value = null
			submitted.value = false
			baseline.value = copyValues(loaded)
			for (const key of keys) fields[key]!.value = loaded[key]
			for (const hook of arrayHooks) {
				if (Object.hasOwn(next, hook.root)) hook.renew()
				hook.rebase()
			}
		})
	}

	const commit = (next?: Partial<Record<string, unknown>>): void => {
		batch(() => {
			if (next) for (const key of keys) if (Object.hasOwn(next, key)) fields[key]!.value = next[key]
		})
		baseline.value = copyValues(values())
		for (const hook of arrayHooks) {
			if (next && Object.hasOwn(next, hook.root)) hook.reconcile()
			hook.rebase()
		}
	}

	// A field outlives the block of the template that first asks for it, so it belongs to the form's owner.
	const formOwner = currentEffectOwner()
	const fieldCache = new Map<string, FormField<unknown>>()
	// The `id` of each field created so far, and the path it names now (a row of a field array
	// resolves its own, which follows the row); its radio options add `__` and their own segment.
	const fieldIds = new Map<string, string | (() => string | undefined)>()
	const pathOfId = (entry: string | (() => string | undefined)): string | undefined => (typeof entry === 'function' ? entry() : entry)
	const fieldOfId = (id: string): string | undefined => {
		const exact = fieldIds.get(id)
		if (exact !== undefined) return pathOfId(exact)
		// A field's ID never holds `__`, so the one that ends at a `__` is exactly the field's.
		for (let at = id.indexOf('__'); at !== -1; at = id.indexOf('__', at + 1)) {
			const entry = fieldIds.get(id.slice(0, at))
			if (entry !== undefined) return pathOfId(entry)
		}
		return undefined
	}

	const buildField = (spec: FieldSpec): FormField<unknown> => {
		const { root, id, name: pathOf } = spec
		const rootSignal = fields[root]!
		const alive = spec.row?.alive ?? (() => true)
		let value: Signal<unknown> = rootSignal
		if (spec.row || spec.segments().length > 0) {
			// A lens: it reads the path through a computed, which only notifies when that value changes,
			// and writes a copy of the top-level value that duplicates only the levels along the path.
			// A row that a write left out keeps its last value until its array releases it: something older
			// than the array, such as a computed that sums the rows, may read it before that.
			let last: unknown
			const read = computed(() => {
				const current = rootSignal.value
				if (spec.row?.holds(current) !== false) last = valueAtPath(current, spec.segments())
				return last
			})
			value = lensSignal(
				() => read.value,
				(next) => {
					if (!alive()) return
					const segments = untrack(() => spec.segments())
					const current = untrack(() => rootSignal.value)
					if (Object.is(valueAtPath(current, segments), next)) return
					const written = writeAtPath(current, segments, 0, next, untrack(pathOf))
					if (written !== refused) rootSignal.value = written
				},
			)
		}
		const readValue = (): unknown => value.value
		const errorId = `${id}-error`
		const fieldError = computed(() => {
			const current = errors.value
			const name = pathOf()
			if (Object.hasOwn(current, name)) return current[name]
			for (const [path, message] of Object.entries(current)) if (belongsTo(path, name)) return message
			return undefined
		})
		const fieldInvalid = computed(() => fieldError.value !== undefined)
		const fieldMessages = computed(() => {
			const name = pathOf()
			const messages: string[] = []
			for (const [path, list] of Object.entries(store.value)) if (belongsTo(path, name)) messages.push(...list)
			return messages.length === 0 ? noStrings : Object.freeze(messages)
		})
		// A control that reads these attributes names its own error: no handler ever travels in them.
		const attrs = computed(() => {
			const base = { id, name: pathOf() }
			return Object.freeze(fieldInvalid.value ? { ...base, 'aria-invalid': 'true' as const, 'aria-describedby': errorId } : base)
		})
		const entry = {
			name: spec.row ? undefined : pathOf(),
			id,
			errorId,
			hintId: `${id}-hint`,
			value,
			error: fieldError,
			invalid: fieldInvalid,
			describedBy: computed(() => (fieldInvalid.value ? errorId : undefined)),
			errors: fieldMessages,
			touched: computed(() => touchedReach.value.has(pathOf())),
			dirty: computed(() => !sameValue(readValue(), spec.baseline())),
			validating: computed(() => {
				const name = pathOf()
				return runs.value.some((run) => run.all || [...run.fields].some((scope) => belongsTo(scope, name) || belongsTo(name, scope)))
			}),
			attrs,
			optionAttrs: (value: string | number | boolean): { readonly id: string; readonly name: string; readonly value: string; readonly 'aria-invalid'?: 'true' } => {
				const text = String(value)
				const base = { id: `${id}__${idSegment(text)}`, name: pathOf(), value: text }
				return Object.freeze(fieldInvalid.value ? { ...base, 'aria-invalid': 'true' as const } : base)
			},
			blur: () => {
				if (alive()) blurField(untrack(pathOf))
			},
			validate: () => (alive() ? validateField(untrack(pathOf)) : Promise.resolve(false)),
			reset: () => {
				if (!alive()) return
				const restorable = spec.row?.hasBaseline() !== false
				resetField(
					untrack(pathOf),
					(next) => {
						if (restorable) value.value = next
					},
					() => spec.baseline(),
				)
			},
			setError: (message?: string) => {
				if (alive()) setFieldError(untrack(pathOf), message)
			},
		}
		// A row's `name` is index-based and moves with the row: a getter, so that reading it in a binding follows it.
		if (spec.row) Object.defineProperty(entry, 'name', { get: pathOf, enumerable: true })
		return Object.freeze(entry) as unknown as FormField<unknown>
	}

	const field = (name: string): FormField<unknown> => {
		let entry = fieldCache.get(name)
		if (entry) return entry
		// A top-level key is the field itself, whatever its name; any other path starts at one.
		const root = fieldSet.has(name) ? name : rootOf(name)
		if (!fieldSet.has(root)) throw new TypeError(`useForm(): the form has no field "${name}"`)
		const rest = name === root ? noSegments : name.slice(root.length + 1).split('.')
		if (rest.some((segment) => segment === '' || segment === '__proto__')) throw new TypeError(`useForm(): "${name}" is not a field path`)
		const id = `${formId}-${idSegment(name)}`
		const restore = switchOwner(formOwner)
		try {
			entry = buildField({ root, id, name: () => name, segments: () => rest, baseline: () => valueAtPath(baseline.value[root], rest) })
		} finally {
			restore()
		}
		fieldIds.set(id, name)
		fieldCache.set(name, entry)
		return entry
	}

	/**
	 * The field array that lives at `place`: a top-level path (`useFieldArray`) or an array inside a
	 * row (`row.array`), whose path follows its parent row. Every operation rewrites the whole array, so
	 * it first moves the per-path state (messages, server marks, `touched`, pending changes) to the
	 * rows' new indexes, in the same batch as the write, and tells the change tracking to compare each
	 * row with itself rather than with whatever sat at its index before. An array inside a row belongs
	 * to it: when the parent row moves, the parent's remap moves every path below the row and this
	 * array's path follows the row's index; when the row is removed, the array is disposed.
	 */
	const makeArray = (place: ArrayPlace, options?: { readonly key?: (item: never) => string | number }): ArrayHandle => {
		const { label, root, field: arrayField, idBase } = place
		const lens = arrayField.value as Signal<unknown>
		const keyOf = options?.key as ((item: unknown) => string | number) | undefined
		// Rows live in roots of their own, under the one that created the array: neither the effect nor
		// the binding that happens to ask for a row's field owns it.
		const owner = currentEffectOwner()
		let disposed = false
		let counter = 0
		let keys: string[] = []
		const records = new Map<string, RowRecord>()
		const rowsSignal = signal<readonly FieldRow<unknown>[]>(noRows)
		// The key of each row of the reference: `dirty` compares a row with the one of its own key.
		const baselineKeys = signal<readonly string[]>(noStrings)

		// Read from the top-level signal, not through the lens: inside a `batch` (a `reset` or a `load`)
		// a computed that something observes still holds the value from before the write.
		const itemsNow = (): readonly unknown[] => {
			const current = untrack(() => valueAtPath(fields[root]!.value, place.rest()))
			if (current === undefined || current === null) return noItems
			if (!Array.isArray(current)) throw new TypeError(`${label}: the value is not an array`)
			return current
		}
		const fresh = (): string => `r${counter++}`
		/** The keys of `items` from the `key` option; a repeated key is a mistake that fails in development. */
		const deriveKeys = (items: readonly unknown[]): string[] => {
			const found: string[] = []
			const seen = new Set<string>()
			for (const [index, item] of items.entries()) {
				let key = String(keyOf!(item))
				if (seen.has(key)) {
					if (isDevelopment()) throw new TypeError(`${label}: the key "${key}" is repeated (rows ${found.indexOf(key)} and ${index}); \`key\` must be unique`)
					key = `${key}~${index}`
				}
				seen.add(key)
				found.push(key)
			}
			return found
		}

		const baselineOfRow = (key: string, sub: readonly string[]): unknown => {
			const at = baselineKeys.value.indexOf(key)
			if (at < 0) return undefined
			const list = place.baselineList()
			return valueAtPath(Array.isArray(list) ? list[at] : undefined, sub)
		}

		/** The field of a row for `sub` (`''` is the row itself), cached by row and subpath. */
		const rowField = (record: RowRecord, sub: string): FormField<unknown> => {
			const cached = record.fields.get(sub)
			if (cached) return cached
			const segments = sub === '' ? noSegments : sub.split('.')
			if (segments.some((segment) => segment === '' || segment === '__proto__')) throw new TypeError(`${label}: "${sub}" is not a field path of a row`)
			// `_R` cannot start any other field's segment (an escape is `_` and a lower-case code), and the
			// key holds no `-`, so the ID of a row never repeats the one of a plain path or of another row.
			const id = `${idBase}-_R${idSegment(record.key).replaceAll('-', '_19')}${sub === '' ? '' : `-${idSegment(sub)}`}`
			const spec: FieldSpec = {
				root,
				id,
				name: () => `${place.path()}.${record.index.value}${sub === '' ? '' : `.${sub}`}`,
				segments: () => [...place.rest(), String(record.index.value), ...segments],
				baseline: () => baselineOfRow(record.key, segments),
				row: {
					alive: () => !record.disposed && !disposed,
					hasBaseline: () => untrack(() => baselineKeys.value).includes(record.key),
					holds: (current) => {
						const list = valueAtPath(current, place.rest())
						return Array.isArray(list) && record.index.value < list.length
					},
				},
			}
			if (record.disposed) {
				// A row that was removed answers from what it last held, and owns nothing.
				let snapshot!: FormField<unknown>
				createRoot((release) => {
					snapshot = untrack(() => buildField(spec))
					release()
				})
				return snapshot
			}
			const restore = switchOwner(record.owner)
			let entry: FormField<unknown>
			try {
				entry = buildField(spec)
			} finally {
				restore()
			}
			record.fields.set(sub, entry)
			record.ids.push(id)
			fieldIds.set(id, () => (record.disposed ? undefined : untrack(spec.name)))
			return entry
		}

		/** The array of a row at `sub`, made once per row and owned by it: it moves with the row and is disposed with it. */
		const childArray = (record: RowRecord, sub: string, childOptions?: { readonly key?: (item: never) => string | number }): FieldArray<unknown> => {
			const known = record.arrays.get(sub)
			if (known) return known.array
			const segments = sub.split('.')
			if (segments.some((segment) => segment === '' || segment === '__proto__')) throw new TypeError(`${label}: row.array("${sub}") is not a field path of a row`)
			if (segments.some((segment) => arrayIndex(segment) !== undefined)) throw new TypeError(`${label}: row.array("${sub}") goes through an array index; only an array that is a property of the row is supported`)
			// A row that was removed has no array to give: its arrays went with it.
			if (record.disposed || disposed) return removedArray
			const childField = rowField(record, sub)
			const restore = switchOwner(record.owner)
			let handle: ArrayHandle
			try {
				handle = makeArray({ label: `row.array("${sub}")`, root, field: childField, idBase: childField.id, path: () => `${place.path()}.${record.index.value}.${sub}`, rest: () => [...place.rest(), String(record.index.value), ...segments], baselineList: () => baselineOfRow(record.key, segments) }, childOptions)
			} finally {
				restore()
			}
			record.arrays.set(sub, handle)
			return handle.array
		}

		const createRecord = (key: string, index: number): RowRecord => {
			const record: RowRecord = { key, index: signal(index), fields: new Map(), arrays: new Map(), ids: [], disposed: false, row: undefined as unknown as FieldRow<unknown>, owner: undefined, release: () => {} }
			const restore = switchOwner(owner)
			try {
				createRoot((release) => {
					record.release = release
					record.owner = currentEffectOwner()
					const whole = rowField(record, '')
					record.row = Object.freeze({
						key,
						index: computed(() => record.index.value),
						value: whole.value,
						field: (sub: string) => rowField(record, sub),
						array: (sub: string, childOptions?: { readonly key?: (item: never) => string | number }) => childArray(record, sub, childOptions),
						remove: () => removeKey(key),
						error: whole.error,
						errors: whole.errors,
						touched: whole.touched,
						dirty: whole.dirty,
					}) as unknown as FieldRow<unknown>
				})
			} finally {
				restore()
			}
			return record
		}

		const disposeRecord = (record: RowRecord): void => {
			record.disposed = true
			// The arrays inside the row go with it, and so do their rows.
			for (const child of record.arrays.values()) child.dispose()
			for (const id of record.ids) fieldIds.delete(id)
			try {
				record.release()
			} catch (releaseError) {
				report(releaseError)
			}
		}

		/** Makes `next` the keys of the rows: new rows get a record, the ones that left are released. */
		const setKeys = (next: readonly string[]): void => {
			if (disposed) return
			if (next.length === keys.length && next.every((key, index) => key === keys[index])) return
			const staying = new Set(next)
			for (const [key, record] of records) {
				if (staying.has(key)) continue
				disposeRecord(record)
				records.delete(key)
			}
			for (const [index, key] of next.entries()) {
				const record = records.get(key)
				if (!record) records.set(key, createRecord(key, index))
				else if (untrack(() => record.index.value) !== index) record.index.value = index
			}
			keys = next.slice()
			rowsSignal.value = Object.freeze(next.map((key) => records.get(key)!.row))
		}

		/** A write that did not come from an operation: the keys follow the items by position, or by `key`. */
		const reconcileItems = (items: readonly unknown[]): void => {
			if (disposed) return
			setKeys(keyOf ? deriveKeys(items) : items.map((_, index) => keys[index] ?? fresh()))
		}

		/** Moves the state under `${path}.<index>` to the new index of each row; a row that left loses its state. */
		const remapRows = (from: readonly string[], to: readonly string[]): void => {
			const target = new Map<string, number>()
			for (const [index, key] of to.entries()) target.set(key, index)
			const moved = from.map((key) => target.get(key))
			if (from.length === to.length && moved.every((now, index) => now === index)) return
			const prefix = `${place.path()}.`
			const remap = (candidate: string): string | undefined => {
				if (!candidate.startsWith(prefix)) return candidate
				const tail = candidate.slice(prefix.length)
				const dot = tail.indexOf('.')
				const old = arrayIndex(dot === -1 ? tail : tail.slice(0, dot))
				if (old === undefined || old >= moved.length) return candidate
				const now = moved[old]
				if (now === undefined) return undefined
				return now === old ? candidate : `${prefix}${now}${dot === -1 ? '' : tail.slice(dot)}`
			}
			let moves = false
			const messages: Record<string, readonly string[]> = Object.create(null)
			for (const [at, list] of Object.entries(untrack(() => store.value))) {
				const now = remap(at)
				if (now !== at) moves = true
				if (now !== undefined) messages[now] = list
			}
			if (moves) store.value = Object.keys(messages).length === 0 ? noMessages : Object.freeze(messages)
			for (const scopes of [serverPaths, changed, blurred]) {
				const mapped = [...scopes].map(remap)
				scopes.clear()
				for (const now of mapped) if (now !== undefined) scopes.add(now)
			}
			const touchedNow = untrack(() => touchedPaths.value)
			const touchedMapped = new Set<string>()
			let touchedMoves = false
			for (const at of touchedNow) {
				const now = remap(at)
				if (now !== at) touchedMoves = true
				if (now !== undefined) touchedMapped.add(now)
			}
			if (touchedMoves) touchedPaths.value = touchedMapped.size === 0 ? noPaths : touchedMapped
		}

		/** Writes the new items and keys, with the state of every row that stays following it, as one change. */
		const apply = (nextItems: unknown[], nextKeys: string[]): void => {
			if (disposed) return
			const path = place.path()
			const rest = place.rest()
			const previousItems = itemsNow()
			const previousKeys = keys
			const previousRoot = untrack(() => fields[root]!.value)
			batch(() => {
				remapRows(previousKeys, nextKeys)
				// What a validation still running would apply refers to the old indexes.
				revision++
				const origin = new Map<string, number>()
				for (const [index, key] of previousKeys.entries()) origin.set(key, index)
				const aligned = nextKeys.map((key) => {
					const at = origin.get(key)
					return at === undefined ? undefined : previousItems[at]
				})
				let before: unknown = aligned
				if (rest.length > 0) {
					const written = writeAtPath(previousRoot, rest, 0, aligned, path)
					before = written === refused ? previousRoot : written
				}
				// The array is a change of its own, whatever order its rows end in: it revalidates its message.
				arrayWrites.set(root, { before, forced: untrack(() => Object.hasOwn(store.value, path)) ? [path] : noSegments })
				try {
					lens.value = nextItems
				} finally {
					if (
						Object.is(
							untrack(() => fields[root]!.value),
							previousRoot,
						)
					)
						arrayWrites.delete(root)
				}
				// After the write: a new row reads its item when it is created, and the list that renders it
				// may run before anything else tells it that the item arrived.
				setKeys(nextKeys)
			})
		}

		/** Applies `items`, where `origins[i]` is the old index of the row now at `i`, or `-1` for a new row. */
		const run = (items: readonly unknown[], origins: readonly number[]): void => {
			const nextKeys = keyOf ? deriveKeys(items) : origins.map((origin) => (origin >= 0 ? keys[origin]! : fresh()))
			apply(items.slice(), nextKeys)
		}
		/** The current items, with the keys brought up to date with them. */
		const current = (): readonly unknown[] => {
			const items = itemsNow()
			reconcileItems(items)
			return items
		}
		const identity = (length: number): number[] => Array.from({ length }, (_, index) => index)
		const inRange = (operation: string, index: unknown, max: number): index is number => {
			if (typeof index === 'number' && Number.isInteger(index) && index >= 0 && index <= max) return true
			if (isDevelopment()) throw new RangeError(`${label}.${operation}(): the index ${String(index)} is out of range (0 to ${max})`)
			return false
		}
		const removeAt = (target: number | readonly number[]): void => {
			const items = current()
			const doomed = new Set<number>()
			for (const index of typeof target === 'number' ? [target] : target) if (inRange('remove', index, items.length - 1)) doomed.add(index)
			if (doomed.size === 0) return
			const kept = identity(items.length).filter((index) => !doomed.has(index))
			run(
				kept.map((index) => items[index]),
				kept,
			)
		}
		const removeKey = (key: string): void => {
			current()
			const at = keys.indexOf(key)
			if (at >= 0) removeAt(at)
		}

		const arrayMessages = computed(() => store.value[place.path()] ?? noStrings)
		const array = Object.freeze({
			rows: rowsSignal,
			length: computed(() => rowsSignal.value.length),
			push: (item: unknown): void => {
				const items = current()
				run([...items, item], [...identity(items.length), -1])
			},
			prepend: (item: unknown): void => {
				const items = current()
				run([item, ...items], [-1, ...identity(items.length)])
			},
			insert: (index: number, item: unknown): void => {
				const items = current()
				if (!inRange('insert', index, items.length)) return
				const origins = identity(items.length)
				origins.splice(index, 0, -1)
				run([...items.slice(0, index), item, ...items.slice(index)], origins)
			},
			remove: removeAt,
			move: (from: number, to: number): void => {
				const items = current()
				if (!inRange('move', from, items.length - 1) || !inRange('move', to, items.length - 1) || from === to) return
				const origins = identity(items.length)
				origins.splice(to, 0, ...origins.splice(from, 1))
				run(
					origins.map((origin) => items[origin]),
					origins,
				)
			},
			swap: (a: number, b: number): void => {
				const items = current()
				if (!inRange('swap', a, items.length - 1) || !inRange('swap', b, items.length - 1) || a === b) return
				const origins = identity(items.length)
				origins[a] = b
				origins[b] = a
				run(
					origins.map((origin) => items[origin]),
					origins,
				)
			},
			update: (index: number, item: unknown): void => {
				const items = current()
				if (!inRange('update', index, items.length - 1)) return
				run(
					items.map((existing, at) => (at === index ? item : existing)),
					identity(items.length),
				)
			},
			replace: (items: readonly unknown[]): void => {
				if (!Array.isArray(items)) throw new TypeError(`${label}.replace(): expects an array`)
				current()
				run(
					items,
					items.map(() => -1),
				)
			},
			error: computed(() => arrayMessages.value[0]),
			errors: arrayMessages,
			touched: arrayField.touched,
			dirty: arrayField.dirty,
		}) as unknown as FieldArray<unknown>

		// The rows that exist now, with the keys of the reference, which are the same ones by position.
		reconcileItems(itemsNow())
		const base = untrack(place.baselineList)
		const baseItems: readonly unknown[] = Array.isArray(base) ? base : noItems
		baselineKeys.value = keyOf ? deriveKeys(baseItems) : baseItems.map((_, index) => keys[index] ?? `b${index}`)
		// A write that does not go through the operations (`form.fields.items.value = …`) moves nothing:
		// the keys stay with their position, and the state with its index.
		const stop = effect(() => {
			const value = lens.value
			untrack(() => reconcileItems(Array.isArray(value) ? value : noItems))
		})
		const hook: ArrayHooks = {
			root,
			reconcile: () => reconcileItems(itemsNow()),
			renew: () => {
				if (disposed) return
				const items = itemsNow()
				setKeys(keyOf ? deriveKeys(items) : items.map(() => fresh()))
			},
			rebase: () => {
				baselineKeys.value = keys.slice()
			},
		}
		arrayHooks.add(hook)
		const unwatch = watch?.addArray({ path: place.path, rows: () => rowsSignal.value })
		return {
			array,
			dispose: () => {
				if (disposed) return
				disposed = true
				unwatch?.()
				stop()
				arrayHooks.delete(hook)
				for (const record of records.values()) disposeRecord(record)
				records.clear()
			},
		}
	}

	/** The field array of the top-level `path`, for `useFieldArray`. */
	const createArray = (path: string, options?: { readonly key?: (item: never) => string | number }): FieldArray<unknown> => {
		const known = arrayCache.get(path)
		if (known) return known
		const arrayField = field(path)
		const root = fieldSet.has(path) ? path : rootOf(path)
		const rest = path === root ? noSegments : path.slice(root.length + 1).split('.')
		if (rest.some((segment) => arrayIndex(segment) !== undefined)) throw new TypeError(`useFieldArray(): "${path}" goes through an array index; use \`row.array(sub)\` for an array inside a row`)
		const { array } = makeArray({ label: `useFieldArray(form, "${path}")`, root, field: arrayField, idBase: `${formId}-${idSegment(path)}`, path: () => path, rest: () => rest, baselineList: () => valueAtPath(baseline.value[root], rest) }, options)
		arrayCache.set(path, array)
		return array
	}

	// In the browser, while the component that made the form is mounted, a control that loses the
	// focus blurs its field: found by the `id` of `form.field`, or of one of its `optionAttrs`. If a
	// press took the focus away, once it ends (`watchPresses`).
	if (setupPhase() !== undefined) {
		const browser = currentBrowser()
		whenMounted(() => {
			const target = browser?.document
			if (!target) return undefined
			const presses = watchPresses(browser)
			const listener = (event: Event): void => {
				const origin = typeof event.composedPath === 'function' ? event.composedPath()[0] : undefined
				const source = (origin ?? event.target) as { readonly id?: unknown } | null
				const id = source !== null && typeof source === 'object' && typeof source.id === 'string' ? source.id : ''
				const key = id === '' ? undefined : fieldOfId(id)
				if (key !== undefined) presses.run(() => blurField(key))
			}
			// Captured, so that a control inside a shadow root does not need its event to bubble.
			target.addEventListener('focusout', listener, true)
			return () => {
				target.removeEventListener('focusout', listener, true)
				presses.stop()
			}
		})
	}

	/** The first control of `container` (or the document) with an error, once the messages render. */
	const focusFirstInvalid = (container: ParentNode | null): void => {
		const paths = Object.keys(untrack(() => errors.value))
		if (paths.length === 0) return
		const names = new Set<string>()
		const ids = new Set<string>()
		for (const path of paths) {
			// The path and each parent: a control may stand for the group (`name="address"`).
			for (let end = path.length; end > 0; end = path.lastIndexOf('.', end - 1)) {
				const prefix = path.slice(0, end)
				names.add(prefix)
				if (fieldSet.has(rootOf(path))) ids.add(`${formId}-${idSegment(prefix)}`)
			}
		}
		afterPaint(() => {
			const root = container ?? (globalThis as { document?: Document }).document
			if (!root) return
			for (const candidate of Array.from(root.querySelectorAll<HTMLElement>('input, select, textarea, button, [tabindex], [contenteditable], [aria-invalid]'))) {
				const name = candidate.getAttribute('name')
				const matches = (name !== null && names.has(name)) || ids.has(candidate.id) || candidate.getAttribute('aria-invalid') === 'true'
				if (!matches || (candidate as { disabled?: boolean }).disabled === true) continue
				candidate.focus()
				// A marked element that cannot take the focus (a `<p aria-invalid>`) gives way to the next.
				if (candidate.ownerDocument.activeElement === candidate) return
			}
		})
	}

	// A native submission needs the route, the verb and multipart (the server reads it on any `form` route).
	const attrs = Object.freeze({ ...(options.action === undefined ? {} : { method: 'post' as const, action: options.action, enctype: 'multipart/form-data' as const }), ...(schema ? { novalidate: true as const } : {}) })
	const formAttrs = computed(() => attrs)
	const form = { fields, errors, error, failure, pending, submitted, dirty, touched, submitCount, validating, submitting, submit, validate, setErrors, reset, revert, load, trySubmit, commit, field, csrfToken: native.csrfToken, formAttrs } as unknown as Form<Record<string, unknown>, unknown>
	if (flash) {
		// The native submission was validated by the server, as one with JavaScript is by the browser.
		submitCount.value = 1
		if (flash.ok) {
			submitted.value = true
		} else {
			const cause = new ClientError(flash.code ?? 'INTERNAL_ERROR', flash.status ?? 500, flash.requestId, flash.issues)
			// The same reading as a failed submission with JavaScript, without reporting it again.
			if (flash.issues?.length) {
				const sorted = sortIssues(flash.issues)
				for (const path of Object.keys(sorted.byPath)) serverPaths.add(path)
				batch(() => {
					// The fields with a message show it, as after a submission.
					markTouched(Object.keys(sorted.byPath))
					store.value = Object.freeze(sorted.byPath)
					error.value = sorted.form
					failure.value = cause
				})
			} else {
				let message: string
				try {
					message = options.errorMessage ? options.errorMessage(cause) : messageOf(cause)
				} catch (messageError) {
					report(messageError)
					message = messageOf(cause)
				}
				batch(() => {
					error.value = message
					failure.value = cause
				})
			}
		}
	}
	arrayFactories.set(form, (path, options) => createArray(path, options))
	if (isDevelopment()) {
		// An edit of the component keeps what the user typed and the reference of `dirty`, like its
		// signals: otherwise a saved value would show next to the field's initial one.
		const hotState: HotStateful = {
			save: () => untrack(() => ({ values: values(), reference: baseline.value })),
			restore: ({ values: typed, reference }: { readonly values: Record<string, unknown>; readonly reference: Record<string, unknown> }) => {
				load(reference)
				batch(() => {
					for (const key of keys) if (Object.hasOwn(typed, key)) fields[key]!.value = typed[key]
				})
				for (const hook of arrayHooks) hook.reconcile()
			},
		}
		registerHotState(form, hotState)
		// `const { fields, submit } = useForm(…)` leaves only the fields in the script.
		registerHotState(fields, hotState)
	}
	if (watch) {
		watch.attach({
			form,
			track: () => {
				for (const key of keys) void fields[key]!.value
				void store.value
				void error.value
				void touchedPaths.value
				void baseline.value
				void submitCount.value
				void pending.value
				void submitting.value
				void submitted.value
				void runs.value
				void watch.lastOutcome.value
				for (const info of watch.arrays()) void info.rows()
			},
			read: () =>
				untrack(() => {
					const current = values()
					const base = baseline.value
					// Each path that differs from the reference by position; the rows of a field array by key.
					const differing = new Set<string>()
					for (const key of keys) {
						const found = [key]
						collectPaths(current[key], key, 1, found)
						collectPaths(base[key], key, 1, found)
						for (const path of found) {
							const rest = path === key ? noSegments : path.slice(key.length + 1).split('.')
							if (!sameValue(valueAtPath(current[key], rest), valueAtPath(base[key], rest))) differing.add(path)
						}
					}
					const arrays: Record<string, string[]> = Object.create(null)
					for (const info of [...watch.arrays()].sort((left, right) => left.path().length - right.path().length)) {
						const path = info.path()
						const rows = info.rows()
						arrays[path] = rows.map((row) => row.key)
						for (const candidate of [...differing]) if (candidate.startsWith(`${path}.`)) differing.delete(candidate)
						for (const row of rows) if (row.dirty.value) differing.add(`${path}.${row.index.value}`)
					}
					const messages: Record<string, readonly string[]> = Object.create(null)
					for (const [path, list] of Object.entries(store.value)) messages[path] = list
					const modes: Record<string, ValidateMode> = Object.create(null)
					for (const [path, mode] of fieldModes) modes[path] = mode
					return {
						values: current,
						messages,
						error: error.value,
						touched: [...touchedPaths.value].sort(),
						dirty: [...differing].sort(),
						submitCount: submitCount.value,
						validating: validating.value,
						submitting: submitting.value,
						pending: pending.value,
						submitted: submitted.value,
						lastOutcome: watch.lastOutcome.value,
						validateOn,
						fieldValidateOn: modes,
						action: options.action,
						arrays,
					}
				}),
			validate: () => {
				void validate()
			},
			reset: () => reset(),
		})
	}
	return form
}

/**
 * The value of the field `key` after a native submission: what came back placed over `initial`, with
 * what the form left out of the entries of `form.echo` and what it sent empty.
 */
function echoedField(flash: FormFlash, key: string, initial: unknown): unknown {
	const sent = flash.values && Object.hasOwn(flash.values, key) ? flash.values[key] : undefined
	let value = sent === undefined ? initial : placeEchoed(initial, sent)
	const under = (paths: readonly string[] = []): string[][] => paths.map((path) => path.split('.')).flatMap(([head, ...rest]) => (head === key ? [rest] : []))
	const write = (path: readonly string[], next: unknown): void => {
		value = path.length ? writeAtPath(value, path, 0, next, key) : next
	}
	// Only where the value can be written: a submitted text may stand where `initial` has an object.
	const writable = (path: readonly string[]): boolean => {
		const parent = valueAtPath(value, path.slice(0, -1))
		return !path.length || isPlainObject(parent) || (Array.isArray(parent) && arrayIndex(path.at(-1)!)! < parent.length)
	}
	for (const path of under(flash.echo)) {
		if (!writable(path)) continue
		const current = valueAtPath(value, path)
		const next = completeEchoed(current, valueAtPath(initial, path), valueAtPath(sent, path))
		if (next !== current) write(path, next)
	}
	for (const path of under(flash.blank)) {
		if (!writable(path)) continue
		const next = emptyAs(initialAt(initial, path))
		if (next !== valueAtPath(value, path)) write(path, next)
	}
	return value
}

/** What `initial` has at `path`; a row that it does not have is like its first one. */
function initialAt(initial: unknown, path: readonly string[]): unknown {
	return path.reduce((current, segment) => (Array.isArray(current) ? (valueAtPath(current, [segment]) ?? current[0]) : valueAtPath(current, [segment])), initial)
}

/** The empty value of a field that starts as `initial`. */
function emptyAs(initial: unknown): unknown {
	if (typeof initial === 'string') return ''
	if (Array.isArray(initial)) return []
	if (initial === null) return null
	return typeof initial === 'boolean' ? false : undefined
}

/**
 * `value` with what a native form cannot say, where `initial` tells what the field is and `sent` is
 * what came back: a box left unchecked is `false` (a checked one that no schema read, `"on"`, is
 * `true`) and a list with nothing chosen is `[]`, also inside objects and rows.
 */
function completeEchoed(value: unknown, initial: unknown, sent: unknown): unknown {
	if (typeof initial === 'boolean') return sent === undefined ? false : sent === 'on' ? true : value
	if (Array.isArray(initial)) {
		if (sent === undefined) return []
		// A row that `initial` does not have is like its first one.
		return Array.isArray(value) ? value.map((row, index) => completeEchoed(row, initial[index] ?? initial[0], valueAtPath(sent, [String(index)]))) : value
	}
	if (!isPlainObject(initial)) return value
	const target = value === undefined ? {} : value
	if (!isPlainObject(target)) return value
	let copy: Record<string, unknown> | undefined
	for (const [key, entry] of Object.entries(initial)) {
		const current = valueAtPath(target, [key])
		const next = completeEchoed(current, entry, valueAtPath(sent, [key]))
		if (next !== current) (copy ??= { ...target })[key] = next
	}
	return copy ?? value
}

/**
 * `base` with the echoed value of a native submission placed over it. A text, number, boolean or
 * array replaces what is there; an echoed object (a path such as `address.city`) merges into the
 * object at that place, creating the intermediate objects it lacks, and into the rows of an array by
 * index (an index beyond its length is left out). Where `base` cannot hold an object (a text, say)
 * it stays as it is. Nothing of `base` or of `echoed` is mutated.
 */
function placeEchoed(base: unknown, echoed: unknown): unknown {
	if (echoed === null || typeof echoed !== 'object') return echoed
	if (Array.isArray(echoed)) return copyValue(echoed)
	const entries = Object.entries(echoed as Record<string, unknown>).filter(([key]) => key !== '__proto__' && key !== 'constructor' && key !== 'prototype')
	if (Array.isArray(base)) {
		const copy = base.slice()
		for (const [key, value] of entries) {
			const at = arrayIndex(key)
			if (at !== undefined && at < copy.length) copy[at] = placeEchoed(copy[at], value)
		}
		return copy
	}
	// Rows keyed by index make no object where there is no array: it would not be the array the schema expects.
	if (base === undefined || base === null) return entries.length && entries.every(([key]) => arrayIndex(key) === undefined) ? placeEchoed({}, echoed) : base
	if (!isPlainObject(base)) return base
	const copy: Record<string, unknown> = { ...base }
	for (const [key, value] of entries) copy[key] = placeEchoed(Object.hasOwn(copy, key) ? copy[key] : undefined, value)
	return copy
}

/**
 * The flash of a native submission of `action` and the session's CSRF token. In SSR they come from
 * the server's form plugin, and the flash goes into the page state; in the browser, from that state
 * (read once) and the `meeko-csrf-token` meta.
 */
function nativeForm(action: string | undefined): { readonly flash: FormFlash | undefined; readonly csrfToken: string | undefined } {
	const source = findContext(formFlashKey)
	if (source) {
		const path = action === undefined ? undefined : actionPathname(action)
		const flash = path !== undefined && source.flash?.action === path ? source.flash : undefined
		if (flash) findState(formStateKey(flash.action), () => flash)
		return { flash, csrfToken: source.csrfToken }
	}
	const document = (globalThis as { document?: Document }).document
	// A server render without the plugin (a host's own handler) has neither.
	if (!document && setupPhase() === 'render') return { flash: undefined, csrfToken: undefined }
	const csrfToken = document?.querySelector?.('meta[name="meeko-csrf-token"]')?.getAttribute('content') || undefined
	if (action === undefined) return { flash: undefined, csrfToken }
	const state = findState<unknown>(formStateKey(actionPathname(action)), () => null)
	const flash = parseFormFlash(untrack(() => state?.value))
	// Once shown, a later mount of the form (another navigation to the page) starts from `initial`.
	if (flash && state && setupPhase() === 'mount') state.value = null
	return { flash, csrfToken }
}

/**
 * The default `submit` of a form with `action`: a JSON `POST` with the browser's CSRF token, which
 * rejects with a `ClientError` (its `issues` reach the fields) like the generated `api` client. The
 * query of the action travels as such, so that `[x]` in it is not read as a route parameter.
 */
function postJson(action: string, body: unknown): Promise<unknown> {
	const search = action.indexOf('?')
	const hash = action.indexOf('#')
	const query: Record<string, string | string[]> = {}
	if (search !== -1 && (hash === -1 || search < hash)) {
		for (const [key, value] of new URLSearchParams(action.slice(search + 1, hash === -1 ? undefined : hash))) {
			const current = query[key]
			query[key] = current === undefined ? value : Array.isArray(current) ? [...current, value] : [current, value]
		}
	}
	return requestApi({ clientKey: 'form', pathname: actionPathname(action), method: 'POST' }, { body, query }, createBrowserClientOptions())
}

const skipped: FormSubmission<never> = Object.freeze({ ok: false, reason: 'skipped' })

/** The `<form>` of a submit event (its `currentTarget`), or of the control that sent it. */
function formOf(event: Event | undefined): ParentNode | undefined {
	const target = (event?.currentTarget ?? event?.target) as (Element & { form?: unknown }) | null | undefined
	if (!target || typeof target !== 'object') return undefined
	if ((target as Element).localName === 'form') return target
	if (target.form && typeof target.form === 'object') return target.form as ParentNode
	return typeof target.closest === 'function' ? (target.closest('form') ?? undefined) : undefined
}

/** After the bindings have written the new messages and before the next paint. */
function afterPaint(work: () => void): void {
	const frame = (globalThis as { requestAnimationFrame?: (callback: () => void) => unknown }).requestAnimationFrame
	if (typeof frame === 'function') frame(work)
	else setTimeout(work, 0)
}

/** A field name as a piece of an HTML ID: letters, digits, `-` and `_`, the rest encoded. */
function idSegment(name: string): string {
	return name.replace(/[^A-Za-z0-9-]/g, (character) => `_${character.codePointAt(0)!.toString(36)}`)
}

const empty: Readonly<Record<string, string>> = Object.freeze({})

/** Every message of the form by path, in the order the schema or the server gave them. */
type Messages = Readonly<Record<string, readonly string[]>>
const noMessages: Messages = Object.freeze(Object.create(null) as Record<string, readonly string[]>)
const noStrings: readonly string[] = Object.freeze([])
const noFields: ReadonlySet<string> = new Set()

/** What `reset`, `load` and `commit` ask of each field array of a form. */
interface ArrayHooks {
	readonly root: string
	/** Keys that follow the items after a write that is not an operation. */
	readonly reconcile: () => void
	/** The rows after the array was replaced: fresh keys, or the ones of the `key` option. */
	readonly renew: () => void
	/** The current rows are now the reference rows. */
	readonly rebase: () => void
}

/** Where a field array lives: a top-level path, or an array inside a row, whose path follows its parent row. */
interface ArrayPlace {
	/** What error messages call the array: `useFieldArray(form, "items")` or `row.array("items")`. */
	readonly label: string
	readonly root: string
	/** The field of the array itself. */
	readonly field: FormField<unknown>
	/** The start of the IDs of its rows' fields. */
	readonly idBase: string
	/** The dotted path now. */
	readonly path: () => string
	/** The segments below the top-level key, now. */
	readonly rest: () => readonly string[]
	/** The array of the reference (`initial`, `load` or `commit`) that this one is compared with. */
	readonly baselineList: () => unknown
}

/** A field array and what releases it. */
interface ArrayHandle {
	readonly array: FieldArray<unknown>
	readonly dispose: () => void
}

/** A row of a field array: its key, its index, the fields built for it and the root that owns them. */
interface RowRecord {
	readonly key: string
	readonly index: Signal<number>
	readonly fields: Map<string, FormField<unknown>>
	/** The arrays inside the row (`row.array(sub)`), by subpath: they live and die with it. */
	readonly arrays: Map<string, ArrayHandle>
	readonly ids: string[]
	row: FieldRow<unknown>
	owner: object | undefined
	release: () => void
	disposed: boolean
}

const noItems: readonly unknown[] = Object.freeze([])
const noRows: readonly FieldRow<unknown>[] = Object.freeze([])
const noop = (): void => {}
/** The array that a row already removed gives: no rows and no effect for any operation. */
const removedArray: FieldArray<unknown> = Object.freeze({
	rows: signal(noRows),
	length: signal(0),
	push: noop,
	prepend: noop,
	insert: noop,
	remove: noop,
	move: noop,
	swap: noop,
	update: noop,
	replace: noop,
	error: signal<string | undefined>(undefined),
	errors: signal<readonly string[]>(noStrings),
	touched: signal(false),
	dirty: signal(false),
})
/** The field array factory of each form, which `useFieldArray` reaches without a public method on `Form`. */
const arrayFactories = new WeakMap<object, (path: string, options?: { readonly key?: (item: never) => string | number }) => FieldArray<unknown>>()

/**
 * The field array of `path` in `form`, always the same object for the same path. Internal: the
 * public entry point is `useFieldArray`.
 */
export function fieldArrayOf<Item>(form: unknown, path: string, options?: { readonly key?: (item: Item) => string | number }): FieldArray<Item> {
	const factory = form !== null && typeof form === 'object' ? arrayFactories.get(form) : undefined
	if (!factory) throw new TypeError('useFieldArray() expects the form that useForm() returns')
	return factory(path, options as { readonly key?: (item: never) => string | number } | undefined) as FieldArray<Item>
}

/** What a field is made of: where it lives now (a constant path, or a row that moves) and its reference. */
interface FieldSpec {
	readonly root: string
	readonly id: string
	/** The dotted path now; a row reads its index, so what depends on it follows the row. */
	readonly name: () => string
	/** The path below the top-level key, now. */
	readonly segments: () => readonly string[]
	/** The reference value (`initial`, `load` or `commit`). */
	readonly baseline: () => unknown
	/** A row of a field array: `name` is a getter, and a row that was removed neither writes nor answers. */
	readonly row?: {
		readonly alive: () => boolean
		readonly hasBaseline: () => boolean
		/** Whether the top-level value `current` still has an item at the row's index. */
		readonly holds: (current: unknown) => boolean
	}
}

/** An asynchronous validation in flight: the whole form, or only some of its fields. */
interface ValidationRun {
	readonly all: boolean
	readonly fields: ReadonlySet<string>
}

/** What a validation saw: its issues, or `undefined` if the schema threw or rejected. */
interface Settled {
	readonly issues: readonly ValidationIssue[] | undefined
}

/** The first message of each path, which is what `form.errors` shows. */
function firstMessages(messages: Messages): Readonly<Record<string, string>> {
	const paths = Object.keys(messages)
	if (paths.length === 0) return empty
	const first: Record<string, string> = {}
	for (const path of paths) first[path] = messages[path]![0]!
	return Object.freeze(first)
}

function rootOf(path: string): string {
	const dot = path.indexOf('.')
	return dot === -1 ? path : path.slice(0, dot)
}

function belongsTo(path: string, key: string): boolean {
	return path === key || path.startsWith(`${key}.`)
}

/** Whether `path` is one of the scopes or lies under one of them. */
function covered(scopes: Iterable<string>, path: string): boolean {
	for (const scope of scopes) if (belongsTo(path, scope)) return true
	return false
}

const noSegments: readonly string[] = Object.freeze([])
const noPaths: ReadonlySet<string> = new Set()
/** The levels a path can have: the depth of the `Paths` type, plus the top-level key. */
const pathLevels = 5

/** Every path under `value`, down to {@link pathLevels} levels, appended to `found`. */
function collectPaths(value: unknown, prefix: string, level: number, found: string[]): void {
	if (level >= pathLevels) return
	if (Array.isArray(value)) {
		for (let index = 0; index < value.length; index++) {
			found.push(`${prefix}.${index}`)
			collectPaths(value[index], `${prefix}.${index}`, level + 1, found)
		}
	} else if (isPlainObject(value)) {
		for (const key of Object.keys(value)) {
			found.push(`${prefix}.${key}`)
			collectPaths(value[key], `${prefix}.${key}`, level + 1, found)
		}
	}
}

/** The index an array segment names (`"0"`, `"12"`), or `undefined` for any other text. */
function arrayIndex(segment: string): number | undefined {
	return /^(?:0|[1-9]\d*)$/.test(segment) ? Number(segment) : undefined
}

/** The value `segments` reach from `root`: `undefined` below a missing parent or beyond an array. */
function valueAtPath(root: unknown, segments: readonly string[]): unknown {
	let current = root
	for (const segment of segments) {
		if (current === null || typeof current !== 'object') return undefined
		if (Array.isArray(current)) {
			const index = arrayIndex(segment)
			current = index === undefined ? undefined : current[index]
		} else {
			current = Object.hasOwn(current, segment) ? (current as Record<string, unknown>)[segment] : undefined
		}
	}
	return current
}

/** What {@link writeAtPath} returns for a write that cannot be made: nothing is written. */
const refused: unique symbol = Symbol('meeko.refused-write')

/**
 * A copy of `current` with `value` at `segments[index..]`: it duplicates only the objects and
 * arrays along the path and shares the rest. A missing (`undefined` or `null`) parent becomes a
 * plain object for a property name; an array index at or beyond `length`, or a segment that the
 * value at that level cannot hold, is out of range: it throws a `RangeError` in development and
 * returns {@link refused} otherwise. Writing an index never grows an array.
 */
function writeAtPath(current: unknown, segments: readonly string[], index: number, value: unknown, name: string): unknown {
	const segment = segments[index]!
	const last = index === segments.length - 1
	const below = (existing: unknown): unknown => (last ? value : writeAtPath(existing, segments, index + 1, value, name))
	const outOfRange = (reason: string): typeof refused => {
		if (isDevelopment()) throw new RangeError(`useField(form, "${name}"): cannot write, ${reason}`)
		return refused
	}
	if (Array.isArray(current)) {
		const at = arrayIndex(segment)
		if (at === undefined) return outOfRange(`"${segment}" is not an array index`)
		if (at >= current.length) return outOfRange(`index ${at} is out of range (the array has ${current.length} ${current.length === 1 ? 'item' : 'items'}; writing an index does not grow an array)`)
		const item = below(current[at])
		if (item === refused) return refused
		const copy = current.slice()
		copy[at] = item
		return copy
	}
	if (current === undefined || current === null) {
		if (arrayIndex(segment) !== undefined) return outOfRange(`index ${segment} is out of range (there is no array there; writing an index does not grow an array)`)
		const item = below(undefined)
		return item === refused ? refused : { [segment]: item }
	}
	if (!isPlainObject(current)) return outOfRange(`"${segment}" is below a value that is not a plain object or an array`)
	const item = below(Object.hasOwn(current, segment) ? current[segment] : undefined)
	if (item === refused) return refused
	const copy = Object.assign(Object.create(Object.getPrototypeOf(current) as object | null) as Record<string, unknown>, current)
	copy[segment] = item
	return copy
}

function isThenable<T>(value: T | Promise<T>): value is Promise<T> {
	return value !== null && typeof value === 'object' && typeof (value as { then?: unknown }).then === 'function'
}

/** The same `path` the server sends in `issues`: the keys of a Standard Schema issue joined with `.`. */
function issuePath(path: unknown): string {
	if (!Array.isArray(path)) return ''
	return path
		.map((segment: unknown) => {
			const key = segment !== null && typeof segment === 'object' && 'key' in segment ? (segment as { key: unknown }).key : segment
			return typeof key === 'symbol' ? (key.description ?? '') : String(key)
		})
		.join('.')
}

function publicIssues(issues: readonly unknown[] | undefined): ValidationIssue[] {
	const result: ValidationIssue[] = []
	for (const issue of issues ?? []) {
		if (issue === null || typeof issue !== 'object') continue
		const { message, path } = issue as { message?: unknown; path?: unknown }
		if (typeof message === 'string' && message) result.push({ path: issuePath(path), message })
	}
	return result
}

/** A `ClientError`, also from another copy of the runtime (a separate Vite module graph). */
function isClientError(value: unknown): value is Error & { readonly code: string; readonly issues?: readonly ValidationIssue[] } {
	return value instanceof Error && value.name === 'ClientError' && typeof (value as { code?: unknown }).code === 'string'
}

function issuesOf(value: unknown): readonly ValidationIssue[] | undefined {
	if (!isClientError(value) || !Array.isArray(value.issues)) return undefined
	return value.issues.filter((issue) => typeof issue?.path === 'string' && typeof issue.message === 'string')
}

function messageOf(value: unknown): string {
	if (value instanceof Error) return value.message || value.name
	return String(value)
}

function toError(value: unknown): Error {
	return value instanceof Error ? value : new Error(String(value), { cause: value })
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (value === null || typeof value !== 'object') return false
	const prototype = Object.getPrototypeOf(value) as unknown
	return prototype === Object.prototype || prototype === null
}

function copyValue(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(copyValue)
	if (value instanceof Date) return new Date(value.getTime())
	if (isPlainObject(value)) return copyValues(value)
	return value
}

function copyValues(values: Record<string, unknown>): Record<string, unknown> {
	const copy: Record<string, unknown> = {}
	for (const [key, value] of Object.entries(values)) copy[key] = copyValue(value)
	return copy
}

/** Equality by content for arrays and plain objects, as `dirty` compares field values. */
function sameValue(left: unknown, right: unknown): boolean {
	if (Object.is(left, right)) return true
	if (Array.isArray(left)) {
		return Array.isArray(right) && left.length === right.length && left.every((item, index) => sameValue(item, right[index]))
	}
	if (left instanceof Date && right instanceof Date) return left.getTime() === right.getTime()
	if (isPlainObject(left) && isPlainObject(right)) {
		const leftKeys = Object.keys(left)
		return leftKeys.length === Object.keys(right).length && leftKeys.every((key) => Object.hasOwn(right, key) && sameValue(left[key], right[key]))
	}
	return false
}
