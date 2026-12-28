---
name: meeko
description: Write and fix code for Meeko (`@meekojs/meeko`), the typed `.meeko` single-file-component engine with signals, SSR and hydration, and Meeko Framework (file routing under `app/pages`, `<script server>`, `definePage`, API/RPC routes, forms with `useForm`, auth with `useAuth`/`requireUser`, `@meekojs/ui` components, `meeko.config.ts`). Use whenever a project contains `.meeko` files, `meeko.config.ts` or `@meekojs/*` dependencies, or the user mentions Meeko, MeekoLink, defineProps/definePage, `meeko check` or MEEK diagnostic codes.
---

# Meeko

Meeko is **not** Vue, Svelte or React. Its syntax looks familiar but differs in ways that compile silently into wrong output (`@click`, `v-if`, `class:active`, `<slot>` and `title="{x}"` become literal attributes or elements).

Targets `@meekojs/meeko` **2.14**. Check the installed version in `package.json`: features are tagged "since 1.x"; do not use them on an older install.

## Read the guide before you write

This page only has the rules that fail silently. The API is in the guides of the `meeko-docs` MCP server: do not write it from memory. Call its tools with `version`, the installed version of `@meekojs/meeko`:

- `read_guide({ name })`: a guide of the table, whole or one `section`.
- `search_docs({ query })`: a symbol, an option, a component or a `MEEK` code; `read_doc({ path })` reads a page it finds.

| Task                                                                                                | Guide                               |
| --------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Component structure, props, emits, models, snippets, every template directive                       | `components`                        |
| Signals, `computed`, `effect`, lifecycle, context, `useState`/`useStorage`/`useHead`                | `reactivity`                        |
| Styles, built-in tags (`MeekoLink`, `MeekoAwait`, `MeekoTeleport`), lazy and dynamic components     | `components-advanced`               |
| Pages, `definePage`, data loading, layouts, middleware, navigation, auto-imports                    | `framework-routing`                 |
| `meeko.config.ts`, API, RPC, sockets, sessions, adapters, tasks, PostgreSQL, PWA, plugins           | `framework-server`                  |
| Forms                                                                                               | `forms`                             |
| Create or redesign a screen or a form                                                               | `design`                            |
| Sign-in, roles, tokens, TOTP, OAuth, passkeys                                                       | `auth`                              |
| CLI, diagnostics, Vite, UI/i18n/icon packages, lint, tests, migrations                              | `tooling`                           |
| Install `@meekojs/ui`: the module, `tailwindcss` and its two `@import`, or components have no style | `tooling` (section: `@meekojs/ui`)  |
| Before writing a UI component or adding a UI dependency                                             | `ui-components` (section: its name) |

Before you write something generic by hand or add a library for it (accounts, passwords, push, SQL migrations, a UI component), look for it in `node_modules/@meekojs/meeko/catalog.json` and `node_modules/@meekojs/ui/catalog.json` (both since 2.4). They have one line per module or component of the installed version: what it solves (`summary`) and, if there is one, the guide that covers it (`guide`); without a guide, use `search_docs`. If a piece covers the need, use it.

If the server is not configured: `claude mcp add --scope user --transport http meeko-docs https://meekojs.com/api/mcp`. If it does not answer, follow this page, the `.d.ts` files in `node_modules/@meekojs/meeko/dist/`, the files of the project and `meeko check`, and say that you could not read the guides.

## Rules that fail silently

**Template**

- Text is `{expr}`; interpolate `sig.value`, not `sig`. Dynamic attributes are `bind:title="expr"`: `title="{x}"` is literal text. `aria-*` need `'true'`/`'false'` strings; `false` removes the attribute.
- Events: `on:click="handler"` or `on:click="() => save(id)"`, never `on:click="save()"`. There are no modifiers: call `event.preventDefault()`.
- `if="expr"` + `else-if="expr"` + `else` on consecutive siblings; lists are `each:of="items.value" each:as="item" each:key="item.id"`, never on the same tag as `if`.
- `model="nameSignal"` takes the signal, not `.value` and not a `computed`.
- Slots are snippets: the child declares `defineSnippets` and paints `<render snippet="snippets.row" args="item" />`; the parent writes `<snippet name="row" params="item">…</snippet>`.
- A line break between two inline elements is one space, and those at the edges of an element vanish. Write `{' '}` for a space that matters.

