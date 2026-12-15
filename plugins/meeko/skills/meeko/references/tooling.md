# Meeko tooling reference (core 2.1.x)

CLI, diagnostics, Vite, ecosystem packages, testing and upgrade notes for projects that
depend on `@meekojs/meeko`. Everything here is public API; run commands from **the
application root** (the folder with `meeko.config.ts` or, for engine-only projects,
`vite.config.ts`).

Requirements: Node.js >= 24, TypeScript 7 (bundled for `meeko check`), Vite `^8.3.5`
(optional peer). All official packages share the core version line (`2.0.x`) and require
core `>=2 <3`. Meeko no longer depends on Tailwind or PostCSS tooling (since 1.12): the project installs its own CSS tools.

## 1. CLI (`meeko`)

Binaries shipped by `@meekojs/meeko`: `meeko` and `meeko-language-server`. Invoke them
through the package manager (`pnpm exec meeko …`, `npx meeko …`). `meeko <cmd> --help`
(or `meeko help <cmd>`) prints per-command help. CLI messages are in **Spanish**
(`OK`, `aviso`, `AVISO`, `ERROR`, `Proyecto creado en …`); do not expect English text.
Exit code `1` on errors; warnings never fail a command.

| Command                             | Purpose                                                                                                                                                                                                                                                                      | Key flags / notes                                                                                                                               |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `meeko dev [dir]`                   | Dev server: Vite + SSR + HMR. Prepares `.meeko/` (entries, route/contract/auto-import types, `tsconfig.*.json`) before listening. Does **not** type-check.                                                                                                                   | Port/host via `MEEKO_PORT`/`MEEKO_HOST` (default `127.0.0.1:4173`). Warns if another `meeko dev` serves the same project.                       |
| `meeko check [dir \| file.meeko]`   | Full validation. With a dir (default `.`): prepares `.meeko/`, checks every `.meeko`, then runs TypeScript over the app/server/shared projects and `meeko.config.ts`. With a file: only that component (syntax, directives, types).                                          | `--json` (after the component) prints `{ code, message, filename, location, severity? }[]`. **The CI gate**: must pass before `build`.          |
| `meeko doctor [dir]`                | Static environment inspection: Node version, package manager, versions/resolution of Meeko, UI, i18n, plugins, TS, Vite, ESLint, Prettier; config/module/layer references; presence of `.meeko` artifacts; available LSP. Executes nothing, reads no `.env`, writes nothing. | `--json` (`schemaVersion: 1`, checks with IDs/statuses). `OK`/`AVISO`/`ERROR`; only `ERROR` exits 1.                                            |
| `meeko build [dir]`                 | Runs everything `check` does, then builds client, server and prerendered pages into `.meeko/output/<adapter>/`.                                                                                                                                                              | `--adapter <node\|cloudflare\|deno\|bun\|static>` or `--adapter=<name>`; overrides `server.adapter` (default `node`).                           |
| `meeko start [dir]`                 | Serves the Node build (`.meeko/output/node/index.mjs`) + project `.env`.                                                                                                                                                                                                     | Requires a prior `meeko build`.                                                                                                                 |
| `meeko preview [dir]`               | Runs the build in its real runtime (Node in-process; Bun/Deno/`wrangler dev` as child; static file server).                                                                                                                                                                  | `--adapter …`, same values; build with the same adapter first.                                                                                  |
| `meeko styles [dir]`                | Writes `.meeko/styles/main.css` (the global sheet processed by the same Vite pipeline as `meeko dev`, with module plugins) without starting a server, atomically. `meeko check` also writes it on success. Since 1.12.                                                       | Run it before `prettier --check` in CI/fresh clones when `meekoSortClasses: "stylesheet"`. Prints the path; exit 1 if the CSS does not compile. |
| `meeko migrate ui-1.12 [dir]`       | Since 1.18. Moves the `.meeko` and `.ts` files to the UI look API of 1.12 (`tone` → `color`, button variants, `shape` → `radius`, renamed `@meekojs/ui` types) and lists as `path:line` the dynamic cases to fix by hand. Run it once when upgrading from before 1.12.       | `--dry-run` only reports.                                                                                                                       |
| `meeko task <name> [dir] [--build]` | Runs `server/tasks/<name>.ts` once in this process with the services of `server/runtime.ts` and the project `.env`; exit `1` if it fails. Source code like `meeko dev`; `--build` uses the Node build in production mode. Does not start other tasks.                        |
| `meeko clean [dir]`                 | Deletes `.meeko/` and `node_modules/.vite`; never follows symlinks/junctions.                                                                                                                                                                                                | `--all` (also `node_modules`), `--dry-run` (measure only).                                                                                      |
| `meeko routes <dir>`                | Discovery only: writes route/contract/component/auto-import manifests, `services.d.ts`, `tsconfig.*.json`; no TypeScript. Fast way to make a new page/endpoint exist for types.                                                                                              | Prints written files.                                                                                                                           |
| `meeko check-app <dir>`             | Checks `.meeko` components of the app and its layers only; no `.meeko/` generation, no `.env`, no TS on `.ts`.                                                                                                                                                               | Directory required. Prefer `check` in CI.                                                                                                       |
| `meeko types <a.meeko> [b.meeko …]` | Writes `.d.meeko.ts` declarations of each component and its imported `.meeko` into `.meeko/types/` (mirrored paths). Engine-only projects need it before `tsc`. Takes several components since 1.15 (one process, one TS program per project and target).                    | Framework apps: `check` does this already. With several, an error in one does not stop the rest (exit 1).                                       |
| `meeko compile <in.meeko> <out.ts>` | Checks and compiles one component to its TS module (`renderWithState`, `renderToString`, `hydrate`, `css`, types). Writes nothing on errors.                                                                                                                                 | For debugging or non-Vite builds.                                                                                                               |
| `meeko prerender <dir>`             | Re-renders `render: "prerender"` routes over the existing Node build (no recompilation).                                                                                                                                                                                     | Requires `meeko build`.                                                                                                                         |
| `meeko init <dir>`                  | Scaffolds an engine-only SSR project (one component, Node server, Vite).                                                                                                                                                                                                     | Dir may be missing/empty or contain only `package.json`, lockfiles, `node_modules`, `.npmrc`, `.git`. Never installs deps.                      |
| `meeko init-framework <dir>`        | Scaffolds a full-stack Meeko app (`meeko.config.ts`, `app/`, layout, prerendered page, `.env.example`, scripts).                                                                                                                                                             | Same dir rules. `npx @meekojs/meeko init-framework my-app`.                                                                                     |
| `meeko init --deploy docker [dir]`  | Adds `Dockerfile`, `.dockerignore`, `.github/workflows/ci.yml` and `server/middleware/00-healthz.ts` to an existing app (no project is created). Existing files are kept and reported.                                                                                       | `init-framework <dir> --deploy docker` creates the app and these files. Prod needs `MEEKO_REDIS_URL` or `sessions: false`.                      |
| `meeko auth hash`                   | Prompts (twice, no echo) or reads stdin; prints only the scrypt hash line to stdout.                                                                                                                                                                                         | `meeko auth hash >> .env`.                                                                                                                      |
| `meeko lsp`                         | Starts the language server (launched by editors).                                                                                                                                                                                                                            | `--stdio`, `--node-ipc`, `--socket=<port>`, `--pipe=<name>`. Same as `meeko-language-server`.                                                   |
| `meeko --help` / `--version`        | `-h` / `-v`.                                                                                                                                                                                                                                                                 |                                                                                                                                                 |

