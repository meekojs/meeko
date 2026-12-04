---
title: useAuth
group: composables
since: 1.15.0
description: Returns the user's session in a component (the user's public projection, whether there is a session and whether it is waiting for the server) and closes it, rereads it in every tab and manages the user's devices.
symbols:
  - '@meekojs/meeko/framework#useAuth'
  - '@meekojs/meeko/framework#getAuth'
  - '@meekojs/meeko/framework#requireUser'
types:
  - '@meekojs/meeko/framework#AuthState'
  - '@meekojs/meeko/framework#AuthLogoutOptions'
  - '@meekojs/meeko/framework#AuthRevokeSessionOptions'
  - '@meekojs/meeko/framework#AuthSession'
  - '@meekojs/meeko/framework#AuthSnapshot'
  - '@meekojs/meeko/framework#RequireUserOptions'
  - '@meekojs/meeko/server#MeekoUser'
  - '@meekojs/meeko/server#ExactAuthUser'
  - '@meekojs/meeko/server#ServerAuthOptions'
related:
  - '@meekojs/meeko/framework#useForm'
  - '@meekojs/meeko/server#SessionHandle'
  - '@meekojs/meeko/server#SessionInfo'
  - '@meekojs/meeko/server#getRequestContext'
  - docs/framework-auth-composable.md#qué-llega-al-navegador
  - docs/framework-auth-composable.md#dispositivos-y-sesiones
  - docs/framework-auth-composable.md#varias-pestañas
  - docs/framework-auth-composable.md#caché-y-páginas-generadas-en-el-build
  - docs/framework-auth.md#autenticación-externa
  - docs/framework-auth.md#sesiones-de-un-usuario
source-hash: 27d9f2090acac18dec734eb6493379fb5c200cff7592d90c0405af9ce01dfcf6
---

`useAuth()` gives components the state of the user's session: `user`, the public projection the application declares in `server/runtime.ts` (or `null`), `loggedIn`, `pending` and `csrfToken`, and five actions: `logout(options?)`, which closes the session on the server and in every tab (with `everywhere: true`, also on the user's other devices), `refresh()`, which reads it again, `logoutOthers()`, which closes the user's other sessions and keeps this browser's, and `sessions()` and `revokeSession(id)`, which list and revoke their devices. It works with Meeko sessions and with custom authentication (`sessions: false` with `isAuthenticated`).

Session data never reaches the browser by default: without `auth.user` in `server/runtime.ts`, only `loggedIn` goes out. The server computes the state once per request and sends it in the page state, so SSR and hydration paint the same thing. `useAuth()` is auto-imported in `app/` browser code (your own export with that name takes precedence) and is called while a component's script runs. On the server, `getAuth()` and `requireUser()` read the same state and are auto-imported in `<script server>`, server route middleware and `server/`.

## Usage

<!-- no-check -->

```ts
// server/runtime.ts
import { defineServerRuntime } from '@meekojs/meeko/server'

declare module '@meekojs/meeko/server' {
	interface MeekoSession {
		userId: string
		name: string
		passwordHash: string
	}
	interface MeekoUser {
		name: string
	}
}

export default defineServerRuntime(() => ({
	auth: {
		// Sólo lo que el usuario puede ver: nunca passwordHash ni la sesión entera.
		user: ({ session }) => (session.current ? { name: session.current.data.name } : null),
	},
}))
```

```html
<!-- app/components/UserMenu.meeko -->
<script lang="ts">
	const auth = useAuth()
</script>

<template>
	<nav>
		<span if="auth.loggedIn.value">Hola, {auth.user.value?.name}</span>
		<button
			if="auth.loggedIn.value"
			type="button"
			bind:disabled="auth.pending.value"
			on:click="() => auth.logout({ redirect: '/' })"
		>
			Salir
		</button>
		<a
			else
			href="/login"
			>Entrar</a
		>
	</nav>
</template>
```

`MeekoUser` is declared once, like `MeekoSession`, in a `.d.ts` under `server/` (or in `server/runtime.ts`): it types `auth.user` and `useAuth().user` in every component. Without it, `auth.user` can only return `null`.

## Parameters

`useAuth()` takes no parameters. What it knows about the user comes from `auth` in `server/runtime.ts`:

| Option              | Type                                            | Default    | Description                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | ----------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth.user`         | `(context) => MeekoUser \| null \| Promise…`    | —          | The public projection: a plain JSON object or `null`. It receives the full context (`session`, `services`, `cookies`). With it, `loggedIn` is `user !== null`. It is only called if the request is authenticated, once per request. With `defineServerRuntime`, its type rejects fields that `MeekoUser` does not declare, and the server refuses to return the session itself. |
| `auth.logout`       | `(context, { scope }) => void \| Promise<void>` | —          | Closes a custom provider's session at `POST /_meeko/session/logout`. With `sessions: false`, required for `logout()`. `scope` is `"current"`, `"others"` or `"all"`; a hook that only receives `context` is still valid for `"current"`.                                                                                                                                        |
| `auth.logoutScopes` | `('others' \| 'all')[]`                         | `[]`       | The scopes, besides `"current"`, that `auth.logout` knows how to apply. With `sessions: false`, without declaring them, `logout({ everywhere: true })` and `logoutOthers()` answer `400 LOGOUT_SCOPE_UNSUPPORTED`. With Meeko sessions, it decides whether the hook is called with `"others"`.                                                                                  |
| `auth.loginPath`    | `string`                                        | `"/login"` | The page where `requireUser()` sends a request without a session.                                                                                                                                                                                                                                                                                                               |

`requireUser(options?)` accepts `login`, another path on this site for that call. `logout(options?)` accepts `redirect` and `everywhere`:

| Option       | Type      | Default          | Description                                                                                                                                                                                                    |
| ------------ | --------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `redirect`   | `string`  | the current page | Path on this site that is loaded after closing the session, such as `"/"`. It must start with a single `/`: anything else rejects with `TypeError` without sending anything.                                   |
| `everywhere` | `boolean` | `false`          | Also closes the user's sessions on their other devices (`scope=all`). It requires a session created with `subject`: otherwise, the server rejects (`409 SESSION_SUBJECT_REQUIRED`) and the session stays open. |

`revokeSession(id, options?)` accepts `redirect` with the same meaning, which is only used if `id` is this browser's session.

## Return value

An `AuthState`, shared by the whole application:

| Property                      | Type                                  | Description                                                                                                                                                                                                                                                                                     |
| ----------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user`                        | `ReadonlySignal<MeekoUser \| null>`   | The projection from `auth.user`, or `null` without a session or without `auth.user`.                                                                                                                                                                                                            |
| `loggedIn`                    | `ReadonlySignal<boolean>`             | Whether there is a session: with `auth.user`, `user !== null`; without it, `isAuthenticated` or the Meeko session, the same rule as `auth: "required"`.                                                                                                                                         |
| `pending`                     | `ReadonlySignal<boolean>`             | `true` while `logout()`, `logoutOthers()`, `sessions()`, `revokeSession()` or `refresh()` wait for the server.                                                                                                                                                                                  |
| `csrfToken`                   | `ReadonlySignal<string \| undefined>` | The Meeko session's CSRF token, for the no-JavaScript form's `_csrf` field; `undefined` without a session or with `sessions: false`.                                                                                                                                                            |
| `logout(options?)`            | `Promise<void>`                       | `POST /_meeko/session/logout` with Origin and the CSRF token; empties the state, notifies the other tabs and loads `redirect` or the current page. It rejects with a `ClientError` if the server rejects it.                                                                                    |
| `refresh()`                   | `Promise<void>`                       | Reads `GET /_meeko/session` again and applies the result.                                                                                                                                                                                                                                       |
| `logoutOthers()`              | `Promise<number \| undefined>`        | `POST /_meeko/session/logout` with `scope=others`: closes the user's other sessions and keeps this one, without reloading. It rotates this session's ID and CSRF token: `csrfToken` is updated and the other tabs read it. It resolves how many it closed (`undefined` with `sessions: false`). |
| `sessions()`                  | `Promise<readonly AuthSession[]>`     | `GET /_meeko/session/devices`: the user's open sessions, from the most recent activity to the oldest, with `current: true` on this browser's.                                                                                                                                                   |
| `revokeSession(id, options?)` | `Promise<boolean>`                    | `POST /_meeko/session/devices/revoke`: `true` if it revoked the session, `false` if the `id` is not an open session of the user (`404 SESSION_NOT_FOUND`; also if it belongs to another user). With this browser's `id`, it acts like `logout()`.                                               |

`getAuth()` returns a promise of `{ loggedIn, user }`, the request's same state. `requireUser()` returns the user, or redirects to `auth.loginPath` with `next`, the request's path and query: `/login?next=%2Fpanel%3Ftab%3D2`.

## Examples

### Signing out without JavaScript too