**Script and reactivity**

- Every file has a `<template>` and `<script lang="ts">`. Import components with `import * as Card from './Card.meeko'`. In a Framework app, components of `app/components`, `shared/*`, signals and Framework helpers are auto-imported: import only packages and folders outside that list.
- Assign, never mutate: `items.value = [...items.value, x]` (`push` notifies nothing).
- `const t = props.x.trim()` freezes the first value: use `computed`.
- Top-level code and `effect` also run during SSR: touch `window` and `document` only in `onMounted` or handlers, and keep `Date.now()` and `Math.random()` out of the first render.
- Call `onMounted`, `onCleanup`, `inject`, `useState`, `useStorage` and `useId` during setup, never in a handler or after `await`. Top-level signals and `useState` hold JSON values (no `Date`, no `Map`).

**Framework and security**

- Route middleware does not protect API or RPC endpoints: each one declares `auth: 'required'` and `authorize`, and takes the user from `context.session.current`, never from the body.
- `render: 'client'` makes the `<script server>` block public browser code. Never put a secret in it or in `<script>`.
- Client code never value-imports `server/**` or `*.server.ts`.
- Data of a page comes from `export const` in `<script server>` or from `definePage({ load })`, never both, and is JSON and read-only. After a write, declare `invalidates` on the route.
- `<MeekoLink to="/users/[id]" bind:params="{ id }">`: `to` is the route ID, never a filled URL.
- Forms are `useForm` and must work without JavaScript: read `forms` first, do not write your own submit or validation state.

## Workflow

1. `meeko.config.ts` + `app/pages` is a Framework app; `@meekojs/meeko/vite` in `vite.config.*` is engine-only.
2. Read the guide of the area and mirror the files of the project.
3. `meeko dev` keeps sessions in memory; `meeko start` and `meeko preview` refuse to run without a persistent store (`framework-server`, "Sessions and auth").
4. After every change run `npx meeko check .`, and `npx meeko build .` before you say a Framework change is done. Fix every `MEEK` diagnostic: look its code up with `search_docs`. It does not see a missing UI setup or style: look at the page too.
5. Never edit the generated `.meeko/` and `dist/` folders.

## Common mistakes from other frameworks

| Wrong (Vue / Svelte / React habit)                      | Meeko                                                                                                                               |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `@click="f"`, `onClick={f}`, `on:click={f}`             | `on:click="f"`                                                                                                                      |
| `:href="url"`, `href={url}`, `href="{url}"`             | `bind:href="url"`                                                                                                                   |
| `v-if`, `{#if}`, `cond && <X/>`                         | `if="cond"`                                                                                                                         |
| `v-for`, `{#each}`, `.map()`                            | `each:of="list" each:as="item" each:key="item.id"`                                                                                  |
| `v-model="x"`, `bind:value={x}`                         | `model="x"` (the signal)                                                                                                            |
| `<slot />`, `children`                                  | `defineSnippets` + `<render snippet="snippets.default" />`                                                                          |
| `useState`/`ref()` for local state                      | `signal()` (`useState` is Meeko's SSR-shared keyed state)                                                                           |
| `import Card from './Card.meeko'`                       | `import * as Card from './Card.meeko'`                                                                                              |
| `withDefaults(defineProps…)`                            | `defineProps<P>({ size: 'md' })` or destructuring defaults                                                                          |
| `@submit.prevent`                                       | `on:submit="(e) => { e.preventDefault(); … }"`                                                                                      |
| `useRouter().push()`                                    | `<MeekoLink>`, or `navigate({ to, params })` from code                                                                              |
| `<MeekoSelect>`, `<MeekoPopover>`, `<MeekoThemeToggle>` | `@meekojs/ui` `UICombobox` (same contract; `UISelect` is one-choice only), `UIPopover`, `UIThemeToggle` (removed in 2.0, `MEEK121`) |
