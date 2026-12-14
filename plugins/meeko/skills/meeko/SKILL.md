---
name: meeko
description: Write and fix code for Meeko (`@meekojs/meeko`), the typed `.meeko` single-file-component engine with signals, SSR and hydration, and Meeko Framework (file routing under `app/pages`, `<script server>`, `definePage`, API/RPC routes, forms with `useForm`, auth with `useAuth`/`requireUser`, `@meekojs/ui` components, `meeko.config.ts`). Use whenever a project contains `.meeko` files, `meeko.config.ts` or `@meekojs/*` dependencies, or the user mentions Meeko, MeekoLink, defineProps/definePage, `meeko check` or MEEK diagnostic codes.
---

# Meeko

Meeko is **not** Vue, Svelte or React. Its syntax looks familiar but differs in ways that compile silently into wrong output (`@click`, `v-if`, `class:active`, `<slot>` and `title="{x}"` become literal attributes or elements). Follow this file, and open the matching reference before writing anything non-trivial.

Targets `@meekojs/meeko` **2.1**. Check the installed version in `package.json` (features are tagged "since 1.x" or "2.0"; do not use them on an older install); when in doubt, trust the installed `.d.ts` files in `node_modules/@meekojs/meeko/dist/` and the diagnostics from `meeko check` over memory.

## References (read on demand)

| Task                                                                                                                                                                                                                                                                           | File                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| SFC structure, props, emits, model, snippets, every template directive                                                                                                                                                                                                         | [references/components.md](references/components.md)                   |
| `signal`, `computed`, `writableComputed`, `effect`, lifecycle, context, `useState`/`useStorage`/`useHead`                                                                                                                                                                      | [references/reactivity.md](references/reactivity.md)                   |
| Styles/CSS, built-ins (`MeekoLink`, `MeekoAwait`, `MeekoTeleport`), `load:lazy`, dynamic components                                                                                                                                                                            | [references/components-advanced.md](references/components-advanced.md) |
| Pages, `definePage`, render modes, data loading, layouts, middleware, navigation, auto-imports                                                                                                                                                                                 | [references/framework-routing.md](references/framework-routing.md)     |
| `meeko.config.ts` (`dev`, `css`, `server`), API routes, RPC, sessions, WebSockets, adapters; API keys, MCP, tasks, outbound links, collections, PostgreSQL, push/PWA, workers, analytics (`@meekojs/meeko/analytics`, `/analytics/server`) and `MEEKO_MONITORING_SAMPLE` (2.0) | [references/framework-server.md](references/framework-server.md)       |
| Forms: `useForm`, `useField`, `useFieldArray`, nested paths, forms that work without JavaScript                                                                                                                                                                                | [references/forms.md](references/forms.md)                             |
| Design of forms and screens: where a form goes, layout, labels, widths, actions, states. Read it before you create or redesign a screen                                                                                                                                        | [references/design.md](references/design.md)                           |
| Auth: sessions per user, `useAuth`/`requireUser`, one-time tokens, TOTP, OAuth/OIDC, passkeys                                                                                                                                                                                  | [references/auth.md](references/auth.md)                               |
| CLI, MEEK diagnostic codes, Vite, `@meekojs/ui`/`i18n`/`icon`, ESLint, Prettier, editors, testing, migrations                                                                                                                                                                  | [references/tooling.md](references/tooling.md)                         |
| Catalog of every `UI*` component of `@meekojs/ui` (purpose, props, models, snippets, events), generated                                                                                                                                                                        | [references/ui-components.md](references/ui-components.md)             |

## Minimal component

```meeko
<script lang="ts">
import * as Card from './Card.meeko'

type Props = { title: string; initial?: number }
const { title, initial = 0 } = defineProps<Props>()
const emit = defineEmits<{ change: [count: number] }>()

const count = signal(initial)
const double = computed(() => count.value * 2)

function increment() {
	count.value++
	emit('change', count.value)
}
</script>

<template>
	<Card>
		<h2>{title}</h2>
		<button
			type="button"
			bind:disabled="count.value >= 10"
			on:click="increment"
		>
			{count.value} (x2 = {double.value})
		</button>
	</Card>
</template>

<style scoped>
	h2 { margin: 0; }
</style>
```

