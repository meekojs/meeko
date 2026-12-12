# La sesión en los componentes: `useAuth`

Esta guía desarrolla [Autenticación y sesiones](framework-auth.md). La referencia completa está en [`useAuth`](/docs/reference/useauth).

Desde `1.15`, `useAuth()` da a los componentes el estado de la sesión del usuario y las acciones habituales: saber si hay sesión, mostrar quién es, cerrarla (también en los demás dispositivos) y volver a leerla. En el servidor, `getAuth()` y `requireUser()` leen el mismo estado. Funciona con las sesiones de Meeko y con una autenticación propia (`sessions: false` con `isAuthenticated`).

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

| Pieza                                 | Dónde                                              | Qué hace                                                                                                                             |
| ------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `useAuth()`                           | script de un componente (autoimportado en `app/`)  | `user`, `loggedIn`, `pending`, `csrfToken`, `logout(options?)`, `refresh()`, `logoutOthers()`, `sessions()` y `revokeSession(id)`.   |
| `getAuth()`                           | `<script server>`, `load`, middleware, API y RPC   | `{ loggedIn, user }` de la petición en curso.                                                                                        |
| `requireUser(options?)`               | `<script server>` y middleware de ruta de servidor | Devuelve el usuario o redirige a la página de inicio de sesión con `next`.                                                           |
| `auth` de `server/runtime.ts`         | servidor                                           | `user` (la proyección pública), `logout` y `logoutScopes` (un proveedor propio) y `loginPath`.                                       |
| `GET /_meeko/session`                 | endpoint propio de Meeko                           | `{ loggedIn, user }` de la petición, en JSON, con `no-store`.                                                                        |
| `POST /_meeko/session/logout`         | endpoint propio de Meeko                           | Cierra la sesión (`scope`: `current`, `others` o `all`) con las comprobaciones de una mutación autenticada; también como formulario. |
| `GET /_meeko/session/devices`         | endpoint propio de Meeko                           | Las sesiones abiertas del usuario (`SessionInfo[]`), en JSON, con `no-store`.                                                        |
| `POST /_meeko/session/devices/revoke` | endpoint propio de Meeko                           | Revoca una de ellas por su `id`; también como formulario.                                                                            |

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
> Lo que devuelve `auth.user` viaja en el HTML de cada página y en `GET /_meeko/session`. Construya siempre un objeto nuevo con los campos públicos: `session.current.data`, una fila de la base de datos o un `...spread` de cualquiera de ellos envían a todo el que tenga sesión lo que no deberían.

### Qué comprueba Meeko de la proyección

TypeScript, por sí solo, acepta un objeto con campos de más cuando no es un literal: `user: ({ session }) => session.current?.data ?? null` compilaría aunque `MeekoUser` sólo tenga `name` y `role`, y enviaría `passwordHash`. Por eso Meeko comprueba la proyección tres veces, de la más a la menos estricta:

1. **Los tipos rechazan los campos de más.** Con `defineServerRuntime`, el valor que devuelve `auth.user` no puede tener campos que `MeekoUser` no declare: ni en un literal ni en una variable, `session.current.data`, una fila, un `...spread`, una rama de un condicional o una promesa (`async`, `Promise.resolve(fila)`), y a cualquier profundidad, también en los elementos de un array. `null` y `undefined` pasan; un campo que falta o es de otro tipo falla como siempre. El error nombra el campo:

   ```text
   Type 'string' is not assignable to type '"auth.user: 'passwordHash' is not declared in MeekoUser"'.
   ```

   Si el valor es la sesión entera, TypeScript puede empezar por un campo que falta (`Property 'name' is missing…`): en los dos casos, construya el objeto campo a campo. **Sin declarar `MeekoUser`, `auth.user` sólo puede devolver `null` o `undefined`**: no hay un usuario público que describir, y aceptar «cualquier objeto» dejaría pasar exactamente el error que esto evita. Un objeto con cualquier campo falla con `auth.user: declare MeekoUser in server/types/user.d.ts before returning 'name'`. La comprobación vive en el tipo de `defineServerRuntime`; una definición anotada a mano con `ServerRuntime`, un `as` o un `any` la saltan, y por eso hay más.

