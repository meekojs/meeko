# The session in components: `useAuth`

This guide expands [Authentication and sessions](framework-auth.md). The complete reference is [`useAuth`](/en/docs/reference/useauth).

Since `1.15`, `useAuth()` gives components the state of the user's session and the usual actions: knowing whether there is a session, showing who the user is, closing it (also on other devices) and reading it again. On the server, `getAuth()` and `requireUser()` read the same state. It works with Meeko sessions and with custom authentication (`sessions: false` with `isAuthenticated`).

```html
<!-- app/components/UserMenu.meeko -->
<script lang="ts">
	const auth = useAuth()
</script>

<template>
	<span if="auth.loggedIn.value">Hola, {auth.user.value?.name}</span>
	<button
		if="auth.loggedIn.value"
		type="button"
		on:click="() => auth.logout({ redirect: '/' })"
	>
		Salir
	</button>
	<a
		else
		href="/login"
		>Entrar</a
	>
</template>
```

| Piece                                 | Where                                              | What it does                                                                                                                         |
| ------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `useAuth()`                           | a component's script (auto-imported in `app/`)     | `user`, `loggedIn`, `pending`, `csrfToken`, `logout(options?)`, `refresh()`, `logoutOthers()`, `sessions()` and `revokeSession(id)`. |
| `getAuth()`                           | `<script server>`, `load`, middleware, API and RPC | The current request's `{ loggedIn, user }`.                                                                                          |
| `requireUser(options?)`               | `<script server>` and server route middleware      | Returns the user or redirects to the login page with `next`.                                                                         |
| `auth` in `server/runtime.ts`         | server                                             | `user` (the public projection), `logout` and `logoutScopes` (a custom provider) and `loginPath`.                                     |
| `GET /_meeko/session`                 | Meeko's own endpoint                               | The request's `{ loggedIn, user }`, as JSON, with `no-store`.                                                                        |
| `POST /_meeko/session/logout`         | Meeko's own endpoint                               | Closes the session (`scope`: `current`, `others` or `all`) with the checks of an authenticated mutation; also as a form.             |
| `GET /_meeko/session/devices`         | Meeko's own endpoint                               | The user's open sessions (`SessionInfo[]`), as JSON, with `no-store`.                                                                |
| `POST /_meeko/session/devices/revoke` | Meeko's own endpoint                               | Revokes one of them by its `id`; also as a form.                                                                                     |

## What reaches the browser

Session data can contain secrets (a hash, a provider token, internal permissions), so it **never leaves the server by default**. Without `auth.user`, `useAuth().user` is always `null` and only `loggedIn` reaches the browser: enough to show «Sign in» or «Sign out», and what an application without `server/runtime.ts` needs.

To show the name or the role, the application declares a public projection in `server/runtime.ts`, `auth.user`, which receives the request context and returns a plain JSON object or `null`:

```ts
// server/runtime.ts
import { defineServerRuntime } from '@meekojs/meeko/server'

declare module '@meekojs/meeko/server' {
	interface MeekoSession {
		userId: string
		name: string
		role: 'owner' | 'staff'
		passwordHash: string
	}
	interface MeekoUser {
		name: string
		role: 'owner' | 'staff'
	}
}

export default defineServerRuntime(() => ({
	auth: {
		user: ({ session }) => {
			const data = session.current?.data
			return data ? { name: data.name, role: data.role } : null
		},
	},
}))
```

Rules of the projection:

- **It is called only if the request is authenticated**: with `isAuthenticated` declared, if it returns `true`; otherwise, if there is a Meeko session. With `sessions: false` and no `isAuthenticated`, it is always called: it is the only judge.
- **With `auth.user`, `loggedIn` is `user !== null`.** Without it, `loggedIn` follows the rule of `auth: "required"`: `isAuthenticated` or the Meeko session.
- **Once per request.** The layout, the page, `getAuth()` and `requireUser()` share the result, also in the SSR's local `api.*` and `rpc.*` calls.
- **A plain object or `null`.** Anything else (a string, a class instance, an array) fails the request with `TypeError: server/runtime.ts: auth.user must return a plain object with the public user (such as { name, role }) or null`. The browser receives a JSON copy: no getters, prototypes or values JSON cannot carry.