In a Framework app `signal`, `computed`, etc. are auto-imported; in engine-only (Vite) projects import them from `'@meekojs/meeko'`.

**Auto-imports (Framework apps): do not import what Meeko already provides.** Named exports of `shared/{types,schemas,utils,constants,enums}` are available everywhere; `server/utils` in server code (`server/**`, `<script server>`, `*.route.ts`); `app/{components,composables,utils,stores,types}` in app code. Framework helpers too: `defineApiRoute`, `defineRpc`, `defineSocketChannel`, `defineServerMiddleware`, `defineServerRuntime`, `ApiError`, `defer`, `getAuth` and `requireUser` (since 1.15) in server code; `api`, `rpc`, `useForm`, `useField`, `useFieldArray`, `useAuth` (since 1.15), `navigate`, `ClientError` and `isClientError` in app code. Write imports only for packages (`@meekojs/meeko/password`, `valibot`) and folders outside that list (`server/db`, unless `imports.serverDirs` adds it). The generated `.meeko/types/autoimports/*.d.ts` lists every name per scope. Macros (`defineProps`, `defineEmits`, `defineModel`, `defineSnippets`, `defineExpose`, `useElementRef`) are never imported.

## Core rules

**Files and scripts**

- Every file needs `<template>`. Scripts must be `<script lang="ts">` (`MEEK006`). One `<style>` or `<style scoped>`; `:global(.x)` only inside `scoped`.
- Top level of `<script>` runs once per instance: one declarator per `const` (`MEEK014`), no value `export` (`MEEK018`); put `class`/`enum` in a `.ts` module.
- Import components as `import * as Card from './Card.meeko'` (no default export) and use PascalCase tags. In Framework apps files in `app/components` are auto-imported (`app/components/App/Card.meeko` → `<AppCard>`).

**Template syntax**