Environment variables read by `dev`/`start`/`preview` (and the project `.env`, which the
real environment overrides): `MEEKO_PORT` (`PORT` is a permanent fallback), `MEEKO_HOST`,
`MEEKO_PUBLIC_ORIGIN` (needed behind a TLS proxy), `MEEKO_TRUST_PROXY`,
`MEEKO_TRUSTED_PROXIES`, `MEEKO_REDIS_URL`, `MEEKO_HMR_PORT`, `MEEKO_EDITOR_BRIDGE=0`,
`MEEKO_LINK_WATCH=0`, `MEEKO_ALLOWED_HOSTS` (like `dev.allowedHosts`, dev only), `PORTLESS=0` (turns off
`dev.portless`). `HOST` and `PUBLIC_ORIGIN` are ignored since 2.0.

Since 1.15: `meeko types a.meeko b.meeko …` prints each declaration before those of its imports; `meeko styles` and `check` no longer
open the Vite HMR WebSocket (port 24678), so several `meeko styles` can run at once (`pnpm -r exec meeko styles .`). With the
`dev.portless` proxy stopped, `meeko dev` names the host without a port, says that on Linux/WSL port 443 needs privileges
(`sudo portless proxy start`, the permanent `net.ipv4.ip_unprivileged_port_start=443`, or `-p 1355`), asks to restart `meeko dev`
to see the final URL, and prints `Portless: … (proxy parado)`.

Module authors (1.15): `meeko.addWatchFile(file)` in a module `setup` (a path, a `file:` URL or a list, relative to `rootDir`, of
files or folders; no globs) declares what `setup` reads besides `meeko.config.ts`. While `meeko dev` runs, a change, creation
or deletion re-runs the modules, rewrites `.meeko/types/modules`, rebuilds the app and reloads the page once; a failing `setup`
is reported and the previous app keeps serving. Vite plugins of modules stay those of startup: read the file in `load`.

### Which command validates a change

