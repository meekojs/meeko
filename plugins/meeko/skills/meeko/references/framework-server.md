# Meeko server: config, API, RPC, middleware, auth, WebSocket, deploy

Applies to `@meekojs/meeko` 2.1.x. The server half of a Meeko app uses file conventions. Contracts (schemas) are public and live in `shared/`. Handlers are private and live in `server/`. Meeko generates typed `api.*`, `rpc.*` and `socket.*` clients from them.

## Project layout (server side)

```text
meeko.config.ts                 defineMeekoConfig (runs in Node only)
shared/schemas/*.ts             Standard Schema (Valibot recommended): public, browser-safe
server/api/**/<name>.<method>.ts   defineApiRoute  -> /api/...
server/rpc/**/<name>.ts         defineRpc       -> POST /_meeko/rpc/<path>, rpc.<a>.<b>()
server/socket/<channel>.ts      defineSocketChannel -> /_meeko/socket/<channel>
server/middleware/NN-name.ts    defineServerMiddleware (HTTP, runs by file name, before the session exists)
server/runtime.ts               defineServerRuntime (services, sessions, socket, onError, close)
server/utils/*.ts               private helpers (auto-imported, server scope)
server/types/session.d.ts       MeekoSession augmentation
app/middleware/*.server.ts      defineServerRouteMiddleware (page guards that have the session)
app/plugins/*.server.ts         server-only app plugin
```