- Text: `{expr}` — single braces (`{{ }}` is `MEEK020`). Interpolate `sig.value`, not `sig`.
- Dynamic attributes: `bind:title="expr"`. Never `:title` (`MEEK012`) or `title="{x}"` (literal text). `bind:class` takes a string, object or array like `clsx` (since 1.10): `bind:class="['card', { 'card--on': on.value }]"`; `null`/`undefined`/`false` removes the attribute; `aria-*` need `'true'`/`'false'` strings.
- Events: `on:click="handler"` or `on:click="() => save(id)"`, never `on:click="save()"`. No modifiers (`.prevent` → `MEEK011`): call `event.preventDefault()`. Read `event.currentTarget.value`.
- Conditionals (since 1.10): `if="expr"` + `else-if="expr"` + valueless `else` on consecutive siblings (orphans are `MEEK138`); `if:when` is the alias (before 1.10 there is no else: use `if:when="!expr"`). Never combine with `each:of` on one tag (`MEEK021`); wrap with `<template if="…">`.
- Lists: `<li each:of="items.value" each:as="item" each:key="item.id">` (`each:index` defaults to `index`).
- Two-way binding: `model="nameSignal"` (pass the signal, not `.value`, not a `computed`). Components: `model:name="sig"`, child declares `defineModel<T>('name')`.
- Slots are snippets: child `defineSnippets<{ default: []; row?: [item: T] }>()` + `<render snippet="snippets.row" args="item" />`; parent `<snippet name="row" params="item">…</snippet>`. There is no `<slot>`.
- Element refs: `<input ref:field>` + `const field = useElementRef('field')`; `null` during SSR, read it in `onMounted` or handlers.
- Raw HTML: `<div html="trustHtml(clean)"></div>` with an empty element (`MEEK095`, `MEEK107`).
- Whitespace (BREAKING in 1.15): the template is condensed the way the browser paints it, so a line break between two inline elements is one space and leading/trailing line breaks inside an element vanish. For a significant space keep the elements on one line, or write `{' '}` or `&nbsp;`; see [components](references/components.md#whitespace-breaking-in-115).
- Client-only child (since 1.14): `<Editor load:lazy="visible" />` (`idle` / `visible` / `interaction`, or bare) loads it in its own chunk and never renders it on the server; see [components-advanced](references/components-advanced.md#lazy-components-loadlazy).

**Reactivity**

- Assign, never mutate: `items.value = [...items.value, x]` (`push` notifies nothing).
- `props` is reactive and read-only; `const t = props.x.trim()` freezes the first value (`MEEK101`) — use `computed`.
- `computed` is pure and synchronous. `effect`/`onCleanup` callbacks must be synchronous; since 1.10 a function returned from `effect` (and `onCleanup` inside it) is that run's cleanup, run before the next run and on stop.
- `effect` and top-level code also run during SSR; `onMounted` never does. Touch `window`/`document` only in `onMounted` or handlers. Top-level `onCleanup` also runs on the server.
- Call `onMounted`, `onCleanup`, `inject`, `useState`, `useStorage`, `useId` synchronously during setup, not in handlers or after `await`.
- Top-level signals and `useState` must hold JSON-serializable values (no `Date`, `Map`).
- Avoid browser-dependent values (`Date.now()`, `Math.random()`, `window`) in the initial render: they cause hydration mismatches.

**Framework**

- Each `.meeko` in `app/pages` not starting with `+` is a route (`[id]`, `[...slug]`, `(group)`); shared components go in `app/components`, layouts in `app/layouts`.
- Page options: `<script server lang="ts">export const route = definePage({ render: 'prerender' })</script>`. Options read statically must be literals. Dynamic prerendered routes need `prerenderEntries`.
- Server data: top-level `export const` in `<script server>` **or** `definePage({ load })` (→ `props.data`), never both (`MEEK070`). Exports must be JSON-serializable and are read-only (wrap in `signal(...)` to edit). After a write, declare `invalidates: ['orders']` on the API/RPC route instead of calling `refresh()` everywhere (since 1.10).
- `usePage()`, `redirect()`, `notFound()` only at top level of `<script server>` (`MEEK073`); inside `load` throw `ApiError` / return `Response.redirect(...)`.
- Links: `<MeekoLink to="/users/[id]" bind:params="{ id }">` — `to` is the route ID, never a filled URL; `params`/`search` need `bind:` (`MEEK105`). From code (browser only, since 1.10) use `navigate({ to, params })`, not `location.assign`; query-string state is `useSearchParam('tab', 'a')`. Internal links already prefetch their page code on hover/focus/touch (opt out with `data-meeko-prefetch="false"`; `"data"` also prefetches loader data).
- CSS is the project's choice (plain CSS, Tailwind…). `@meekojs/meeko/postcss` and `@utilities` were removed in 1.12 and the Prettier options `meekoSortClasses` and `meekoClassFunctions` in 2.0 (class sorting is `prettier-plugin-tailwindcss`); see [components-advanced](references/components-advanced.md#styles).
- Layouts (since 1.15): a named layout in `app/layouts` can claim its pages with `defineLayout({ pages: [...] })` in its `<script lang="ts">` instead of every page naming it. `definePage({ render: 'stream', earlyHead: true })` sends the start of the document before the loader; see [framework-routing](references/framework-routing.md).
- Forms: build them with `useForm` (+ `useField`, `useFieldArray` for nested objects and lists, since 1.15), bound with `bind="form.formAttrs.value"`, and keep them working without JavaScript (`MEEK146`–`MEEK150`). Read [forms](references/forms.md) before writing one; do not hand-roll submit/validation state.
- UI: before writing a custom component or adding a UI dependency, check the generated `@meekojs/ui` catalog in [ui-components](references/ui-components.md) (data table, chart, calendar, sidebar, menus, chat…); each entry says which version added it. Usage notes are in [tooling](references/tooling.md#meekojsui).
- `render: 'client'` makes the "server" block public browser code. Never put secrets in `<script>` or client blocks.
- Route middleware does not protect API/RPC endpoints; check the session inside the handler.

**Server (Framework)**

- Locations: API `server/api/**/<name>.<get|post|put|patch|delete>.ts` (`defineApiRoute`), RPC `server/rpc/**/<name>.ts` (`defineRpc`, client `rpc.a.b()`), sockets `server/socket/<channel>.ts`, HTTP middleware `server/middleware/NN-name.ts`, page guards `app/middleware/*.server.ts`.
- Validation schemas (`params`, `query`, `body`, `response`, `input`, `output`) are Standard Schema values exported from `shared/schemas/`. They are auto-imported: write `body: loginInput`, never `import { loginInput } from '../../shared/schemas/auth'` or `from '#shared/schemas/auth'`.
- Private endpoints: `auth: 'required'` + `authorize`; take the user from `context.session.current`, never from the body.
- Signed-in user (since 1.15): `useAuth()` in components (`user`, `loggedIn`, `logout`), `await getAuth()` anywhere in a request, `await requireUser()` only at top level of `<script server>` and in server route middleware (it redirects to the login page; in API/RPC it is `MEEK073`, use `auth: 'required'`). Roles and permissions (since 2.1): `defineAccess` in `shared/`, `auth.access` + `auth.roles` in `server/runtime.ts`, then `auth: { can: 'perm' }` on API/RPC/Socket, `await requirePermission('perm')` on pages, `hasPermission()` on the server and `useAuth().can()` for display only. Tokens, TOTP, OAuth/OIDC and passkeys come from `@meekojs/meeko/auth`, server-only (`MEEK109` in a component); browser passkey helpers from `@meekojs/meeko/auth/client`. Read [auth](references/auth.md) first.
- Errors: `throw new ApiError('NOT_FOUND', 404, { message })`; clients get `ClientError` (`isClientError(err, 'NOT_FOUND')`). Other throws become `500 INTERNAL_ERROR`. Public data for a `4xx` goes in `details` (since 1.10).
- Cookies: `context.cookies.get/set/delete` (since 1.10), never a hand-built `Set-Cookie`; `getRequestContext()` reads the current `context` from deep server helpers.
- Client code must never value-import `server/**`, `#server/*` or `*.server.ts` (`MEEK108`). Passwords: `hashPassword`/`verifyPassword` from `@meekojs/meeko/password`.

## Workflow

1. Detect the project kind: `meeko.config.ts` + `app/pages` → Framework; `@meekojs/meeko/vite` in `vite.config.*` → engine-only.
2. Read the reference for the area you touch. Mirror existing project files for style.
3. Validate after every change, using the project's package manager:
   - `npx meeko check .` (types + template diagnostics; `npx meeko check path/Foo.meeko --json` for one file).
   - `npx meeko doctor .` when packages or generated types are missing; `npx meeko routes .` after adding routes.
   - `npx meeko build .` before declaring a Framework change done.
4. Fix every `MEEKxxx` diagnostic; look the code up in [references/tooling.md](references/tooling.md). Never edit generated `.meeko/` or `dist/` folders. Do not assert on hydration comments (`<!--mi3-->`…) in tests: their format is not a contract.

## Common mistakes from other frameworks

| Wrong (Vue / Svelte / React habit)                      | Meeko                                                                                                                               |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `@click="f"`, `onClick={f}`, `on:click={f}`             | `on:click="f"`                                                                                                                      |
| `:href="url"`, `href={url}`, `href="{url}"`             | `bind:href="url"`                                                                                                                   |
| `v-if`, `{#if}`, `cond && <X/>`                         | `if:when="cond"`                                                                                                                    |
| `v-for`, `{#each}`, `.map()`                            | `each:of="list" each:as="item" each:key="item.id"`                                                                                  |
| `v-model="x"`, `bind:value={x}`                         | `model="x"` (the signal)                                                                                                            |
| `<slot />`, `children`                                  | `defineSnippets` + `<render snippet="snippets.default" />`                                                                          |
| `useState`/`ref()` for local state                      | `signal()` (`useState` is Meeko's SSR-shared keyed state)                                                                           |
| `import Card from './Card.meeko'`                       | `import * as Card from './Card.meeko'`                                                                                              |
| `withDefaults(defineProps…)`                            | `defineProps<P>({ size: 'md' })` or destructuring defaults                                                                          |
| `@submit.prevent`                                       | `on:submit="(e) => { e.preventDefault(); … }"`                                                                                      |
| `useRouter().push()`                                    | `<MeekoLink>` / `<a href>` / `location.assign()`                                                                                    |
| `<MeekoSelect>`, `<MeekoPopover>`, `<MeekoThemeToggle>` | `@meekojs/ui` `UICombobox` (same contract; `UISelect` is one-choice only), `UIPopover`, `UIThemeToggle` (removed in 2.0, `MEEK121`) |
