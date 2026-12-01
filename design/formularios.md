# Formularios: composables al nivel de vee-validate, y por encima

**Estado: especificación aprobada, sin implementar (1 de diciembre de 2026).** Este documento no se publica en la web: `docs/` es la documentación pública y describe sólo lo que existe. Cuando cada paso se implemente, su documentación de usuario va a `docs/framework-api.md` (y `docs/en/`), al CHANGELOG y a `docs/stability.md`, y este archivo se actualiza con lo que cambió respecto al plan.

## Objetivo

Un sistema de formularios que cubra lo que ofrece vee-validate en el navegador y lo supere apoyándose en lo que Meeko ya tiene y una librería de cliente no puede tener:

- tipos de punta a punta, del schema a cada ruta de campo, comprobados por `meeko check`;
- SSR e hidratación con IDs estables;
- envío sin JavaScript contra rutas de API con `form`, con el mismo schema y los mismos mensajes;
- un servidor de lenguaje que conoce las rutas de API y sus schemas.

## Principios

1. **Sólo composables.** No hay componentes `<Form>`, `<Field>` ni `<ErrorMessage>`. Los controles de `@meekojs/ui` aceptan `bind:field` (ya entregado), pero el sistema no depende de ellos.
2. **El formulario se pasa siempre explícito.** `useField(form, 'email')`, nunca `useField('email')` por contexto: el nombre se comprueba contra el schema, no hay ambigüedad con dos formularios y no hay registro de campos.
3. **Una ruta, un objeto.** La misma ruta devuelve siempre el mismo objeto de campo (`useField(form, 'email') === form.field('email')`).
4. **Todo aditivo.** Ningún formulario existente cambia de comportamiento: `validateOn` vale `'submit'` por defecto y `pending`, `form.field` y `form.fields` se conservan.
5. **La ruta de API se escribe una vez.** `action` tipado, `form.formAttrs` y `submit` por defecto eliminan las repeticiones del ejemplo actual (`action` en `useForm`, `action` en `<form>` y `api.x.post` en `submit`).

## Punto de partida (1.14)

`useForm` (`packages/meeko/src/app/composables/useForm.ts`) tiene una señal por clave de primer nivel de `initial`, validación con Standard Schema al enviar, revalidación en cada cambio de los campos con error (y de los que dependen de ellos), `issues` del servidor por ruta, `errors` (primer mensaje por ruta), `error`, `failure`, `pending`, `submitted`, `dirty` del formulario, `submit`, `trySubmit`, `reset`, `load`, `commit`, `field(name)` (sólo primer nivel), `focusInvalid`, `action` (flash del envío nativo) y `csrfToken`. El servidor (`packages/meeko/src/server/forms/index.ts`, `server/api/runtime.ts`) atiende formularios nativos en las rutas con `form`, con `formObject`, que sólo entiende `nombre` y `nombre[]`.

## Fase 1: estado por campo y cuándo validar

### `useField(form, path)`

```ts
function useField<Values, Result, P extends Paths<Values>>(form: Form<Values, Result>, path: P): FormField<PathValue<Values, P>>
```

En la fase 1, `P` es una clave de primer nivel; la fase 2 admite rutas anidadas. Devuelve el `FormField` actual ampliado:

| Miembro                                    | Desde | Qué es                                                                                                                                           |
| ------------------------------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`, `id`, `errorId`, `hintId`          | 1.5   | Sin cambios.                                                                                                                                     |
| `value`, `error`, `invalid`, `describedBy` | 1.5   | Sin cambios.                                                                                                                                     |
| `errors`                                   | nuevo | `ReadonlySignal<readonly string[]>`: todos los mensajes del campo y de sus rutas anidadas; `error` sigue siendo el primero.                      |
| `touched`                                  | nuevo | `ReadonlySignal<boolean>`: el control perdió el foco al menos una vez (o hubo un envío; véase abajo).                                            |
| `dirty`                                    | nuevo | `ReadonlySignal<boolean>`: el valor difiere de su referencia (la misma de `form.dirty`), comparando por contenido.                               |
| `validating`                               | nuevo | `ReadonlySignal<boolean>`: hay una validación asíncrona en curso que incluye este campo.                                                         |
| `attrs`                                    | nuevo | `ReadonlySignal<{ id; name; 'aria-invalid'?; 'aria-describedby'? }>` para `bind="campo.attrs.value"`. Nunca lleva manejadores (véase el `blur`). |
| `optionAttrs(value)`                       | nuevo | Los `attrs` de una opción de un grupo de radios: `id` `${id}__${segmento(value)}`, el mismo `name`, `value` y `aria-invalid` mientras hay error. |
| `blur()`                                   | nuevo | Marca `touched` y valida el campo si el modo es `'blur'`. Lo llama el `focusout` automático; sirve para `on:blur` manual.                        |
| `validate()`                               | nuevo | `Promise<boolean>`: valida este campo ahora, como al salir de él, y muestra sus mensajes.                                                        |
| `reset()`                                  | nuevo | Devuelve el campo a su valor de referencia y borra sus mensajes y `touched`.                                                                     |
| `setError(message)`                        | nuevo | Pone (o, con `undefined`, quita) un mensaje del campo, que se comporta como uno del servidor: sólo lo quita un cambio del propio campo.          |

`form.field(name)` se mantiene y devuelve el mismo objeto. La documentación pasa a recomendar `useField`.

### Opciones y miembros nuevos de `useForm`

```ts
useForm({ schema, initial, submit, validateOn: 'blur' })
```

| Nuevo               | Qué es                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `validateOn`        | `'submit' \| 'blur' \| 'change'`, por defecto `'submit'`. Sólo a nivel de formulario en esta fase (no por campo).                           |
| `touched`           | `ReadonlySignal<boolean>`: algún campo está `touched`.                                                                                      |
| `submitCount`       | `ReadonlySignal<number>`: intentos de envío que llegaron a validar (los `skipped` no cuentan).                                              |
| `validating`        | `ReadonlySignal<boolean>`: validación asíncrona en curso (al enviar o al revalidar).                                                        |
| `submitting`        | `ReadonlySignal<boolean>`: `submit` en curso. `pending` conserva su significado (un envío en curso, con su validación asíncrona).           |
| `validate()`        | `Promise<boolean>`: valida todo el formulario sin enviar, muestra los mensajes y marca todos los campos `touched`.                          |
| `setErrors(issues)` | Acepta `readonly ValidationIssue[]` o `Record<ruta, mensaje>`; se comportan como `issues` del servidor. Con `[]` o `{}` borra los mensajes. |

### Semántica de `validateOn`

- `'submit'` (actual): nada se valida hasta el primer envío.
- `'blur'`: al salir de un campo (`blur()`) se valida y se muestran **sus** mensajes. En `'change'` también se valida al salir, para que un campo escrito por primera vez muestre su error sin esperar a otro cambio.
- `'change'`: cada cambio de un campo `touched` valida ese campo. Antes de tocarlo no se muestran mensajes, para no marcar en rojo un campo mientras se escribe por primera vez.
- En los tres modos se mantiene la regla actual: un campo que ya muestra un error se revalida en cada cambio, y también los demás campos con errores del schema (dependencias como una confirmación de contraseña). Con `'blur'` esto da el comportamiento «eager» sin un cuarto modo.
- El schema se ejecuta siempre sobre el formulario entero; sólo se aplican los mensajes de los campos afectados. Con un schema asíncrono sólo se aplica la validación más reciente (como hoy).
- Un envío marca todos los campos `touched`.

### `blur` automático por `focusout`

`bind="obj"` rechaza por diseño las claves `on*` (`MEEK113`), así que `attrs` no puede llevar `onBlur`. En su lugar:

- `useForm`, en el navegador y mientras el componente está montado, registra un único listener `focusout` en `document` (capturado, para no depender de que el evento burbujee desde un shadow root) y lo quita al desmontarse. En SSR no registra nada.
- El formulario guarda un mapa `id → ruta` de cada campo creado. Un `focusout` cuyo `target.id` es exactamente el `id` de un campo, o el de una de sus opciones (`${id}__…`), llama a su `blur()`. Nunca se compara por prefijo: un campo puede llamarse `email-confirm`, y `idSegment` no produce `__` dentro de un nombre. El prefijo sale de `useId`, así que dos formularios de la página no se confunden.
- Los controles de `@meekojs/ui` con `bind:field` ya ponen el `id` del campo: funcionan sin cambios.
- `on:blur="campo.blur"` sigue disponible para un control sin el `id` del campo.
- Pasar de un radio a otro del mismo grupo marca el campo `touched` al salir del primero.

### SSR, hidratación y envío nativo

- El estado nuevo (`touched`, `submitCount`, `validating`…) es del navegador y empieza vacío en SSR y al hidratar: no viaja en el payload.
- Con la flash de un envío nativo (`action`), `submitCount` vale `1` y, si falló, los campos con mensajes empiezan `touched`, en SSR y al hidratar, para pintar lo mismo que tras un envío con JavaScript. `reset()` y `load()` devuelven `submitCount` a `0`.
- `model` en un radio exige un `value` literal en la plantilla, así que con `optionAttrs` el `value` se escribe a mano (`value="pro" model="plan.value" bind:id="plan.optionAttrs('pro').id"`) o el radio usa `bind="plan.optionAttrs('pro')"` con `bind:checked` y `on:change`.

## Formularios nativos, `action` y editor

### `action` tipado

- `packages/meeko/src/framework/contracts-generate.ts` ya lee de forma estática `contentType` y `status` de cada `defineApiRoute`. Lee también `form` (presente y distinto de `false`) y genera, junto a los contratos:

  ```ts
  interface GeneratedFormActions {
  	'/api/feedback': { body: FeedbackInput; result: FeedbackOutput }
  	'/api/posts/[id]': { body: PostInput; result: Post }
  }
  ```

- Sólo rutas `POST` (un `<form>` HTML sólo envía `GET` o `POST`, y `GET` no lleva cuerpo).
- `FormAction` es la unión de sus rutas, con los segmentos dinámicos como plantilla (`/api/posts/${string}`) y una query opcional (`` `${ruta}?${string}` ``).
- `useForm({ action })` se tipa con `FormAction`. Sin tipos generados (librerías, pruebas), `GeneratedFormActions` está vacío y `action` acepta `string`, como `RouteId`.
- Resultado: autocompletado en el editor, y error en el editor, `meeko check` y `meeko build` si la ruta no existe o no declara `form`.
- No se comprueba `initial` contra el `body` de la ruta: un formulario tiene campos sólo de interfaz (como `confirm`) y daría falsos errores. `MEEK146` cubre lo que viaja sin JavaScript.

En el servidor de lenguaje (`packages/meeko/src/language-server/app-index.ts`, `appTargetAt`): el literal de `action` es un destino `api`, con hover (método, archivo, schema de `body` con `handlerContract` y las opciones de `form`: `echo`, `redirect`, `files`), ir a la definición del handler y enlace de documento.

### `form.formAttrs` y `submit` por defecto

```html
<form
	bind="form.formAttrs.value"
	on:submit="form.submit"