| Situation                                                           | Run                                                                                            |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Any code change in a framework app (default)                        | `pnpm exec meeko check .`                                                                      |
| Quick feedback on one component                                     | `pnpm exec meeko check app/components/Foo.meeko` (add `--json` for machine output)             |
| Added a page/API/RPC/socket file and the editor shows missing types | `pnpm exec meeko routes .` (or just `check`)                                                   |
| Production confidence / adapter-specific code                       | `pnpm exec meeko check . && pnpm exec meeko build .`                                           |
| Engine-only project (`meeko init` starter)                          | `pnpm exec meeko types src/App.meeko && pnpm exec tsc --noEmit` (the starter's `check` script) |
| "Cannot find package", missing generated types, editor misbehaving  | `pnpm exec meeko doctor .` then `pnpm exec meeko check .`, reopen editor                       |
| Stale caches after upgrades or weird HMR                            | `pnpm exec meeko clean .` (then `dev`/`check`)                                                 |

Never hand-edit `.meeko/` (generated; `clean` deletes it). Do not commit it.

## 2. Diagnostics

Terminal format (from `check`, `build`, `dev`, compile errors):

```text
app/pages/index.meeko:12:5 MEEK022: <message in Spanish>
app/pages/index.meeko:20:3 aviso MEEK101: <message>
```

`aviso` = warning (never fails `check`). Codes are stable contract (`MEEK0xx`, `MEEK1xx`,
`MEEK_*`); message text is not. Retired codes are never reused. TypeScript errors appear
with their `TSxxxx` codes on the same files (template expressions are type-checked).
The editor shows the same diagnostics, plus quick fixes for several (e.g. `MEEK020`,
`MEEK022`, `MEEK101`).

How to look one up: the public stability policy has the full table ("Diagnostic codes" in
the stability page of meekojs.com docs); the message usually names the fix. Search
`node_modules/@meekojs/meeko` docs/types if offline. Retired: `MEEK005`, `MEEK023`,
`MEEK049` (removed in 1.1; the constructs became valid) and `MEEK134` (2.0). The rest of the codes follow the table.

| Code                  | Meaning                                                                                                                                                                                                                                   | Typical fix                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `MEEK001`             | Invalid component HTML (e.g. `<foo />` unknown name, `<template />` self-closed).                                                                                                                                                         | Close the tag explicitly; since 1.8 normal HTML elements may self-close (`<div />`).                           |
| `MEEK002`             | Top-level content other than `<script>`, `<template>`, `<style>`.                                                                                                                                                                         | Move markup into `<template>`.                                                                                 |
| `MEEK006`             | `<script>`/`<script server>` without `lang="ts"`.                                                                                                                                                                                         | Add `lang="ts"`.                                                                                               |
| `MEEK007`             | Missing `<template>`.                                                                                                                                                                                                                     | Add one.                                                                                                       |
| `MEEK008`             | Invalid template HTML (orphan closing component tag; `<input>`/`<select>` inside `<select>`).                                                                                                                                             | Fix nesting.                                                                                                   |
| `MEEK013` / `MEEK020` | Syntax error in `<script>` / in a template expression. `MEEK020` also flags Vue-style `{{ x }}`.                                                                                                                                          | Meeko interpolates with **single braces** `{expr}`.                                                            |
| `MEEK014`/`MEEK015`   | Multiple declarators per statement; unsupported `defineProps` destructuring (nested, array, computed key, `let`).                                                                                                                         | One `const` per statement; flat destructuring.                                                                 |
| `MEEK016`/`MEEK017`   | Duplicate `defineProps`, or without type argument / misplaced.                                                                                                                                                                            | `const props = defineProps<Props>()`.                                                                          |
| `MEEK018`             | Unsupported top-level statement in `<script>` (value `export`, class, `enum`, `namespace`…).                                                                                                                                              | Move to a `.ts` module and import it.                                                                          |
| `MEEK021`/`MEEK022`   | `if:when` + `each:of` on the same node; invalid/duplicate `each:as`/`each:index`.                                                                                                                                                         | Wrap in `<template>`; add `each:as="item"`.                                                                    |
| `MEEK032`             | Attribute on a component that cannot be a prop (`is`, `ref="x"`, hyphenated non-directive).                                                                                                                                               | Use `bind:`/`ref:` directives or declare the prop.                                                             |
| `MEEK033`/`MEEK034`   | Component import not a relative `.meeko` path/alias, or file missing.                                                                                                                                                                     | Fix path; prefer auto-imported components.                                                                     |
| `MEEK044`             | `<script server>` outside `app/pages` (or in `+layout`/`+error`).                                                                                                                                                                         | Server code only in pages, `*.route.ts` or `server/`.                                                          |
| `MEEK063`–`MEEK066`   | `defineModel`/`model` misuse (prop named like the model, `model` + `on:update:modelValue`, `model` on unsupported element).                                                                                                               | Remove the duplicate prop/event; `model` only on form controls/components.                                     |
| `MEEK138`             | Orphan `else`/`else-if`, several conditionals on one tag, `else` with a value or a branch after `else` (1.10).                                                                                                                            | Branches must be consecutive siblings; see components.md.                                                      |
| `MEEK139` (warn)      | Block element inside phrasing-only content (`<div>`/`<UIPopover>` inside `<p>`, `<span>`, `<button>`): the browser re-parents it and hydration fails (1.10).                                                                              | Use inline markup or a block parent.                                                                           |
| `MEEK140`             | `{expr}` inside a template `<script>`, `<style>`, `<xmp>`, `<iframe>`, `<noembed>` or `<noframes>` (1.10).                                                                                                                                | Pass data with `useHead` (JSON) or `data-*` attributes.                                                        |
| `MEEK141` (warn)      | `invalidates`/`invalidate()` key that no read (`useApi`, `useRpcQuery`, `keys`, `depends`) can match (1.10).                                                                                                                              | Fix the typo or declare the key on the read.                                                                   |
| `MEEK142`             | Invalid `load:lazy` (1.14): unknown mode, not a project component tag, next to `ref:`, or the name is not an `import * as`.                                                                                                               | `load:lazy` / `"idle"` / `"visible"` / `"interaction"` on `<X load:lazy />`; see components-advanced.md.       |
| `MEEK143`             | Static adapter (`build`, or `check` with `server.adapter: "static"`): something that needs a server, or `useAuth()`/`getAuth()`/`requireUser()` (1.15).                                                                                   | Use another adapter or drop it; `render: "client"` pages are served.                                           |
| `MEEK144`             | `defineLayout` outside a named layout of `app/layouts`, in `default.meeko`, or not a top-level statement (1.15).                                                                                                                          | Only in a named `app/layouts/*.meeko`.                                                                         |
| `MEEK145` (warn)      | A positive `defineLayout({ pages })` pattern that matches no page of its `app/pages` (1.15).                                                                                                                                              | Fix the pattern.                                                                                               |
| `MEEK146` (warn)      | `useForm` with `action`: control with `model` on a field whose `name` is missing or other; no value without JavaScript (1.15).                                                                                                            | `name="field"`, `bind="field.attrs.value"` or `bind:field`.                                                    |
| `MEEK147` (warn)      | `useForm` with `action`: `<form>` without `method="post"` or with another `action`, and no `bind="form.formAttrs.value"` (1.15).                                                                                                          | `bind="form.formAttrs.value"` on the `<form>`.                                                                 |
| `MEEK148` (warn)      | `useForm` with `action`: no `<input type="hidden" name="_csrf">`; a submission without JavaScript fails CSRF (1.15).                                                                                                                      | `<input type="hidden" name="_csrf" bind:value="form.csrfToken" />`.                                            |
| `MEEK149` (warn)      | `<input type="file">` in a `useForm` form with `action` without `multipart/form-data`, or a route lacking `form: { files: true }` (1.15).                                                                                                 | `formAttrs` or `enctype`; `form: { files: true }`.                                                             |
| `MEEK150` (warn)      | `useForm` with `schema`: no `novalidate` and a control with a native constraint (`required`, `type="email"`…) hides schema messages (1.15).                                                                                               | `novalidate` or `formAttrs`.                                                                                   |
| `MEEK152` (warn)      | The app has `tests/` but `tsconfig.json` does not reference `.meeko/tsconfig.tests.json`, so the editor checks tests without their project (1.18).                                                                                        | Add `{ "path": "./.meeko/tsconfig.tests.json" }` to `references`.                                              |
| `MEEK153` (warn)      | A component, prop or export of `@meekojs/ui` newer than the oldest version that `package.json` admits: it works with the installed or linked copy and fails where that version is installed (2.0).                                        | Raise the range of `@meekojs/ui` to the version in the message; do not use a symbol that is not published yet. |
| `MEEK154` (warn)      | The setup reads a top-level `const`/`let` before its declaration: `computed` and `effect` run their callback when declared, so the read, direct or through local functions, throws `ReferenceError`, sometimes only with some data (2.0). | Move the declaration above the `computed`/`effect`, or turn a function constant into a `function` declaration. |
| `MEEK155` (warn)      | A signal or `useForm` field (`form.fields.x`) bound without `.value` to an HTML attribute (`bind:value="name"` renders `[object Object]`) or to `if`/`else-if` (an object, always true) (unreleased).                                            | Add `.value`: `bind:value="name.value"`, `if="flag.value"`. Components that take a signal are not checked.     |
| `MEEK101` (warn)      | A prop read once in setup (loses reactivity).                                                                                                                                                                                             | `computed(() => props.x)` or destructure `defineProps`; `untrack` if intentional.                              |
| `MEEK106` (warn)      | A project component shadows a built-in tag (`MeekoLink`, `MeekoOutlet`…).                                                                                                                                                                 | Rename the component.                                                                                          |
| `MEEK107`             | `html="..."` with an unbranded `string`.                                                                                                                                                                                                  | Wrap with `trustHtml(...)` where the HTML is produced/sanitized, or render `{text}`.                           |
| `MEEK108`             | API not available where used (server auto-import like `defineApiRoute` in a component, `server/` import in client code).                                                                                                                  | Move to `<script server>`/`server/`; use `import type`.                                                        |
| `MEEK109`             | `definePage` in `<script>`/template, or value import from `@meekojs/meeko/node`, `/bun`, `/deno`, `/password`, `/auth`, `/build` in a component.                                                                                          | `definePage` inside `<script server>` or a `*.route.ts` sidecar. `/auth/client` is fine.                       |
| `MEEK111`             | `useThemeToggle()` without `theme` in config.                                                                                                                                                                                             | `theme: true`.                                                                                                 |
| `MEEK113`             | Bad `bind="obj"` (no value, `on*`/`data-meeko*` key, key not an attribute/prop).                                                                                                                                                          | Pass events with `on:`; fix keys.                                                                              |
| `MEEK117` (warn)      | Unawaited `useApi`/`useRpcQuery` data in `each:of` without loading handling.                                                                                                                                                              | Wrap in `<MeekoAwait>` or handle `pending`.                                                                    |
| `MEEK118`             | `@/` alias used from `shared/` (cannot see `app/`).                                                                                                                                                                                       | Relative import or shared alias.                                                                               |
| `MEEK120` (warn)      | Local props interface not named `Props`.                                                                                                                                                                                                  | Rename to `Props`.                                                                                             |
| `MEEK121`             | Removed `<MeekoPopover>`, `<MeekoSelect>`, `<MeekoThemeToggle>`.                                                                                                                                                                          | `UIPopover`, `UICombobox` (single-choice list: `UISelect`), `UIThemeToggle` from `@meekojs/ui`.                |
| `MEEK122`             | Literal attribute value outside the HTML standard (`type="sumbit"`).                                                                                                                                                                      | Use a valid value.                                                                                             |
| `MEEK123`–`MEEK125`   | `defineProps` defaults reading setup values; defaults both in pattern and argument; assigning a destructured prop.                                                                                                                        | Defaults from literals/imports only; one place; props are read-only.                                           |
| `MEEK126`             | `modules: [importedModule]` or `[module, options]`.                                                                                                                                                                                       | `modules: ['@meekojs/ui']` + options under its key (`ui: {…}`).                                                |
| `MEEK127` (warn)      | Config key of an installed module missing from `modules`.                                                                                                                                                                                 | Add the module name to `modules`.                                                                              |
| `MEEK128`–`MEEK130`   | `onCleanup` with browser APIs in SSR code, after `await`, or at module top level.                                                                                                                                                         | Register inside `onMounted`, before the first `await`, inside a composable/`createRoot`.                       |
| `MEEK133` (warn)      | Same attribute static and with `bind:` (`id="a" bind:id="b"`).                                                                                                                                                                            | Keep one.                                                                                                      |
| `MEEK136`             | Component module stored in a `signal`/`useState` initial value (cannot serialize).                                                                                                                                                        | Store a key; resolve with `computed`/`resolveComponent`.                                                       |

Other codes (the message names the fix):

- `MEEK003`/`MEEK004` section without closing tag, duplicate section. `MEEK009`/`MEEK010` empty or unclosed `{expr}`. `MEEK011`/`MEEK012`/`MEEK024` invalid event name, unsupported dynamic attribute or directive, incomplete directive. `MEEK019` invalid `:global(...)` in `<style scoped>`.
- `MEEK030`/`MEEK031` `<component>` without `is`, or content in a void tag (`img`, `input`, `hr`). `MEEK040`-`MEEK042` `defineProps` defaults (042: prop destructured twice). `MEEK043` `<script server>` with a value. `MEEK045`-`MEEK048` `defineEmits`, `on:x` with `bind:onX`.
- `MEEK050`-`MEEK053` `defineExpose`, `ref:` and duplicate names. `MEEK054`-`MEEK058` top-level composables, `await`, browser continuation (056: `useElementRef` arguments). `MEEK059`-`MEEK062` `defineSnippets`, `<snippet>`, `<render>`. `MEEK070`-`MEEK076` top-level `<script server>` code.
- `MEEK080` `await useElementRef(...)` on a component without `defineExpose`. `MEEK090` same prop static and `bind:`/`on:`. `MEEK095` `html` directive misuse (children, void/text element, `model`, empty). `MEEK100` invalid `generic`. `MEEK104`/`MEEK105` `<MeekoOutlet />` outside `app.meeko`/layouts; `<MeekoLink>` without `to`, with `href`, bad `match`.
- `MEEK110` `if:when` on a `<snippet>` that fills a required child snippet. `MEEK112` `<component is>` with an HTML tag it cannot render, an arbitrary `string` or a bad attribute. `MEEK114` `<MeekoTeleport>` without `to` (`"body"` or `"#id"`). `MEEK116` `<MeekoAwait>` without `for`. `MEEK115` (warn) `+group.ts` outside `app/pages`. `MEEK119` (warn) `each:by`/`if:else`, attributes no directive reads.
- `MEEK131` nonliteral `defineProps` default on a union discriminant. `MEEK132` `<component is>` with an unknown quoted component name. `MEEK135` (warn) `Folder/Index.meeko` whose new name another file has. `MEEK137` `typeof` of a setup declaration in a type declaration.
- `MEEK_PAGE_PROPS`, `MEEK_LAYOUT_PROPS`, `MEEK_ERROR_PROPS`, `MEEK_PAGE_LAYOUT_PROPS` page/layout/error prop contract mismatch. Editor only: `MEEK_AUTOIMPORT`, `MEEK_CHECK`, `MEEK_PROJECT_CHECK` (run `meeko check .`), `MEEK_CONFIG` (`meeko.config.ts` fails to load), `MEEK_UNUSED_CLASS` (`<style scoped>` class used by nothing; the last two are not in the stability table).

## 3. Vite integration (engine-only use)

`meeko dev`/`meeko build` configure Vite themselves; add the plugin manually only for a
custom Vite host (the `meeko init` starter, a component library, `.meeko` inside another
Vite app).

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import { meeko } from '@meekojs/meeko/vite'

export default defineConfig({ plugins: [meeko()] })
```

- `meeko()` takes **no options**; it reads `meeko.config.*` (aliases, auto-imports,
  `css.scopeAttribute`, `theme`) and `tsconfig.json` near each file.
- Importing a `.meeko` yields `renderWithState`, `renderToString`, `hydrate`, `css`,
  `Props` …; `<style>`/`<style scoped>` become CSS (injected in dev, extracted in build);
  HMR preserves signals.
- SSR + hydration pattern: server calls `renderWithState(props)`, embeds
  `rendered.html` and `serializeJson({ props, state: rendered.state })` in a
  `<script type="application/json">`; client calls `hydrate(root, props, state)`.
  Server and browser must see identical props, initial values and list order.
- TypeScript in such projects needs `allowArbitraryExtensions` and `rootDirs` overlaying
  sources with `.meeko/types/` (written by `meeko init`), plus `meeko types <entry>` before `tsc`.
- Root `@meekojs/meeko` exports only reactivity and context APIs (`signal`, `computed`,
  `effect`, `batch`, `untrack`, `createRoot`, `onCleanup`, `createContext`, `provide`,
  `inject`, `provideErrorHandler`, `serializeJson`, `isTooLargeToAnimate`, …). Tools use
  `@meekojs/meeko/parse` and `/compiler`; never import `dist/` paths.

## 4. Ecosystem packages

Official modules are registered **by package name** in `modules` and configured under
their `configKey`; options are typed without imports (types land in
`.meeko/types/config.d.ts`; add `{ "path": "./.meeko/tsconfig.config.json" }` to
`tsconfig.json` `references` for editor completion).

```ts
// meeko.config.ts
import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
	modules: ['@meekojs/ui', '@meekojs/i18n', '@meekojs/icon'],
	theme: true,
	ui: { defaults: { button: { radius: 'full' } } },
	i18n: { defaultLocale: 'es', catalogs: { es: { common: 'i18n/es/common.json' }, en: { common: 'i18n/en/common.json' } } },
	icon: { collections: ['lucide'] },
})
```

### `@meekojs/ui`

`pnpm add @meekojs/ui tailwindcss`; enable `modules: ['@meekojs/ui']` (`theme: true` only for theme
switching). The module auto-registers components with the **`UI` prefix** (no imports), registers
`@tailwindcss/vite` itself (unless the app registers one), a global base in layer `ui-base`
(`ui: { base: false }` to omit) and the Inter font (served with a hashed, immutable URL since 1.13: never hard-code
its path). Since 1.12 the **app compiles the UI styles with its own Tailwind 4**: the package no longer ships a
precompiled sheet, so `app/styles/main.css` must start with

```css
@import 'tailwindcss';
@import '@meekojs/ui';
```

`meeko dev` warns when it does not import UI. `@import 'tailwindcss'` brings Tailwind's preflight (no default margins,
list bullets or heading sizes); to avoid it use `@layer theme, base, components, utilities;`,
`@import 'tailwindcss/theme.css' layer(theme);`, `@import 'tailwindcss/utilities.css' layer(utilities);` and then
`@import '@meekojs/ui';`. App classes win over component classes (recipes merge `class`, `ui` slots and `ui.defaults`
with Tailwind Merge); `@meekojs/ui/theme` exports `mergeClasses`.

#### Component catalog

**Check [ui-components.md](ui-components.md) before writing a custom component or adding an external UI dependency.** It lists every `UI*` component (auto-registered with the `UI` prefix, no imports) with its purpose, props, models, snippets and events. It is generated from the sources of `@meekojs/ui` (`pnpm skill:catalog`), so it is not edited by hand. Components take `class` and `ui` (classes per slot); form controls also take `bind:field="form.field('x')"` (1.15). Prop types `UI<Name>Props` are in `@meekojs/ui/runtime`, recipes `<name>Theme` in `@meekojs/ui/theme`, defaults in `ui.defaults.<name>`.

Usage notes:

- `UIButton` renders `<MeekoLink>` with `to`, `<a>` with `href`, else `<button type="button">`.
  `UILink` requires `to` or `href`. Since 1.12 the look is `variant` (`solid|soft|surface|outline|subtle|ghost|link`) +
  `color` (`primary|secondary|neutral|success|info|warning|danger`, plus `auto` since 1.15) + `size` (`xs`..`xl`) + `radius` (`none`..`full`);
  the same `variant`/`color`/`size`/`radius` props apply to `UIInput`, `UIBadge`, `UIAvatar`, `UIAlert`, `UIToast`,
  `UICard` (+ `elevation`). **Removed in 1.12:** `tone`, `shape`, `appearance`, `variant="primary|secondary"`
  (`variant="primary"` is `variant="solid" color="primary"`, `tone="danger"` is `color="danger"`, `shape="pill"` is
  `radius="full"`, `useModal().confirm({ tone })` is `confirm({ color })`, `UIInput size="20"` no longer reaches the
  `<input>`: use a class). `bind:pressed` makes `UIButton` a toggle (1.11).
- `UIField` requires `label` and `id` (or `field`) and passes `id`/`describedBy` via its default snippet
  (`<snippet name="default" params="id, describedBy">`). Since 1.15 it and the controls take `bind:field="form.field('x')"` from
  `useForm`: `id`, `name`, `aria-invalid`, `aria-describedby` and the error come from the field (explicit props win).
- Modals: mount `<UIApp><MeekoOutlet /></UIApp>` in `app/app.meeko`;
  `useModal().open<R>(name, props)`. `UITable` needs `rows`, `columns`, `rowKey`
  (`TableColumn<T>` from `@meekojs/ui/runtime`); `nowrap` is per column, no longer a table prop (1.15).
  `useToast().add({ text, color, surface, duration })` shows a notice (client only); `useScrollLock`, `copyText`, `withViewTransition` are in `@meekojs/ui/runtime`.
- `UISelect`/`UICombobox` fill their container (`block w-full`); use a class (`class="w-48"`) for a fixed width. Their options do not exist in the DOM until the list is first opened: in tests open it and click `getByRole('option')`, not `selectOption()`.
- Contextual color (1.15): components read the surface they sit on. `color` also takes `auto` (primary on the page, the contrast
  color on a solid surface); `UICard`, `UILinkCard`, `UIAlert`, `UIToast` and the overlays (`UIModal`, `UIDrawer`, `UIPopover`, `UIMenu`…) take `surface="#7c3aed"` (any CSS color; also
  `useToast().add({ surface })`, `useModal().confirm({ surface })`). `data-theme="dark|light"` works on any element; app CSS that
  redefines a token for nested themes is written `:root, [data-theme]`. Write `bg-ui-surface`, `text-ui-foreground`, `text-ui-muted`,
  `border-ui-border`, `bg-ui-control`, `outline-ui-focus`, `tone-primary bg-tone-9`; the old utilities (`bg-bg`, `text-text`, `border-border`,
  `bg-control`, `bg-primary-soft`, `outline-ring`…) were removed (optional lint rule `meeko/ui-color-tokens`). Needs `contrast-color()`
  (Chrome 147, Firefox 146, Safari 26). Brand color: `ui.tokens.primary` (any CSS color, the scale derives in the browser); the focus token is `ring` (was `focus`).
- Theming: override `--ui-*` CSS variables (`--ui-color-primary-9`, `--ui-radius-md`) in
  app CSS, `:root[data-theme='dark']` for dark; or `ui.tokens` / `ui.defaults`. Types
  `UIOptions`, `UITokens`, `UIDefaults` from `@meekojs/ui`; prop types (`UIPopoverProps`,
  `UIComboboxProps`, …) from `@meekojs/ui/runtime`.
- Texts follow `useI18n().locale` when i18n is active; otherwise `ui.locale` (default `es`)
  and `ui.messages`.

### `@meekojs/i18n`

`pnpm add @meekojs/i18n`; `modules: ['@meekojs/i18n']`, options under `i18n` (write
`'@meekojs/i18n'`, not `'@meekojs/i18n/module'`). Catalogs are JSON per locale and
namespace; every locale needs `common` and identical keys/params. Keys and params are
typed after `meeko check`.

- In components: `const { t, locale, number, date, localePath, switchLocalePath } = useI18n()`
  (auto-imported); `t('items', { total: 3 })`. Plural/select objects must declare `other`.
- Markup in messages: `<I18nT key values?>` with one snippet per tag. In
  `<script server>`: `usePageI18n()` (`@meekojs/i18n/server`, auto-imported).
- Routing: `strategy: 'prefix_except_default'` generates `/en/...` routes from existing
  pages; link with `<MeekoLink to="/guide">` / `<UILink to>` (prefix added automatically).
  Options: `defaultLocale`, `catalogs`, `global`, `routes`, `multilingual`, `exclude`,
  `partial`, `cookie`, `hreflang`, `ogLocale`, `sitemap`, `directions`, `strategy`.
- Never redirects by `Accept-Language`; use `suggestedLocale()` in `onMounted`.
- Missing key in a loaded route renders the key and logs `[meeko:i18n] Missing message`.
- Since 1.15 (core 1.15; older cores work without it), editing a catalog key while `meeko dev` runs regenerates the message types
  (`.meeko/types/modules/%40meekojs%2Fi18n/messages.d.ts`, via `meeko.addWatchFile`) and reloads once: no dev restart.
- Since 1.15, `<I18nT>` and `i18n.rich()` decode HTML entities of the message (`&lt;`, `&gt;`, `&amp;`, `&quot;`, `&#39;`, `&apos;`,
  `&nbsp;`, `&#NNN;`, `&#xHH;`) after splitting by tags: `&lt;b&gt;` is text, never a `<b>`; parameter values are not decoded; `t()` is unchanged.