2. **En ejecución, la sesión misma se rechaza.** Si la proyección **es** `session.current.data`, el registro `session.current` o el manejador `session`, o los contiene (por referencia, hasta 8 niveles), la petición falla con `500` y `onError` recibe `TypeError: server/runtime.ts: auth.user returned the session itself (in user.profile), which sends everything it holds to the browser…`. Es igual en desarrollo y en producción: el navegador no recibe nada y el informe nunca incluye los datos. Es la única regla que rechaza, porque aquí no hay duda: un objeto que es la sesión no puede ser un usuario público. Si los datos de su sesión son de verdad sólo los campos públicos, devuélvalos igualmente en un objeto nuevo (`{ name: data.name, role: data.role }`): así añadir después un campo secreto a la sesión no lo publica sin que nadie lo decida.
3. **En ejecución, el resto avisa sin tocar nada.** Una vez por campo y por proceso, con `console.warn`, **en desarrollo y en producción por igual** (lo que ve en `meeko dev` es lo que corre en producción), Meeko avisa de:
   - un campo, a cualquier profundidad, con nombre de secreto —`password`, `passwd`, `passphrase`, `secret`, `hash`, `salt`, `token`, `jwt`, `credential`, `csrf`, `otp`, `totp`, o `key` tras `api`, `private`, `secret`, `signing`, `access` o `encryption`, en cualquier mayúscula y separador (`passwordHash`, `refresh_token`, `X-Secret`, `apiKey`)—, cuando su valor es un texto no vacío, un objeto o un array. `hasPassword: true`, `tokenCount: 3` o un texto vacío no avisan;
   - una proyección de más de 4 KiB de JSON: un usuario público son unos pocos campos, no un registro.

   El aviso nombra la ruta (`user.passwordHash`), nunca el valor. **Meeko nunca elimina ni cambia un campo** de lo que devuelve: modificar en silencio la proyección según el modo haría que el navegador recibiera datos distintos de los que usted escribió, y ocultaría el fallo en lugar de mostrarlo. Un nombre es una heurística (`gravatarHash` es público): si el dato lo es, ignore el aviso. Una copia con otros nombres, o un secreto dentro de un campo de nombre inocente, el servidor no puede saberlo: lo cubren los tipos de `MeekoUser` y la revisión del código.

No hay una opción para desactivar el rechazo: copiar los campos públicos a un objeto nuevo es siempre posible y es el gesto explícito que la regla pide.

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