>
	<input
		type="hidden"
		name="_csrf"
		bind:value="form.csrfToken"
	/>
	…
</form>
```

- `form.formAttrs`: `ReadonlySignal` con `method: 'post'`, `action` y, **siempre**, `enctype: 'multipart/form-data'` (con `action`), y `novalidate` (con `schema`). `useForm` no sabe en ejecución qué rutas aceptan archivos, y el servidor lee `multipart/form-data` en cualquier ruta con `form` (un campo de archivo vacío se ignora), así que funciona con y sin archivos; `files` de `GeneratedFormActions` queda para los tipos y `MEEK149`.
- `submit` pasa a ser opcional cuando hay `action`: por defecto envía la salida del schema como `body` a esa ruta con `requestApi` (`shared/clients.ts`) y `createBrowserClientOptions()` (`app/runtime/browser-clients.ts`), que ya ponen la cabecera CSRF y lanzan `ClientError` con `issues`. El tipo del resultado sale de `GeneratedFormActions[action]['result']`. Sin `action` ni `submit` es un error de tipos.
- El `_csrf` sigue escrito a mano, porque `bind` no añade hijos; lo vigila `MEEK148`.

### Diagnósticos

Se calculan de forma sintáctica en `packages/meeko/src/language-server/native-forms.ts`, leyendo la plantilla y el script del componente, y llegan a `meeko check`, `meeko build` y el editor por `checkSources` (como `MEEK128`/`MEEK129`); la parte de ruta de `MEEK149` va en `framework/check-app.ts` y en el editor. Regla: ningún falso positivo; lo dinámico o lo que no se puede seguir no avisa. Un `<form>` pertenece al formulario `X` si su `on:submit` es `X.submit` o `X.trySubmit`, una flecha o una función del script que los llama, y `X` es un `const X = useForm({...})` de nivel superior. Un control pertenece a ese `<form>` si está dentro de él (no dentro de un componente).

| Código    | Severidad | Cuándo                                                                                                                                                                                                                                                                                                                     | Acción rápida                                                                  |
| --------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `MEEK146` | aviso     | En un formulario con `action`, un control enlazado a un campo (`model` a su señal, `bind:field` o `bind` a sus `attrs`) cuyo `name` no es la ruta del campo, o que no tiene `name`.                                                                                                                                        | Poner `name="<ruta>"` o usar `bind="<campo>.attrs.value"`.                     |
| `MEEK147` | aviso     | El `<form>` de un formulario con `action` no tiene `method="post"`, no tiene `action` o su `action` no coincide con el de `useForm`.                                                                                                                                                                                       | Sustituir por `bind="<form>.formAttrs.value"`.                                 |
| `MEEK148` | aviso     | Un `<form method="post">` de un formulario con `action` sin `<input type="hidden" name="_csrf">`.                                                                                                                                                                                                                          | Insertar `<input type="hidden" name="_csrf" bind:value="<form>.csrfToken" />`. |
| `MEEK149` | aviso     | Un `<input type="file">` en un formulario cuya ruta no declara `files: true`, o cuyo `<form>` no tiene `enctype="multipart/form-data"` (ni `formAttrs`).                                                                                                                                                                   | Añadir el `enctype`; el aviso de la ruta no tiene acción.                      |
| `MEEK150` | aviso     | Un formulario con `schema` cuyo `<form>` no tiene `novalidate` (ni `formAttrs`) y contiene un control nativo con una restricción estática (`required`, `pattern`, `min`, `max`, `minlength`, `maxlength`, o `type` `email`, `url` o `number`): el navegador valida antes, bloquea el envío y tapa los mensajes del schema. | Añadir `novalidate`.                                                           |

El último código existente al escribir esto es `MEEK145`; si se ocupan antes, se renumeran. Cada código se documenta en la tabla de `docs/stability.md`.

## Fase 2: rutas anidadas y arrays de campos

### Rutas anidadas: lente sobre la señal de primer nivel

- Se conserva una señal por clave de primer nivel; `form.fields.address` sigue siendo `Signal<Address>`.
- `useField(form, 'address.city')` devuelve una **lente**: un objeto con `get value()` que lee la ruta (a través de un `computed`, para que sólo avise si cambia ese valor) y `set value(v)` que escribe en la señal de primer nivel una copia que duplica sólo los niveles de la ruta y comparte el resto. `model` la acepta: sólo exige un `value` escribible (`checkWritableSignal` en `app/runtime/models.ts`).
- El tipo del valor sale de la ruta: `PathValue<Values, 'items.0.price'>`. La profundidad máxima sigue siendo 4, la del tipo `Paths` actual.
- Escribir en una ruta cuyo padre vale `undefined` o `null` crea el objeto intermedio. Un índice de array fuera de rango lanza un `RangeError` en desarrollo y no escribe.
- No hay registro de campos: cualquier ruta del `initial` existe desde el principio. Un campo condicional se expresa en el schema (`v.variant`).

**Hecho (5a).** La lente es `lensSignal` (interno, en `core/reactivity.ts`), porque `model` exige una señal con marca. Los cambios se siguen por ruta: una ruta con mensaje o `touched` cuenta como cambiada sólo si su valor difiere. `Paths` admite cinco segmentos (cuatro niveles bajo la clave). El `RangeError` usa `isDevelopment()`. `Paths` y `PathValue` no se exportan desde `framework` por ahora.

### `useFieldArray(form, path)`

```ts
function useFieldArray<Values, Result, P extends ArrayPaths<Values>>(form: Form<Values, Result>, path: P, options?: { key?: (item: Item) => string | number }): FieldArray<Item>
```

```html
<fieldset
	each:of="items.rows.value"
	each:as="row"
	each:key="row.key"
