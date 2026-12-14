# Meeko forms: `useForm`, `useField`, `useFieldArray`, native forms

Applies to `@meekojs/meeko` 2.1.x. Forms are component state built with `useForm`, validated with any Standard Schema, and optionally submitted as a native `<form method="post">` that works without JavaScript. Schemas and API routes follow framework-server.md; template syntax follows components.md.

## Basics

- `useForm`, `useField` and `useFieldArray` are **auto-imported** in app code. The types `Form`, `FormField`, `FormSubmission`, `FieldArray` and `FieldRow` are auto-imported as types there too, but not in `server/`, `shared/` or `<script server>`. `FormAction` is not: `import type { FormAction } from '@meekojs/meeko/framework'`.
- Call `useForm` at the top level of `<script>`, before any `await` (field IDs come from `useId`, so call order matters).
- The form is not in the SSR payload: the server renders it from `initial` and the browser recreates it with the same `initial`, so `initial` must depend only on props, route data and state. Text typed before hydration is kept. `submit` never runs on the server.
- With a schema, fields have its **input** type and `submit` receives its **output** (`v.transform` can turn text into a number). Without one, only the server validates and fields have the type of `initial`.
- Schemas exported from `shared/schemas` are auto-imported (examples do not import them).

## Complete example: schema, route, component

```ts
// shared/schemas/contact.ts
import * as v from 'valibot'

export const contactInput = v.object({
	email: v.pipe(v.string(), v.email('Enter a valid email.')),
	message: v.pipe(v.string(), v.minLength(10, 'Write at least 10 characters.')),
	updates: v.optional(v.boolean(), false), // an unchecked checkbox sends nothing natively
})
export const contactSaved = v.object({ id: v.string() })
```

```ts
// server/api/contact.post.ts
export default defineApiRoute({
	body: contactInput,
	response: contactSaved,
	status: 201,
	form: { echo: ['email', 'message'], redirect: (saved) => `/contact/thanks?id=${saved.id}` }, // accepts a native form (since 1.7)
	handler: ({ body }) => saveContact(body),
})
```

```html
<!-- app/pages/contact.meeko -->
<script lang="ts">
	const form = useForm({
		schema: contactInput,
		initial: { email: '', message: '', updates: false },
		action: '/api/contact', // typed against the POST routes that declare `form` (since 1.15)
		focusInvalid: true,
	})
	const email = useField(form, 'email')
	const message = useField(form, 'message')
</script>

<template>
	<form bind="form.formAttrs.value" on:submit="form.submit">
		<input type="hidden" name="_csrf" bind:value="form.csrfToken" />
		<p if="form.error.value" role="alert">{form.error.value}</p>
		<label bind:for="email.id">Email</label>
		<input type="email" model="email.value" bind="email.attrs.value" />
		<p if="email.error.value" bind:id="email.errorId">{email.error.value}</p>
		<label bind:for="message.id">Message</label>
		<textarea model="message.value" bind="message.attrs.value"></textarea>
		<p if="message.error.value" bind:id="message.errorId">{message.error.value}</p>
		<label><input type="checkbox" name="updates" model="form.fields.updates" /> Send me updates</label>
		<button bind:disabled="form.pending.value">Send</button>
		<p if="form.submitted.value">Thank you!</p>
	</form>
</template>
```

With JavaScript, `form.submit` cancels the native submit, validates (only to show the messages) and POSTs the field values as typed, the schema **input**, as JSON (with the CSRF header; since 1.18, the route transforms once). Without it, the browser posts the fields to `/api/contact`; the server validates with the **same** `body` schema, answers `303` back to the page and the page SSR renders the result. Without `action`, write `submit: (values) => api.contact.post({ body: values })` and a plain `<form on:submit="form.submit" novalidate>`.

## `useForm(options)`

