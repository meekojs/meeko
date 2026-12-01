import type { ReadonlySignal, Signal } from '../../core/reactivity'
import type { FormAction, GeneratedFormActions } from '../../framework'
import type { ValidationIssue } from '../../shared/clients'
import type { FormFlash } from '../../shared/form-flash'

import { batch, computed, effect, findContext, isDevelopment, lensSignal, signal, untrack } from '../../core/reactivity'
import { ClientError, requestApi } from '../../shared/clients'
import { actionPathname, formStateKey, parseFormFlash } from '../../shared/form-flash'
/**
 * `useForm`: render-scoped form state for SSR and hydration. One writable signal per field, client
 * validation with a Standard Schema, the server's `400` issues mapped onto the same fields, a
 * form-level message, `pending`, `dirty`, `reset` and `load`.
 */
import { createBrowserClientOptions } from '../runtime/browser-clients'
import { componentErrorReporter } from '../runtime/component-errors'
import { formFlashKey } from '../runtime/form-flash'
import { setupPhase, whenMounted } from '../runtime/lifecycle'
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
 *   <p if:when="props.form.errors.value.name">{props.form.errors.value.name}</p>
 * </template>
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework.md#formularios-useform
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
	 * con su salida y lleva los errores a `errors` y `error`. Resuelve con lo que devuelve `submit`,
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
	 * Carga valores en los campos (por ejemplo, un registro para editar). Las claves omitidas
	 * conservan su valor actual. Los valores cargados son la nueva referencia de `dirty`, pero
	 * `reset()` siempre vuelve al `initial` declarado. Limpia errores y estado del último envío.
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
	 * `"items.0.name"`, hasta cuatro niveles): su `value` es una lente sobre la señal de primer nivel.
	 * @since 1.5.0
	 */
	readonly field: <P extends Paths<Values>>(path: P) => FormField<PathValue<Values, P>>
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
 *   <p if:when="props.hint" bind:id="props.field.hintId">{props.hint}</p>
 *   <p if:when="props.field.error.value" bind:id="props.field.errorId">{props.field.error.value}</p>
 * </template>
 * ```
 * ```html
 * <AppField bind:field="form.field('email')" label="Correo" type="email" />
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework.md#componentes-de-campo-formfield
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
	 * `on:blur` en un control sin el `id` del campo.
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

/** Lo que comparten las opciones con `submit` propio y las que lo omiten, sin `submit` ni `action`. */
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
	 * - `'blur'`: al salir del campo (`blur()`, también el `focusout` automático).
	 * - `'change'`: en cada cambio de un campo ya `touched`; al salir de uno nuevo, igual que `'blur'`.
	 *
	 * En los tres modos, un campo que ya muestra un error se revalida en cada cambio, y los demás
	 * campos con errores del schema también. Un mensaje del servidor, de `setError` o de `setErrors`
	 * sólo lo quita un cambio de su campo.
	 * @since 1.15.0
	 */
	readonly validateOn?: 'submit' | 'blur' | 'change'
}