- `@meekojs/meeko/i18n` is the legacy built-in entry; new code uses `@meekojs/i18n`.

### `@meekojs/icon`

`pnpm add @meekojs/icon` plus each Iconify collection as a project dependency
(`pnpm add -D @iconify-json/lucide`). `modules: ['@meekojs/icon']`,
`icon: { collections: ['lucide'], componentName?: 'AppIcon', include?: [...] }`.
`<UIIcon name="lucide:search" />` (decorative) or with `label="Delete"` (accessible).
Icons are resolved at compile time and inlined (no runtime fetch, CSP-safe). Unknown names
are type errors in `check`/`build`/editor (`TS2820` with a suggestion in config). No functional change in 1.15.

### `@meekojs/eslint-plugin`

`pnpm add -D eslint jiti @meekojs/eslint-plugin` (ESLint 10, flat config; `jiti` loads
`eslint.config.ts`).

```ts
// eslint.config.ts
import { defineEslint } from '@meekojs/eslint-plugin'

export default defineEslint(
	{ unusedImports: true, rules: { 'meeko/button-has-type': 'error' } },
	{ files: ['tests/**/*.ts'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
)
```

Options: `javascript`, `typescript`, `meeko` (all on by default), `perfectionist`
(default: sort imports only, as warnings; `true` sorts more; `false` none),
`unusedImports` (default `false`), `ignores`, `rules` (typed; unknown rules fail).
Extra arguments are plain flat-config overrides. `.meeko` linting is syntactic (no
`project`/`projectService`); type-aware TS-ESLint rules are rejected in `options.rules`.
`meeko/rules-of-composables` (error) enforces `useX()` calls at setup root, before
`await`/early return (a top-level `await useApi()`/`await useRpcQuery()` does not count as a suspension since 1.10). Ignores `.meeko/`, `dist/`, `*.d.meeko.ts`, `*.generated.ts` by default.
Optional rules, in neither the defaults nor `recommended` (enable under `rules`): `meeko/prefer-ui-components` warns on hand-written
`<button>`, `<input>` (not `hidden`), `<textarea>`, `<select>`, `<dialog>`, `<table>` where `@meekojs/ui` has a component
(`allow: ['table']`); `meeko/ui-color-tokens` (1.15, every enabled language) flags retired color names in UI recipes and templates
(`removed`, autofix when there is one equivalent), palette steps used to paint (`palette`) and literal colors (`literal`); options
`checks`, `allow`, `allowPatterns`.
Run: `pnpm exec eslint .`.