| Option            | Type / default                               | Notes                                                                                                                                                                               |
| ----------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initial`         | required                                     | One value per field. With a schema, one key per **input** key, optional ones included (`undefined`); a missing key is a type error.                                                 |
| `schema`          | Standard Schema v1                           | Validates on submit and revalidates (below). Valibot, Zod, ArkType...                                                                                                               |
| `submit`          | `(values) => Result \| PromiseLike<Result>`  | Required without `action`, and with a `contentType: 'response'` route. Optional with `action` since 1.15 (default: JSON `POST`).                                                    |
| `action`          | `FormAction` (string)                        | Since 1.7. Path of a `POST` route with `form`, such as `'/api/feedback'`. Enables native submit, the SSR result, `formAttrs`, `csrfToken`. Typed from the routes since 1.15.        |
| `errorMessage`    | `(failure) => string`                        | Text for `error` on a failure without `issues` (`409`, network). Default `failure.message` (a `ClientError`'s is its `code`).                                                       |
| `onSuccess`       | `(result, form) => void`                     | Since 1.5. After a successful submit, `submitted` already `true`: `(saved, form) => form.commit({ name: saved.name })`.                                                             |
| `focusInvalid`    | `boolean`, `false`                           | Since 1.5. After a submit with field errors, focuses the first invalid control of the `<form>` (by `name`, `field.id` or `aria-invalid="true"`).                                    |
| `validateOn`      | `'submit' \| 'blur' \| 'change'`, `'submit'` | Since 1.15. When a field with no message yet shows schema messages.                                                                                                                 |
| `fieldValidateOn` | `{ [path]?: mode }`                          | Since 1.15. Per-path override: a field uses its own path's mode, its nearest configured ancestor's, or `validateOn` (`items` covers every row, also after `move`). Paths are typed. |

## Returned `Form<Values, Result>`

All signals are read-only except `fields`.

| Member                     | Description                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fields.<key>`             | Writable `Signal` per top-level key, for `model` (and `model:name` on a component).                                                                          |
| `errors`                   | Signal `{ [path]?: string }`, first message per path: `errors.value.name`, `errors.value['items.0.name']`.                                                   |
| `error`                    | Signal `string \| null`: whole-form message (issue at path `''`, an issue for a key the form lacks, or `errorMessage` text).                                 |
| `failure`                  | Signal `Error \| null`: original error of the last failed submit (a `400`'s `ClientError` included).                                                         |
| `pending`                  | `true` while `trySubmit` runs (async validation + `submit`). Typing never changes it.                                                                        |
| `submitting`, `validating` | Since 1.15. `submit` is running; any async validation is running (submit, revalidation, blur, `validate()`).                                                 |
| `submitted`, `dirty`       | Last submit succeeded; any field differs from its baseline (`initial`, `load` or `commit`), compared by content.                                             |
| `touched`, `submitCount`   | Since 1.15. Any field touched; submits that reached validation (`'skipped'` ones do not count; `reset` and `load` set `0`).                                  |
| `submit(event?)`           | `Promise<Result \| undefined>`. Does `preventDefault`, validates, runs `submit`; ignores a second submit in flight. Never rejects.                           |
| `trySubmit(event?)`        | Since 1.5. Same, resolves a `FormSubmission<Result>`. Never rejects.                                                                                         |
| `reset(values?)`           | Back to `initial`, even after `load`/`commit`; `values` are merged over it as the new baseline. Clears messages and submit state. Accepts the `reset` event. |
| `load(values)`             | Merges a record into the fields (omitted keys keep their value), takes it as the `dirty` baseline, clears messages. For records that arrive later.           |
| `commit(values?)`          | Since 1.5. Writes `values` and takes current values as the new baseline (`dirty` -> `false`); keeps `submitted`, messages and `touched`.                     |
| `field(path)`              | `FormField` of a top-level or nested path; the same object as `useField(form, path)`.                                                                        |
| `validate()`               | Since 1.15. `Promise<boolean>`: validates the whole form without submitting, shows messages, touches every field.                                            |
| `setErrors(issues)`        | Since 1.15. Replaces every message with `{ path, message }[]` or `{ [path]: message }` like a `400`'s; `[]`/`{}` clears. Unknown path goes to `error`.       |
| `csrfToken`                | Since 1.7. **`string \| undefined`, not a signal**, for the hidden `_csrf` field (SSR: session token; browser: `meeko-csrf-token` meta tag).                 |
| `formAttrs`                | Since 1.15. Signal of `<form>` attributes (see Native forms).                                                                                                |

`FormSubmission<Result>`: `{ ok: true, result }`; `{ ok: false, reason: 'invalid', errors, error, failure }` (schema or `issues`); `{ ok: false, reason: 'error', error, failure }` (`409`, network, no `issues`); `{ ok: false, reason: 'skipped' }` (in flight, SSR, or a `reset` discarded it).

Use `const outcome = await form.trySubmit(event)` in a script function when you need the result (`on:submit="send"`).

### Validation behavior

- The schema always runs on the whole form; only the messages of the affected fields apply. The first message per path wins.
- `validateOn: 'submit'` (default): nothing before the first submit. `'blur'`: leaving a field validates it and shows only its messages. `'change'`: each change of a touched field validates it; an untouched field shows nothing until left.
- A field already showing a message is revalidated on every change, and so are the other fields with schema errors (a `v.forward(v.partialCheck(...), ['confirm'])` confirmation clears when the password is fixed).
- Server messages (`400` issues, `ApiError` issues, `setError`, `setErrors`) go away only when **their own** field changes. Editing `address.city` keeps the message of `address.zip`; writing the whole object clears only paths whose value changed.

## `useField(form, path)` and field state (since 1.15)

Returns the same object as `form.field(path)`, always the same per path. `path` is checked against `initial` and the value type follows it. It can be called anywhere, not only in a component script.

| Member                                        | Description                                                                                                                                                      |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value`                                       | Writable `Signal` for `model` (a lens for nested paths).                                                                                                         |
| `name`, `id`, `errorId`, `hintId`             | Strings. `name` is the dotted path (what a native submit sends). IDs come from `useId` (same in SSR and hydration; `${id}-error`, `${id}-hint`).                 |
| `error`, `errors`                             | First message (`string \| undefined`) and every message of the path and its sub-paths.                                                                           |
| `invalid`, `describedBy`                      | `true` with any error; `errorId` while there is one, else `undefined`.                                                                                           |
| `touched`, `dirty`, `validating`              | Signals. `touched`: left at least once, or a submit/`validate()` happened; a parent reflects its children.                                                       |
| `attrs`                                       | Signal `{ id, name }` plus `aria-invalid: 'true'` and `aria-describedby` while there is an error. Never has handlers: `bind="field.attrs.value"`.                |
| `optionAttrs(value)`                          | Attributes of a radio option (same `name`, `value` text, `id` `${id}__${value}`). Read it in the template.                                                       |
| `blur()`                                      | Marks touched; with `validateOn` `'blur'`/`'change'` also validates. Normally automatic.                                                                         |
| `validate()`, `reset()`, `setError(message?)` | `Promise<boolean>` for this field; back to baseline clearing messages and `touched`; set (or, with `undefined`, clear) a message that behaves like a server one. |

- **Automatic blur.** While the component that called `useForm` is mounted, one capture-phase `focusout` listener on `document` (none in SSR) calls `blur()` for the field whose `id` is the target's (or `${id}__...`). So `bind="field.attrs.value"` is enough: no `on:blur`. For a control without the field's `id`, use `on:blur="field.blur"`.
- Radio group (`model` on a radio needs a literal `value`, `MEEK065`): `<input type="radio" bind="plan.optionAttrs('pro')" bind:checked="plan.value.value === 'pro'" on:change="() => (plan.value.value = 'pro')" />`.
- Field component: `<AppField bind:field="form.field('email')" label="Email" />`, with `defineProps<{ field: FormField<string>; label: string }>()` and `model="props.field.value"`, `bind:id`/`bind:name`/`bind:aria-describedby` from the field. A checkbox with a default (`v.optional(v.boolean(), false)`) is `FormField<boolean | undefined>` (input type); `model` on a checkbox accepts `Signal<boolean | undefined>`.

## Nested paths (since 1.15)

`useField`, `form.field`, `fieldValidateOn`, `errors` and `setErrors` take dotted paths (`address.city`, `items.0.name`): **up to four levels below the top-level key** (five segments, indexes included). Deeper or unknown paths are type errors. `form.echo` of `defineApiRoute` is not typed by the form: it is a server-side `readonly string[]`, and "`echo` rules" below says which values the flash returns.

- `form.fields.address` stays `Signal<Address>`. The `value` of `address.city` is a **lens**: reading notifies only when that value changes; writing (or `model`) stores a copy that duplicates only the path's levels.
- Writing below an `undefined`/`null` parent creates the object. A missing array index (also `index === length`) is out of range: `RangeError` in development, nothing written in production. Grow arrays with `useFieldArray`.
- State is per path: `touched`, `errors`, `invalid` of a parent gather its children; `dirty`, `validate()`, `reset()`, `setError()` act on the path.

## `useFieldArray(form, path, { key? })` (since 1.15)

`path` is a top-level or nested path (`'items'`, `'order.items'`) whose value is an array and that **crosses no index**: `useFieldArray(form, 'items.0.tags')` is a type error (use `row.array('tags')`). `undefined`/`null` counts as `[]`. Same object per path.

| `FieldArray<Item>`                                         | Description                                                                                                                   |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `rows`, `length`                                           | Signals: `readonly FieldRow<Item>[]` and the count. Use `each:of="items.rows.value" each:key="row.key"`.                      |
| `push(item)`, `prepend(item)`, `insert(index, item)`       | Add at the end, the start, or at `0..length`.                                                                                 |
| `remove(index \| index[])`, `move(from, to)`, `swap(a, b)` | Remove one or several rows, move, swap.                                                                                       |
| `update(index, item)`, `replace(items)`                    | Replace one item (the row keeps its key) or all.                                                                              |
| `error`, `errors`, `touched`, `dirty`                      | Messages whose path is exactly the array's (`Add at least one item.`); any row touched; differs from baseline (order counts). |

| `FieldRow<Item>`       | Description                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `key`, `index`         | String key for `each:key`; `index` is a signal with the current position.                                                                               |
| `value`                | Writable lens of the item, for `model`.                                                                                                                 |
| `field(sub)`           | `FormField` of a sub-path of the item (`'name'`, `'address.city'`), typed against `Item`; same object per row and sub-path. Cannot enter another array. |
| `array(sub, { key? })` | `FieldArray` of an array inside the item (`'entries'`), cached per row and sub-path.                                                                    |
| `remove()`             | Removes this row wherever it is now.                                                                                                                    |

- **State follows the row, not the index.** Messages (schema, server `400`, `setError`), `touched` and `dirty` move with the row on every operation; removing a row drops its state. Issues that arrive later by index go to the row at that index. Assigning `form.fields.items.value = [...]` moves no state.
- **Keys.** Default `r0`, `r1`... (same in SSR and hydration; new rows continue the counter; `reset`, `load` and `replace` create new rows). With `{ key: (item) => item.id }` the key is `String(key(item))`, must be **unique** (`TypeError` in development otherwise), and rows keep identity across `load`, `reset` and `replace`. Never use the index.
- **IDs vs `name`.** A row field's `id` follows the key, so `<label for>` and focus survive `move`; its `name` carries the index (`items.0.name`) and changes when the row moves, so read it through `attrs.value` in the template. `dirty` compares by key: moving a row does not dirty it.
- An array showing its own error revalidates after every operation. An out-of-range index is a `RangeError` in development, ignored in production.
- **Arrays in rows.** `row.array('entries')` (never `useFieldArray(form, 'sections.0.entries')`) has the same API, its own `r0...` keys, and follows its parent row on `move`/`remove`. It throws `TypeError` if `sub` is not an array or crosses an index. Depth is capped by the types: one array level in a top-level row, short fields in its rows; `child.array(...)` is a type error. `fieldValidateOn` is inherited through both levels. Row names go deeper than the five segments of `useField` paths: `sections.0.entries.2.name` has five, and a row of `useFieldArray(form, 'a.b.c.d.list')` names its field `a.b.c.d.list.0.name`, seven, the most a typed form produces. A native submit accepts all of them (below).

```html
<!-- app/pages/orders/new.meeko -->
<script lang="ts">
	const form = useForm({
		schema: orderInput,
		initial: { address: { city: '', zip: '' }, items: [{ name: '' }] },
		action: '/api/orders',
		validateOn: 'blur',
		fieldValidateOn: { items: 'change' },
	})
	const city = useField(form, 'address.city')
	const zip = useField(form, 'address.zip')
	const items = useFieldArray(form, 'items')
</script>

<template>
	<form bind="form.formAttrs.value" on:submit="form.submit">
		<input type="hidden" name="_csrf" bind:value="form.csrfToken" />
		<input model="city.value" bind="city.attrs.value" />
		<p if="city.error.value">{city.error.value}</p>
		<input model="zip.value" bind="zip.attrs.value" />
		<p if="zip.error.value">{zip.error.value}</p>
		<p if="items.error.value">{items.error.value}</p>
		<fieldset each:of="items.rows.value" each:as="row" each:key="row.key">
			<input model="row.field('name').value" bind="row.field('name').attrs.value" />
			<p if="row.field('name').error.value">{row.field('name').error.value}</p>
			<button type="button" on:click="row.remove">Remove</button>
		</fieldset>
		<button type="button" on:click="() => items.push({ name: '' })">Add item</button>
		<button bind:disabled="form.pending.value">Order</button>
	</form>
</template>
```

```ts
// shared/schemas/order.ts
import * as v from 'valibot'

const name = v.pipe(v.string(), v.minLength(1, 'Enter a value.'))
export const orderInput = v.object({
	address: v.object({ city: name, zip: v.pipe(v.string(), v.regex(/^\d{5}$/, 'Use 5 digits.')) }),
	items: v.pipe(v.array(v.object({ name })), v.minLength(1, 'Add at least one item.')),
})
export const orderSaved = v.object({ id: v.string() })

// server/api/orders.post.ts
export default defineApiRoute({
	body: orderInput,
	response: orderSaved,
	status: 201,
	form: { echo: ['address', 'items'], maxIndex: 50 }, // `address.city`, `items.0.name` arrive as nested objects and arrays
	handler: ({ body }) => createOrder(body),
})
```

## Server errors

- A `400` from a route schema carries `issues: [{ path, message }]`: each goes to its field (`items.0.name` to that row), the rest to `error`.
- Per-field errors that are not validation: `throw new ApiError('EMAIL_TAKEN', 409, { issues: [{ path: 'email', message: 'That email already has an account.' }] })` (`4xx` only, max 20, `message` stays internal). The browser gets `ClientError.issues`: `errors.value.email` is set, `error` is `null`, `failure` is the `ClientError`.
- From `submit` itself: `throw new ClientError('EMAIL_TAKEN', 409, undefined, [{ path: 'email', message: '...' }])`.
- A failure without `issues` puts the `errorMessage` text in `error` and the original in `failure`, and `submit()` resolves `undefined`. Unexpected errors (network, a bug in `submit`) also reach `provideErrorHandler`/`onError`; a `ClientError` does not. `ClientError` and `isClientError` are auto-imported.

## Native forms without JavaScript (since 1.7, nested names since 1.15)

A route with `form` (`true` or options) also accepts `application/x-www-form-urlencoded` and `multipart/form-data`, validated with the same `body` schema. Without `form` those types answer `415`; JSON is never converted.

| `form` option | Meaning                                                                                                                                 |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `redirect`    | `(result, context) => path`: same-origin path for the success `303`. Default: the `return` field, a same-site `Referer`, or `/`.        |
| `echo`        | Names whose submitted value comes back after an error (since 1.15 also dotted paths such as `address.city` or `items`). Default none.   |
| `files`       | `true` lets multipart carry files, which reach the schema as `File`; otherwise `400 FILES_NOT_ALLOWED`. An empty file input is ignored. |
| `maxBytes`    | Body limit, default 1 MiB (`BODY_TOO_LARGE`).                                                                                           |
| `maxIndex`    | Since 1.15. Highest index in a name like `items.1.name`, default `1000`; must be a positive safe integer or `500 INVALID_FORM_OPTIONS`. |

**Body building** (`formObject`, internal to the server runtime, not public API). Each `name` is a key.

- A repeated name, or one ending in `[]`, is a list (even with one value or none).
- A dotted name is a path: `address.city` -> `{ address: { city } }`, `items.0.name` -> `{ items: [{ name }] }`, `items.1.tags[]` -> the `tags` list of row 1. A segment `0` or a number without leading zeros is an index; anything else (`01`, `city`) is a key; the first segment is always a key. Objects have no prototype.
- Limits: **at most 7 segments** (`[]` is not one), the deepest name the rows of `useFieldArray` produce, index <= `maxIndex`, arrays without gaps. A violation, or a node used as object and array (`a.0` + `a.b`) or as field and container (`a` + `a.b`), answers `400 INVALID_FORM` and returns to the form page. Empty segments and `__proto__`, `constructor`, `prototype` are dropped.
- Everything arrives as text. If the schema rejects it, it is revalidated **once** with typed leaves: `''` -> `undefined`, `'true'`/`'on'` -> `true`, `'false'` -> `false`, decimal text -> number. A field the schema accepts as text (`'01234'` for `v.string()`) is never converted. An async schema runs once: convert inside it (`v.toNumber()`).
- An unchecked checkbox sends nothing: use `v.optional(v.boolean(), false)` (and `v.optional(v.array(v.string()), [])` for checkbox lists). `return` and `_csrf` are reserved and never reach the schema.

**Response.** Success: `303` to `redirect`/`return`/`Referer`/`/`. Any error (validation, `ApiError`, `401`, `429`, `500`...): `303` back, never error JSON. Both set a single-use 60 s `HttpOnly` cookie (`__Host-meeko-form`, `meeko-form` without HTTPS) with the code, status, `issues` (max 20) and the `echo` values. The page's `GET` consumes it and renders it in SSR (even if prerendered). A `useForm` whose `action` matches the route takes it: `echo` values placed over `initial` at their path, `errors`/`error`/`failure` from `issues`, or `submitted`. Fields with messages start `touched`, `submitCount` is `1`, hydration renders the same, and the result is used once.

**`echo` rules.** Values travel in a cookie and the HTML: never echo passwords, cards, PINs or IBANs (names with `password`, `passcode`, `secret`, `token`, `cvc`, `cvv`, and files, never come back). A nested value returns only if it holds text, numbers and booleans (up to 8 levels: the seven segments of the deepest name plus the elements of a list there); an array returns whole (`'items'`); `items.0.name` fills that row only if `initial` has it. If the cookie is too big, values are dropped from the last, then `issues`.

**Security.** A native post needs an allowed `Origin` (`403 INVALID_ORIGIN`) and, with a session, `_csrf` (`403 INVALID_CSRF`); both answer JSON, not `303`. A `render: 'prerender'` page has no CSRF token in its HTML, so use `render: 'ssr'` for forms of signed-in users who may lack JavaScript.

### `formAttrs` and the default submit (since 1.15)

- `bind="form.formAttrs.value"` spreads: with `action`, `method: 'post'`, `action` (as written, query included) and `enctype: 'multipart/form-data'` (always: the server reads multipart on any `form` route and ignores an empty file input); with `schema`, `novalidate`; with neither, `{}`. **Never handlers or children**: write `on:submit="form.submit"` and the hidden `_csrf` input yourself.
- With `action`, `submit` is optional: `form.submit` POSTs the schema **input** (the field values as they are; since 1.18 not the transformed output, so a `v.transform(Number)` no longer answers `400`) as JSON with the CSRF header, like `api.*`. A custom `submit` still receives the output. `initial` keys the schema drops now travel, so a strict route `body` rejects them. Since 2.0, with `action` and no `submit`, the form schema must match the route `body` (a type error otherwise: equalise the schemas or write `submit`); a `400`'s `issues` spread over the fields, a `409` or network failure goes to `error`, and it resolves the JSON (`undefined` for `204`). The result type comes from `GeneratedFormActions[route]` (a static route beats a dynamic one that also matches), `unknown` without generated types. The output is not checked against the route's `body`, so UI-only fields are fine.
- `action` is typed as `FormAction`: the union of `POST` routes that declare `form`, read statically by the contract generator into `.meeko/types/server-contracts.d.ts` (`GeneratedFormActions`, keyed by pathname such as `'/api/posts/[id]'`, with `body`, `result` and `files`). The editor completes it; the editor, `meeko check` and `meeko build` reject a missing path, a non-`POST` route or one without `form`. Dynamic routes are written with their value (`'/api/posts/42'`) and may carry a query. Without generated types `action` accepts any string; with them a `string`-typed variable is a type error (use a literal or type it `FormAction`).

### Diagnostics `MEEK146`-`MEEK150` (warnings)

`meeko check`, `meeko build` and the editor read each `<form>` whose `on:submit` is `form.submit`, `form.trySubmit` or a script function calling them, and warn about what breaks it without JavaScript. Only what the source proves is reported (another `bind="obj"`, a computed `name` or a component's content are not).

| Code      | With     | Problem                                                                                                                                                                                                                                  | Fix                                                                                      |
| --------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `MEEK146` | `action` | A control with `model` bound to a field has no `name`, or a different one.                                                                                                                                                               | `name` equal to the field key or dotted path, or `bind="field.attrs.value"`.             |
| `MEEK147` | `action` | `<form>` without `method="post"`, or `action` missing or different from `useForm`'s.                                                                                                                                                     | `bind="form.formAttrs.value"`.                                                           |
| `MEEK148` | `action` | No `<input type="hidden" name="_csrf">`.                                                                                                                                                                                                 | `<input type="hidden" name="_csrf" bind:value="form.csrfToken" />` as the first child.   |
| `MEEK149` | `action` | `<input type="file">` without `enctype="multipart/form-data"`, or the route lacks `form: { files: true }`.                                                                                                                               | `formAttrs` or `enctype`; add `files: true` to the route (no quick fix).                 |
| `MEEK150` | `schema` | `<form>` without `novalidate` has a control with a static native constraint (`required`, `pattern`, `min`, `max`, `minlength`, `maxlength`, `type` `email`/`url`/`number`): the browser validates first and hides the schema's messages. | `bind="form.formAttrs.value"` or `novalidate`. A dynamic `bind:required` does not count. |

## Editor and DevTools

- Editor refactor **"Generate fields from schema"** on `const form = useForm({ schema, ... })`: adds a `useField`/`useFieldArray` per schema key and, in the `<form>` (or a new one with `formAttrs`), a label, control and message per field (plus `_csrf` for a literal `action`). `number`, `Date`, `File` and optional text get a `TODO`. Skips fields that already have a control, so it can be rerun.
- Hovering an `action` literal shows its route; a development-only DevTools panel lists each `useForm`.

## Common mistakes

- **`model="form.fields.name.value"`**: `model` needs the signal (`TS2322`, runtime `TypeError`). Write `model="form.fields.name"`.
- **`on:submit="form.submit()"`**: runs at render (`TS2345`). Write `on:submit="form.submit"`; to use the result, use `trySubmit` or a script function.
- **Misspelled field or path** (`form.fields.nmae`, `useField(form, 'address.nope')`, a bad `fieldValidateOn` key): type errors. Fields come from `initial`/schema input; a missing `initial` key is `TS2769`.
- **`number` field with `model`**: `<input type="number">` still yields text, so `Signal<number>` is `TS2322`. Use a string field plus a schema transform (`v.pipe(v.string(), v.transform(Number))`).
- **Mutating arrays** (`form.fields.tags.value.push(x)`): signals notice reassignment only. Use `FieldArray` operations or assign a copy.
- **`form.csrfToken.value`**: it is `string | undefined`, not a signal.
- **`useFieldArray(form, 'sections.0.entries')`**: type error. Use `row.array('entries')`.
- **Index as row key, repeated `key`, or reading `row.field('x').name` once in the script**: it goes stale after `move`. Use `row.key` and `attrs.value`.
- **A form that only works with JavaScript**: missing or different `name`, no `method="post"`/`action`, no `_csrf`, no `enctype` for files, no `novalidate` with a schema (`MEEK146`-`MEEK150`). Use `formAttrs` and `field.attrs.value`.
- **Native names over 7 segments**: `400 INVALID_FORM`. `useField` paths stop at five segments and the rows of `useFieldArray` name fields of up to seven; a native submit accepts all of those.
- **A `string` variable as `action`** under generated routes: type error. Omitting `submit` while `action` names a `contentType: 'response'` route is also a type error.
- **Calling `useForm` after an `await`, in a function or conditionally**: IDs and the `focusout` listener depend on setup order.
- **Expecting values to survive HMR**: fields rebuild from `initial`; use `load()` for data that arrives later.