The form sends `POST /_meeko/session/logout` with `_csrf` and `redirect`, and the server answers `303` to that path. With JavaScript, `on:submit` replaces it with `logout()`, which also notifies the other tabs without reloading the page that sends it until it finishes:

```html
<!-- app/components/LogoutButton.meeko -->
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

### Devices and sessions

With sessions created with `context.session.create(data, { subject })`, this page lists the user's devices, closes one, the other sessions or all of them, and explains each failure. The errors carry the server's stable code (`SESSION_SUBJECT_REQUIRED`, `UNAUTHENTICATED`…), and `pending` disables the buttons while the server answers:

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

### Protecting a page

`requireUser()` in `<script server>` redirects whoever has no session and returns the user to whoever does:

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

For a group of pages, call it in a server route middleware:

<!-- no-check -->

```ts
// app/middleware/auth.server.ts
export default defineServerRouteMiddleware(
	async () => {
		await requireUser()
	},
	{ global: false },
)
```

### Custom authentication

With `sessions: false`, `auth.user` reads the user from the provider that the services create and `auth.logout` closes it:

<!-- no-check -->

```ts
// server/runtime.ts
export default defineServerRuntime(({ env }) => ({
	sessions: false,
	services: (request, { cookies }) => {
		const supabase = createServerClient(env.SUPABASE_URL!, env.SUPABASE_ANON_KEY!, {
			cookies: { getAll: () => cookies.getAll(), setAll: (list) => list.forEach(({ name, value, options }) => cookies.set(name, value, options)) },
		})
		let user: ReturnType<typeof supabase.auth.getUser> | undefined
		return { supabase, user: () => (user ??= supabase.auth.getUser()) }
	},
	isAuthenticated: async ({ services }) => (await services.user()).data.user !== null,
	auth: {
		user: async ({ services }) => {
			const { data } = await services.user()
			return data.user ? { name: data.user.user_metadata.name as string } : null
		},
		logout: async ({ services }) => {
			await services.supabase.auth.signOut()
		},
	},
}))
```

### Signing in with `api.*`

A login with `api.*`, `rpc.*` or `useForm` changes the CSRF token; `useAuth()` detects it, reads the session and notifies the other tabs. There is no need to call `refresh()`, except with `sessions: false`, which has no token:

```html
<!-- app/pages/login.meeko -->
<script lang="ts">
	const auth = useAuth()
	const login = async (): Promise<void> => {
		await api.auth.login.post({ body: { username: 'ada', password: 'secreto' } })
		await auth.refresh() // sólo con sessions: false
		await navigate('/panel')
	}
</script>

<template>
	<button
		type="button"
		on:click="login"
	>
		Entrar
	</button>
</template>
```

## Common mistakes

### A redirect that is not a path on this site

```ts bad
const auth = useAuth()
const leave = () => auth.logout({ redirect: 'https://otro.example/adios' })
```

`logout()` rejects with `TypeError: useAuth().logout(): redirect must be a path of this site, such as "/" or "/login"; got "https://otro.example/adios"` and sends nothing: the session stays open. Use a path:

```ts good
import { useAuth } from '@meekojs/meeko/framework'