### `@meekojs/prettier-plugin`

`pnpm add -D prettier @meekojs/prettier-plugin`;
`prettier.config.mjs`: `export default { plugins: ['@meekojs/prettier-plugin'] }`.
Formats script, `<script server>`, template and style. Options: `meekoIndentSections`
(default `false`), `meekoPreserveArrayBreaks` (default `true`) and `meekoPreserveExpressionBreaks` (default `false`, since 2.0:
keeps an expression the author broke across lines). **`meekoSortClasses` and `meekoClassFunctions` were removed in 2.0**
(Prettier warns that it does not know them and ignores them). Class sorting is `prettier-plugin-tailwindcss`, which in 2.0 also
sorts the template of a `.meeko` (`class` of elements and components, `bind:class`) in the CLI and the editor, in any `plugins` order:
`pnpm add -D prettier-plugin-tailwindcss`, `plugins: ['@meekojs/prettier-plugin', 'prettier-plugin-tailwindcss']`,
`tailwindStylesheet: './app/styles/main.css'`, and the names of the old `meekoClassFunctions` go to `tailwindFunctions`.
`meeko styles` is no longer needed before `prettier --check`. A `bind:class` string concatenated with other text is left as is.
Formatting never changes rendered whitespace (since 1.15 the compiler condenses template whitespace as the browser paints it,
as Prettier assumes with `htmlWhitespaceSensitivity: 'css'`). The function body of `on:*` is stuck to the quote since 2.0.
The editor's formatter uses the same rules and respects `.prettierignore`/`.gitignore`.
`@meekojs/meeko/prettier` is the legacy 1.x entry (kept for compatibility).
Run: `pnpm exec prettier . --check`.