> [!CAUTION]
> What `auth.user` returns travels in the HTML of every page and in `GET /_meeko/session`. Always build a new object with the public fields: `session.current.data`, a database row or a `...spread` of either send to everyone who has a session what they should not.

### What Meeko checks in the projection

On its own, TypeScript accepts an object with extra fields when it is not a literal: `user: ({ session }) => session.current?.data ?? null` would compile even if `MeekoUser` only has `name` and `role`, and would send `passwordHash`. So Meeko checks the projection three times, from the strictest to the least strict:

1. **The types reject extra fields.** With `defineServerRuntime`, the value that `auth.user` returns cannot have fields that `MeekoUser` does not declare: not in a literal, nor in a variable, `session.current.data`, a row, a `...spread`, a branch of a conditional or a promise (`async`, `Promise.resolve(row)`), and at any depth, also in the elements of an array. `null` and `undefined` pass; a field that is missing or of another type fails as usual. The error names the field:

   ```text
   Type 'string' is not assignable to type '"auth.user: 'passwordHash' is not declared in MeekoUser"'.
   ```

   If the value is the whole session, TypeScript may start with a missing field (`Property 'name' is missing…`): in both cases, build the object field by field. **Without a `MeekoUser` declaration, `auth.user` can only return `null` or `undefined`**: there is no public user to describe, and accepting «any object» would let through exactly the mistake this prevents. An object with any field fails with `auth.user: declare MeekoUser in server/types/user.d.ts before returning 'name'`. The check lives in the type of `defineServerRuntime`; a definition annotated by hand with `ServerRuntime`, an `as` or an `any` skip it, which is why there is more.

2. **At runtime, the session itself is rejected.** If the projection **is** `session.current.data`, the `session.current` record or the `session` handle, or contains them (by reference, up to 8 levels), the request fails with `500` and `onError` receives `TypeError: server/runtime.ts: auth.user returned the session itself (in user.profile), which sends everything it holds to the browser…`. It is the same in development and in production: the browser receives nothing and the report never includes the data. It is the only rule that rejects, because here there is no doubt: an object that is the session cannot be a public user. If your session data really is only the public fields, return them anyway in a new object (`{ name: data.name, role: data.role }`): that way, adding a secret field to the session later does not publish it without anyone deciding so.
3. **At runtime, the rest warns without touching anything.** Once per field and per process, with `console.warn`, **in development and in production alike** (what you see in `meeko dev` is what runs in production), Meeko warns about:
   - a field, at any depth, with the name of a secret —`password`, `passwd`, `passphrase`, `secret`, `hash`, `salt`, `token`, `jwt`, `credential`, `csrf`, `otp`, `totp`, or `key` after `api`, `private`, `secret`, `signing`, `access` or `encryption`, in any case and separator (`passwordHash`, `refresh_token`, `X-Secret`, `apiKey`)—, when its value is a non-empty string, an object or an array. `hasPassword: true`, `tokenCount: 3` or an empty string do not warn;
   - a projection of more than 4 KiB of JSON: a public user is a few fields, not a record.

   The warning names the path (`user.passwordHash`), never the value. **Meeko never removes or changes a field** of what you return: silently modifying the projection depending on the mode would make the browser receive data different from what you wrote, and would hide the failure instead of showing it. A name is a heuristic (`gravatarHash` is public): if the data is public, ignore the warning. A copy under other names, or a secret inside an innocent-looking field, the server cannot know: the types of `MeekoUser` and code review cover that.

There is no option to turn the rejection off: copying the public fields into a new object is always possible and is the explicit gesture the rule asks for.

### User types: `MeekoUser`

