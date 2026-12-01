# La sesión en los componentes: `useAuth`

Esta guía desarrolla [Autenticación y sesiones](framework-auth.md). La referencia completa está en [`useAuth`](/docs/reference/useauth).

Desde `1.15`, `useAuth()` da a los componentes el estado de la sesión del usuario y las acciones habituales: saber si hay sesión, mostrar quién es, cerrarla y volver a leerla. En el servidor, `getAuth()` y `requireUser()` leen el mismo estado. Funciona con las sesiones de Meeko y con una autenticación propia (`sessions: false` con `isAuthenticated`).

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

| Pieza                         | Dónde                                              | Qué hace                                                                                      |
| ----------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `useAuth()`                   | script de un componente (autoimportado en `app/`)  | `user`, `loggedIn`, `pending`, `csrfToken`, `logout(options?)` y `refresh()`.                 |
| `getAuth()`                   | `<script server>`, `load`, middleware, API y RPC   | `{ loggedIn, user }` de la petición en curso.                                                 |
| `requireUser(options?)`       | `<script server>` y middleware de ruta de servidor | Devuelve el usuario o redirige a la página de inicio de sesión con `next`.                    |
| `auth` de `server/runtime.ts` | servidor                                           | `user` (la proyección pública), `logout` (un proveedor propio) y `loginPath`.                 |
| `GET /_meeko/session`         | endpoint propio de Meeko                           | `{ loggedIn, user }` de la petición, en JSON, con `no-store`.                                 |
| `POST /_meeko/session/logout` | endpoint propio de Meeko                           | Cierra la sesión con las comprobaciones de una mutación autenticada; también como formulario. |

## Qué llega al navegador

Los datos de la sesión pueden tener secretos (un hash, un token del proveedor, permisos internos), así que **nunca salen del servidor por defecto**. Sin `auth.user`, `useAuth().user` es siempre `null` y sólo `loggedIn` llega al navegador: basta para mostrar «Entrar» o «Salir» y es lo que necesita una aplicación sin `server/runtime.ts`.

Para mostrar el nombre o el rol, la aplicación declara en `server/runtime.ts` una proyección pública, `auth.user`, que recibe el contexto de la petición y devuelve un objeto JSON plano o `null`:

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

Reglas de la proyección:

- **Sólo se llama si la petición está autenticada**: con `isAuthenticated` declarado, si devuelve `true`; si no, si hay una sesión de Meeko. Con `sessions: false` y sin `isAuthenticated`, se llama siempre: es el único juez.
- **Con `auth.user`, `loggedIn` es `user !== null`.** Sin ella, `loggedIn` sigue la regla de `auth: "required"`: `isAuthenticated` o la sesión de Meeko.
- **Una vez por petición.** El layout, la página, `getAuth()` y `requireUser()` comparten el resultado, también en las llamadas locales de `api.*` y `rpc.*` del SSR.
- **Un objeto plano o `null`.** Otra cosa (un texto, una instancia de una clase, un array) hace fallar la petición con `TypeError: server/runtime.ts: auth.user must return a plain object with the public user (such as { name, role }) or null`. El navegador recibe una copia JSON: sin getters, prototipos ni valores que JSON no lleva.

> [!CAUTION]
> TypeScript acepta un objeto con campos de más: `user: ({ session }) => session.current?.data ?? null` compila aunque `MeekoUser` sólo tenga `name` y `role`, y enviaría `passwordHash` a todo el que tenga sesión. Construya siempre un objeto nuevo con los campos públicos.

### Tipos del usuario: `MeekoUser`

`MeekoUser` se declara una vez, como `MeekoSession`, con una aumentación de `@meekojs/meeko/server` en un `.d.ts` de `server/` (o en `server/runtime.ts`). Tipa lo que devuelve `auth.user` y `useAuth().user` en todos los componentes; `meeko check` y el editor la ven en `app/` y en `server/`:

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

Sin declaración, el usuario es `unknown`, como los datos de la sesión sin `MeekoSession`. El tipo resultante se llama `AuthUser` (en `@meekojs/meeko/framework` y `@meekojs/meeko/server`). Como `MeekoSession`, el tipo no valida en ejecución.

## Mostrar el usuario: SSR e hidratación

El servidor calcula el estado de la petición la primera vez que algo lo lee y lo guarda en el estado de la página (`useState`), que viaja en el payload de hidratación escapado para `<script>`. La hidratación pinta exactamente lo mismo que el servidor y no pide nada. Una página que no lee el estado no lo calcula ni lo envía.