interface FormOptions<Values, Output, Result> extends FormBaseOptions<Values, Result> {
	/** Envía los datos válidos (la salida del schema) y devuelve el resultado, o rechaza. */
	readonly submit: (values: Output) => Result | PromiseLike<Result>
	/**
	 * Ruta del endpoint de API con `form` al que el `<form method="post">` se envía sin JavaScript,
	 * como `"/api/feedback"`. Cuando el navegador vuelve de ese envío, el SSR pinta su resultado:
	 * `errors`, `error` y `failure` de un error, o `submitted` de un envío correcto, y los valores de
	 * los campos que el endpoint lista en `form.echo` (por defecto ninguno: los demás campos parten
	 * de `initial`). La hidratación los conserva. Desde 1.15 se tipa con las rutas de API que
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
	 * es adonde el envío con JavaScript manda `POST` con la salida del schema (o los valores, sin
	 * schema) como cuerpo JSON y la cabecera CSRF; el resultado se tipa con el de esa ruta. Una ruta
	 * con `contentType: "response"` exige `submit`.
	 * @since 1.7.0
	 */
	readonly action: Action
	/** Se omite: el envío por defecto es un `POST` JSON a `action`. Desde 1.15. */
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
 * (`touched`, `dirty`, `errors`, `attrs`…). Mientras el componente que llamó a `useForm` está
 * montado, el navegador marca `touched` al perder el foco un control cuyo `id` es el de un campo.
 *
 * @param options `schema` (opcional), `initial`, `submit` y, opcionales, `errorMessage`, `onSuccess`, `focusInvalid`, `action` y `validateOn`.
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
 *     <p if:when="form.error.value" role="alert">{form.error.value}</p>
 *     <input model="form.fields.name">
 *     <p if:when="form.errors.value.name">{form.errors.value.name}</p>
 *     <button bind:disabled="form.pending.value">Guardar</button>
 *   </form>
 * </template>
 * ```
 * @see https://github.com/meekojs/meeko/blob/main/docs/framework.md#formularios-useform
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
 * @param options `initial`, `submit` y, opcionales, `errorMessage`, `onSuccess` y `focusInvalid`.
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
 * Crea el estado de un formulario con `schema` que no escribe `submit`: con `action`, el envío por
 * defecto manda la salida del schema como cuerpo JSON de un `POST` a esa ruta, con la cabecera CSRF,
 * y lleva a los campos los `issues` de su `400`. El tipo del resultado sale de la ruta que `action`
 * nombra en `GeneratedFormActions`; `unknown` sin tipos generados. Una ruta con
 * `contentType: "response"` exige `submit`, porque el envío por defecto sólo lee JSON.
 *
 * @param options `schema`, `initial`, `action` y, opcionales, `errorMessage`, `onSuccess`, `focusInvalid` y `validateOn`.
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
export function useForm<S extends FormSchema<object, unknown>, Action extends FormAction>(
	options: ActionFormOptions<Complete<SchemaInput<S>>, Action> &
		DefaultSubmitGuard<Action> & {
			/** Standard Schema que valida los campos antes del envío, como un `v.object(...)` de Valibot. */
			readonly schema: S
		},
): Form<Complete<SchemaInput<S>>, DefaultResult<Action>>
/**
 * Crea el estado de un formulario sin schema ni `submit`: con `action`, el envío por defecto manda
 * los valores de los campos como cuerpo JSON de un `POST` a esa ruta, con la cabecera CSRF, y sólo
 * valida el servidor.
 *
 * @param options `initial`, `action` y, opcionales, `errorMessage`, `onSuccess`, `focusInvalid` y `validateOn`.
 * @returns El {@link Form}.
 * @since 1.15.0
 * @example
 * ```ts
 * const form = useForm({ initial: { email: "" }, action: "/api/newsletter" });
 * ```
 */
export function useForm<Values extends object, Action extends FormAction>(options: ActionFormOptions<Values, Action> & DefaultSubmitGuard<Action> & { readonly schema?: undefined }): Form<Values, DefaultResult<Action>>
export function useForm(options: Omit<FormOptions<Record<string, unknown>, unknown, unknown>, 'submit' | 'action'> & { readonly submit?: ((values: unknown) => unknown) | undefined; readonly action?: string | undefined; readonly schema?: FormSchema | undefined }): Form<Record<string, unknown>, unknown> {
	const { schema, initial } = options
	const validateOn = options.validateOn ?? 'submit'
	const keys = Object.keys(initial)
	// The outcome of a native submission of this form, when the browser came back from one.
	const native = nativeForm(options.action)
	const flash = native.flash
	const fields: Record<string, Signal<unknown>> = Object.create(null)
	for (const key of keys) fields[key] = signal(flash?.values && Object.hasOwn(flash.values, key) ? flash.values[key] : initial[key])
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
	// message (or is touched, with `validateOn: 'change'`) joins it when its value differs, not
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
	 * that shows a message (or, with `validateOn: 'change'`, is touched) counts as changed only if
	 * its own value differs, so editing `address.city` keeps the message of `address.zip`; the
	 * top-level path itself counts whenever its signal changes. The browser messages of the other
	 * paths are refreshed too, since their rules may read the changed value (a confirmation that
	 * `v.forward` sends to its field). The schema always runs on the whole form, so this costs
	 * nothing more. Otherwise, a field without an error never gets one before the next submission
	 * or blur.
	 */
	const revalidate = (key: string, before: unknown, after: unknown): void => {
		const candidates = new Set<string>()
		for (const path of Object.keys(untrack(() => store.value))) if (belongsTo(path, key)) candidates.add(path)
		if (validateOn === 'change') for (const path of untrack(() => touchedPaths.value)) if (belongsTo(path, key)) candidates.add(path)
		for (const path of candidates) {
			if (path === key) {
				changed.add(path)
				continue
			}
			const rest = path.slice(key.length + 1).split('.')
			if (!sameValue(valueAtPath(before, rest), valueAtPath(after, rest))) changed.add(path)
		}
		schedule()
	}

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
		if (validateOn === 'submit' || !schema) return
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

	/** Calls the `submit` option, or posts the data to `action` as JSON when there is none. */
	const send = (output: unknown): unknown => {
		if (options.submit) return options.submit(output)
		if (options.action === undefined) throw new TypeError('useForm(): `submit` is required when there is no `action`')
		return postJson(options.action, output)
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
			value = await send(output)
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
		if (options.focusInvalid && !outcome.ok && outcome.reason === 'invalid') focusFirstInvalid(container ?? null)
		return outcome
	}

	const submit = async (event?: Event): Promise<unknown> => {
		const outcome = await trySubmit(event)
		return outcome.ok ? outcome.result : undefined
	}

	const reset = (next?: Partial<Record<string, unknown>> | Event): void => {
		let overrides: Partial<Record<string, unknown>> | undefined = next as Partial<Record<string, unknown>> | undefined
		if (next && typeof next === 'object' && 'preventDefault' in next && typeof next.preventDefault === 'function') {
			next.preventDefault()
			overrides = undefined
		}
		epoch++
		const restored = copyValues(origin)
		if (overrides) for (const key of keys) if (Object.hasOwn(overrides, key)) restored[key] = copyValue(overrides[key])
		serverPaths.clear()
		changed.clear()
		blurred.clear()
		schemaFormError = false
		batch(() => {
			// Errors and `touched` go first, so that the field writes below have nothing to revalidate.
			store.value = noMessages
			touchedPaths.value = noPaths
			submitCount.value = 0
			error.value = null
			failure.value = null
			submitted.value = false
			baseline.value = restored
			for (const key of keys) fields[key]!.value = restored[key]
		})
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
			error.value = null
			failure.value = null
			submitted.value = false
			baseline.value = copyValues(loaded)
			for (const key of keys) fields[key]!.value = loaded[key]
		})
	}

	const commit = (next?: Partial<Record<string, unknown>>): void => {
		batch(() => {
			if (next) for (const key of keys) if (Object.hasOwn(next, key)) fields[key]!.value = next[key]
		})
		baseline.value = copyValues(values())
	}

	const fieldCache = new Map<string, FormField<unknown>>()
	// The `id` of each field created so far; its radio options add `__` and their own segment.
	const fieldIds = new Map<string, string>()
	const fieldOfId = (id: string): string | undefined => {
		const exact = fieldIds.get(id)
		if (exact !== undefined) return exact
		// A field's ID never holds `__`, so the one that ends at a `__` is exactly the field's.
		for (let at = id.indexOf('__'); at !== -1; at = id.indexOf('__', at + 1)) {
			const key = fieldIds.get(id.slice(0, at))
			if (key !== undefined) return key
		}
		return undefined
	}
	const field = (name: string): FormField<unknown> => {
		let entry = fieldCache.get(name)
		if (entry) return entry
		// A top-level key is the field itself, whatever its name; any other path starts at one.
		const root = fieldSet.has(name) ? name : rootOf(name)
		if (!fieldSet.has(root)) throw new TypeError(`useForm(): the form has no field "${name}"`)
		const rest = name === root ? noSegments : name.slice(root.length + 1).split('.')
		if (rest.some((segment) => segment === '' || segment === '__proto__')) throw new TypeError(`useForm(): "${name}" is not a field path`)
		const rootSignal = fields[root]!
		let value: Signal<unknown> = rootSignal
		if (rest.length > 0) {
			// A lens: it reads the path through a computed, which only notifies when that value changes,
			// and writes a copy of the top-level value that duplicates only the levels along the path.
			const read = computed(() => valueAtPath(rootSignal.value, rest))
			value = lensSignal(
				() => read.value,
				(next) => {
					const current = untrack(() => rootSignal.value)
					if (Object.is(valueAtPath(current, rest), next)) return
					const written = writeAtPath(current, rest, 0, next, name)
					if (written !== refused) rootSignal.value = written
				},
			)
		}
		const readValue = (): unknown => value.value
		const baselineValue = (): unknown => valueAtPath(baseline.value[root], rest)
		const id = `${formId}-${idSegment(name)}`
		const errorId = `${id}-error`
		const fieldError = computed(() => {
			const current = errors.value
			if (Object.hasOwn(current, name)) return current[name]
			for (const [path, message] of Object.entries(current)) if (belongsTo(path, name)) return message
			return undefined
		})
		const fieldInvalid = computed(() => fieldError.value !== undefined)
		const fieldMessages = computed(() => {
			const messages: string[] = []
			for (const [path, list] of Object.entries(store.value)) if (belongsTo(path, name)) messages.push(...list)
			return messages.length === 0 ? noStrings : Object.freeze(messages)
		})
		// A control that reads these attributes names its own error: no handler ever travels in them.
		const attrs = computed(() => {
			const base = { id, name }
			return Object.freeze(fieldInvalid.value ? { ...base, 'aria-invalid': 'true' as const, 'aria-describedby': errorId } : base)
		})
		entry = Object.freeze({
			name,
			id,
			errorId,
			hintId: `${id}-hint`,
			value,
			error: fieldError,
			invalid: fieldInvalid,
			describedBy: computed(() => (fieldInvalid.value ? errorId : undefined)),
			errors: fieldMessages,
			touched: computed(() => touchedReach.value.has(name)),
			dirty: computed(() => !sameValue(readValue(), baselineValue())),
			validating: computed(() => runs.value.some((entry) => entry.all || [...entry.fields].some((scope) => belongsTo(scope, name) || belongsTo(name, scope)))),
			attrs,
			optionAttrs: (value: string | number | boolean): { readonly id: string; readonly name: string; readonly value: string; readonly 'aria-invalid'?: 'true' } => {
				const text = String(value)
				const base = { id: `${id}__${idSegment(text)}`, name, value: text }
				return Object.freeze(fieldInvalid.value ? { ...base, 'aria-invalid': 'true' as const } : base)
			},
			blur: () => blurField(name),
			validate: () => validateField(name),
			reset: () =>
				resetField(
					name,
					(next) => {
						value.value = next
					},
					() => baselineValue(),
				),
			setError: (message?: string) => setFieldError(name, message),
		})
		fieldIds.set(id, name)
		fieldCache.set(name, entry)
		return entry
	}

	// In the browser, while the component that made the form is mounted, a control that loses the
	// focus blurs its field: found by the `id` of `form.field`, or of one of its `optionAttrs`.
	if (setupPhase() !== undefined) {
		const browser = currentBrowser()
		whenMounted(() => {
			const target = browser?.document
			if (!target) return undefined
			const listener = (event: Event): void => {
				const origin = typeof event.composedPath === 'function' ? event.composedPath()[0] : undefined
				const source = (origin ?? event.target) as { readonly id?: unknown } | null
				const id = source !== null && typeof source === 'object' && typeof source.id === 'string' ? source.id : ''
				const key = id === '' ? undefined : fieldOfId(id)
				if (key !== undefined) blurField(key)
			}
			// Captured, so that a control inside a shadow root does not need its event to bubble.
			target.addEventListener('focusout', listener, true)
			return () => target.removeEventListener('focusout', listener, true)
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
	const form = { fields, errors, error, failure, pending, submitted, dirty, touched, submitCount, validating, submitting, submit, validate, setErrors, reset, load, trySubmit, commit, field, csrfToken: native.csrfToken, formAttrs } as unknown as Form<Record<string, unknown>, unknown>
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
	return form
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