>
	<input
		model="row.field('name').value"
		bind="row.field('name').attrs.value"
	/>
	<p if:when="row.field('name').error.value">{row.field('name').error.value}</p>
	<button
		type="button"
		on:click="row.remove"
	>
		Quitar
	</button>
</fieldset>
<button
	type="button"
	on:click="() => items.push({ name: '' })"
>
	Añadir
</button>
```

- `rows: ReadonlySignal<readonly FieldRow<Item>[]>`. Cada fila es un objeto estable por clave: `key`, `index: ReadonlySignal<number>`, `value` (lente de la fila), `field(sub)` (subruta tipada contra `Item`, cacheada por clave y subruta) y `remove()`.
- Operaciones: `push`, `prepend`, `insert(index, item)`, `remove(index | index[])`, `move(from, to)`, `swap(a, b)`, `update(index, item)`, `replace(items)`. Cada una escribe un array nuevo a través de la lente.
- Estado del array: `error`, `errors` (mensajes con la ruta del propio array, como «al menos un elemento»), `touched` y `dirty`. Si el array ya muestra un error, cada operación lo revalida.
- **Estado de fila por clave, no por índice.** Errores, `touched` y `dirty` se guardan por clave de fila; mover o quitar filas no renumera nada. Los `issues` del servidor y del schema llegan por índice (`items.2.name`) y se traducen a la clave de la fila de ese índice al recibirlos.
- **Claves deterministas.** Las filas iniciales reciben `r0`, `r1`… en el mismo orden en SSR y en el navegador, y las nuevas siguen el contador. Con `key`, se usa la del elemento (registros con `id`), lo que también mantiene las filas tras `load` o `reset`.
- **IDs estables al reordenar:** `${formId}-items-${clave}-name`; el `<label for>` y el foco sobreviven a `move`. El `name` usa el índice (`items.0.name`) porque el envío nativo necesita el orden; se actualiza al reordenar.
- `dirty` de una fila compara con la fila de la misma clave en la referencia: mover filas no las marca como modificadas (el array sí, porque cambió el orden).
- Al quitar una fila se liberan sus campos (sus `computed`, creados en un root propio por fila).

**Hecho (5b).** El `id` de un campo de fila es `${formId}-${idSegment(path)}-_R${clave}-${idSegment(sub)}`: `idSegment` deja `-` sin codificar, así que el formato `…-items-<clave>-name` podía chocar con un campo de primer nivel con ese nombre, y `_R` (mayúscula) no aparece nunca en un id normal. Cada operación reasigna el estado por ruta (mensajes, `serverPaths`, `touched`, cambios pendientes) en el mismo `batch` que la escritura, y el seguimiento por ruta compara cada fila con su valor anterior alineado por clave. `FieldRow` añade `error`, `errors`, `touched` y `dirty` de la fila. Límite: dos operaciones sobre el mismo array dentro de un mismo `batch` del usuario usan para el seguimiento de cambios sólo la alineación de la última (la reasignación del estado sigue siendo correcta).

### Envío nativo de rutas anidadas

`formObject` (`server/forms/index.ts`) construye objetos y arrays desde nombres con puntos (`items.0.name`, `address.city`), además de los actuales `nombre` y `nombre[]`:

- profundidad máxima 4;
- índice máximo configurable en `form` de la ruta (`maxIndex`, por defecto 1000) y sin huecos: un índice que salta posiciones o supera el máximo responde `400 INVALID_FORM`;
- la protección actual frente a `__proto__`, `constructor` y `prototype` se aplica a cada segmento;
- un nombre que mezcla un segmento como objeto y como array (`a.0` y `a.b`) responde `400 INVALID_FORM`;
- la conversión tipada de segunda pasada (`planFormConversion`) recorre las hojas con issues.

`MEEK146` compara también las rutas anidadas, y el `name` de `attrs` es la ruta con puntos.

**Hecho (5c).** `formObject` lanza `InvalidFormError` (un `ApiError` `INVALID_FORM` que conserva `return`, para volver a la página del formulario). Un segmento vacío se ignora, como un nombre vacío. Un campo de archivo vacío en `items.0.file` crea la fila `items[0] = {}`.

## Fase 3: lo que quedó fuera de las fases 1 y 2

Decidida el 1 de diciembre de 2026 por la sesión coordinadora con las recomendaciones que el usuario aceptó en las fases anteriores; queda abierta a revisión.

1. **`validateOn` por campo** (hecho). Opción `fieldValidateOn?: { [P in Paths<Values>]?: 'submit' | 'blur' | 'change' }` en `useForm`. Un campo usa el modo de su ruta o el del antecesor configurado más cercano (así `items` vale para todas sus filas) y, si no hay ninguno, `validateOn`. No hay opción por llamada de `useField`: dos llamadas podrían pedir modos distintos para el mismo campo.
2. **`echo` anidado** (hecho; el recorte de la cookie va por hojas de `values`, desde la última). Las entradas de `form.echo` pueden ser rutas con puntos. Se devuelve el valor de esa ruta si sólo contiene texto, números y booleanos (en objetos y arrays incluidos), sin archivos y sin ningún segmento con nombre de credencial. La flash guarda un objeto anidado (sin prototipo, como mucho 5 segmentos). Si la cookie no cabe, se quitan entradas de `echo` desde la última y después los issues. `useForm` coloca cada valor en su ruta sobre `initial`.
3. **Arrays dentro de filas** (hecho; una fila ya quitada devuelve un array inerte). Sólo con `row.array(sub)`, un `FieldArray` de la fila cacheado por su clave; no con `useFieldArray(form, 'sections.0.items')`, cuyo índice cambiaría al reordenar. Las claves de las filas hijas cuelgan de la clave de la fila padre y el estado se reasigna en todos los niveles. Ids: `…-_R<padre>-items-_R<hija>-name`. Profundidad: la de `Paths`.
4. **Panel de formularios en las DevTools.** En el panel integrado y en la extensión, para la instancia seleccionada: cada `useForm` con sus valores, todos los mensajes por ruta, `touched` y `dirty` por ruta, `submitCount`, `validating`, `submitting`, el último resultado y `validateOn`; acciones `validate()` y `reset()`. El protocolo 1 crece de forma aditiva (`DevtoolsInstance.forms?` y órdenes opcionales del hook) y sólo existe en desarrollo.
5. **«Generar campos desde el schema»** (hecho; los textos opcionales o anulables también dejan un `TODO`). Acción del editor sobre `useForm({ schema, … })`: añade al script `const <campo> = useField(form, '<campo>')` por clave y, en la plantilla, dentro del `<form>` del formulario o en uno nuevo con `bind="form.formAttrs.value"` y `on:submit="form.submit"`, por campo una `<label>`, el control y su mensaje. Tipos: `string` → `<input>`; `boolean` o `boolean | undefined` → casilla; unión de literales de texto → `<select>` con sus opciones; objeto → sus subrutas; array → `useFieldArray` con su `each`; `number`, `Date` y el resto → un comentario `TODO`, porque `model` en un `<input>` da texto. Con `action`, añade el `_csrf`. Controles nativos.

## Fuera de alcance (por ahora)

- `echo` de valores anidados en la flash: sigue limitado a claves de primer nivel por el tamaño de la cookie (unos 4 KB).
- `validateOn` por campo.
- `useField` por contexto (`provideForm`/`useFormContext`).
- Panel de formularios en las DevTools.
- La acción «Generar campos desde el schema» del editor.

## Comprobaciones previas (resueltas)

- **La lente funciona con `model`.** `model` es estructural: `checkWritableSignal` sólo exige un `value` escribible, y en ejecución lee y escribe `.value`.
- **`submit` por defecto tiene en qué apoyarse.** `requestApi` y `createBrowserClientOptions` ya envían con la cabecera CSRF y convierten los errores en `ClientError` con `issues`.

## Orden de implementación

Un commit por paso, con sus pruebas, su documentación (es y en), su entrada de CHANGELOG y, si añade API, su fila en `docs/stability.md`.

1. **`action` tipado.** Generador (`form` y `files` de cada ruta, `GeneratedFormActions`, `FormAction`) y tipo de `useForm`. Pruebas: generación con rutas estáticas, dinámicas, sin `form` y con `GET`; `meeko check` acepta y rechaza `action`. **Hecho.** Las declaraciones generadas entran en el proyecto `app` (`generatedIncludes` de `framework/type-declarations.ts`), no en el `server`: allí `action` sigue aceptando `string`. Con rutas generadas, un `action` de tipo `string` (no literal) pasa a ser un error de tipos.
2. **Fase 1 de composables.** `useField`, estado por campo, `validateOn`, `focusout`, `validate`, `setErrors`, `submitCount`, `validating`/`submitting`. Pruebas: SSR, hidratación (IDs y estado vacío), actualizaciones en cada modo, flash nativa, liberación del listener al desmontar y dos formularios en la misma página. **Hecho.** `useField` es `form.field` con la comprobación del formulario: el objeto de campo ya lo lleva todo, sin acceso interno.
3. **`form.formAttrs` y `submit` por defecto.** Pruebas: atributos con y sin schema y archivos; envío por defecto con CSRF, `400` con issues y `409`. **Hecho.** La query de `action` va aparte a `requestApi` (un `[` en ella se leería como parámetro de ruta); `submit` sigue siendo obligatorio en las rutas `contentType: "response"`.
4. **Diagnósticos `MEEK146`–`MEEK150` y editor.** Pruebas: cada código con su caso positivo y negativo, cada acción rápida, hover y definición de `action`. **Hecho.** `MEEK150` es un aviso preciso y no una pista: una pista obligaba a ampliar `CompileDiagnostic.severity`, API pública documentada como «sin el campo, es un error». `MEEK148` no se comprueba si el formulario contiene componentes que no son campos, y `MEEK149` de ruta sólo mira las rutas del proyecto, no las de las capas.
5. **Fase 2.** Lente de rutas anidadas → `useFieldArray` → `formObject` anidado. Pruebas: cada operación del array con errores, `touched` y `dirty` siguiendo a su fila; claves e IDs iguales en SSR e hidratación; `key`; límites y `__proto__` del servidor; envío nativo anidado de ida y vuelta. **Hecho** (5a lente, 5b `useFieldArray`, 5c servidor).

Asignación de agentes (según `CLAUDE.md`): pasos 1, 2, 3 y 5 con Sonnet y esfuerzo alto; paso 4 (compilador y servidor de lenguaje) con Opus y esfuerzo alto. La sesión coordinadora revisa cada resultado antes de su commit.

## Registro de decisiones

| Fecha      | Decisión                                                                                                                               |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-01 | Sólo composables, con el formulario explícito (`useField(form, …)`, `useFieldArray(form, …)`), no métodos ni contexto.                 |
| 2026-12-01 | `validateOn` a nivel de formulario, `'submit'` por defecto.                                                                            |
| 2026-12-01 | `blur` automático por `focusout` reconocido por `id`; `on:blur` manual como complemento.                                               |
| 2026-12-01 | Primero en el editor: `action` tipado y diagnósticos de formularios nativos.                                                           |
| 2026-12-01 | No comprobar `initial` contra el `body` de la ruta; `submit` por defecto con `action`; `MEEK146`–`149` avisos, `150` pista.            |
| 2026-12-01 | Fase 2: lente sobre la señal de primer nivel; estado de fila por clave; nombres con puntos en el servidor con límites.                 |
| 2026-12-01 | Fuera de la fase 2: arrays dentro de filas y `echo` anidado.                                                                           |
| 2026-12-01 | Paso 2: IDs de opciones con `__`, `pending` sin cambios, validar al salir también en `'change'`, `submitCount` a 0 con `reset`/`load`. |
| 2026-12-01 | Paso 3: `formAttrs` lleva siempre `multipart/form-data` con `action`; el resultado del `submit` por defecto se deduce de la ruta.      |
| 2026-12-01 | Paso 4: diagnósticos sintácticos sin falsos positivos; `MEEK150` aviso sólo con controles con validación nativa, sin severidad nueva.  |