- Method suffixes: `.get`, `.post`, `.put`, `.patch`, `.delete`. Nothing else is accepted. Client keys are identifiers: `cron/compras-meta.get.ts` is `api.cron.comprasMeta.get()`, a leading digit gets `_` (`api.auth._2fa`); two files that map to one key collide.
- `server/api/users/index.get.ts` maps to `GET /api/users`. `server/api/users/[id].get.ts` maps to `GET /api/users/:id`. `[...path]` is a catch-all.
- `server/rpc/users/get.ts` is the procedure `users.get`.
- Aliases: `#shared/` = `shared/`, `#server/` = `server/` (server scope only), `~/` = project root and `@/` = `app/`.
- Auto-imported in `server/`, so no import is needed: `defineApiRoute`, `defineRpc`, `defineServerMiddleware`, `defineSocketChannel`, `defineServerRuntime`, `ApiError`, `defer` and `defineServerRouteMiddleware`. Since 1.15 also `getAuth` and `requireUser` (see [auth.md](auth.md)). Do not import them in `server/` files.
- Auto-imported generated clients: `api`, `rpc`, `socket`, `useApi`, `useRpcQuery`, `useRpcMutation`, `useApiMutation` and `useSocket`. In app code, `ClientError` and `isClientError` are also auto-imported.
- Validation library: any [Standard Schema](https://standardschema.dev) library works (Valibot, Zod, ArkType). Install it with `npm install valibot`.

## meeko.config.ts

```ts
import { defineMeekoConfig } from '@meekojs/meeko/framework'

export default defineMeekoConfig({
	document: { lang: 'en' },
	site: 'https://example.com', // origin for sitemap/robots/SEO absolute URLs (not Origin checks)
	modules: ['@meekojs/ui', '@meekojs/i18n', './modules/accent'], // names/paths only, never imports
	i18n: { defaultLocale: 'es', catalogs: { es: 'app/locales/es.json', en: 'app/locales/en.json' } },
	ui: { defaults: { button: { radius: 'full' } } },
	layers: ['./layers/base'], // folders with app/pages, components, server/utils, plugins and (since 1.15) middleware...
	imports: { serverDirs: ['server/services'], sharedDirs: ['shared/validators'], appDirs: ['app/services'] },
	alias: { '#db/': './server/db/' },
	server: {
		adapter: 'node', // 'node' | 'bun' | 'deno' | 'cloudflare' | 'static'
		host: '127.0.0.1', // node only; MEEKO_HOST overrides
		port: 4173, // node only; MEEKO_PORT / PORT override
		contentSecurityPolicy: { 'default-src': ["'self'"], 'script-src': ["'self'"], 'object-src': ["'none'"] },
		headers: { 'X-Content-Type-Options': 'nosniff', '/admin/*': { 'X-Robots-Tag': 'noindex' } },
		publicCache: { '/fonts/**': 'public, max-age=31536000, immutable', '/logo.*': false }, // since 1.14
	},
	css: { classProviders: [{ name: 'Tailwind CSS', vscode: ['bradlc.vscode-tailwindcss'], languages: ['tailwindcss'] }] }, // since 1.12, editor only
	typescript: { compilerOptions: { exactOptionalPropertyTypes: false } }, // since 1.10, see below
	dev: { serverLogs: true, portless: true, allowedHosts: ['.ngrok-free.app'] },
	devtools: false,
})
```

- Each module's options go under that module's own `configKey` (`i18n`, `ui`, ...). A key whose module is missing from `modules` is ignored and produces warning `MEEK127`.
- Modules are created with `defineMeekoModule({ meta: { name, configKey }, defaults, setup(options, meeko) })` from `@meekojs/meeko/framework`. `setup` runs only in Node. Useful hooks: `meeko.addServerMiddleware(file)`, `addServerHandler({ route, handler })`, `addPlugin`, `addAutoImports`, `addComponentsDir`, `addLayer` and `addHead`. Only `meeko.config.ts` may import a module. `meeko.addWatchFile(file)` (since 1.15; a path, `file:` URL or list, relative to `rootDir`, of files or folders; no globs, and not a folder that contains the project) declares what the `setup` reads besides `meeko.config.ts` (an i18n catalog, a JSON behind `addTypeTemplate`): in `meeko dev`, when one changes, appears or disappears, the modules run again, `.meeko/types/modules` is rewritten and the app rebuilds before one page reload. A `setup` that fails is reported, the previous app keeps serving and the next save retries. A module's Vite plugins stay those of startup, so they must read the file in `load`. `meeko check` and `build` ignore the list. `meeko.addPublicFile(path, contents, { immutable: true })` (since 1.13) serves the file with `cache-control: public, max-age=31536000, immutable` (`node`/`bun`/`deno`/`cloudflare`/`meeko start`; not `dev`/`static`), only valid when the path changes with the content (hash in the name).
- `server.publicCache` (since 1.14, `Record<pattern, string | false>`): `Cache-Control` for the app's own `public/` files. Keys are public paths that **start with `/`** (`*` stays in a segment, `**` crosses `/`); the first matching key wins; `false` keeps the default (revalidate). It does not affect hashed `/assets/`, module files or pages; `meeko dev` ignores it and the `static` adapter rejects it. Served by `meeko start` and the `node`, `bun`, `deno` and `cloudflare` adapters. Only cache paths whose URL changes with content, or a stale file is served.
- `dev.portless` (since 1.12): `true` (name from `package.json`) or `{ name: 'ui.meeko' }` publishes `meeko dev` at `https://<name>.localhost` via [portless](https://portless.sh), no script wrapping. `portless` is not a Meeko dependency (project `node_modules/.bin` or `PATH`; install with `pnpm add -D portless`) and its proxy must be running (`portless proxy start`); if missing or failing, `meeko dev` warns and keeps its own port. `PORTLESS=0` disables it. `dev.allowedHosts` (since 1.10; hosts, `.suffix` or full origins, `true` = any) opens `meeko dev` to a tunnel/LAN host for both Vite and the dev-only Origin checks.
- `css.classProviders` (since 1.12): `{ name, vscode?: string[], languages?: string[] }[]`, a **literal** array (read without running the config). It tells the editor which tools generate classes (Tailwind, UnoCSS) so it does not duplicate them; it never changes the build. `@meekojs/ui` declares Tailwind itself, so only a project using Tailwind without UI needs it. A module declares the same with `meeko.addClassProvider({...})`. Invalid shapes stop `dev`/`build`/`check`.
- `typescript.compilerOptions` (since 1.10) loosens/tightens the generated tsconfigs: only `target`, `lib` (replaces the whole list), `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noPropertyAccessFromIndexSignature`, `noUnusedLocals`, `noUnusedParameters`, `useUnknownInCatchVariables`. Changing `module`, `moduleResolution`, `paths`, `types` or `strict` is a config error. Defaults are strict with `ES2022`.
- `poweredBy` (since 2.1, default `true`): adds `X-Powered-By: MeekoJS` to responses (not static files) and `<meta name="generator" content="MeekoJS">` to every document, never the version. An app/module/handler header or `generator` tag wins. `poweredBy: false` removes both and nothing else. The `static` adapter writes the header only in `server.headerFiles`. A module must not use `meta.configKey: 'poweredBy'`.
- App plugins (`app/plugins/*.ts`, `.client.ts`, `.server.ts`; `export default definePlugin((app) => { ... })`): `app.observeLoads(observer)` (since 2.1, browser only; never called on the server) is called at the start of every navigation that `beforeNavigate` lets through and every `useApi`/`useRpcQuery` request with `{ kind: 'navigation' | 'data', key, refreshing }` (`key` is the route ID or `GET /api/orders/[id]` / `RPC orders.list`, no params or payloads). Return a function to get `(result: 'done' | 'error' | 'cancel', error?)` once at the end. Writes, prefetches and direct `api.*`/`rpc.*` calls are not observed; a throwing observer is logged and does not affect the load. Types `AppLoad`, `LoadObserver`, `LoadResult` from `@meekojs/meeko/framework`.
  ```ts
  // app/plugins/timing.client.ts
  export default definePlugin((app) => {
  	app.observeLoads((load) => {
  		const start = performance.now()
  		return (result) => console.log(load.kind, load.key, result, performance.now() - start)
  	})
  })
  ```
- There is no `runtimeConfig`. Read secrets on the server from `env` in `server/runtime.ts` or from `process.env` in server code.
- CSP is added only in production builds: a nonce on SSR pages and hashes on prerendered or cached pages. API and RPC JSON responses always get `default-src 'none'`.

## Schemas in shared/

```ts
// shared/schemas/user.ts
import * as v from 'valibot'
export const userParams = v.object({ id: v.string() })
export const userSchema = v.object({ id: v.string(), name: v.string() })
export const newUser = v.object({ name: v.pipe(v.string(), v.minLength(1, 'Enter a name.')) })
export const listQuery = v.object({ page: v.optional(v.pipe(v.string(), v.toNumber())) })
```

- Contract schemas (`params`, `query`, `body`, `response`, `input`, `output`) must **come from `shared/`**. Exports of `shared/schemas` are auto-imported in app and server code, so reference them by name with no import (no relative path, no `#shared/`). They are read statically, so the handler is never imported into the client. A schema declared in the handler or under `server/` fails with `output debe venir de shared/`.
- Since 1.8, API and RPC contracts may also use a simple composition such as `v.array(userSchema)` or `v.optional(x)`. They may not use functions, `v.transform`, local variables or operators. Socket schemas must be plain exports from `shared/`.
- `any`, `unknown`, `never` and unresolved generics are rejected in public contracts.
- `params` must describe exactly the dynamic segments, as required strings. Static routes have no `params`.
- `query` fields receive `string | string[]`. Convert numbers inside the schema with `v.pipe(v.string(), v.toNumber())`.
- Write your own error messages. Some default Valibot messages echo the received value back to the user.

## API routes: defineApiRoute

```ts
// server/api/users/[id].get.ts
export default defineApiRoute({
	params: userParams,
	response: userSchema,
	handler: async ({ params, context }) => {
		const user = await context.services.db.users.find(params.id, { signal: context.signal })
		if (!user) throw new ApiError('USER_NOT_FOUND', 404)
		return { id: user.id, name: user.name } // validated against `response`; extra/invalid -> 500
	},
})
```

```ts
// server/api/users/index.post.ts
export default defineApiRoute({
	auth: 'required', // 401 UNAUTHENTICATED without a session
	authorize: ({ session }) => session.current?.data.role === 'admin', // false -> 403 FORBIDDEN
	body: newUser,
	response: userSchema,
	status: 201, // literal only: 200 | 201 | 202 | 204
	rateLimit: { limit: 20, window: '1m' }, // 429 RATE_LIMITED + Retry-After; key defaults to client IP
	locals: async ({ session }) => ({ actor: await findUser(session.current!.data.userId) }), // declare BEFORE handler
	handler: ({ body, locals }) => createUser(locals.actor, body),
})
```

```ts
// server/api/users/[id].delete.ts: 204 has no `response`, and the handler returns nothing
export default defineApiRoute({ params: userParams, auth: 'required', status: 204, handler: async ({ params }) => { await deleteUser(params.id) } })
```

```ts
// server/api/export.get.ts: return your own Response (CSV, file, stream, HTML)
export default defineApiRoute({
	contentType: 'response',
	auth: 'required',
	handler: async ({ context }) => new Response(await buildCsv(context), { headers: { 'content-type': 'text/csv' } }),
})
```

Option summary (`invalidates: string[]` since 1.10, see "Data keys and invalidation"): `params`, `query`, `body` (JSON, 1 MiB), `response` (required unless the route uses `status: 204` or `contentType: 'response'`), `status`, `auth: 'required' | 'optional'`, `authorize(context) => boolean`, `origin: 'required' | 'none'`, `rateLimit: { limit, window, key? }`, `locals(context)`, `contentType: 'json' | 'response'`, `form` (native `<form method="post">`, since 1.7; see "Native forms" below) and `handler({ params, query, body, context, locals })`.

Request pipeline order: Origin check (every mutation) → session Origin + CSRF → `rateLimit` → `auth` → `authorize` → input validation → `locals` → `handler` → `response` validation.

`context` is the `RequestContext`. It has these fields: `request`, `requestId`, `session` (`SessionHandle`), `services` (typed from `server/runtime.ts`), `platform` (`{ name, env, waitUntil }`), `signal` (aborts on client disconnect or session revocation), `state`, `clientAddress`, `idempotencyKey`, and since 1.10 `cookies`, `responseHeaders` and `invalidate(...keys)`. Deep helpers (a repository, a `requireUser()`) get the same object with `getRequestContext()` from `@meekojs/meeko/server` (works after `await`, throws outside a request).

### Webhook / public endpoint (unsafe escape hatch)

```ts
// server/api/webhooks/payments.post.ts
export default defineApiRoute({
	origin: 'none', // disables the Origin check for session-less requests ONLY; require another proof
	contentType: 'response',
	handler: async ({ context }) => {
		const raw = await context.request.text()
		if (!(await verifySignature(raw, context.request.headers.get('x-signature')))) throw new ApiError('INVALID_SIGNATURE', 401)
		return new Response(null, { status: 204 })
	},
})
```

Meeko does not add CORS headers. For a cross-origin public API, add them in server middleware or at your proxy.

## RPC: defineRpc

```ts
// server/rpc/orders/create.ts  -> rpc.orders.create(input), POST /_meeko/rpc/orders/create
import * as v from 'valibot'

export default defineRpc({
	input: newOrder, // 400 INVALID_INPUT with issues
	output: orderSchema, // or v.array(orderSchema)
	auth: 'required',
	rateLimit: { limit: 10, window: '1m' },
	locals: async ({ session }) => {
		const user = await findUser(session.current!.data.userId)
		if (!user) throw new ApiError('UNAUTHENTICATED', 401)
		return { user }
	},
	handler: ({ input, locals, context }) => createOrder(locals.user, input),
})
```

RPC has no `status`, `params`, `query`, `contentType` or `form`. Calls are always `POST` and always return `200` with the output. Use `defineApiRoute` when you need resource URLs, HTTP status codes, non-JSON responses or no-JS forms. Use RPC for actions inside the app.

## Calling API/RPC from the app

```ts
// Anywhere in app code (also <script server>, where it dispatches locally with the same session)
const users = await api.users.get({ query: { page: '2' } })
const user = await api.users({ id }).get() // dynamic segment = call with its param
await api.users({ id }).delete() // 204 -> undefined
await api.orgs({ org }).users({ id }).get()
const order = await rpc.orders.create({ item: 'tea', qty: 2 }, { signal, idempotencyKey: crypto.randomUUID() })
```

```html
<script lang="ts">
	const props = defineProps<{ params: { id: string } }>()
	const user = await useApi('/api/users/[id]', { params: { id: props.params.id } }) // SSR-awaited, data non-null
	const stats = useRpcQuery('stats.summary') // no await: loads in browser, data starts null
	const rename = useRpcMutation('users.rename') // never await at top level (MEEK055)
	const remove = useApiMutation('/api/users/[id]', 'DELETE')
	async function save(name: string) {
		try {
			await rename.mutate({ id: props.params.id, name })
			await user.refresh()
		} catch (error) {
			if (isClientError(error, 'UNAUTHENTICATED')) location.assign('/login')
		}
	}
</script>
<template>
	<h1>{user.data.value.name}</h1>
	<MeekoAwait for="stats"><p>{stats.data.value.total}</p></MeekoAwait>
	<p if:when="rename.error.value">Could not save.</p>
</template>
```

- `useApi(path, options?, { keepPrevious, debounceMs, enabled })` returns `{ data, error, pending, refreshing, refresh }`. Only `GET` routes are allowed, and `path` uses bracket syntax.
- `useRpcQuery(id, input | () => input, opts)` returns the same shape. Signals in the input trigger a refetch.
- `useRpcMutation(id, { retrySafe?, onSuccess?, onError? })` and `useApiMutation(path, 'POST' | 'PUT' | 'PATCH' | 'DELETE')` return `{ mutate, data, error, pending }`. Use `retrySafe: { key }` for payments and similar writes: it sends an `Idempotency-Key` header, and the server deduplicates using `context.idempotencyKey`.
- With `await`, data loads during SSR and is sent in the hydration payload. The input must depend only on props, route data or state. Otherwise hydration fails with `MEEKO_RESOURCE_MISSING`.
- The browser client sends the CSRF token (from the `meeko-csrf-token` meta tag) and the Origin automatically. Do not hand-roll `fetch('/api/...')` for your own endpoints.

### Data keys and invalidation

Since 1.10, after a write you do not call `refresh()` on every resource. Every read has keys: `useRpcQuery('orders.list')` is `"orders.list"`, `useApi('/api/orders/[id]')` is `"orders"` (static segments after `/api`, dynamic ones dropped), plus any from the `keys` option (`{ keys: () => [`orders.${props.id}`] }`). A write declares what it changes:

```ts
export default defineRpc({
	input: newOrder,
	output: orderSchema,
	invalidates: ['orders'], // fixed keys; also valid on POST/PUT/PATCH/DELETE defineApiRoute
	handler: async ({ input, context }) => {
		const order = await createOrder(input)
		context.invalidate(`customers.${order.customerId}`) // keys that depend on the input
		return order
	},
})
```

Only a successful (`2xx`) response sends the keys; a `GET` never invalidates. `api.*`, `rpc.*`, `useRpcMutation`, `useApiMutation` and `useForm` apply them before resolving: each mounted `useApi`/`useRpcQuery` with a matching key reloads keeping its data (`refreshing: true`), and a page loader that declared it with `depends` re-runs (see framework-routing.md). Keys are dot-hierarchical (`"orders"` covers `"orders.42"`, not the reverse), max 200 chars, no empty segments. `invalidate('orders')` does the same from the browser (for example on a socket message). `meeko check` warns with `MEEK141` when no read can match a key (usually a typo).

## Errors

Server side: throw `ApiError(code, status, message | { message, issues })`.

```ts
throw new ApiError('EMAIL_TAKEN', 409, {
	message: `duplicate ${body.email}`, // internal only, never sent
	issues: [{ path: 'email', message: 'That email already has an account.' }], // public, 4xx only, max 20
})
```

```ts
throw new ApiError('VERSION_CONFLICT', 409, { message: 'internal', details: { actualVersion: 8 } }) // since 1.10
```

- `details` is public data for the client of a `4xx` (API, RPC, also local SSR dispatch): a JSON object (strings, finite numbers, booleans, `null`, arrays, plain objects) or `new ApiError` throws `TypeError`. Never sent with a `5xx` or a non-`ApiError`. It reaches `ClientError.details` (frozen, `unknown`); type it per code by augmenting `ClientErrorDetails` (`declare module '@meekojs/meeko/framework' { interface ClientErrorDetails { VERSION_CONFLICT: { readonly actualVersion: number } } }`) so `isClientError(error, 'VERSION_CONFLICT')` narrows `error.details`. Everything in it reaches the browser: no private data.
- Response body: `{ code, status, requestId, issues?, details? }` plus an `x-request-id` header.
- Any error that is not an `ApiError` becomes `500 INTERNAL_ERROR` with no message, so server details never leak.
- If a handler result fails `response`/`output` validation, the response is `500`.
- Only `5xx` errors reach the runtime `onError`.
- Built-in codes: `INVALID_PARAMS`, `INVALID_QUERY`, `INVALID_BODY`, `INVALID_INPUT` (400, with `issues: [{ path, message }]`), `UNAUTHENTICATED` (401), `FORBIDDEN` (403), `INVALID_ORIGIN` (403; since 1.10 also for browser mutations marked `Sec-Fetch-Site: cross-site` or `same-site` unless their `Origin` is in `allowedOrigins`), `INVALID_CSRF` (403), `RATE_LIMITED` (429), `UNSUPPORTED_MEDIA_TYPE` (415), `BODY_TOO_LARGE` and `SESSION_REVOKED` (401).

Client side: failures arrive as `ClientError` (`code`, `status`, `requestId`, `issues`, `details`). It is auto-imported in app code; import it from `@meekojs/meeko/framework` only outside a Framework app.

```ts
import { ClientError, isClientError } from '@meekojs/meeko/framework'
if (isClientError(error, 'RATE_LIMITED')) showRetryLater()
const fieldMsg = error instanceof ClientError ? error.issues?.find((i) => i.path === 'email')?.message : undefined
```

`useForm({ schema, initial, submit: (values) => api.x.post({ body: values }) })` distributes these `issues` to each form field.

### Native forms: the `form` option

`form: { redirect?, maxBytes?, maxIndex?, files?, echo? }` on a `POST` `defineApiRoute` accepts a plain `<form method="post">` (urlencoded or multipart) that works without JavaScript: success is a `303` to `redirect(result, context)`, the `return` field, `Referer` or `/`; any error is also a `303` back to the page, with a single-use cookie that SSR turns into the form's `issues`. With a session the form also needs `_csrf` and Origin. Since 1.15:

- Nested names (since 1.15): `address.city`, `items.0.name` and `items.1.tags[]` arrive as objects and arrays (no prototype), with at most 4 segments, indexes without gaps and not above `form.maxIndex` (default `1000`; a value that is not a positive safe integer is `500 INVALID_FORM_OPTIONS`). Names outside these limits, or one node used as both object and array (or field and container), answer `400 INVALID_FORM`. `__proto__`, `constructor` and `prototype` segments are ignored.
- `form.echo` (field values returned after a failed submit) accepts dotted paths (`'address.city'`, `'items'`): returns that path's value if it holds only text, numbers and booleans (up to 5 levels, no files, no credential-looking names); otherwise the entry is omitted. If the cookie does not fit, values are dropped from the last one, then `issues`. Never echo passwords, cards or tokens.
- `useForm({ action })` is typed by these routes (since 1.15): the contract generator reads the static `form` option of every `POST` route (present and not `false`; `files` only with `form: { files: true }`) into `GeneratedFormActions` in `.meeko/types/server-contracts.d.ts`. `FormAction` (from `@meekojs/meeko/framework`) is the union of those paths (dynamic segments as `/api/posts/${string}`, optional query) and the type of `action`: a route that does not exist, is not `POST` or has no `form` is a type error in the editor, `meeko check` and `meeko build`. Without generated types `action` accepts any string. A runtime-built `string` is now a type error: write the literal or type the variable `FormAction`. With `action`, `submit` is optional (the default sends the schema output as JSON with the CSRF header and distributes a `400`'s issues); a `contentType: 'response'` route still needs `submit`. Form-side details (`formAttrs`, `useField`, warnings `MEEK146`-`MEEK150`) are in [forms.md](forms.md).

## Server middleware (HTTP)

```ts
// server/middleware/10-security-headers.ts  (runs in file-name order; use numeric prefixes)
import { clientAddress } from '@meekojs/meeko/server'

export default defineServerMiddleware(async (request, next) => {
	if (blocked.has(clientAddress(request) ?? '')) return new Response(null, { status: 403 })
	const response = await next() // call at most once; may pass a new Request
	const headers = new Headers(response.headers)
	headers.set('x-frame-options', 'DENY')
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
})
```

- Server middleware wraps SSR pages, `/api` and `/_meeko/rpc`. It does **not** wrap public assets or WebSocket upgrades.
- It runs before the request context exists: there is no `session` or `services`.
- It must always return a `Response`.
- Use `clientAddress(request)` to get the client IP. Never read `X-Forwarded-For` yourself.

Page guards that need the session go in `app/middleware/*.server.ts`:

```ts
// app/middleware/auth.server.ts
import { redirect } from '@meekojs/meeko/framework' // defineServerRouteMiddleware is auto-imported; redirect is NOT here

export default defineServerRouteMiddleware(({ session, url }) => {
	if (!session.current) redirect(`/login?next=${encodeURIComponent(url.pathname)}`)
}, { global: false }) // named "auth"; must be an object literal
```

```ts
// app/pages/(dashboard)/+group.ts
export default defineGroup({ middleware: ['auth'] })
```

- Since 1.15, `await requireUser()` (auto-imported) in the middleware replaces the manual `session.current` check and redirect: it sends anonymous requests to `/login?next=...` (see [auth.md](auth.md)).
- Since 1.15, layers contribute `app/middleware` (including `*.server.ts`) and `server/middleware` by the same rules as the project. Layer middleware runs before the project's, and a project middleware with the same name replaces the layer's. Behavior change: those folders used to be ignored in a layer, so move helpers there to `app/utils` or `server/utils`.
- Every `*.server.ts` file in `app/middleware` must be middleware. Put helpers in `server/utils`.
- Server route middleware does not run on `render: 'prerender'` or `'client'` pages.
- It **protects pages only**. API and RPC routes still need their own `auth` and `authorize` guards.

## Server runtime: server/runtime.ts

This file is optional. Without it, sessions are created automatically (see below).

```ts
// server/runtime.ts
import { LocalSocketPubSub, SessionManager } from '@meekojs/meeko/server'

export default defineServerRuntime(async ({ env, production, prerendering, platform, root }) => {
	const db = await createDatabase(env.DATABASE_URL)
	return {
		sessions: new SessionManager({ store: db.sessionStore(), production: production && !prerendering, ttlMs: 7 * 864e5, allowedOrigins: [] }),
		services: { db }, // or (request, { platform }) => ({ db, region: platform.env.REGION })
		socket: { pubsub: new LocalSocketPubSub(), maxMessageBytes: 64 * 1024, allowedOrigins: [] },
		publicOrigin: env.MEEKO_PUBLIC_ORIGIN,
		onError: (error, requestId, info) => logger.error({ requestId, kind: info?.kind }, error), // 5xx + process failures
		processErrors: { unhandledRejection: 'report' }, // uncaughtException defaults to 'shutdown'
		close: () => db.close(),
	}
})
```

- The type of `context.services` is inferred from this file (since 1.7), so no casts are needed.
- Use `root` (project root, since 1.8) to read project files. Do not use `import.meta.url` or `process.cwd()` for this.
- Use `context.platform.waitUntil(promise)` for background work after the response.
- Error monitoring (since 1.16): set `MEEKO_MONITORING_URL` and `MEEKO_MONITORING_KEY` (both or neither; one alone stops startup) and every failure that reaches `onError` (5xx and process failures) is also sent, grouped by fingerprint, in batches to that endpoint as `POST` JSON (`ErrorReportBatch`) with `Authorization: Bearer <key>`. `MEEKO_MONITORING_RELEASE` names the deploy. It never changes a response and a failed send only warns once. Browser errors are included: pages carry `<meta name="meeko-monitoring">` and `mountClientApp` beacons what reaches the application observer (max 20 per page load, path without query) to the same-origin `POST /_meeko/errors`, which forwards them with the server's key; monitoring then counts as an app observer, like a plugin's `app.onError`. Prerendered pages do not report browser errors. A custom host uses `createErrorReporter({ endpoint, key, app })` from `@meekojs/meeko/server` (`observe`, `observeClient`, `flush`, `close`). Do not write your own reporter in `onError` or a `sendBeacon` in `mountClientApp({ onError })` for this.
- Other runtime keys: `allowedOrigins`, `sessions: false`, `isAuthenticated` (see "External authentication") and, since 1.15, `auth: { user, logout, logoutScopes, loginPath }` (the public user for `useAuth()`; see [auth.md](auth.md)).

## Sessions and auth

Session basics only. User sessions (`subject`: list, revoke, idle timeout, limits), `LoginGuard`, one-time tokens, TOTP, OAuth/OIDC, passkeys, `useAuth()`, `getAuth()` and `requireUser()` are in [auth.md](auth.md).

- **Zero config (since 1.2).** In development, sessions are stored in memory. In production on Node, Bun or Deno, set `MEEKO_REDIS_URL` and install `redis` (`npm install redis`). Production refuses to start without a persistent store.
- **Session cookie.** `__Host-meeko.sid` is opaque, `HttpOnly`, `Secure`, `SameSite=Lax` and host-only.
- **Session environment variables.** `MEEKO_SESSION_TTL` (for example `7d`), `MEEKO_SESSION_IDLE` (since 1.15, for example `30m`: close after that much inactivity; off by default), `MEEKO_SESSION_SAMESITE` and `MEEKO_REDIS_PREFIX`. They apply only with zero-config sessions, not with a custom `SessionManager`.
- **Stores.** `MemorySessionStore` is for development only. Use `RedisSessionStore(client, { prefix, subscriber })` for cross-instance revocation, `SqlSessionStore(driver)` for SQL, or `D1SessionDriver` on Cloudflare. Per-user features need extra store methods (see [auth.md](auth.md)).

Type the session once:

```ts
// server/types/session.d.ts
import type {} from '@meekojs/meeko/server'
declare module '@meekojs/meeko/server' {
	interface MeekoSession {
		userId: string
		role: 'owner' | 'staff'
	}
}
```

Login and logout:

```ts
// server/api/auth/login.post.ts
import { hashPassword, needsRehash, verifyPassword } from '@meekojs/meeko/password' // Node/Bun/Deno only, NOT Workers

let dummy: Promise<string> | undefined
const dummyHash = () => (dummy ??= hashPassword('timing-dummy')) // compare even when the user does not exist

export default defineApiRoute({
	body: loginInput,
	response: okResult,
	origin: 'required', // default since 1.8; explicit for login
	rateLimit: { limit: 5, window: '5m' },
	handler: async ({ body, context }) => {
		const user = await context.services.db.users.byEmail(body.email)
		const ok = await verifyPassword(body.password, user?.passwordHash ?? (await dummyHash())) // always verify (timing)
		if (!user || !ok) throw new ApiError('INVALID_CREDENTIALS', 401)
		if (needsRehash(user.passwordHash)) await context.services.db.users.setHash(user.id, await hashPassword(body.password))
		await context.session.create({ userId: user.id, role: user.role }, { subject: user.id, ttlMs: 12 * 3600e3 }) // rotates ID; `subject` (since 1.15) enables per-user revoke/list
		return { ok: true as const }
	},
})
```

```ts
// server/api/auth/logout.post.ts
export default defineApiRoute({ auth: 'required', status: 204, handler: async ({ context }) => { await context.session.revoke() } })
```

- `SessionHandle` provides `current?.data`, `create(data, { ttlMs?, subject?, idleMs? })` (the last two since 1.15), `rotate()`, `revoke()` (revokes the whole family, on every instance), `verify()` and `signal`. Since 1.15, sessions created with `subject` also have `listSessions()`, `revokeOthers()`, `revokeAll()` and `revokeSession(id)` (see [auth.md](auth.md)).
- Call `await context.session.verify()` before irreversible effects such as payments or deletes.
- Pass `context.signal` to `fetch` and DB calls so they abort when the session is revoked.
- To generate a password hash for `.env`, run `npx meeko auth hash`. The output looks like `ADMIN_PASSWORD_HASH=scrypt$131072$8$1$...`.
- In a page, read the session from `<script server>` with `const { context } = usePage(); const s = context.session.current; if (!s) redirect('/login')`.
- Behind a proxy, set `MEEKO_PUBLIC_ORIGIN=https://example.com` (it drives the Origin checks). Also set `MEEKO_TRUST_PROXY=1` (number of trusted hops) so `rateLimit` uses the real client IP, or `MEEKO_TRUST_PROXY=cloudflare` behind Cloudflare Tunnel.

### Cookies and response headers

`context.cookies` (since 1.10; in `<script server>`/`load`, `defineApiRoute`, `defineRpc` including `authorize`/`locals`, `defineServerRouteMiddleware`, the runtime `services` function; read-only in the Socket handshake): `get(name)`, `getAll()` (`[{ name, value }]`), `has`, `set(name, value, options?)`, `delete(name)`. Defaults `Path=/`, `HttpOnly`, `SameSite=Lax`, `Secure` in production; values are `encodeURIComponent`-encoded; invalid names/attributes throw. A read sees earlier writes of the same request, and the cookies are added to whatever response is produced (JSON, redirect, error, page). The Meeko session cookie is read-only here (use `context.session`). `context.responseHeaders` (`set/append/delete/get/has`) adds headers the same way; `set-cookie`, `content-type`, `location` and other Meeko-managed headers throw. In a `render: 'stream'` page, writing after the first byte throws `RESPONSE_LOCKED`: write before returning `defer` values. A cached page that writes a cookie is not shared-cached.

### External authentication (since 1.10)

An app that authenticates with another provider (Supabase Auth, Auth.js...) drops Meeko sessions with three pieces in `server/runtime.ts`:

```ts
export default defineServerRuntime(({ env }) => ({
	sessions: false, // production starts without MEEKO_REDIS_URL; `context.session` throws with an explanation
	allowedOrigins: ['https://admin.example.com'], // Origin allow-list when Meeko creates the manager
	services: (request, { cookies }) => ({
		supabase: createServerClient(env.URL!, env.KEY!, {
			cookies: { getAll: () => cookies.getAll(), setAll: (list) => list.forEach(({ name, value, options }) => cookies.set(name, value, options)) },
		}),
	}),
	isAuthenticated: async ({ services }) => (await services.supabase.auth.getUser()).data.user !== null, // decides `auth: 'required'` (API, RPC, Socket)
}))
```

With `sessions: false` and no `isAuthenticated`, `auth: 'required'` is a configuration error (500), never a silent 401. `rateLimit` then counts in memory per instance. There is no CSRF token without Meeko sessions: mutations rely on `Origin`, Fetch Metadata and `SameSite=Lax` cookies. Protect pages with `*.server.ts` route middleware and still guard API/RPC.

## WebSocket channels

```ts
// shared/schemas/chat.ts
export const chatInput = v.object({ text: v.pipe(v.string(), v.maxLength(500)) })
export const chatMessage = v.object({ text: v.string(), from: v.string() })
```

```ts
// server/socket/chat.ts  -> /_meeko/socket/chat?room=<roomId>
export default defineSocketChannel({
	clientToServer: { message: chatInput }, // shorthand { chatInput } if the event has the same name
	serverToClient: { message: chatMessage },
	auth: 'required', // rejected -> close 4401, client state 'unauthorized' (no retry)
	authorize: ({ context, roomId }) => canJoin(context.session.current!.data.userId, roomId), // false -> 4403
	authorizeEvent: ({ event, payload, context, roomId }) => true, // per incoming event
	authorizeSend: ({ event, context, roomId }) => true, // per outgoing delivery; false = skip this peer
	handlers: {
		message: async ({ payload, context, roomId, emit }) => {
			await socket.chat.broadcast(roomId ?? '', 'message', { text: payload.text, from: context.session.current!.data.userId })
		},
	},
})
```

Client side (in a component):

```html
<script lang="ts">
	const messages = signal<string[]>([])
	const chat = await useSocket('chat', { roomId: 'general' }) // rest of setup runs in browser, socket open
	chat.on('message', (m) => { messages.value = [...messages.value, m.text] })
	const send = (text: string) => chat.emit('message', { text }) // rejects if not open: no queue, at-most-once
</script>
```

- Without `await`, `useSocket` returns an inert client during SSR (since 1.7). `chat.state` is a signal with values `'connecting' | 'open' | 'closed' | 'unauthorized'`. The connection closes when the component unmounts.
- To broadcast from API or RPC handlers, use `await socket.<channel>.broadcast(roomId, event, payload)`. It is validated against `serverToClient`. It works only inside a request or socket handler. For startup tasks, use `app.socket.hub`.
- Message limit: 64 KiB. Invalid incoming messages close the channel.
- For multiple instances, set `socket: { pubsub: new RedisSocketPubSub({ publisher, subscriber, prefix }) }`. On Cloudflare, Durable Objects are used automatically.
- For external URLs, use `useSocketClient(url, contract)` (bound to the component) or `createSocketClient` from `@meekojs/meeko/framework`.

## Server features added in 2.0

All since 2.0; import from `@meekojs/meeko/server` unless noted. Read the JSDoc of each symbol in `node_modules/@meekojs/meeko/dist/` for every option.

### API keys: `createApiKey`, `verifyApiKey`, `apiKeyAuth`

Keys in a store instead of an env var: only the SHA-256 is saved, they can be revoked without a deploy and carry permissions.

```ts
// server/utils/api-keys.ts
import { createApiKey, MemoryApiKeyStore } from '@meekojs/meeko/server'

export const keys = new MemoryApiKeyStore() // development and tests; production: createSqlDrivers(pool).apiKeys
const { key, record } = await createApiKey(keys, { client: 'acme', prefix: 'shop', permissions: ['payments:write'] })
// show `key` once, never log it; store.revoke(record.id) disables it; to rotate, create the new key and then revoke the old one
```

```ts
// server/api/payments.post.ts
export default defineApiRoute({
	origin: 'none', // a server-to-server caller sends no Origin
	body: payment,
	response: receipt,
	authorize: apiKeyAuth(keys, { permissions: ['payments:write'] }), // 401 without a valid key, 403 without the permission
	handler: ({ body, context }) => recordPayment(context.auth.subject.client, body),
})
```

`apiKeyAuth(parseApiKeys(process.env.PARTNER_API_KEYS ?? '', 'PARTNER_API_KEYS'))` (keys from an env var, since 1.18) stays valid but takes no `permissions`. The key travels in `X-API-Key` or `Authorization: Bearer`. `sqlAuthSchema` gains `meeko_api_keys`, `meeko_mcp_clients` and `meeko_mcp_grants`: they are needed only if you use API keys or `mcpOAuthServer`.

### MCP server: `defineMcpServer`, `defineMcpTool`, `mcpOAuth`, `mcpOAuthServer`

An app exposes tools to Claude, ChatGPT or any MCP client from one `POST` route (`https://host/api/mcp`). Tools only (no resources or prompts); protocol revisions `2026-07-28`, `2025-11-25` and `2025-06-18`. It does not appear in `generateOpenApi`.

```ts
// server/api/mcp.post.ts
import { toJsonSchema } from '@valibot/to-json-schema' // any converter that outputs JSON Schema 2020-12
import { apiKeyAuth, defineMcpServer, defineMcpTool } from '@meekojs/meeko/server'
import { orderFilter } from '#shared/schemas/orders'
import { keys } from '../utils/api-keys'

export default defineMcpServer({
	name: 'shop',
	version: '1.0.0',
	authorize: apiKeyAuth(keys, { permissions: ['mcp'] }), // required; `() => true` makes it open on purpose
	toJsonSchema: (schema) => toJsonSchema(schema as never, { target: 'draft-2020-12' }), // required if any tool has input/output
	tools: {
		list_orders: defineMcpTool({
			description: 'Orders, newest first.',
			input: orderFilter,
			annotations: { readOnlyHint: true },
			handler: async ({ input, context }) => JSON.stringify(await context.services.orders.list(input)),
		}),
	},
})
```

- `authorize` is checked on every request. A request with `Origin` (a web page) is rejected unless in `allowedOrigins`. Rate limit by default: 120 per minute.
- A tool's `authorize(subject)` hides it from `tools/list`. A thrown `ApiError` 4xx reaches the model as a tool error (code, `issues`, `details`); any other error is reported to `onError` and the client only sees `Internal error`.
- For OAuth 2.1 (what Claude and ChatGPT connectors use), `mcpOAuthServer({ resource, store, scopes, findUser, canUseMcp })` is the authorization server: dynamic client registration, PKCE S256, consent over the `useAuth` session, one-use refresh tokens, revocation. `store` is `MemoryMcpOAuthStore` or `createSqlDrivers(pool).mcpOAuth`. Wire it as `mcpOAuth: oauth` in `server/runtime.ts` and `authorize: oauth.authorize` in the MCP route. `mcpOAuth({ resource, authorizationServers, verifyToken })` only protects the resource when the authorization server is someone else's; export its `metadata` from `server/middleware`.

### Scheduled tasks: `defineTask`

```ts
// server/tasks/purge-sessions.ts
export default defineTask({
	every: '1h', // '30s', '15m', '12h', '7d' or milliseconds; 1 s to 24 days
	runAtStart: false,
	run: async ({ services, signal }) => {
		await services.db.query('delete from sessions where expires_at < now()', { signal })
	},
})
```

Starts and stops with the server (also in `meeko dev`), never during the build; a task never overlaps itself. **Every instance runs its own**: with several machines set `MEEKO_TASKS=0` on all but one, or make the task safe to repeat. With `server.workers` only one process runs them. Not run on Cloudflare Workers (use Cron Triggers). `meeko task <name> [dir] [--build]` runs one once. Closing the server waits for running tasks; `signal` aborts.

### Outbound links: `defineOutboundRedirect`, `outboundLink`

```ts
// server/middleware/go.ts: GET /go/<slug> -> 302 to the stored destination
export default defineOutboundRedirect({
	links: (slug) => findLink(slug), // { url } | null; a function needs `allowedHosts`
	allowedHosts: ['shop.example', '*.partner.example'],
	params: { utm_source: 'my-site' },
	clickParam: 'subid',
	onClick: (click) => saveClick(click), // no IP, user agent, cookies or Referer; aggregate it
})
```

The request only picks the slug, never the URL. In templates: `outboundLink({ url, slug }, { from: 'home' })` from `@meekojs/meeko/framework` returns `{ href, rel }` (`sponsored nofollow noopener` for a redirector link).

### Collections: `defineCollection`

```ts
// server/content/guides.ts
export const guides = defineCollection({
	dir: './guides',
	files: import.meta.glob('./guides/*.md', { query: '?raw', import: 'default' }),
	schema: v.object({ title: v.string(), updated: v.string() }),
	locales: ['es', 'en'], // first is the default; `guides/en/x.md` or `guides/x.en.md`
	route: '/guides/[slug]',
	lastmod: ({ data }) => data.updated,
})
// page: definePage({ render: 'prerender', prerenderEntries: guides.prerenderEntries, sitemapEntries: guides.sitemapEntries, load: ({ params }) => guides.get(params.slug, 'es') })
```

Markdown front matter has one level (strings, numbers, booleans, lists); use a `.ts` module for nested data. `get` throws `NOT_FOUND` (404); `find` returns `undefined`; `list(locale?)`. An invalid file stops `meeko build` and names the file and field. It is server code: keep it in `server/`.

### PostgreSQL: `@meekojs/meeko/postgres`

`migrate(pool, files)` applies `NNN_name.sql` files in order, in one transaction each, under an advisory lock (several instances may call it at startup); a changed or removed applied file is an error, and files cannot contain `BEGIN`, `COMMIT` or `CREATE INDEX CONCURRENTLY`. `readMigrations(folder)` reads a folder in scripts and tests; use `import.meta.glob('./migrations/*.sql', { query: '?raw', import: 'default', eager: true })` in the app. `createSqlDrivers(pool)` takes a `pg` `Pool` directly. Importing `/postgres` in a component `<script>` is `MEEK109`. For tests: `temporarySchema(t, { connect, migrations, prefix?, hosts? })` from `@meekojs/meeko/postgres/testing` creates a uniquely named schema, migrates it, hands back `{ db, url, schema }` and drops it afterwards; it refuses anything but a development host (this machine or the listed `hosts`) and names that look like production.

### Push notifications and PWA

`@meekojs/meeko/push` (server): `webPushGenerateKeys()` once per project (changing keys orphans subscriptions), `webPushConfigFromEnv(process.env)` reads `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY` and `WEB_PUSH_SUBJECT`, `webPushSubscriptionSchema` validates what the browser sends, and `webPushSend(subscription, JSON.stringify({ title, body, url }), config, { ttl, urgency, topic })` returns `sent`, `gone` (delete the subscription) or `failed` (never throws on network errors). It uses only Web Crypto and `fetch`. `@meekojs/meeko/push/client`: `usePushSubscription({ publicKey })` gives `support` (`checking`, `supported`, `needs-install` on iOS before adding to the home screen, `unsupported`), `permission`, `subscription`, `pending`, `subscribe()` (call it from a click) and `unsubscribe()`; failures are `PushSubscriptionError` with a `code`. `pwa: { manifest, offline, serviceWorker }` in `meeko.config.ts` publishes `/manifest.webmanifest` and `/sw.js`, which shows pushes and an offline page and caches nothing else; `serviceWorker: 'uninstall'` retires it.

### Analytics and performance metrics

Cookie-free analytics (2.0) with two subpaths. Browser: `@meekojs/meeko/analytics` (`analyticsPlugin`, `trackEvent`, `sendFeedback`, `valueRange`). Server: `@meekojs/meeko/analytics/server` (`createAnalytics(db)`, `migrateAnalytics(pool)`, `analyticsInput`, `analyticsRateLimit`). Steps: run `migrateAnalytics(pool)` on deploy; `export const analytics = createAnalytics(pool)` in `server/utils`; an endpoint `server/api/analytics.post.ts` with `body: analyticsInput`, `status: 204`, `rateLimit: analyticsRateLimit` and `handler: analytics.collect`; `export default analyticsPlugin()` in `app/plugins/analytics.client.ts` (option `endpoint`, default `/api/analytics`). `trackEvent(name, params)` takes strings and booleans only (up to 8): send numbers as `valueRange(n, [limits])`. Only per-day totals are stored (no cookie, IP, user agent or id); `page` maps a path to what is counted (default: the route pattern), `retentionDays` (90) and `maxPerDay` (2000) bound the data, and `compact()` (also run once a day by `collect`) turns expired days into months. `analytics.summary({ from, to })` reads a range of at most 400 days: put it behind `auth: 'required'`. `UIPageFeedback` (`@meekojs/ui`) sends «Was this helpful?» through `sendFeedback`.

`MEEKO_MONITORING_SAMPLE` (a number from 0 to 1, needs `MEEKO_MONITORING_URL`; out of range stops startup) measures latency per route pattern and, in the browser, LCP, INP and CLS of that share of page loads, sent with the errors and never with the URL. Prerendered pages do not send Web Vitals. Without the variable the browser does not download that code.

### Workers on Bun and Deno

`server: { adapter: 'bun' | 'deno', workers: 4 | 'auto' }` or `MEEKO_WORKERS` runs several processes on one port (`reusePort`, Linux only; elsewhere a warning and one process). Deno needs `--allow-run` and starts children with all permissions (`-A --unstable-net`). `cache.memory` of pages is shared through the primary (1 MiB per page). Socket still needs a `socket.pubsub`, and `rateLimit` a shared store.

## Adapters and deployment

```sh
npx meeko dev            # dev server, 127.0.0.1:4173 (MEEKO_PORT/MEEKO_HOST)
npx meeko check          # manifests + client/server/shared type projects (run before build)
npx meeko routes .       # regenerate .meeko/generated clients/contracts
npx meeko build          # adapter from --adapter or server.adapter, default node
npx meeko start          # run .meeko/output/node/index.mjs (or: node .meeko/output/node/index.mjs)
npx meeko preview --adapter <name>
```

| Adapter      | Build                                                            | Run in production                                                                             | Notes                                                                                                                                                                                                                                                                                                                                                                 |
| ------------ | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node`       | `meeko build` → `.meeko/output/node/`                            | `meeko start` / `node .meeko/output/node/index.mjs`                                           | Needs `node_modules` (incl. `@meekojs/meeko`). Custom host: `serveNode(app, { host, port, publicOrigin, handleSignals })` from `@meekojs/meeko/node`.                                                                                                                                                                                                                 |
| `bun`        | `meeko build --adapter bun` → `.meeko/output/bun/`               | `bun .meeko/output/bun/index.js`                                                              | Self-contained, with no `node_modules`. Custom host: `Bun.serve({ port, ...createBunServer(app) })` from `@meekojs/meeko/bun`.                                                                                                                                                                                                                                        |
| `deno`       | `meeko build --adapter deno` → `.meeko/output/deno/`             | `deno run --allow-net --allow-env --allow-read=.meeko/output/deno .meeko/output/deno/main.js` | Self-contained. Custom host: `serveDeno(app, opts)` from `@meekojs/meeko/deno`.                                                                                                                                                                                                                                                                                       |
| `cloudflare` | `meeko build --adapter cloudflare` → `.meeko/output/cloudflare/` | `npx wrangler deploy --config .meeko/output/cloudflare/wrangler.jsonc`                        | `wrangler.jsonc` is generated; do not edit it. Configure through `server.wrangler`. No TCP Redis and no `/password`.                                                                                                                                                                                                                                                  |
| `static`     | `meeko build --adapter static` → `.meeko/output/static/`         | any static host                                                                               | Every page needs `render: 'prerender'` or, since 1.15, `render: 'client'` (shell per route; with `headerFiles`, rewrite rules for dynamic routes: `_redirects`, `_meeko/fallback.conf`). No API, RPC, socket, `server/middleware`, module server handlers, SSR/stream pages or `useAuth()`/`getAuth()`/`requireUser()` (build and `meeko check` fail with `MEEK143`). |

Production environment variables: `MEEKO_PUBLIC_ORIGIN`, `MEEKO_REDIS_URL`, `MEEKO_HOST=0.0.0.0` (to accept remote traffic), `MEEKO_PORT`/`PORT` and `MEEKO_TRUST_PROXY`. `meeko start` does not compress responses, so put a proxy or CDN in front for Brotli/gzip and TLS.

Cloudflare: in `server/runtime.ts`, `env` holds the Worker bindings. Use D1 for sessions:

```ts
// meeko.config.ts
server: { adapter: 'cloudflare', name: 'my-app', wrangler: { d1_databases: [{ binding: 'DB', database_name: 'my-app', database_id: '<id>' }], vars: { MEEKO_PUBLIC_ORIGIN: 'https://my-app.example' } } }
```

```ts
// server/runtime.ts
import { D1SessionDriver } from '@meekojs/meeko/cloudflare'
import type { D1DatabaseLike } from '@meekojs/meeko/cloudflare'
import { MemorySessionStore, SessionManager, SqlSessionStore } from '@meekojs/meeko/server'

export default defineServerRuntime<{ DB?: D1DatabaseLike }>(({ env, production, prerendering }) => ({
	sessions: new SessionManager({
		production: production && !prerendering,
		store: prerendering || !env.DB ? new MemorySessionStore() : new SqlSessionStore(new D1SessionDriver(env.DB)),
	}),
}))
```

`D1SessionDriver.schema()` returns the session table SQL. Apply it with `wrangler d1 migrations` before you deploy. Do not delete the generated `meeko-socket-v1` Durable Object migration.

## Common mistakes

- **Schema not in `shared/`.** Do not define `v.object(...)` inline in a handler or import it from `server/`. Contract generation fails because the handler's private code would have to reach the client. Export the schema from `shared/` and import it with `#shared/...`.
- **Importing server code into the client.** A value import of `server/**`, `#server/*` or any `*.server.ts` from a component, `app/*.ts` or `shared/` fails the build (`Server-only module reached the client bundle`, `MEEK108`). Call the server through `api`/`rpc` instead. Type-only reads can use `~/server/...`.
- **Secrets in `shared/` or `app/`.** Both are bundled for the browser. Keep DB clients, API keys and `process.env` reads in `server/` or `<script server>`.
- **Missing API guards.** Guarding a page with `app/middleware/*.server.ts` or `<script server>` does not protect the `api`/`rpc` endpoints it calls. Every private endpoint needs `auth: 'required'` and `authorize`, and must check ownership (for example `params.id` against `session.current.data.userId`).
- **Trusting the client.** Never trust IDs or roles sent by the client. Derive the user from `context.session.current` (or `locals`), not from `body.userId`.
- **Misusing `origin: 'none'`.** Do not use it to "fix" a 403 `INVALID_ORIGIN` from a script or test. Have the caller send an allowed `Origin`, or configure `MEEKO_PUBLIC_ORIGIN` or `SessionManager({ allowedOrigins })`. Use `'none'` only with a signature or token check.
- **Leaking error details.** Do not return internal errors in the response (`return { error: e.message }`). Throw `ApiError(code, status)` and put internal detail in the message argument, which is never sent. Use `issues` for public per-field text.
- **Missing `response`.** A JSON route must declare `response`, because the handler result is validated. Leaking extra fields such as `passwordHash` fails validation (500), so map the result to the public shape.
- **Wrong `status` usage.** `status` must be a literal, `204` routes cannot declare `response`, and `status` cannot be combined with `contentType: 'response'`. RPC has no `status`.
- **`locals` after `handler`.** Declare `locals` before `handler`, or TypeScript loses its inferred type in the handler.
- **Cookies by hand.** Do not build `Set-Cookie` strings or pass the Meeko session cookie to `context.cookies.set`; use `context.cookies` (or `context.session`).
- **Stale reads after a write.** Prefer `invalidates` plus the key conventions over scattering `refresh()`; a typo in a key is `MEEK141`.
- **`details` with private data.** `ApiError.details` is public; never put internals or the original error in it.
- **Broken server middleware.** It must return a `Response` and call `next()` at most once. It has no session; use route middleware or API guards for that.
- **Missing `redirect` import.** Import `redirect`/`notFound` from `@meekojs/meeko/framework` in `app/middleware/*.server.ts`; they are auto-imported only in `<script server>`. Never call them inside API or RPC handlers (`MEEK073`); throw `ApiError` instead.
- **Spoofable client IP.** Do not read `x-forwarded-for` manually. Use `clientAddress(request)` or `context.clientAddress`, and set `MEEKO_TRUST_PROXY` correctly.
- **Production without persistent sessions.** Without `MEEKO_REDIS_URL` or a persistent `SessionManager`, the app refuses to start. Never use `MemorySessionStore` in production.
- **Missing `MEEKO_PUBLIC_ORIGIN` behind a TLS proxy.** Without it, every mutation and socket fails Origin checks.
- **Password hashing on Workers.** `@meekojs/meeko/password` (scrypt, 128 MiB) does not work on Cloudflare Workers. Delegate hashing there. Always run `verifyPassword` even for unknown users, and combine login with `rateLimit`.
- **Sensitive fields in `form.echo`.** Never echo passwords, cards or tokens in `form.echo`.
- **Wrong top-level `await`.** `await useRpcMutation(...)` and `await useApiMutation(...)` at top level are errors (`MEEK055`). Await `mutate()` inside handlers.
- **Unguarded socket channels.** Without `auth` and `authorize`, any visitor can join any room. Validate `roomId` in `authorize`, because the client chooses it.
- **Calling `broadcast` outside a request.** Calling it from a startup timer outside any request throws. Use `app.socket.hub`, or `createServerSocketRegistry(contracts, { hub })`.