`MeekoUser` is declared once, like `MeekoSession`, with an augmentation of `@meekojs/meeko/server` in a `.d.ts` under `server/` (or in `server/runtime.ts`). It types what `auth.user` returns and `useAuth().user` in every component; `meeko check` and the editor see it in `app/` and in `server/`:

```ts
// server/types/user.d.ts
import type {} from '@meekojs/meeko/server'
declare module '@meekojs/meeko/server' {
	interface MeekoUser {
		name: string
		role: 'owner' | 'staff'
	}
}
```

Without a declaration, the user is `unknown`, like session data without `MeekoSession`, and `auth.user` can only return `null` (see [What Meeko checks in the projection](#what-meeko-checks-in-the-projection)). The resulting type is called `AuthUser` (in `@meekojs/meeko/framework` and `@meekojs/meeko/server`). Like `MeekoSession`, the type does not validate at runtime: the projection checks do that.

## Showing the user: SSR and hydration

The server computes the request's state the first time something reads it and saves it in the page state (`useState`), which travels in the hydration payload escaped for `<script>`. Hydration paints exactly the same as the server and asks for nothing. A page that does not read the state neither computes nor sends it.

If `isAuthenticated` or `auth.user` are asynchronous, the render waits for their result before the HTML, like a data `await`; in `render: "stream"`, also before the first byte of the page body, and with `earlyHead`, after the head that has already been sent. With `earlyHead`, the response is already locked when the state is computed: if your provider renews a token and writes a cookie there, it fails with `RESPONSE_LOCKED`; renew it in a middleware.

After that, the state is kept up to date without application code:

- **Each navigation** brings its request's state in the payload, if the new page reads it.
- **A login or logout with `api.*`, `rpc.*` or `useForm`** changes the page's CSRF token; `useAuth()` detects it, requests `GET /_meeko/session` once and notifies the other tabs. With `sessions: false` there is no token: call `refresh()` after logging in.
- **Another tab** logs in or out (see [Several tabs](#several-tabs)).

`refresh()` reads the state when the application knows it changed by another route. While it waits, `pending` is `true`.

## Signing out

`logout()` sends `POST /_meeko/session/logout` with Origin and the CSRF token, empties the state, notifies the other tabs and reloads the document: `options.redirect`, a path on this site, or the current page. The full load is deliberate: nothing of the previous session stays in memory (the `useState` state, loaded data, sockets open with the revoked session). If the server rejects it, it rejects with a `ClientError` and the state does not change.

```html
<!-- app/components/LogoutButton.meeko: con y sin JavaScript -->
<script lang="ts">
	const auth = useAuth()
	const submit = (event: SubmitEvent): void => {
		event.preventDefault()
		void auth.logout({ redirect: '/' })
	}
</script>

<template>
	<form
		method="post"
		action="/_meeko/session/logout"
		on:submit="submit"
	>
		<input
			type="hidden"
			name="_csrf"
			bind:value="auth.csrfToken.value ?? ''"
		/>
		<input
			type="hidden"
			name="redirect"
			value="/"
		/>
		<button
			type="submit"
			bind:disabled="auth.pending.value"
		>
			Salir
		</button>
	</form>
</template>
```

Without JavaScript, the browser submits the form (`application/x-www-form-urlencoded`) and the server answers `303` to `redirect`, which must be a path on this site; `//other.example`, a URL on another origin or `javascript:` lead to `/`.

The endpoint applies the checks of an authenticated mutation:

- **Origin and Fetch Metadata.** A missing or cross-site `Origin`, or `Sec-Fetch-Site: cross-site` or `same-site` outside `allowedOrigins`, answer `403 INVALID_ORIGIN` before reading the session.
- **CSRF.** With a Meeko session, the token in `x-meeko-csrf` (sent by `logout()`) or in the `_csrf` field (the form) must be the session's; otherwise, `403 INVALID_CSRF` and the session stays open.
- **Revocation.** It revokes the session's whole family, also on the other instances (see [Revocation during a request](framework-auth.md#revocation-during-a-request)), and empties the cookie. Without a session, it answers the same: a button in an old tab does not fail.
- **Response.** `logout()` asks for JSON and receives `{ loggedIn: false, user: null }` (with `revoked`, how many sessions it closed, if the scope is `all`); `logoutOthers()` receives `{ revoked }`; the form receives the `303`. Both carry `Cache-Control: no-store`, the cookies the request wrote and the empty CSRF token.
- **Scope.** The `scope` field is `current` (default), `others` or `all`: see [Devices and sessions](#devices-and-sessions). Any other value is `400 INVALID_LOGOUT_SCOPE`.
- **Others.** `415` for a body that is not a form, `413` for one over 2 KiB and `405` for another method.

There is no `rateLimit`: the endpoint only closes the caller's session, requires its CSRF token and Origin, and costs one store write.

## Devices and sessions

A user usually has several sessions at once: the laptop, the phone, a browser forgotten on another computer. Since `1.15`, `useAuth()` lists them and closes them one by one or all at once, on top of what [a user's sessions](framework-auth.md#a-users-sessions) already offer on the server (`context.session.listSessions()`, `revokeOthers()`, `revokeAll()` and `revokeSession()`): this section's endpoints do not duplicate that logic, they call it.

**Requirement.** Meeko knows which sessions belong to the same user only if the session was created with `subject`, and with a store that indexes it (`MemorySessionStore`, `RedisSessionStore` or `SqlSessionStore` with a driver that implements it):

```ts
// server/api/auth/login.post.ts (fragmento)
await context.session.create({ userId: user.id, name: user.name, role: user.role }, { subject: user.id })
```

A session created without `subject` (including one opened before the application started using it) cannot be related to the others.

| Action                         | Scope (`scope`) | What it closes                                                             | In this browser                                                                              |
| ------------------------------ | --------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `logout()`                     | `current`       | Only this browser's session.                                               | Empty state, notification to the tabs and document load.                                     |
| `logout({ everywhere: true })` | `all`           | All of the user's sessions, including this browser's (`revokeAll()`).      | Same as `logout()`.                                                                          |
| `logoutOthers()`               | `others`        | All except this browser's (`revokeOthers()`).                              | Stays signed in, without reloading; the ID and the CSRF token rotate and the tabs read them. |
| `sessions()`                   | —               | Closes nothing: lists the user's sessions (`GET /_meeko/session/devices`). | No change.                                                                                   |
| `revokeSession(id, options?)`  | —               | One session by its `id` (`POST /_meeko/session/devices/revoke`).           | No change; if it is this browser's, it acts like `logout()`.                                 |

`logout({ everywhere: true })` is an option of `logout()` because it has the same effect here: the session ends, the state is emptied and the document is reloaded. `logoutOthers()` is a separate method because it is something else: nothing is emptied or reloaded, and it returns how many sessions it closed (`Promise<number | undefined>`). With a single function and two mutually exclusive options, TypeScript could not tell what each combination returns, and a `logout({ others: true })` read in passing would seem to close this session. Use it after changing the password:

```ts
const closed = await auth.logoutOthers() // Promise<number | undefined>
```

`logoutOthers()` rotates the ID and the CSRF token of the session that is kept, so that a stolen copy of its cookie does not survive either. The response brings the new cookie and token; this tab updates `csrfToken` and the `meeko-csrf-token` tag, and notifies the browser's other tabs, which read `GET /_meeko/session` once to have the same token (the notification is not forwarded: there are no bounces). If another tab requested a mutation between the change and its read, it would receive `403 INVALID_CSRF` once; `refresh()` fixes it. After `logout({ everywhere: true })`, the browser's other tabs behave as with `logout()`: they hide the user, confirm with the server and reload their page data.

The no-JavaScript form of `POST /_meeko/session/logout` accepts the same `scope` field (`current`, `others` or `all`) next to `_csrf` and `redirect`, and answers `303`:

```html
<!-- Cerrar las demás sesiones sin JavaScript -->
<form
	method="post"
	action="/_meeko/session/logout"
>
	<input
		type="hidden"
		name="_csrf"
		bind:value="auth.csrfToken.value ?? ''"
	/>
	<input
		type="hidden"
		name="scope"
		value="others"
	/>
	<input
		type="hidden"
		name="redirect"
		value="/cuenta/dispositivos"
	/>
	<button type="submit">Cerrar las demás sesiones</button>
</form>
```

To revoke a specific session, `POST /_meeko/session/devices/revoke` receives `id`, `_csrf` and `redirect` in the same way.

### What it answers when it cannot be fulfilled

The server never closes less than what was asked without saying so: it checks everything before changing anything, and an `others`, an `all` or a devices operation that cannot be fulfilled answers an error with a stable code (`ClientError.code` in the browser, `{ code, status }` in the JSON) and leaves the session as it was.

| Situation                                                                               | Response                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No session and `others`, `sessions()` or `revokeSession()`                              | `401 UNAUTHENTICATED`. `logout({ everywhere: true })` without a session only empties the cookie and answers `200`, like `logout()`: the button may be in an old tab.                                  |
| Session created without `subject` (`all`, `others`, list and revocation)                | `409 SESSION_SUBJECT_REQUIRED`: nothing changes and, on the server, a warning explains how to create the session. The application can catch it and offer `logout()`.                                  |
| Store without `listSubject` and `revokeSubject`                                         | `500 SESSION_SUBJECTS_UNSUPPORTED`: it is a configuration error; `onError` receives the message with the stores that support it. `logout()` and its `current` scope keep working.                     |
| `sessions: false`, `others`/`all` with an `auth.logout` that declares no `logoutScopes` | `400 LOGOUT_SCOPE_UNSUPPORTED`: with custom authentication only `auth.logout` can close the other sessions, and it is not known whether it does. See [Custom authentication](#custom-authentication). |
| `sessions: false`, device list and revocation                                           | `501 SESSIONS_DISABLED`: devices belong to Meeko sessions.                                                                                                                                            |
| `id` that is not an open session of the user                                            | `404 SESSION_NOT_FOUND`: the same whether it does not exist, was already closed, is malformed or belongs to another user, so as not to reveal which exist. `revokeSession()` resolves `false`.        |
| Missing `id`                                                                            | `400 INVALID_SESSION_ID`.                                                                                                                                                                             |
| Unknown `scope`                                                                         | `400 INVALID_LOGOUT_SCOPE`.                                                                                                                                                                           |

If `sessions()` receives `401`, the session ended elsewhere: besides rejecting, `useAuth()` reads `GET /_meeko/session` and the state becomes «no session».

### The devices endpoints

- **`GET /_meeko/session/devices`** returns a JSON array of `SessionInfo` (`id`, `createdAt`, `signedInAt`, `lastSeenAt`, `expiresAt`, `userAgent?` and `current`), from the most recent activity to the oldest. It carries the same guards as `GET /_meeko/session`: `Cache-Control: no-store`, `Vary: Cookie`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin` and `403 INVALID_ORIGIN` for a request the browser marks `cross-site` or `same-site`. The `id` is `SessionInfo`'s public identifier: it is not the cookie's or the CSRF token, and it cannot be used to authenticate.
- **`POST /_meeko/session/devices/revoke`** goes through the `logout` checks (Origin, Fetch Metadata and CSRF token) and receives `id`. It only searches among the user's own sessions, so another user's `id` never matches. If the `id` is the request's session, it behaves like `logout`: `auth.logout` runs with `scope: "current"`, the family is revoked and the cookie is emptied; the response is `{ revoked: true, current: true }` and `revokeSession()` loads `redirect` or the current page. With another session, `{ revoked: true, current: false }`, without touching the cookie or the token.

### A complete page

With the session created with `subject` and `MeekoUser` declared with `name` (see [User types](#user-types-meekouser)), this page lists the devices, closes one, the other sessions or all of them, and explains each failure:

```html
<!-- app/pages/cuenta/dispositivos.meeko -->
<script
	server
	lang="ts"
>
	const user = await requireUser()
	export const name = user.name
</script>

<script lang="ts">
	import type { AuthSession } from '@meekojs/meeko/framework'

	const auth = useAuth()
	const devices = signal<readonly AuthSession[]>([])
	const loading = signal(true)
	const message = signal('')

	const explain = (error: unknown): string => {
		if (isClientError(error, 'SESSION_SUBJECT_REQUIRED')) return 'Esta sesión es anterior a la gestión de dispositivos: cierre sesión y vuelva a entrar.'
		if (isClientError(error, 'UNAUTHENTICATED')) return 'Su sesión terminó. Inicie sesión de nuevo.'
		return 'No se pudo completar la operación. Inténtelo de nuevo.'
	}

	const load = async (): Promise<void> => {
		try {
			devices.value = await auth.sessions()
		} catch (error) {
			message.value = explain(error)
		} finally {
			loading.value = false
		}
	}

	// Un `false` es un id que ya no existe (otra pestaña, otro dispositivo): se vuelve a leer la lista.
	const revoke = async (device: AuthSession): Promise<void> => {
		message.value = ''
		try {
			if (!(await auth.revokeSession(device.id, { redirect: '/login' }))) message.value = 'Esa sesión ya estaba cerrada.'
			await load()
		} catch (error) {
			message.value = explain(error)
		}
	}

	const closeOthers = async (): Promise<void> => {
		message.value = ''
		try {
			const closed = await auth.logoutOthers()
			message.value = closed === 0 ? 'No había otras sesiones abiertas.' : 'Se cerraron las demás sesiones.'
			await load()
		} catch (error) {
			message.value = explain(error)
		}
	}

	const closeAll = (): Promise<void> => auth.logout({ everywhere: true, redirect: '/login' }).catch((error: unknown) => void (message.value = explain(error)))

	onMounted(load)
</script>

<template>
	<h1>Dispositivos conectados de {name}</h1>
	<p if="loading.value">Cargando…</p>
	<p
		if="message.value"
		role="status"
	>
		{message.value}
	</p>
	<ul>
		<li
			each:of="devices.value"
			each:as="device"
			each:key="device.id"
		>
			<strong>{device.userAgent ?? 'Dispositivo desconocido'}</strong>
			<span if="device.current"> (este dispositivo)</span>
			<small> · activo {new Date(device.lastSeenAt).toLocaleString('es')}</small>
			<button
				type="button"
				bind:disabled="auth.pending.value"
				on:click="() => revoke(device)"
			>
				{device.current ? 'Cerrar esta sesión' : 'Cerrar'}
			</button>
		</li>
	</ul>
	<button
		type="button"
		bind:disabled="auth.pending.value"
		on:click="closeOthers"
	>
		Cerrar las demás sesiones
	</button>
	<button
		type="button"
		bind:disabled="auth.pending.value"
		on:click="closeAll"
	>
		Cerrar sesión en todos los dispositivos
	</button>
</template>
```

`pending` is `true` while any of the actions waits for the server: the buttons disable themselves. The page lists the devices on mount, in the browser (`sessions()` exists only there), and `lastSeenAt` is the last activity the server recorded, at most once a minute.

### Activity and inactivity

With `idleMs` on the `SessionManager` (or in `create(data, { idleMs })`) and a store with `touch`, a session with no activity is closed. What counts as activity:

- **Every request that loads the session.** Each one records `lastSeenAt` at most once per interval (`min(idleMs / 10, 1 minute)`, or one minute in a session with `subject` and no `idleMs`): a navigation, an `api.*`, `GET /_meeko/session` and `GET /_meeko/session/devices`, which are reads requested by the user's own page, and also `POST /_meeko/session/devices/revoke` and `logout`. A session inactive beyond `idleMs` is closed when loaded: `GET /_meeko/session` then answers `loggedIn: false`.
- **What `useAuth()` reads on its own does not keep an inactive session alive.** Its automatic reads originate from an event, never from a timer: the first read of a document without state (generated at build time), the change of the CSRF token by a login or logout with `api.*`, and the notices from other tabs (`BroadcastChannel`), which in turn originate from a user's action. There is no `setInterval`, polling or listening for focus, visibility or connection: a tab nobody touches makes no request, so an inactive session expires even if the tab stays open.

## On the server: `getAuth()` and `requireUser()`

`getAuth()` returns a promise of `{ loggedIn, user }`, the same state `useAuth()` paints in that request. It works in a page's `<script server>` and `load`, in server route middleware and in API and RPC handlers.

`requireUser()` requires a session on a page: without one, it redirects to `auth.loginPath` (`/login` by default) with `next`, the request path and query, unless the current page is already the sign-in page, which never asks to come back to itself; with one, it returns the user from `auth.user` (or `null` if it does not declare it). It only works in the top-level code of `<script server>` and in a server route middleware, like `redirect()`; on a navigation, the browser follows the same redirect. In an API or RPC handler, in a `load` or in a component it throws `MEEK073`: there, use `getAuth()` and answer `401` or `403` yourself.

```html
<!-- app/pages/panel.meeko -->
<script
	server
	lang="ts"
>
	const user = await requireUser()
	export const name = user.name
</script>

<template>
	<h1>Panel de {name}</h1>
</template>
```

```ts
// app/middleware/auth.server.ts: protege las páginas que lo declaran
export default defineServerRouteMiddleware(
	async () => {
		await requireUser({ login: '/entrar' })
	},
	{ global: false },
)
```

`next` is always a path on this site, but it reaches the login page as text: check it before navigating to it after login, so as not to open a redirect to another site:

```ts
const next = typeof search.next === 'string' && search.next.startsWith('/') && !search.next.startsWith('//') && !search.next.includes('\\') ? search.next : '/'
```

## Custom authentication

With `sessions: false`, `isAuthenticated` decides `loggedIn`, `auth.user` reads the user from the provider that the services create and `auth.logout` closes it; what they write to `context.cookies` reaches the response:

```ts
// server/runtime.ts
import { createServerClient } from '@supabase/ssr'
import { defineServerRuntime } from '@meekojs/meeko/server'

export default defineServerRuntime(({ env }) => ({
	sessions: false,
	services: (request, { cookies }) => {
		const supabase = createServerClient(env.SUPABASE_URL!, env.SUPABASE_ANON_KEY!, {
			cookies: {
				getAll: () => cookies.getAll(),
				setAll: (list) => list.forEach(({ name, value, options }) => cookies.set(name, value, options)),
			},
		})
		let user: ReturnType<typeof supabase.auth.getUser> | undefined
		return { supabase, user: () => (user ??= supabase.auth.getUser()) }
	},
	isAuthenticated: async ({ services }) => (await services.user()).data.user !== null,
	auth: {
		user: async ({ services }) => {
			const { data } = await services.user()
			return data.user ? { name: String(data.user.user_metadata.name ?? data.user.email) } : null
		},
		logout: async ({ services }, { scope }) => {
			// `signOut` acepta el alcance de Supabase: `local` es sólo esta sesión.
			await services.supabase.auth.signOut({ scope: scope === 'current' ? 'local' : scope === 'others' ? 'others' : 'global' })
		},
		logoutScopes: ['others', 'all'],
	},
}))
```

- Without a Meeko session there is no CSRF token: `POST /_meeko/session/logout` is protected with Origin, Fetch Metadata and `SameSite=Lax`, like any mutation with `sessions: false`.
- Without `auth.logout`, `logout()` answers `500` and `onError` receives an error that explains it.
- `auth.logout(context, { scope })` receives what to close: `"current"` (this browser's session, as always; a hook that only receives `context` is still valid), `"all"` (`logout({ everywhere: true })`) or `"others"` (`logoutOthers()`: all except this browser's, which must stay open). With `sessions: false`, Meeko cannot know whether your hook closes the user's other sessions at the provider, so it passes `"others"` and `"all"` only if you declare them in `auth.logoutScopes`; otherwise, it answers `400 LOGOUT_SCOPE_UNSUPPORTED` and does not call the hook, rather than closing only this browser's session without saying so. With `logoutScopes`, `logoutOthers()` resolves `undefined`: the provider does not report how many it closed.
- With Meeko sessions, Meeko revokes the user's sessions itself and calls `auth.logout` with `"all"` always (it also closes the provider, as with `"current"`) and with `"others"` only if you declare it: a hook that ignored the scope would close the session that must stay open.
- Without `isAuthenticated` or `auth.user`, `useAuth()` cannot know who the user is: the page fails with `500` and an error that explains it, like `auth: "required"`.
- With Meeko sessions, `auth.logout` also runs, before revoking the session (which is revoked even if it fails), for example to close an OAuth provider's session.
- A login with the provider does not change any Meeko token: call `refresh()` afterwards, or navigate.

## Several tabs

Tabs of the same origin share the cookie, so they share the session. `useAuth()` keeps them in agreement with a `BroadcastChannel`:

- **Logout.** The tab that calls `logout()` notifies the others, which hide the user instantly, confirm with `GET /_meeko/session` (which also gives them the new CSRF token) and reload their page data, like `useRoute().refresh()`: a page protected by a server middleware redirects to the login page.
- **Login or user change.** The tab where the state changes (through `api.*`, `refresh()`, a navigation or a document load after a form) notifies the others, which never take the state from the message: they ask the server and, if the user changed, reload their page data.
- **Closing the other sessions.** `logoutOthers()` does not change the user, but rotates the session's CSRF token: the tab that calls it adopts it from the response and notifies the others, which read it with a `GET /_meeko/session` and stay signed in, without reloading anything. `logout({ everywhere: true })` is a logout like `logout()` for the browser's tabs.
- **Memory.** When the user changes, each tab discards the data a link prefetched (`data-meeko-prefetch="data"`) and the loaded data of unmounted components, so that going back does not show the previous user's data.

A tab starts listening as soon as its document carries the state (some page or layout read it in the SSR) or a component calls `useAuth()`. Without `BroadcastChannel` (browsers from before 2022), each tab updates on its next navigation.

## Cache and pages generated at build time

A response that shows the request's user cannot be shared:

- **`cache` on a page.** If its render reads `useAuth()`, `getAuth()` or `requireUser()` with a session started, or in an application with `isAuthenticated` or `sessions: false` (where the state depends on cookies Meeko does not know), the response goes out with `no-store`, without `ETag` or a copy in `cache.memory`; in `meeko dev`, a warning says so. Only the anonymous version of Meeko sessions is shared, because a request with the session cookie is never served from the cache.
- **`GET /_meeko/session`** goes out with `Cache-Control: no-store`, `Vary: Cookie`, `X-Content-Type-Options: nosniff` and `Cross-Origin-Resource-Policy: same-origin`. Another site cannot read it (there is no CORS) and a request the browser marks `cross-site` or `same-site` receives `403`, so the response size does not reveal whether its visitor has a session here either.
- **Pages generated at build time** (`render: "prerender"`, a `client` page's shell and `404.html`) have no request with a user: they are painted as anonymous, with a marked state that makes the browser read the session when hydrating, and the build warns about each one. Use `render: "ssr"` on the pages that show the user.
- **The `static` adapter** has no server: `meeko build --adapter static` and `meeko check` reject `useAuth()`, `getAuth()` and `requireUser()` in `app/` with `MEEK143`.

## Limits

- `logout()` closes the session of the browser that calls it. For the user's other sessions, see [Devices and sessions](#devices-and-sessions): it requires sessions created with `subject`.
- A `BroadcastChannel`'s state does not cross browsers or devices: another device finds out on its next request, when the revoked session is no longer valid.
- `useAuth()` knows nothing about permissions: the projection can carry the role, but each API, RPC and page must check it on the server (`authorize`, `requireUser()`); the browser state only decides what is shown.
