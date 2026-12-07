---
title: useAuth
group: composables
since: 1.15.0
description: Devuelve la sesión del usuario en un componente (la proyección pública del usuario, si hay sesión iniciada y si espera al servidor) y la cierra, la vuelve a leer en todas las pestañas y gestiona los dispositivos del usuario.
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
---

`useAuth()` da a los componentes el estado de la sesión del usuario: `user`, la proyección pública que la aplicación declara en `server/runtime.ts` (o `null`), `loggedIn`, `pending` y `csrfToken`, y cinco acciones: `logout(options?)`, que cierra la sesión en el servidor y en todas las pestañas (con `everywhere: true`, también en los demás dispositivos del usuario), `refresh()`, que vuelve a leerla, `logoutOthers()`, que cierra las demás sesiones del usuario y conserva la de este navegador, y `sessions()` y `revokeSession(id)`, que listan y revocan sus dispositivos. Funciona con las sesiones de Meeko y con una autenticación propia (`sessions: false` con `isAuthenticated`).

Los datos de la sesión nunca llegan al navegador por defecto: sin `auth.user` en `server/runtime.ts`, sólo sale `loggedIn`. El servidor calcula el estado una vez por petición y lo envía en el estado de la página, así que el SSR y la hidratación pintan lo mismo. `useAuth()` se autoimporta en el código de navegador de `app/` (un export propio con ese nombre tiene prioridad) y se llama mientras se ejecuta el script de un componente. En el servidor, `getAuth()` y `requireUser()` leen el mismo estado y se autoimportan en el `<script server>`, el middleware de ruta de servidor y `server/`.

## Uso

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

`MeekoUser` se declara una vez, como `MeekoSession`, en un `.d.ts` de `server/` (o en `server/runtime.ts`): tipa `auth.user` y `useAuth().user` en todos los componentes. Sin declararla, `auth.user` sólo puede devolver `null`.

## Parámetros

`useAuth()` no recibe parámetros. Lo que sabe del usuario sale de `auth` en `server/runtime.ts`:

| Opción              | Tipo                                            | Por defecto | Descripción                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | ----------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth.user`         | `(context) => MeekoUser \| null \| Promise…`    | —           | La proyección pública: un objeto JSON plano o `null`. Recibe el contexto completo (`session`, `services`, `cookies`). Con ella, `loggedIn` es `user !== null`. Sólo se llama si la petición está autenticada, una vez por petición. Con `defineServerRuntime`, su tipo rechaza los campos que `MeekoUser` no declara, y el servidor rechaza devolver la sesión misma. |
| `auth.logout`       | `(context, { scope }) => void \| Promise<void>` | —           | Cierra la sesión de un proveedor propio en `POST /_meeko/session/logout`. Con `sessions: false`, obligatoria para `logout()`. `scope` es `"current"`, `"others"` o `"all"`; un hook que sólo recibe `context` sigue valiendo para `"current"`.                                                                                                                        |
| `auth.logoutScopes` | `('others' \| 'all')[]`                         | `[]`        | Los alcances, además de `"current"`, que `auth.logout` sabe aplicar. Con `sessions: false`, sin declararlos, `logout({ everywhere: true })` y `logoutOthers()` responden `400 LOGOUT_SCOPE_UNSUPPORTED`. Con sesiones de Meeko, decide si el hook se llama con `"others"`.                                                                                            |
| `auth.loginPath`    | `string`                                        | `"/login"`  | La página adonde `requireUser()` envía una petición sin sesión.                                                                                                                                                                                                                                                                                                       |

`requireUser(options?)` acepta `login`, otra ruta de este sitio para esa llamada. `logout(options?)` acepta `redirect` y `everywhere`:

| Opción       | Tipo      | Por defecto      | Descripción                                                                                                                                                                                                    |
| ------------ | --------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `redirect`   | `string`  | la página actual | Ruta de este sitio que se carga tras cerrar la sesión, como `"/"`. Debe empezar por una sola `/`: otra cosa rechaza con `TypeError` sin enviar nada.                                                           |
| `everywhere` | `boolean` | `false`          | Cierra también las sesiones del usuario en sus demás dispositivos (`scope=all`). Exige una sesión creada con `subject`: si no, el servidor rechaza (`409 SESSION_SUBJECT_REQUIRED`) y la sesión sigue abierta. |

`revokeSession(id, options?)` acepta `redirect` con el mismo significado, que sólo se usa si `id` es la sesión de este navegador.

## Valor devuelto

Un `AuthState`, compartido por toda la aplicación:

| Propiedad                     | Tipo                                  | Descripción                                                                                                                                                                                                                                                                          |
| ----------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `user`                        | `ReadonlySignal<MeekoUser \| null>`   | La proyección de `auth.user`, o `null` sin sesión o sin `auth.user`.                                                                                                                                                                                                                 |
| `loggedIn`                    | `ReadonlySignal<boolean>`             | Si hay sesión: con `auth.user`, `user !== null`; sin ella, `isAuthenticated` o la sesión de Meeko, la misma regla que `auth: "required"`.                                                                                                                                            |
| `pending`                     | `ReadonlySignal<boolean>`             | `true` mientras `logout()`, `logoutOthers()`, `sessions()`, `revokeSession()` o `refresh()` esperan al servidor.                                                                                                                                                                     |
| `csrfToken`                   | `ReadonlySignal<string \| undefined>` | El token CSRF de la sesión de Meeko, para el campo `_csrf` del formulario sin JavaScript; `undefined` sin sesión o con `sessions: false`.                                                                                                                                            |
| `logout(options?)`            | `Promise<void>`                       | `POST /_meeko/session/logout` con Origin y el token CSRF; vacía el estado, avisa a las demás pestañas y carga `redirect` o la página actual. Rechaza con un `ClientError` si el servidor la rechaza.                                                                                 |
| `refresh()`                   | `Promise<void>`                       | Vuelve a leer `GET /_meeko/session` y aplica el resultado.                                                                                                                                                                                                                           |
| `logoutOthers()`              | `Promise<number \| undefined>`        | `POST /_meeko/session/logout` con `scope=others`: cierra las demás sesiones del usuario y conserva ésta, sin recargar. Rota el ID y el token CSRF de esta sesión: `csrfToken` se actualiza y las demás pestañas lo leen. Resuelve cuántas cerró (`undefined` con `sessions: false`). |
| `sessions()`                  | `Promise<readonly AuthSession[]>`     | `GET /_meeko/session/devices`: las sesiones abiertas del usuario, de la actividad más reciente a la más antigua, con `current: true` en la de este navegador.                                                                                                                        |
| `revokeSession(id, options?)` | `Promise<boolean>`                    | `POST /_meeko/session/devices/revoke`: `true` si revocó la sesión, `false` si el `id` no es una sesión abierta del usuario (`404 SESSION_NOT_FOUND`; también si es de otro usuario). Con el `id` de este navegador actúa como `logout()`.                                            |

`getAuth()` devuelve una promesa de `{ loggedIn, user }`, el mismo estado de la petición. `requireUser()` devuelve el usuario, o redirige a `auth.loginPath` con `next`, la ruta y la consulta de la petición: `/login?next=%2Fpanel%3Ftab%3D2`.

## Ejemplos

### Cerrar sesión también sin JavaScript

El formulario envía `POST /_meeko/session/logout` con `_csrf` y `redirect`, y el servidor responde `303` a esa ruta. Con JavaScript, `on:submit` lo sustituye por `logout()`, que además avisa a las demás pestañas sin recargar la página que lo envía hasta terminar:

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

### Dispositivos y sesiones

Con sesiones creadas con `context.session.create(data, { subject })`, esta página lista los dispositivos del usuario, cierra uno, las demás sesiones o todas, y explica cada fallo. Los errores llevan el código estable del servidor (`SESSION_SUBJECT_REQUIRED`, `UNAUTHENTICATED`…), y `pending` desactiva los botones mientras el servidor responde:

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

### Proteger una página

`requireUser()` en el `<script server>` redirige a quien no tiene sesión y devuelve el usuario a quien la tiene:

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

Para un grupo de páginas, llámelo en un middleware de ruta de servidor:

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

### Autenticación propia

Con `sessions: false`, `auth.user` lee el usuario del proveedor que crean los servicios y `auth.logout` lo cierra:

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

### Iniciar sesión con `api.*`

Un inicio de sesión con `api.*`, `rpc.*` o `useForm` cambia el token CSRF; `useAuth()` lo detecta, lee la sesión y avisa a las demás pestañas. No hace falta llamar a `refresh()`, salvo con `sessions: false`, que no tiene token:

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

## Errores comunes

### Una redirección que no es una ruta de este sitio

```ts bad
const auth = useAuth()
const leave = () => auth.logout({ redirect: 'https://otro.example/adios' })
```

`logout()` rechaza con `TypeError: useAuth().logout(): redirect must be a path of this site, such as "/" or "/login"; got "https://otro.example/adios"` y no envía nada: la sesión sigue abierta. Use una ruta:

```ts good
import { useAuth } from '@meekojs/meeko/framework'