Sin declaración, el usuario es `unknown`, como los datos de la sesión sin `MeekoSession`, y `auth.user` sólo puede devolver `null` (véase [Qué comprueba Meeko de la proyección](#qué-comprueba-meeko-de-la-proyección)). El tipo resultante se llama `AuthUser` (en `@meekojs/meeko/framework` y `@meekojs/meeko/server`). Como `MeekoSession`, el tipo no valida en ejecución: de ello se ocupan las comprobaciones de la proyección.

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
- **Respuesta.** `logout()` pide JSON y recibe `{ loggedIn: false, user: null }` (con `revoked`, cuántas sesiones cerró, si el alcance es `all`); `logoutOthers()` recibe `{ revoked }`; el formulario recibe el `303`. Ambas llevan `Cache-Control: no-store`, las cookies que escribió la petición y el token CSRF vacío.
- **Alcance.** El campo `scope` es `current` (por defecto), `others` o `all`: véase [Dispositivos y sesiones](#dispositivos-y-sesiones). Otro valor es `400 INVALID_LOGOUT_SCOPE`.
- **Otras.** `415` para un cuerpo que no es un formulario, `413` para uno de más de 2 KiB y `405` para otro método.

No hay `rateLimit`: el endpoint sólo cierra la sesión de quien lo llama, exige su token CSRF y Origin, y cuesta una escritura en el store.

## Dispositivos y sesiones

Un usuario suele tener varias sesiones a la vez: el portátil, el móvil, un navegador olvidado en otro equipo. Desde `1.15`, `useAuth()` las lista, cierra una por una o todas a la vez, sobre lo que ya ofrecen [las sesiones de un usuario](framework-auth.md#sesiones-de-un-usuario) en el servidor (`context.session.listSessions()`, `revokeOthers()`, `revokeAll()` y `revokeSession()`): los endpoints de este apartado no duplican esa lógica, la llaman.

**Requisito.** Meeko sabe qué sesiones son del mismo usuario sólo si la sesión se creó con `subject`, y con un store que lo indexe (`MemorySessionStore`, `RedisSessionStore` o `SqlSessionStore` con un driver que lo implemente):

```ts
// server/api/auth/login.post.ts (fragmento)
await context.session.create({ userId: user.id, name: user.name, role: user.role }, { subject: user.id })
```

Una sesión creada sin `subject` (también la que se abrió antes de que la aplicación empezara a usarlo) no se puede relacionar con las demás.

| Acción                         | Alcance (`scope`) | Qué cierra                                                                      | En este navegador                                                                   |
| ------------------------------ | ----------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `logout()`                     | `current`         | Sólo la sesión de este navegador.                                               | Estado vacío, aviso a las pestañas y carga del documento.                           |
| `logout({ everywhere: true })` | `all`             | Todas las sesiones del usuario, también la de este navegador (`revokeAll()`).   | Igual que `logout()`.                                                               |
| `logoutOthers()`               | `others`          | Todas salvo la de este navegador (`revokeOthers()`).                            | Sigue con sesión, sin recargar; el ID y el token CSRF rotan y las pestañas lo leen. |
| `sessions()`                   | —                 | No cierra nada: lista las sesiones del usuario (`GET /_meeko/session/devices`). | Sin cambios.                                                                        |
| `revokeSession(id, options?)`  | —                 | Una sesión por su `id` (`POST /_meeko/session/devices/revoke`).                 | Sin cambios; si es la de este navegador, actúa como `logout()`.                     |

`logout({ everywhere: true })` es una opción de `logout()` porque tiene su mismo efecto aquí: la sesión termina, el estado se vacía y el documento se vuelve a cargar. `logoutOthers()` es un método aparte porque es otra cosa: nada se vacía ni se recarga, y devuelve cuántas sesiones cerró (`Promise<number | undefined>`). Con una sola función y dos opciones excluyentes, TypeScript no podría distinguir qué devuelve cada combinación, y un `logout({ others: true })` leído de pasada parecería cerrar esta sesión. Úselo tras cambiar la contraseña:

```ts
const closed = await auth.logoutOthers() // Promise<number | undefined>
```

`logoutOthers()` rota el ID y el token CSRF de la sesión que se conserva, para que una copia robada de su cookie tampoco sobreviva. La respuesta trae la cookie y el token nuevos; esta pestaña actualiza `csrfToken` y la etiqueta `meeko-csrf-token`, y avisa a las demás pestañas del navegador, que leen `GET /_meeko/session` una vez para tener el mismo token (el aviso no se reenvía: no hay rebotes). Si otra pestaña pidiera una mutación entre el cambio y su lectura, recibiría `403 INVALID_CSRF` una vez; `refresh()` lo arregla. Después de `logout({ everywhere: true })`, las demás pestañas del navegador se comportan como con `logout()`: ocultan el usuario, confirman con el servidor y vuelven a cargar los datos de su página.

El formulario sin JavaScript de `POST /_meeko/session/logout` acepta el mismo campo `scope` (`current`, `others` o `all`) junto a `_csrf` y `redirect`, y responde `303`:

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

Para revocar una sesión concreta, `POST /_meeko/session/devices/revoke` recibe `id`, `_csrf` y `redirect` del mismo modo.

### Qué responde cuando no se puede cumplir

El servidor nunca cierra menos de lo que se pidió sin decirlo: comprueba todo antes de cambiar nada, y un `others`, un `all` o una operación de dispositivos que no puede cumplirse responde un error con un código estable (`ClientError.code` en el navegador, `{ code, status }` en el JSON) y deja la sesión como estaba.

| Situación                                                                         | Respuesta                                                                                                                                                                                      |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sin sesión y `others`, `sessions()` o `revokeSession()`                           | `401 UNAUTHENTICATED`. `logout({ everywhere: true })` sin sesión sólo vacía la cookie y responde `200`, como `logout()`: el botón puede ser de una pestaña antigua.                            |
| Sesión creada sin `subject` (`all`, `others`, lista y revocación)                 | `409 SESSION_SUBJECT_REQUIRED`: nada cambia y, en el servidor, un aviso explica cómo crear la sesión. La aplicación puede capturarlo y ofrecer `logout()`.                                     |
| Store sin `listSubject` y `revokeSubject`                                         | `500 SESSION_SUBJECTS_UNSUPPORTED`: es un error de configuración; `onError` recibe el mensaje con los stores que lo admiten. `logout()` y su alcance `current` siguen funcionando.             |
| `sessions: false`, `others`/`all` con `auth.logout` que no declara `logoutScopes` | `400 LOGOUT_SCOPE_UNSUPPORTED`: con una autenticación propia sólo `auth.logout` puede cerrar las demás sesiones, y no se sabe si lo hace. Véase [Autenticación propia](#autenticación-propia). |
| `sessions: false`, lista y revocación de dispositivos                             | `501 SESSIONS_DISABLED`: los dispositivos son de las sesiones de Meeko.                                                                                                                        |
| `id` que no es una sesión abierta del usuario                                     | `404 SESSION_NOT_FOUND`: lo mismo si no existe, si ya se cerró, si está mal formado o si es de otro usuario, para no revelar cuáles existen. `revokeSession()` resuelve `false`.               |
| `id` ausente                                                                      | `400 INVALID_SESSION_ID`.                                                                                                                                                                      |
| `scope` desconocido                                                               | `400 INVALID_LOGOUT_SCOPE`.                                                                                                                                                                    |

Si `sessions()` recibe `401`, la sesión terminó en otro lugar: además de rechazar, `useAuth()` lee `GET /_meeko/session` y el estado pasa a «sin sesión».

### Los endpoints de dispositivos

- **`GET /_meeko/session/devices`** devuelve un array JSON de `SessionInfo` (`id`, `createdAt`, `signedInAt`, `lastSeenAt`, `expiresAt`, `userAgent?` y `current`), de la actividad más reciente a la más antigua. Lleva las mismas guardas que `GET /_meeko/session`: `Cache-Control: no-store`, `Vary: Cookie`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin` y `403 INVALID_ORIGIN` para una petición que el navegador marca `cross-site` o `same-site`. El `id` es el identificador público de `SessionInfo`: no es el de la cookie ni el token CSRF, y no sirve para autenticarse.
- **`POST /_meeko/session/devices/revoke`** pasa por las comprobaciones de `logout` (Origin, Fetch Metadata y token CSRF) y recibe `id`. Sólo busca entre las sesiones del propio usuario, así que el `id` de otro usuario nunca coincide. Si el `id` es el de la sesión de la petición, se comporta como `logout`: se ejecuta `auth.logout` con `scope: "current"`, se revoca la familia y se vacía la cookie; la respuesta es `{ revoked: true, current: true }` y `revokeSession()` carga `redirect` o la página actual. Con otra sesión, `{ revoked: true, current: false }`, sin tocar la cookie ni el token.

### Una página completa

Con la sesión creada con `subject` y `MeekoUser` declarado con `name` (véase [Tipos del usuario](#tipos-del-usuario-meekouser)), esta página lista los dispositivos, cierra uno, las demás sesiones o todas, y explica cada fallo:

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

`pending` vale `true` mientras cualquiera de las acciones espera al servidor: los botones se desactivan solos. La página lista los dispositivos al montarse, en el navegador (sólo allí existe `sessions()`), y `lastSeenAt` es la última actividad que el servidor anotó, como mucho una vez por minuto.

### Actividad e inactividad

Con `idleMs` en el `SessionManager` (o en `create(data, { idleMs })`) y un store con `touch`, una sesión sin actividad se cierra. Qué cuenta como actividad:

- **Toda petición que carga la sesión.** Cada una anota `lastSeenAt` como mucho una vez por intervalo (`min(idleMs / 10, 1 minuto)`, o un minuto en una sesión con `subject` sin `idleMs`): una navegación, un `api.*`, `GET /_meeko/session` y `GET /_meeko/session/devices`, que son lecturas que pide la propia página del usuario, y también `POST /_meeko/session/devices/revoke` y `logout`. Una sesión inactiva más allá de `idleMs` se cierra al cargarse: `GET /_meeko/session` responde entonces `loggedIn: false`.
- **Lo que `useAuth()` lee por su cuenta no mantiene viva una sesión inactiva.** Sus lecturas automáticas tienen un origen en un evento, nunca en un temporizador: la primera lectura de un documento sin estado (generado en el build), el cambio del token CSRF por un inicio o cierre de sesión con `api.*`, y los avisos de otras pestañas (`BroadcastChannel`), que a su vez nacen de la acción de un usuario. No hay `setInterval`, sondeo ni escucha de foco, visibilidad o conexión: una pestaña que nadie toca no hace ninguna petición, así que una sesión inactiva caduca aunque la pestaña siga abierta.

## En el servidor: `getAuth()` y `requireUser()`

`getAuth()` devuelve una promesa de `{ loggedIn, user }`, el mismo estado que pinta `useAuth()` en esa petición. Sirve en el `<script server>` y el `load` de una página, en el middleware de ruta de servidor y en los handlers de API y RPC.

`requireUser()` exige una sesión en una página: sin ella, redirige a `auth.loginPath` (`/login` por defecto) con `next`, la ruta y la consulta de la petición, salvo que la página actual sea ya la de inicio de sesión, que nunca pide volver a sí misma; con ella, devuelve el usuario de `auth.user` (o `null` si no la declara). Sólo funciona en el código de nivel superior del `<script server>` y en un middleware de ruta de servidor, como `redirect()`; en una navegación, el navegador sigue la misma redirección. En un handler de API o RPC, en un `load` o en un componente lanza `MEEK073`: ahí usa `getAuth()` y responde `401` o `403` tú mismo.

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
		logout: async ({ services }, { scope }) => {
			// `signOut` acepta el alcance de Supabase: `local` es sólo esta sesión.
			await services.supabase.auth.signOut({ scope: scope === 'current' ? 'local' : scope === 'others' ? 'others' : 'global' })
		},
		logoutScopes: ['others', 'all'],
	},
}))
```

- Sin sesión de Meeko no hay token CSRF: `POST /_meeko/session/logout` se protege con Origin, Fetch Metadata y `SameSite=Lax`, como cualquier mutación con `sessions: false`.
- Sin `auth.logout`, `logout()` responde `500` y `onError` recibe un error que lo explica.
- `auth.logout(context, { scope })` recibe qué cerrar: `"current"` (la sesión de este navegador, lo de siempre; un hook que sólo recibe `context` sigue valiendo), `"all"` (`logout({ everywhere: true })`) u `"others"` (`logoutOthers()`: todas menos la de este navegador, que debe seguir abierta). Con `sessions: false`, Meeko no puede saber si su hook cierra las demás sesiones del usuario en el proveedor, así que sólo le pasa `"others"` y `"all"` si los declara en `auth.logoutScopes`; si no, responde `400 LOGOUT_SCOPE_UNSUPPORTED` y no llama al hook, antes que cerrar sólo la sesión de este navegador sin avisar. Con `logoutScopes`, `logoutOthers()` resuelve `undefined`: el proveedor no informa de cuántas cerró.
- Con sesiones de Meeko, Meeko revoca por sí misma las sesiones del usuario y llama a `auth.logout` con `"all"` siempre (cierra también al proveedor, como con `"current"`) y con `"others"` sólo si lo declara: un hook que ignora el alcance cerraría la sesión que debe seguir abierta.
- Sin `isAuthenticated` ni `auth.user`, `useAuth()` no puede saber quién es el usuario: la página falla con `500` y un error que lo explica, como `auth: "required"`.
- Con sesiones de Meeko, `auth.logout` también se ejecuta, antes de revocar la sesión (que se revoca aunque falle), por ejemplo para cerrar la sesión de un proveedor OAuth.
- Un inicio de sesión con el proveedor no cambia ningún token de Meeko: llame a `refresh()` después, o navegue.

## Varias pestañas

Las pestañas de un mismo origen comparten la cookie, así que comparten la sesión. `useAuth()` las mantiene de acuerdo con un `BroadcastChannel`:

- **Cierre de sesión.** La pestaña que llama a `logout()` avisa a las demás, que ocultan el usuario al instante, confirman con `GET /_meeko/session` (que también les da el token CSRF nuevo) y vuelven a cargar los datos de su página, como `useRoute().refresh()`: una página protegida por un middleware de servidor redirige a la de inicio de sesión.
- **Inicio de sesión o cambio de usuario.** La pestaña donde cambia el estado (por `api.*`, `refresh()`, una navegación o la carga de un documento tras un formulario) avisa a las demás, que nunca toman el estado del mensaje: lo piden al servidor y, si cambió el usuario, vuelven a cargar los datos de su página.
- **Cierre de las demás sesiones.** `logoutOthers()` no cambia al usuario, pero rota el token CSRF de la sesión: la pestaña que lo llama lo adopta de la respuesta y avisa a las demás, que lo leen con un `GET /_meeko/session` y siguen con sesión, sin recargar nada. `logout({ everywhere: true })` es un cierre de sesión como `logout()` para las pestañas del navegador.
- **Memoria.** Al cambiar de usuario, cada pestaña descarta los datos que un enlace precargó (`data-meeko-prefetch="data"`) y los datos cargados de los componentes desmontados, para que una navegación atrás no muestre lo del usuario anterior.

Una pestaña empieza a escuchar en cuanto su documento lleva el estado (alguna página o layout lo leyó en el SSR) o un componente llama a `useAuth()`. Sin `BroadcastChannel` (navegadores anteriores a 2022), cada pestaña se actualiza en su siguiente navegación.

## Caché y páginas generadas en el build

Una respuesta que muestra al usuario de su petición no se puede compartir:

- **`cache` en una página.** Si su render lee `useAuth()`, `getAuth()` o `requireUser()` con una sesión iniciada, o en una aplicación con `isAuthenticated` o `sessions: false` (donde el estado depende de cookies que Meeko no conoce), la respuesta sale con `no-store`, sin `ETag` ni copia en `cache.memory`; en `meeko dev`, un aviso lo dice. Sólo la versión anónima de las sesiones de Meeko se comparte, porque una petición con la cookie de sesión nunca se sirve desde la caché.
- **`GET /_meeko/session`** sale con `Cache-Control: no-store`, `Vary: Cookie`, `X-Content-Type-Options: nosniff` y `Cross-Origin-Resource-Policy: same-origin`. Otra web no puede leerlo (no hay CORS) y una petición que el navegador marca `cross-site` o `same-site` recibe `403`, así que el tamaño de la respuesta tampoco delata si su visitante tiene sesión aquí.
- **Páginas generadas en el build** (`render: "prerender"`, el shell de una página `client` y `404.html`) no tienen una petición con usuario: se pintan como anónimas, con un estado marcado que hace que el navegador lea la sesión al hidratar, y el build avisa de cada una. Use `render: "ssr"` en las páginas que muestran al usuario.
- **El adaptador `static`** no tiene servidor: `meeko build --adapter static` y `meeko check` rechazan `useAuth()`, `getAuth()` y `requireUser()` en `app/` con `MEEK143`.

## Límites

- `logout()` cierra la sesión del navegador que la llama. Para las demás sesiones del usuario, véase [Dispositivos y sesiones](#dispositivos-y-sesiones): exige sesiones creadas con `subject`.
- El estado de un `BroadcastChannel` no cruza navegadores ni dispositivos: otro dispositivo se entera en su siguiente petición, cuando la sesión revocada ya no vale.
- `useAuth()` no sabe de permisos: la proyección puede llevar el rol, pero cada API, RPC y página debe comprobarlo en el servidor (`authorize`, `requireUser()`); el estado del navegador sólo decide qué se muestra.