### Editors and `meeko lsp`

- VS Code: extension **Meeko Language** (`meekojs.meeko-language`). It uses the project's
  installed `@meekojs/meeko` server (install it locally: `pnpm add -D @meekojs/meeko`), in
  trusted workspaces runs project contract checks on save, shows live signal values from a
  running `meeko dev` (editor bridge; disable with `MEEKO_EDITOR_BRIDGE=0`), CodeLens,
  quick fixes, snippets (`mmounted`, `mrpc`, `mmiddleware`…).
- Other editors (Neovim, Helix, Zed, JetBrains LSP4IJ, Sublime): associate `*.meeko` and run
  `meeko-language-server --stdio` (or `meeko lsp --stdio`) from the project's
  `node_modules/.bin`. Format setting: `meeko.format.indentSections`.
- Tailwind: install Tailwind CSS IntelliSense; the extension registers
  `tailwindCSS.includeLanguages: { meeko: 'html' }`. Since 1.12 the language server no longer detects Tailwind: a project
  with Tailwind without `@meekojs/ui` declares it in `meeko.config.ts` with `css.classProviders` (literal array, see
  framework-server.md); without it the editor merely offers the generated classes next to Tailwind's.
- Since 1.15 the editor offers quick fixes for `MEEK146`-`MEEK150`, a refactoring "Generar campos desde el schema" on
  `const form = useForm({ schema, … })` and hover/definition on a `useForm` `action` literal. Unreleased in the VS Code
  extension: commands "Meeko: Reiniciar servidor de lenguaje" / "Meeko: Mostrar salida", setting `meeko.languageServer.warmup`.
- Setting `meeko.css` (since 2.0): `{ "completion": false }` turns off the generic CSS property and value completion (variables and classes keep theirs).
- Tool entry points of the core (since 2.0): `@meekojs/meeko/grammar` (the TextMate grammar), `@meekojs/meeko/package.json`, and `compilerMacros` and `builtinComponents` from `@meekojs/meeko/eslint`.
- Editor diagnostics are a convenience; `meeko check .` is authoritative.