const auth = useAuth()
const leave = () => auth.logout({ redirect: '/adios' })
```

### Devolver algo que no es un objeto plano en `auth.user`

<!-- no-check -->

```ts bad
auth: { user: ({ session }) => session.current?.data.name ?? null }
```

La petición falla con `500` y `onError` recibe `TypeError: server/runtime.ts: auth.user must return a plain object with the public user (such as { name, role }) or null`. Devuelva un objeto:

<!-- no-check -->

```ts good
auth: { user: ({ session }) => (session.current ? { name: session.current.data.name } : null) }
```

### Devolver la sesión o una fila en `auth.user`

<!-- no-check -->

```ts bad
auth: { user: ({ session }) => session.current?.data ?? null }
```

Lo que devuelve `auth.user` llega a cada página y a `GET /_meeko/session`: los datos de la sesión (con `passwordHash`, un token del proveedor…) irían al navegador de todo el que tenga sesión. Con `defineServerRuntime`, TypeScript lo rechaza aunque no sea un literal, con `Type 'string' is not assignable to type '"auth.user: 'passwordHash' is not declared in MeekoUser"'`; si lo salta con `as` o `any`, la petición falla con `500` y `onError` recibe `TypeError: server/runtime.ts: auth.user returned the session itself…`. Construya un objeto nuevo con los campos públicos:

<!-- no-check -->

```ts good
auth: { user: ({ session }) => (session.current ? { name: session.current.data.name, role: session.current.data.role } : null) }
```

### `sessions: false` sin forma de saber quién es el usuario

<!-- no-check -->

```ts bad
export default defineServerRuntime(() => ({ sessions: false }))
```

Una página que lee `useAuth()` responde `500` y `onError` recibe `Error: useAuth() and getAuth() have no way to know the user: server/runtime.ts disables Meeko sessions (sessions: false) and declares neither isAuthenticated nor auth.user…`. Declare `isAuthenticated`, `auth.user` o ambas:

<!-- no-check -->

```ts good
export default defineServerRuntime(() => ({
	sessions: false,
	isAuthenticated: ({ cookies }) => cookies.has('provider-token'),
}))
```

### Cerrar en todos los dispositivos con una sesión sin `subject`

```ts bad
const auth = useAuth()
const leaveEverywhere = () => auth.logout({ everywhere: true })
```

Si la sesión se creó con `context.session.create(data)`, sin `subject`, Meeko no puede encontrar las demás sesiones del usuario. `logout({ everywhere: true })` y `logoutOthers()` rechazan con un `ClientError` `SESSION_SUBJECT_REQUIRED` (`409`), el servidor deja la sesión abierta (no cierra sólo la de este navegador sin avisar) y `meeko dev` imprime cómo crearla. Cree la sesión con `subject`:

<!-- no-check -->

```ts good
await context.session.create({ userId: user.id }, { subject: user.id })
```

### Un sitio estático

```text bad
meeko build --adapter static   # con useAuth() en app/components/UserMenu.meeko
```

El build y `meeko check` fallan con `MEEK143: El adaptador static genera un sitio sin servidor, pero la aplicación necesita uno: la sesión del usuario (useAuth, getAuth, requireUser): useAuth() en app/components/UserMenu.meeko…`. Un sitio estático no tiene sesión: use un adaptador con servidor.

```text good
meeko build --adapter node
```

## Notas

- **Qué llega al navegador.** Sólo lo que devuelve `auth.user`, copiado como JSON y escapado dentro de `<script>`. Construya siempre un objeto nuevo con los campos públicos. Con `defineServerRuntime`, los tipos rechazan cualquier campo que `MeekoUser` no declare, también en una variable, `session.current.data` o una promesa. En ejecución, devolver la sesión misma (su manejador, su registro o sus datos, también dentro de otro objeto) hace fallar la petición con `500` en desarrollo y en producción, y un campo con nombre de secreto (`password`, `hash`, `token`, `apiKey`…) con valor, o una proyección de más de 4 KiB, avisa una vez por campo con `console.warn` sin cambiar lo que se envía. Véase [Qué comprueba Meeko de la proyección](/docs/framework-auth-composable#qué-comprueba-meeko-de-la-proyección).
- **SSR e hidratación.** El servidor calcula el estado una vez por petición (también en `render: "stream"`, con o sin `earlyHead`) y lo envía en el estado de la página; la hidratación pinta lo mismo y no pide nada. Una página generada en el build (`render: "prerender"` o el shell de una página `client`) se pinta como anónima y el navegador lee la sesión al hidratar.
- **Caché.** Una página con `cache` cuyo render lee `useAuth()` o `getAuth()` con una sesión iniciada, o en una aplicación con `isAuthenticated` o `sessions: false`, se envía con `no-store` y no se guarda; sólo la versión anónima de las sesiones de Meeko se comparte.
- **Pestañas.** `logout()` y los cambios de sesión se avisan por `BroadcastChannel`: las demás pestañas ocultan el usuario, confirman con el servidor y vuelven a cargar los datos de su página, así que una página protegida redirige como diga el servidor.
- **Memoria.** Al cambiar de usuario, Meeko descarta los datos que un enlace precargó y los datos cargados de los componentes desmontados; `logout()` además carga de nuevo el documento, así que no queda nada de la sesión en memoria (estado, sockets, cachés).
- **Dispositivos.** `GET /_meeko/session/devices` y `POST /_meeko/session/devices/revoke` llaman a `listSessions()`, `revokeSession()` y a los demás métodos de `context.session` (véase [Sesiones de un usuario](/docs/framework-auth#sesiones-de-un-usuario)). Sin sesión, `401 UNAUTHENTICATED`; sin `subject`, `409 SESSION_SUBJECT_REQUIRED`; con un store que no indexa usuarios, `500 SESSION_SUBJECTS_UNSUPPORTED`; con `sessions: false`, `501 SESSIONS_DISABLED`. El `id` de otro usuario es un `404`, igual que uno que no existe.
- **Inactividad.** `GET /_meeko/session`, la lista y la revocación cargan la sesión como cualquier petición y anotan actividad (`idleMs`). Las lecturas que `useAuth()` hace por su cuenta nacen de eventos (la primera lectura de una página generada en el build, un cambio del token CSRF, el aviso de otra pestaña), nunca de un temporizador, sondeo ni del foco de la ventana: una pestaña inactiva no mantiene viva la sesión.
- **Seguridad.** `POST /_meeko/session/logout` exige un `Origin` permitido, rechaza `Sec-Fetch-Site: cross-site` y, con sesión de Meeko, el token CSRF (cabecera `x-meeko-csrf` o campo `_csrf`); revoca toda la familia de la sesión, también en las demás instancias. `GET /_meeko/session` es `no-store`, `Vary: Cookie` y `Cross-Origin-Resource-Policy: same-origin`.