const auth = useAuth()
const leave = () => auth.logout({ redirect: '/adios' })
```

### Returning something that is not a plain object in `auth.user`

<!-- no-check -->

```ts bad
auth: { user: ({ session }) => session.current?.data.name ?? null }
```

The request fails with `500` and `onError` receives `TypeError: server/runtime.ts: auth.user must return a plain object with the public user (such as { name, role }) or null`. Return an object:

<!-- no-check -->

```ts good
auth: { user: ({ session }) => (session.current ? { name: session.current.data.name } : null) }
```

### Returning the session or a row in `auth.user`

<!-- no-check -->

```ts bad
auth: { user: ({ session }) => session.current?.data ?? null }
```

What `auth.user` returns reaches every page and `GET /_meeko/session`: the session data (with `passwordHash`, a provider token…) would go to the browser of everyone who has a session. With `defineServerRuntime`, TypeScript rejects it even if it is not a literal, with `Type 'string' is not assignable to type '"auth.user: 'passwordHash' is not declared in MeekoUser"'`; if you skip that with `as` or `any`, the request fails with `500` and `onError` receives `TypeError: server/runtime.ts: auth.user returned the session itself…`. Build a new object with the public fields:

<!-- no-check -->

```ts good
auth: { user: ({ session }) => (session.current ? { name: session.current.data.name, role: session.current.data.role } : null) }
```

### `sessions: false` with no way to know who the user is

<!-- no-check -->

```ts bad
export default defineServerRuntime(() => ({ sessions: false }))
```

A page that reads `useAuth()` answers `500` and `onError` receives `Error: useAuth() and getAuth() have no way to know the user: server/runtime.ts disables Meeko sessions (sessions: false) and declares neither isAuthenticated nor auth.user…`. Declare `isAuthenticated`, `auth.user` or both:

<!-- no-check -->

```ts good
export default defineServerRuntime(() => ({
	sessions: false,
	isAuthenticated: ({ cookies }) => cookies.has('provider-token'),
}))
```

### Signing out everywhere with a session without `subject`

```ts bad
const auth = useAuth()
const leaveEverywhere = () => auth.logout({ everywhere: true })
```

If the session was created with `context.session.create(data)`, without `subject`, Meeko cannot find the user's other sessions. `logout({ everywhere: true })` and `logoutOthers()` reject with a `ClientError` `SESSION_SUBJECT_REQUIRED` (`409`), the server leaves the session open (it does not close only this browser's without saying so) and `meeko dev` prints how to create it. Create the session with `subject`:

<!-- no-check -->

```ts good
await context.session.create({ userId: user.id }, { subject: user.id })
```

### A static site

```text bad
meeko build --adapter static   # con useAuth() en app/components/UserMenu.meeko
```

The build and `meeko check` fail with `MEEK143: El adaptador static genera un sitio sin servidor, pero la aplicación necesita uno: la sesión del usuario (useAuth, getAuth, requireUser): useAuth() en app/components/UserMenu.meeko…`. A static site has no session: use an adapter with a server.

```text good
meeko build --adapter node
```

## Notes

- **What reaches the browser.** Only what `auth.user` returns, copied as JSON and escaped inside `<script>`. Always build a new object with the public fields. With `defineServerRuntime`, the types reject any field that `MeekoUser` does not declare, also in a variable, `session.current.data` or a promise. At runtime, returning the session itself (its handle, its record or its data, also inside another object) fails the request with `500` in development and in production, and a field named like a secret (`password`, `hash`, `token`, `apiKey`…) with a value, or a projection of more than 4 KiB, warns once per field with `console.warn` without changing what is sent. See [What Meeko checks in the projection](/en/docs/framework-auth-composable#what-meeko-checks-in-the-projection).
- **SSR and hydration.** The server computes the state once per request (also in `render: "stream"`, with or without `earlyHead`) and sends it in the page state; hydration paints the same thing and asks for nothing. A page generated at build time (`render: "prerender"` or a `client` page's shell) is painted as anonymous and the browser reads the session when hydrating.
- **Cache.** A page with `cache` whose render reads `useAuth()` or `getAuth()` with a session started, or in an application with `isAuthenticated` or `sessions: false`, is sent with `no-store` and is not stored; only the anonymous version of Meeko sessions is shared.
- **Tabs.** `logout()` and session changes are announced through `BroadcastChannel`: the other tabs hide the user, confirm with the server and reload their page data, so a protected page redirects as the server says.
- **Memory.** When the user changes, Meeko discards the data a link prefetched and the loaded data of unmounted components; `logout()` also reloads the document, so nothing of the session stays in memory (state, sockets, caches).
- **Devices.** `GET /_meeko/session/devices` and `POST /_meeko/session/devices/revoke` call `listSessions()`, `revokeSession()` and the other `context.session` methods (see [A user's sessions](/en/docs/framework-auth#a-users-sessions)). Without a session, `401 UNAUTHENTICATED`; without `subject`, `409 SESSION_SUBJECT_REQUIRED`; with a store that does not index users, `500 SESSION_SUBJECTS_UNSUPPORTED`; with `sessions: false`, `501 SESSIONS_DISABLED`. Another user's `id` is a `404`, the same as one that does not exist.
- **Inactivity.** `GET /_meeko/session`, the list and the revocation load the session like any request and record activity (`idleMs`). The reads `useAuth()` makes on its own originate from events (the first read of a page generated at build time, a CSRF token change, another tab's notice), never from a timer, polling or window focus: an inactive tab does not keep the session alive.
- **Security.** `POST /_meeko/session/logout` requires an allowed `Origin`, rejects `Sec-Fetch-Site: cross-site` and, with a Meeko session, the CSRF token (`x-meeko-csrf` header or `_csrf` field); it revokes the session's whole family, also on the other instances. `GET /_meeko/session` is `no-store`, `Vary: Cookie` and `Cross-Origin-Resource-Policy: same-origin`.