### DevTools

`devtools: true` in `meeko.config.ts` (default `false`) mounts the in-page panel during
`meeko dev` only (never in build/start/preview/prerender); `{ position: 'bottom-left' }`,
`{ panel: false }`. Manual alternative (don't combine):
`if (import.meta.env.DEV) (await import('@meekojs/meeko/devtools-ui')).mountDevtoolsPanel()`.
It inspects hydrated instances, props, signals, timeline, navigation/data and lets you edit
signals; built on the dev-only `window.__MEEKO_DEVTOOLS__` hook. A Chrome DevTools panel
extension consumes the same hook.
Since 1.15 a **Formularios** panel (in-page and Chrome) shows each `useForm` of the selected hydrated instance: values with
message/`touched`/changed marks, messages by path, `submitCount`, `validating`, `submitting`, `submitted`, last outcome,
`validateOn`, `action`, field-array row keys, and **Validar** / **Restablecer** buttons (`form.validate()` / `form.reset()`).

## 5. Testing Meeko apps

There is no Meeko-specific test utility. The supported loop:

1. Static gate: `pnpm exec meeko check .` then `pnpm exec meeko build .`.
2. Browser behaviour and hydration: Playwright against `meeko dev`.

```ts
// playwright.config.ts
import { defineConfig } from '@playwright/test'

export default defineConfig({
	use: { baseURL: 'http://localhost:4173' },
	webServer: { command: 'pnpm exec meeko dev .', url: 'http://localhost:4173', reuseExistingServer: !process.env.CI },
})
```

```ts
// tests/home.spec.ts
import { expect, test } from '@playwright/test'

test('counter responds after hydration', async ({ page }) => {
	await page.goto('/')
	await page.getByRole('button', { name: 'Count: 0' }).click()
	await expect(page.getByRole('button', { name: 'Count: 1' })).toBeVisible()
})
```

Setup: `pnpm add -D @playwright/test && pnpm exec playwright install chromium`; run
`pnpm exec playwright test`. CI order: install deps + Chromium, `meeko check .`,
`meeko build .`, `playwright test`.

Tests of project code with `node:test` (since 2.0): `node --import @meekojs/meeko/test-loader --test "tests/*.test.ts"`. The loader resolves imports without extension, directory imports and the project aliases (`#shared/*`, `#server/*`, `~/`, `@/` and those of `meeko.config.ts`); it does not transpile (Node's type stripping or `tsx` does). For PostgreSQL, `temporarySchema` from `@meekojs/meeko/postgres/testing` gives each test its own migrated schema, dropped afterwards (development hosts only; see framework-server.md).

Notes for unit-style tests:

- Under Vitest with the Meeko Vite plugin, a component's `css` export is the compiler
  string unless `test.css: true`; SSR-rendering via `renderToString`/`renderWithState`
  works in Node.
- Since 1.8 every API `POST/PUT/PATCH/DELETE` and RPC call without an allowed `Origin`
  returns `403 INVALID_ORIGIN`, even without a session (since 1.10 also when a browser sends `Sec-Fetch-Site: cross-site`/`same-site` without an allowed `Origin`). Scripts/tests using `fetch`,
  `executeApiRoute` or `executeRpc` must send `headers: { origin: 'http://localhost:4173' }`
  (`createApiClient`/`createRpcClient` accept `headers`).
- The hydration comments in server HTML (`<!--mi3-->`, `<!--/m-->`; before 1.14 `<!--meeko:if:3-->`) are an internal format, not a contract: never assert on them. Only `<!--meeko:head-->` is stable. Assert on rendered content and behaviour instead.
  Since 1.15 template whitespace is condensed as the browser paints it (no whitespace-only text at content edges or next to blocks),
  so `textContent` and accessible names have no stray line breaks; do not assert on template indentation.
- Hydration mismatches show as `Hydration mismatch …` in the browser console (in `meeko dev` also as a Vite overlay, with the component and expected/found nodes; `HydrationMismatchError` is exported from `@meekojs/meeko/framework`); assert
  interactivity after hydration, not just SSR HTML.

## 6. Version and migration notes

Migration guides (`Upgrade from 1.x to 1.y`) exist in the docs for 1.0-1.8, 1.10 (UI), 1.12, 1.15 and 2.0 (`migration-2.0`, also in the section
«Actualizar de 1.18 a 2.0» of the CHANGELOG of `@meekojs/meeko`); 1.11, 1.13 and 1.14 add API without breaking; 1.12, 1.15 and 1.18 have approved
breaking exceptions (rows below). Everything that a 1.x row below calls deprecated was **removed in 2.0**, and its warnings are errors.

| Since | Removed / changed / deprecated                                                                                                                              | Use instead                                                                                                                                                                 |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.0   | `server/session.ts` no longer loaded                                                                                                                        | Default export of `server/runtime.ts` (optional since 1.2)                                                                                                                  |
| 1.0   | `renderLayout` handler option removed; root exports only public reactivity API                                                                              | Layouts with `<MeekoOutlet />`; internals only in `@meekojs/meeko/internal`                                                                                                 |
| 1.1   | `model`, `html`, `ref:` became directives on standard elements                                                                                              | `bind:model` / `bind:html` to write a literal attribute                                                                                                                     |
| 1.1   | `useSocket(url, contract, opts)` from `/framework` deprecated                                                                                               | `useSocketClient` (same signature)                                                                                                                                          |
| 1.2   | `HOST`, `PUBLIC_ORIGIN` deprecated                                                                                                                          | `MEEKO_HOST`, `MEEKO_PUBLIC_ORIGIN` (`PORT` still fine)                                                                                                                     |
| 1.2   | `api.users.byId.get({ params })` deprecated                                                                                                                 | `api.users({ id }).get()`                                                                                                                                                   |
| 1.2   | Layer folders inside `modules` deprecated                                                                                                                   | `layers: [...]` (`extends` is an alias)                                                                                                                                     |
| 1.2   | Generated tsconfigs use `moduleResolution: "Bundler"`                                                                                                       | Relative imports without `.js`                                                                                                                                              |
| 1.3   | `html="..."` with plain string → `MEEK107`                                                                                                                  | `trustHtml(...)` / `TrustedHtml`; `documentHtml(...)` (1.8) to avoid double payload                                                                                         |
| 1.3   | `definePage` in `<script>`; server-only imports in components → `MEEK108`/`MEEK109`                                                                         | `<script server>` / `*.route.ts`; `import type`                                                                                                                             |
| 1.5   | Unnamed `bind="..."` is the bulk-attributes directive                                                                                                       | `bind:bind="'text'"` for a literal, or `data-*`                                                                                                                             |
| 1.6   | `app/middleware/*.server.ts` are server route middleware                                                                                                    | Default export must be `defineServerRouteMiddleware(...)`                                                                                                                   |
| 1.7   | Assigning `computed().value` throws `TypeError`                                                                                                             | Change source signals or use `signal`                                                                                                                                       |
| 1.7   | `PageInputError.name === 'PageInputError'`                                                                                                                  | `instanceof PageInputError` / `error.code`                                                                                                                                  |
| 1.8   | `<MeekoPopover>`, `<MeekoSelect>`, `<MeekoThemeToggle>` deprecated (`MEEK121`)                                                                              | `UIPopover`, `UICombobox` (or simple `UISelect`), `UIThemeToggle` with `@meekojs/ui` module; types from `@meekojs/ui/runtime`. `useThemeToggle()`/`useTheme()` stay in core |
| 1.8   | `modules: [importedModule]`, `[module, opts]` deprecated (`MEEK126`)                                                                                        | `modules: ['@meekojs/ui']` + `ui: {…}`                                                                                                                                      |
| 1.8   | `Folder/Index.meeko` named `<Folder>`; `<FolderIndex>` deprecated (`MEEK134`)                                                                               | `<Folder>`, `FolderProps`                                                                                                                                                   |
| 1.8   | `<Name>Props` no longer includes `defineEmits` callbacks                                                                                                    | `ComponentProps<'Name'>` for props+callbacks; `<Name>Emits` for the event map                                                                                               |
| 1.8   | Origin required on all mutations (`403 INVALID_ORIGIN`)                                                                                                     | Webhooks/public APIs: `origin: 'none'` + signature/token check                                                                                                              |
| 1.8   | `onCleanup` misuse warnings `MEEK128`–`MEEK130` (errors in 2.0)                                                                                             | Cleanup in `onMounted`, before `await`                                                                                                                                      |
| 1.8   | `defineProps` destructuring is reactive; defaults in pattern **or** argument                                                                                | `const { label, size = 'md' } = defineProps<Props>()`                                                                                                                       |
| 1.10  | `effect` callback return value was ignored; a returned function is now that run's cleanup                                                                   | Return cleanup from `effect`; an async cleanup is a type error                                                                                                              |
| 1.10  | `if:when` only, no else                                                                                                                                     | `if` / `else-if` / `else` (`if:when` stays as alias)                                                                                                                        |
| 1.10  | `bind:class` objects/arrays printed `[object Object]`                                                                                                       | Now `clsx`-style values                                                                                                                                                     |
| 1.10  | Mutations from browsers with `Sec-Fetch-Site: cross-site`/`same-site`                                                                                       | `403 INVALID_ORIGIN` unless `Origin` in `allowedOrigins`                                                                                                                    |
| 1.12  | **Removed:** `@meekojs/meeko/postcss` (`meekoUtilities`, `defineUtilities`), `@utilities`, peer `tailwindcss`                                               | Own CSS or `@utility`; install `tailwindcss` + `@tailwindcss/vite`/`@tailwindcss/postcss` in the project                                                                    |
| 1.12  | **Removed:** `meekoSortClasses: "tailwind"`, `meekoTailwindStylesheet`                                                                                      | `meekoSortClasses: "stylesheet"` (+ `meeko styles` in CI) or `"alphabetical"`/`"off"`                                                                                       |
| 1.12  | `@meekojs/ui` look API: `tone`/`shape`/`appearance`/`variant="primary\|secondary"`; no precompiled CSS; `UISelect` is a custom listbox                      | `variant` + `color` + `size` + `radius`; `@import 'tailwindcss'; @import '@meekojs/ui';`; open the list in tests                                                            |
| 1.13  | Inter font URL now has a content hash (UI)                                                                                                                  | Do not hard-code `/_meeko-ui/fonts/…` paths                                                                                                                                 |
| 1.14  | Hydration comment format shortened                                                                                                                          | Never assert on the comments                                                                                                                                                |
| 1.15  | **Breaking (approved exception):** templates condense whitespace as the browser paints it (content edges, next to blocks)                                   | Trim the `textContent` your code reads; `{' '}` writes a space where the template has none                                                                                  |
| 1.18  | **Behavior (approved exception):** `useForm({ action })` sends the schema input, not its output                                                             | Check the route `body` accepts the raw field values; `initial` keys the schema drops now travel                                                                             |
| 2.0   | All deprecated 1.x APIs removed; `MEEK107`, `109`, `121`, `122`, `126`, `128`–`130` fail `meeko check`                                                      | The replacements of the 1.x rows; `check: { attributeValues: 'warn' }` keeps `MEEK122` as a warning                                                                         |
| 2.0   | `css.scopeAttribute` default is `"matched"`                                                                                                                 | `css: { scopeAttribute: 'all' }` restores the 1.x output                                                                                                                    |
| 2.0   | UI: `delay` of `UIPopover`/`UITooltip`/`UINavigationMenu`, `dismiss` event of `UIModal`                                                                     | `openDelay`; the `close` event                                                                                                                                              |
| 2.0   | UI: layouts no longer render `<main>`; `UIPage layout="docs"`; `UILayoutLanding` with a header                                                              | `<UIPage>` as the root of every page; `UILayoutDocs`; `UILayoutDefault`                                                                                                     |
| 2.0   | Prettier: `meekoSortClasses`, `meekoClassFunctions` removed                                                                                                 | `prettier-plugin-tailwindcss` (`tailwindStylesheet`, `tailwindFunctions`)                                                                                                   |
| 2.0   | `useForm({ action })` without `submit`: its schema must match the route `body` (type error)                                                                 | Equalise the schemas or write `submit`                                                                                                                                      |
| 2.0   | The gap between `if` / `else-if` / `else` branches is no longer painted; `sqlAuthSchema` adds three tables; borders without a color class use `--ui-border` | `{' '}` where the space mattered; run the new schema only if you use API keys or `mcpOAuthServer`; `border-current` for the old look                                        |

Also in 1.15 (all in the CHANGELOGs):

- Layers' `app/middleware` and `server/middleware`, ignored until 1.14, now run (approved exception): review them and move helpers to `app/utils` / `server/utils`; a layer `*.server.ts` without a default `defineServerRouteMiddleware(...)` stops dev, build and check.
- `@meekojs/ui` contextual color is breaking for theme users per its CHANGELOG (not in the stability exceptions table): removed Tailwind utilities and tokens (section 4), `--ui-color-focus` / `outline-focus` / `tokens.focus` renamed `ring`, `appearance()` has no `compoundVariants`, `colorCompoundVariants` and `hueCompoundVariants` are gone, `UITableProps.nowrap` moved to the column. `meeko/ui-color-tokens --fix` migrates most.
- With generated route types, `useForm({ action })` is typed `FormAction`: a missing route, a non-`POST` one, one without `form`, or a variable typed `string` is a type error; write the route as a literal or type the variable `FormAction`.