Si `isAuthenticated` o `auth.user` son asíncronas, el render espera su resultado antes del HTML, como un `await` de datos; en `render: "stream"`, también antes del primer byte del cuerpo de la página, y con `earlyHead`, después de la cabecera que ya salió. Con `earlyHead`, la respuesta ya está bloqueada cuando se calcula el estado: si su proveedor renueva un token y escribe una cookie ahí, falla con `RESPONSE_LOCKED`; renuévelo en un middleware.

Después, el estado se mantiene al día sin código de la aplicación:

- **Cada navegación** trae el estado de su petición en el payload, si la página nueva lo lee.
- **Un inicio o un cierre de sesión con `api.*`, `rpc.*` o `useForm`** cambia el token CSRF de la página; `useAuth()` lo detecta, pide `GET /_meeko/session` una vez y avisa a las demás pestañas. Con `sessions: false` no hay token: llame a `refresh()` tras iniciar sesión.
- **Otra pestaña** inicia o cierra sesión (véase [Varias pestañas](#varias-pestañas)).

`refresh()` lee el estado cuando la aplicación sabe que cambió por otra vía. Mientras espera, `pending` es `true`.

## Cerrar la sesión

`logout()` envía `POST /_meeko/session/logout` con Origin y el token CSRF, vacía el estado, avisa a las demás pestañas y carga de nuevo el documento: `options.redirect`, una ruta de este sitio, o la página actual. La carga completa es deliberada: no queda en memoria nada de la sesión anterior (el estado de `useState`, los datos cargados, los sockets abiertos con la sesión revocada). Si el servidor la rechaza, rechaza con un `ClientError` y el estado no cambia.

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

Sin JavaScript, el navegador envía el formulario (`application/x-www-form-urlencoded`) y el servidor responde `303` a `redirect`, que debe ser una ruta de este sitio; `//otro.example`, una URL de otro origen o `javascript:` llevan a `/`.

El endpoint aplica las comprobaciones de una mutación autenticada:

- **Origin y Fetch Metadata.** Un `Origin` ausente o de otro sitio, o `Sec-Fetch-Site: cross-site` o `same-site` fuera de `allowedOrigins`, responden `403 INVALID_ORIGIN` antes de leer la sesión.
- **CSRF.** Con una sesión de Meeko, el token de `x-meeko-csrf` (lo envía `logout()`) o del campo `_csrf` (el formulario) debe ser el de la sesión; si no, `403 INVALID_CSRF` y la sesión sigue abierta.
- **Revocación.** Revoca toda la familia de la sesión, también en las demás instancias (véase [Revocación durante una petición](framework-auth.md#revocación-durante-una-petición)), y vacía la cookie. Sin sesión, responde igual: un botón de una pestaña antigua no falla.
- **Respuesta.** `logout()` pide JSON y recibe `{ loggedIn: false, user: null }`; el formulario recibe el `303`. Ambas llevan `Cache-Control: no-store`, las cookies que escribió la petición y el token CSRF vacío.
- **Otras.** `415` para un cuerpo que no es un formulario, `413` para uno de más de 2 KiB, `405` para otro método y `400 INVALID_LOGOUT_SCOPE` para un campo `scope` que no es `current`.

No hay `rateLimit`: el endpoint sólo cierra la sesión de quien lo llama, exige su token CSRF y Origin, y cuesta una escritura en el store.

## En el servidor: `getAuth()` y `requireUser()`

`getAuth()` devuelve una promesa de `{ loggedIn, user }`, el mismo estado que pinta `useAuth()` en esa petición. Sirve en el `<script server>` y el `load` de una página, en el middleware de ruta de servidor y en los handlers de API y RPC.

`requireUser()` exige una sesión en una página: sin ella, redirige a `auth.loginPath` (`/login` por defecto) con `next`, la ruta y la consulta de la petición; con ella, devuelve el usuario de `auth.user` (o `null` si no la declara). Se llama en el código de nivel superior del `<script server>` o en un middleware de ruta de servidor, como `redirect()`; en una navegación, el navegador sigue la misma redirección.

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

`next` es siempre una ruta de este sitio, pero llega a la página de inicio de sesión como texto: compruébelo antes de navegar a él tras iniciar sesión, para no abrir una redirección a otro sitio:

```ts
const next = typeof search.next === 'string' && search.next.startsWith('/') && !search.next.startsWith('//') && !search.next.includes('\\') ? search.next : '/'
```

## Autenticación propia

Con `sessions: false`, `isAuthenticated` decide `loggedIn`, `auth.user` lee el usuario del proveedor que crean los servicios y `auth.logout` lo cierra; lo que escriben en `context.cookies` llega a la respuesta:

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
		logout: async ({ services }) => {
			await services.supabase.auth.signOut()
		},
	},
}))
```

- Sin sesión de Meeko no hay token CSRF: `POST /_meeko/session/logout` se protege con Origin, Fetch Metadata y `SameSite=Lax`, como cualquier mutación con `sessions: false`.
- Sin `auth.logout`, `logout()` responde `500` y `onError` recibe un error que lo explica.
- Sin `isAuthenticated` ni `auth.user`, `useAuth()` no puede saber quién es el usuario: la página falla con `500` y un error que lo explica, como `auth: "required"`.
- Con sesiones de Meeko, `auth.logout` también se ejecuta, antes de revocar la sesión (que se revoca aunque falle), por ejemplo para cerrar la sesión de un proveedor OAuth.
- Un inicio de sesión con el proveedor no cambia ningún token de Meeko: llame a `refresh()` después, o navegue.

## Varias pestañas

Las pestañas de un mismo origen comparten la cookie, así que comparten la sesión. `useAuth()` las mantiene de acuerdo con un `BroadcastChannel`:

- **Cierre de sesión.** La pestaña que llama a `logout()` avisa a las demás, que ocultan el usuario al instante, confirman con `GET /_meeko/session` (que también les da el token CSRF nuevo) y vuelven a cargar los datos de su página, como `useRoute().refresh()`: una página protegida por un middleware de servidor redirige a la de inicio de sesión.
- **Inicio de sesión o cambio de usuario.** La pestaña donde cambia el estado (por `api.*`, `refresh()`, una navegación o la carga de un documento tras un formulario) avisa a las demás, que nunca toman el estado del mensaje: lo piden al servidor y, si cambió el usuario, vuelven a cargar los datos de su página.
- **Memoria.** Al cambiar de usuario, cada pestaña descarta los datos que un enlace precargó (`data-meeko-prefetch="data"`) y los datos cargados de los componentes desmontados, para que una navegación atrás no muestre lo del usuario anterior.

Una pestaña empieza a escuchar en cuanto su documento lleva el estado (alguna página o layout lo leyó en el SSR) o un componente llama a `useAuth()`. Sin `BroadcastChannel` (navegadores anteriores a 2022), cada pestaña se actualiza en su siguiente navegación.

## Caché y páginas generadas en el build

Una respuesta que muestra al usuario de su petición no se puede compartir:

- **`cache` en una página.** Si su render lee `useAuth()`, `getAuth()` o `requireUser()` con una sesión iniciada, o en una aplicación con `isAuthenticated` o `sessions: false` (donde el estado depende de cookies que Meeko no conoce), la respuesta sale con `no-store`, sin `ETag` ni copia en `cache.memory`; en `meeko dev`, un aviso lo dice. Sólo la versión anónima de las sesiones de Meeko se comparte, porque una petición con la cookie de sesión nunca se sirve desde la caché.
- **`GET /_meeko/session`** sale con `Cache-Control: no-store`, `Vary: Cookie`, `X-Content-Type-Options: nosniff` y `Cross-Origin-Resource-Policy: same-origin`. Otra web no puede leerlo (no hay CORS) y una petición que el navegador marca `cross-site` o `same-site` recibe `403`, así que el tamaño de la respuesta tampoco delata si su visitante tiene sesión aquí.
- **Páginas generadas en el build** (`render: "prerender"`, el shell de una página `client` y `404.html`) no tienen una petición con usuario: se pintan como anónimas, con un estado marcado que hace que el navegador lea la sesión al hidratar, y el build avisa de cada una. Use `render: "ssr"` en las páginas que muestran al usuario.
- **El adaptador `static`** no tiene servidor: `meeko build --adapter static` y `meeko check` rechazan `useAuth()`, `getAuth()` y `requireUser()` en `app/` con `MEEK143`.

## Límites

- `logout()` cierra la sesión del navegador que la llama. Cerrar las sesiones de todos los dispositivos (`logout({ everywhere: true })`) llegará con la revocación de todas las sesiones del usuario; el campo `scope` del endpoint ya lo reserva.
- El estado de un `BroadcastChannel` no cruza navegadores ni dispositivos: otro dispositivo se entera en su siguiente petición, cuando la sesión revocada ya no vale.
- `useAuth()` no sabe de permisos: la proyección puede llevar el rol, pero cada API, RPC y página debe comprobarlo en el servidor (`authorize`, `requireUser()`); el estado del navegador sólo decide qué se muestra.
