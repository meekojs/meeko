# Autenticación y sesiones

Esta guía desarrolla [la visión general del framework](framework.md).

## Mapa de la autenticación

La autenticación de Meeko se construye por capas: cada una se apoya en la anterior y se puede usar sin las siguientes.

| Capa                                                                   | Qué resuelve                                                                                                                                                                                                                   | Guía                                                         |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| **1. Sesiones** (`@meekojs/meeko/server`)                              | La cookie opaca, los stores, `rateLimit`, las contraseñas (`@meekojs/meeko/password`) y, desde `1.15`, las sesiones de un usuario: listarlas, revocarlas, cerrarlas por inactividad y limitar cuántas puede tener (esta guía). | Esta página                                                  |
| **2. `useAuth()`**                                                     | El usuario y las acciones de sesión en los componentes: mostrar quién es, cerrar sesión (también en los demás dispositivos), «Dispositivos conectados», `getAuth()` y `requireUser()` en el servidor.                          | [La sesión en los componentes](framework-auth-composable.md) |
| **3. Cuentas y MFA** (`@meekojs/meeko/auth`)                           | Tokens de un solo uso (restablecer la contraseña, enlaces mágicos, verificación de correo), TOTP, códigos de recuperación y `LoginGuard`, la guarda de inicio de sesión.                                                       | [Cuentas, MFA y recuperación](framework-auth-accounts.md)    |
| **4. OAuth 2 y OpenID Connect** (`@meekojs/meeko/auth`)                | «Entrar con Google, Microsoft o GitHub» y cualquier proveedor OIDC: `createOAuthClient`, con PKCE y los ID tokens verificados.                                                                                                 | [OAuth 2 y OpenID Connect](framework-auth-oauth.md)          |
| **5. Passkeys** (`@meekojs/meeko/auth` y `@meekojs/meeko/auth/client`) | WebAuthn: el servidor verifica y el navegador registra y usa la passkey.                                                                                                                                                       | [Passkeys (WebAuthn)](framework-auth-passkeys.md)            |

Todos los inicios de sesión terminan igual: la aplicación decide quién es el usuario y llama a `context.session.create(data, { subject: user.id })`. El `subject` es lo que une las capas: con él, `useAuth()` puede enseñar los dispositivos, y un cambio de contraseña, un restablecimiento o un administrador pueden cerrar todas las sesiones del usuario con `revokeAll()`, `revokeOthers()` o `SessionManager.revokeSubject` (véase [Sesiones de un usuario](#sesiones-de-un-usuario)). Un restablecimiento de contraseña, un segundo factor, un inicio de sesión con OAuth y una passkey comparten esas dos piezas: la sesión y, donde hay un secreto que se puede adivinar, `rateLimit` y `LoginGuard`.

`@meekojs/meeko/auth` es código de servidor portable (Web APIs y Web Crypto: Node, Bun, Deno y Cloudflare Workers) y no se importa en un componente: `meeko check` avisa con `MEEK109`. `@meekojs/meeko/auth/client` es la parte del navegador de las passkeys y nunca importa código de servidor. Con el adaptador `static`, `useAuth()`, `getAuth()` y `requireUser()` fallan con `MEEK143`, porque no hay servidor que lea la sesión.

## Autenticación

Desde `1.2`, Meeko se ocupa de las piezas delicadas de un inicio de sesión: cookie opaca `HttpOnly`, `Secure` y host-only, sesiones en Redis entre instancias con revocación, Origin y CSRF, contraseñas con scrypt, límite de intentos y tipos de la sesión. La aplicación sólo decide quién puede entrar. Un panel privado para una cuenta queda así:

**1. Variables** (`.env` en desarrollo, ignorado por git; en producción, las del entorno):

```sh
MEEKO_PUBLIC_ORIGIN=https://example.com       # el origen exacto tras el proxy HTTPS
MEEKO_REDIS_URL=rediss://default:…@redis.example.com:6380
MEEKO_TRUST_PROXY=1                           # un proxy (Traefik, Caddy, nginx) delante
ADMIN_USERNAME=ada
ADMIN_PASSWORD_HASH=scrypt$131072$8$1$…       # npx meeko auth hash
```

Las dos últimas son de la aplicación, sin el prefijo `MEEKO_`, que queda reservado. Instale el cliente Redis con `npm install redis`; en desarrollo las sesiones viven en memoria y no hace falta Redis. No hay `server/runtime.ts`: véase [Sesiones sin configuración](#sesiones-sin-configuración).

**2. El tipo de la sesión**, una sola vez para páginas, API, RPC y Socket:

```ts
// server/types/session.d.ts
import type {} from '@meekojs/meeko/server'
declare module '@meekojs/meeko/server' {
	interface MeekoSession {
		user: string
		role: 'owner'
	}
}
```

**3. Inicio y cierre de sesión:**

```ts
// server/api/auth/login.post.ts
import { verifyPassword } from '@meekojs/meeko/password'

export default defineApiRoute({
	body: loginInput,
	response: okResult,
	origin: 'required',
	rateLimit: { limit: 5, window: '5m' },
	handler: async ({ body, context }) => {
		const valid = await verifyPassword(body.password, process.env.ADMIN_PASSWORD_HASH ?? '')
		if (!valid || body.username !== process.env.ADMIN_USERNAME) throw new ApiError('INVALID_CREDENTIALS', 401)
		await context.session.create({ user: body.username, role: 'owner' })
		return { ok: true as const }
	},
})
```

```ts
// server/api/auth/logout.post.ts
export default defineApiRoute({
	auth: 'required',
	status: 204,
	handler: async ({ context }) => {
		await context.session.revoke()
	},
})
```

`verifyPassword` se ejecuta siempre, también con un usuario incorrecto, para que el tiempo de respuesta no revele cuál de los dos falló. `defineApiRoute` y `ApiError` se autoimportan en `server/`, y `loginInput` y `okResult`, exportados desde `shared/schemas/auth.ts`, en todo el proyecto: no los importe. Sólo `verifyPassword` necesita su import. Desde el navegador, `await api.auth.login.post({ body })` y `await api.auth.logout.post()`: el cliente envía Origin y el token CSRF.

**4. Una página protegida:**

```html
<!-- app/pages/dashboard.meeko -->
<script
	server
	lang="ts"
>
	const { context } = usePage()
	const session = context.session.current
	if (session?.data.role !== 'owner') redirect('/login')
	export const user = session.data.user
</script>

<template>
	<h1>Hola, {user}</h1>
</template>
```

Lo que hace Meeko por usted en este ejemplo:

- La cookie `__Host-meeko.sid` es opaca, `HttpOnly`, `Secure`, `SameSite=Lax` y host-only; `MEEKO_SESSION_TTL` y `MEEKO_SESSION_SAMESITE` la ajustan. El ID cambia al iniciar sesión y la familia completa se revoca al cerrarla, también en las demás instancias.
- La comprobación de `Origin` de toda mutación (desde `1.8`; `origin: "required"` la deja explícita) y el propio `session.create()` impiden el _login CSRF_ (véase [Origin en mutaciones anónimas](#origin-en-mutaciones-anónimas)); `auth: "required"` y el token CSRF protegen el cierre de sesión.
- `rateLimit` cuenta los intentos por IP en Redis (o, sin Redis, en SQL; véase [Rate limit en SQL](#rate-limit-en-sql)), y `MEEKO_TRUST_PROXY` hace que la IP sea la del cliente y no la del proxy.
- `verifyPassword` compara en tiempo constante y acepta los hashes que ya tenga con el mismo formato.

### Tipos de la sesión: `MeekoSession`

Sin declaración, `context.session.current.data` es `unknown`, como hasta `1.1`, y `session.create(data)` acepta cualquier valor serializable. Desde `1.2`, una aumentación de módulo de la interfaz `MeekoSession` de `@meekojs/meeko/server` fija la forma en toda la aplicación: `RequestContext.session` pasa a ser `SessionHandle<MeekoSession>`, así que `context.session.current?.data` y `create(data)` quedan tipados en el `<script server>` de las páginas (`usePage().context`), en API, RPC y Socket, y en `authorize` y `locals`. El tipo resultante se llama `SessionData`. Declárela en un archivo `.d.ts` de `server/` (por ejemplo, `server/types/session.d.ts`), que `meeko check` y el editor incluyen en todos los proyectos, y empiece por `import type {} from "@meekojs/meeko/server";`: así el archivo es un módulo y TypeScript carga siempre el módulo que amplía, aunque el código que lee la sesión sólo importe `@meekojs/meeko/framework` (con `export {}` la aumentación se perdería en esos archivos). El tipo no valida en ejecución: si cambia la forma, las sesiones guardadas antes conservan la anterior hasta que caducan o se crean de nuevo.

### Contraseñas

`@meekojs/meeko/password` (desde `1.2`) guarda y comprueba contraseñas con scrypt:

- `hashPassword(password)` devuelve `scrypt$<N>$<r>$<p>$<sal>$<hash>`, con N = 2^17, r = 8, p = 1 (128 MiB por cálculo), una sal aleatoria de 16 bytes y una clave de 32, ambas en base64url. El formato describe sus propios parámetros, así que un hash guardado sigue siendo válido aunque cambien los valores por defecto.
- `verifyPassword(password, hash)` recalcula con los parámetros del hash y compara en tiempo constante (`timingSafeEqual`). Acepta los hashes escritos a mano con el mismo formato, como `scrypt$131072$8$1$…` con una sal de 32 bytes y una clave de 64, sin regenerarlos. Un hash mal formado o con parámetros fuera de los límites (N potencia de dos entre 2^10 y 2^20, `r` hasta 32, `p` hasta 16) lanza `TypeError`: es un fallo de configuración, no una contraseña incorrecta. Una contraseña vacía o de más de 4096 bytes devuelve `false` sin calcular nada.
- `needsRehash(hash)` indica si el hash usa parámetros más débiles que los actuales; tras un inicio de sesión correcto, guarde `await hashPassword(password)` en su lugar.

Como mucho se calculan dos hashes a la vez por proceso, para acotar la memoria (256 MiB) y no ocupar todos los hilos de `libuv`; combine el inicio de sesión con [`rateLimit`](#límite-de-peticiones-ratelimit). Cuando el usuario no existe, compare igualmente contra un hash fijo para que el tiempo de respuesta no revele qué cuentas existen.

**Por qué una subruta aparte.** Web Crypto, la única criptografía de `@meekojs/meeko/server`, no ofrece funciones de derivación costosas en memoria (scrypt, Argon2), y una implementación en JavaScript sería decenas de veces más lenta, lo que obliga a bajar el coste. `node:crypto` las implementa en código nativo y existe en Node, Bun y Deno, así que `/password` lo importa y `/server` sigue siendo portable (Web APIs y `node:async_hooks`). No vale para Cloudflare Workers: aunque `nodejs_compat` ofrece scrypt, los 128 MiB de un cálculo con estos parámetros agotan la memoria de un aislado; en Workers, delegue la verificación en un servicio externo.

Para obtener un hash sin escribir código:

```sh
npx meeko auth hash                       # pide la contraseña dos veces, sin mostrarla
printf '%s' "$PASSWORD" | npx meeko auth hash   # o la lee de stdin
```

El comando escribe en stdout sólo la línea del hash, lista para `.env` (`ADMIN_PASSWORD_HASH=…`); los avisos van a stderr.

### Límite de peticiones: `rateLimit`

Desde `1.2`, `defineApiRoute` y `defineRpc` aceptan `rateLimit: { limit, window, key? }`: como mucho `limit` peticiones por ventana fija de `window` (milisegundos o un texto como `"30s"`, `"5m"`, `"1h"`). La petición que lo supera recibe `429 RATE_LIMITED` con `Retry-After` (segundos hasta la ventana siguiente), sin validar la entrada ni ejecutar el handler. Se comprueba tras Origin y CSRF y antes de `auth`, `authorize`, la entrada y `locals`, así que también frena a los clientes anónimos.

```ts
export default defineApiRoute({
	body: loginInput,
	response: okResult,
	origin: 'required',
	rateLimit: { limit: 5, window: '5m' },
	handler: async ({ body, context }) => {
		/* … */
	},
})
```

- **Clave.** Sin `key`, cada IP de cliente tiene su contador por ruta (las IPv6 por su red /64, porque un cliente dispone de toda una /64). La IP es `context.clientAddress`: la de la conexión que entrega el adaptador (Node, Bun, Deno; en Workers, `CF-Connecting-IP`, que fija Cloudflare). Si Meeko no la conoce, todos los clientes comparten el contador de la ruta. `key: (context) => string` cuenta por otro sujeto, como el usuario de la sesión; se ejecuta antes de validar la entrada, así que no recibe el cuerpo. Una ruta dinámica (`/api/users/[id]`) tiene un solo contador para todos sus valores.
- **Proxies.** `X-Forwarded-For` nunca se lee salvo con `MEEKO_TRUST_PROXY`, porque cualquier cliente puede enviarlo. Con un número `n`, la IP es la entrada que añadió el proxy de confianza más externo, la `n`-ésima desde la derecha: con un único proxy (Traefik en Coolify, Caddy, nginx) use `MEEKO_TRUST_PROXY=1`, y las entradas que el cliente falsificó a la izquierda se ignoran. `true` toma la entrada de la izquierda: sólo es seguro si el proxy de entrada sustituye la cabecera en lugar de añadirse. Una entrada con puerto, como la que escribe Azure Application Gateway (`203.0.113.7:5678` o `[2001:db8::1]:5678`), cuenta por su IP; si la entrada elegida no es una IP, la petición cuenta con la IP de la conexión (la del proxy), nunca con el contador compartido de los clientes desconocidos. Sin la variable, tras un proxy todos los clientes comparten el contador del proxy. Un valor no válido detiene el arranque.
- **Middleware y llamadas locales.** Un middleware de servidor que pasa a `next()` una petición nueva (`next(new Request(request, { headers }))`) conserva la IP de la conexión. `createLocalCalls` usa el contador de la ruta que usa el despachador HTTP y la IP del `context` que recibe, así que una llamada local no esquiva el límite de la ruta. Un host propio que crea sus `Request` sin un adaptador de Meeko (`serveNode`, `toNodeListener`, `createBunServer`, `serveDeno` o `createWorker`) no tiene IP de conexión: sus clientes comparten el contador de la ruta, salvo que declare `key`.
- **Almacenamiento.** Los contadores viven en el store de sesiones: en memoria con `MemorySessionStore` y, con `RedisSessionStore` (también el de [Sesiones sin configuración](#sesiones-sin-configuración)), en `<prefix>ratelimit:<resumen>`, con un script Lua que hace `INCR` y `PEXPIRE` de forma atómica para todas las instancias. La clave guarda un resumen SHA-256 de la ruta y el sujeto, nunca la IP ni la clave en claro. Si Redis falla, la petición se rechaza con `500` (_fail closed_) y el error llega a `onError`.
- **Store propio.** Un `SessionStore` puede implementar `rateLimit(key, windowMs)`, que cuenta una petición en la ventana fija `key` y resuelve `{ count, resetInMs }` (tipo `RateLimitHit`); debe ser atómico entre instancias y rechazar si falla. Desde `1.7`, `SqlSessionStore` lo implementa cuando su driver ofrece `rateLimit` (véase [Rate limit en SQL](#rate-limit-en-sql)); sin él, los contadores viven en la memoria de cada instancia o aislado, y Meeko lo avisa una vez en producción.
- Un `limit` que no es un entero positivo, una `window` no válida o una `key` vacía responden `500 INVALID_RATE_LIMIT`.

### Rate limit en SQL

Desde `1.7`, una aplicación sin Redis comparte los contadores de `rateLimit` entre instancias con su base de datos: `SqlSessionDriver.rateLimit(key, windowMs, now)` es opcional y, si el driver lo implementa, `SqlSessionStore` delega en él. Sin él todo sigue como hasta `1.6`: contadores en la memoria de cada instancia y un aviso en producción.

La semántica es la de Redis y la memoria: una **ventana fija** por clave. La primera petición abre la ventana (`count = 1`, `window_ends_at = now + windowMs`); las siguientes suman uno y conservan su final; la primera tras el final la reinicia. Una ruta que cambia `window` no acorta ni alarga una ventana ya abierta. El driver devuelve la fila resultante, `{ count, windowEndsAt }` (tipo `SqlRateLimitRow`; `Number()` acepta un `bigint` devuelto como texto); Meeko calcula `resetInMs = windowEndsAt - now` y, por encima del límite, responde `429` con `Retry-After` en segundos redondeados hacia arriba (como mínimo, 1). `now` es el reloj de la instancia, como en `replace`. Si la sentencia falla, la petición se rechaza con `500` (_fail closed_).

`key` llega como los 32 bytes del SHA-256 de la clave del contador, que Meeko ya calcula como un resumen SHA-256 de la ruta y el sujeto: la tabla nunca guarda una IP ni una clave en claro (tampoco las de `SessionManager.rateLimit` llamado a mano) y la columna tiene ancho fijo. La sentencia debe ser atómica frente a peticiones concurrentes de todas las instancias; en PostgreSQL basta un único `INSERT … ON CONFLICT DO UPDATE … RETURNING`:

```sql
-- Una vez, en una migración. UNLOGGED: sin WAL, más rápida; tras una caída del servidor
-- la tabla se vacía y los contadores vuelven a empezar, lo que es aceptable para un límite.
CREATE UNLOGGED TABLE IF NOT EXISTS meeko_rate_limits (
  key bytea PRIMARY KEY,
  window_ends_at bigint NOT NULL,
  count integer NOT NULL
);
CREATE INDEX IF NOT EXISTS meeko_rate_limits_window_ends_at ON meeko_rate_limits (window_ends_at);

-- Cada petición limitada: $1 = key, $2 = now, $3 = windowMs.
INSERT INTO meeko_rate_limits AS r (key, window_ends_at, count) VALUES ($1, $2::bigint + $3::bigint, 1)
ON CONFLICT (key) DO UPDATE SET
  count = CASE WHEN r.window_ends_at <= $2 THEN 1 ELSE r.count + 1 END,
  window_ends_at = CASE WHEN r.window_ends_at <= $2 THEN EXCLUDED.window_ends_at ELSE r.window_ends_at END
RETURNING count, window_ends_at;

-- Limpieza periódica (cron, pg_cron o una tarea de la aplicación): $1 = now.
DELETE FROM meeko_rate_limits WHERE window_ends_at <= $1;
```

Las dos asignaciones del `UPDATE` leen la fila anterior, así que el reinicio de `count` y el de `window_ends_at` coinciden. Un driver con `node-postgres`:

```ts
// server/runtime.ts (fragmento)
import pg from 'pg'
import type { SqlSessionDriver } from '@meekojs/meeko/server'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const rateLimitSql = `INSERT INTO meeko_rate_limits AS r …` // la sentencia de arriba

const driver: SqlSessionDriver = {
	// read, write, remove, replace y revokeFamily, como siempre.
	...sessionStatements(pool),
	async rateLimit(key, windowMs, now) {
		const { rows } = await pool.query<{ count: number; window_ends_at: string }>(rateLimitSql, [Buffer.from(key), now, windowMs])
		return { count: rows[0]!.count, windowEndsAt: Number(rows[0]!.window_ends_at) }
	},
}
```

En Cloudflare D1, `D1SessionDriver` lo implementa con la opción `rateLimitTable` (véase [Sesiones en D1](framework-deployment.md#sesiones-en-d1)).

### IP del cliente tras un proxy

La IP del cliente tiene dos vías, con la misma política que `rateLimit`:

- **`context.clientAddress`**, donde hay un `RequestContext`: API, RPC, el `<script server>` de las páginas, el middleware de ruta de servidor (`context.clientAddress`) y los canales Socket.
- **`clientAddress(request, env?)`** de `@meekojs/meeko/server` (desde `1.7`), donde sólo hay un `Request`: `defineServerMiddleware` y los handlers de `addServerHandler`.

```ts
// server/middleware/10-access-log.ts
import { clientAddress } from '@meekojs/meeko/server'

export default defineServerMiddleware(async (request, next) => {
	// Tras Traefik con MEEKO_TRUST_PROXY=1, la del visitante y no la del proxy.
	const ip = clientAddress(request) ?? 'desconocida'
	const response = await next()
	console.log(`${request.method} ${new URL(request.url).pathname} ${response.status} ${ip}`)
	return response
})
```

La política es siempre la misma:

- **Sin `MEEKO_TRUST_PROXY`**, la IP es la de la conexión que entrega el adaptador: el socket remoto en Node (`serveNode`, `toNodeListener`), `server.requestIP()` en Bun, `remoteAddr` en Deno y `CF-Connecting-IP` en Workers, una cabecera que fija el borde de Cloudflare y que sustituye la que envíe el cliente. `X-Forwarded-For` nunca se lee: tras un proxy, todos los clientes tienen la IP del proxy.
- **Con `MEEKO_TRUST_PROXY=n`**, la IP es la `n`-ésima entrada de `X-Forwarded-For` desde la derecha, la que añadió el proxy de confianza más externo, sin su puerto. Lo que el cliente escribió a su izquierda se ignora. Con Traefik (Coolify), Caddy o nginx como único proxy, `MEEKO_TRUST_PROXY=1`; con un CDN delante de Traefik que añade su entrada, `2`. `true` toma la entrada de la izquierda y sólo es seguro si el proxy de entrada sustituye la cabecera. Si la entrada elegida no es una IP, vale la de la conexión.
- **Con `MEEKO_TRUST_PROXY=cloudflare`** (desde `1.8`), la IP es la de `CF-Connecting-IP` (o, si falta, la de `True-Client-IP`), pero sólo si la conexión y cada salto de `X-Forwarded-For` vienen de las redes de `MEEKO_TRUSTED_PROXIES`; véase [Cloudflare Tunnel y Traefik](#cloudflare-tunnel-y-traefik). En Workers no cambia nada: la IP de la conexión ya es `CF-Connecting-IP`.
- La IP sale normalizada: IPv6 en minúsculas y sin zona, e IPv4 mapeada en IPv6 (`::ffff:192.0.2.1`) como IPv4. `undefined` si no se conoce, como en un host propio que crea sus `Request` sin un adaptador de Meeko.

Sin `env`, `clientAddress` aplica el `MEEKO_TRUST_PROXY` del entorno de la aplicación que atiende la petición (el `platform.env` que recibe `ServerApp.fetch`), también en la petición nueva que un middleware pasa a `next()`. Con una petición que no atiende un `ServerApp`, sólo usa la IP de la conexión, salvo que reciba el entorno: `clientAddress(request, process.env)`. Un `MEEKO_TRUST_PROXY` no válido lanza `TypeError` (y detiene el arranque de la aplicación); con `cloudflare`, también un `MEEKO_TRUSTED_PROXIES` no válido.

#### Cloudflare Tunnel y Traefik

Con Cloudflare Tunnel, la petición llega así: Cloudflare → `cloudflared` → un proxy como Traefik (Coolify) → el servidor. Traefik sin `trustedIPs` sustituye `X-Forwarded-For` por la IP de su par, `cloudflared`, así que con `MEEKO_TRUST_PROXY=1` todos los visitantes compartirían la IP de `cloudflared` y el `rateLimit` por cliente sería global. Cloudflare sí envía la IP del visitante en `CF-Connecting-IP`, y la sustituye si el cliente la manda:

```dotenv
MEEKO_TRUST_PROXY=cloudflare
# Opcional. Por defecto, loopback y redes privadas:
# MEEKO_TRUSTED_PROXIES=127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, ::1/128, fc00::/7
```

La cabecera sólo vale cuando la petición pasó únicamente por la infraestructura propia:

- **La conexión** debe venir de una red de `MEEKO_TRUSTED_PROXIES`, donde viven `cloudflared` y Traefik: una lista de CIDR o IP separadas por comas o espacios que sustituye a la de por defecto (redes RFC 1918, loopback y ULA `fc00::/7`). Si viene de fuera, o el adaptador no la conoce, la cabecera se ignora y vale la IP de la conexión.
- **Cada salto de `X-Forwarded-For`**, de derecha a izquierda, también debe venir de esas redes. El primero que no lo hace es el cliente que vio un proxy de confianza: si alguien llega directamente a la entrada pública de Traefik con un `CF-Connecting-IP` inventado, Traefik escribe su IP en `X-Forwarded-For` y Meeko usa esa. Un salto que no es una IP devuelve la IP de la conexión.
- **El valor** debe ser una única IPv4 o IPv6, sin puerto ni corchetes. Una lista o un texto cualquiera devuelven la IP de la conexión; `True-Client-IP` sólo se lee si `CF-Connecting-IP` falta.

Si el servidor comparte red privada con clientes en los que no confía, limita `MEEKO_TRUSTED_PROXIES` a las IP o subredes de `cloudflared` y del proxy, como la red Docker de Coolify (`MEEKO_TRUSTED_PROXIES=10.0.1.0/24, 172.17.0.1`). Incluye la dirección con la que `cloudflared` llega al proxy, que este escribe en `X-Forwarded-For`: si queda fuera, Meeko la toma por el cliente y todos los visitantes vuelven a compartir IP. Las redes por defecto no incluyen CGNAT (`100.64.0.0/10`, la de Tailscale) ni link-local: añádelas si `cloudflared` llega por ahí. `MEEKO_TRUSTED_PROXIES` sólo se lee en el modo `cloudflare`.

## Sesiones y seguridad

Las sesiones usan IDs opacos aleatorios en cookies `HttpOnly`, host-only, `Secure` por defecto y `SameSite=Lax` por defecto. Cada sesión nueva recibe también un `familyId` opaco que permanece al rotar su ID. `SessionHandle` permite crear, rotar y revocar; la rotación y la revocación de toda la familia requieren operaciones atómicas en el store. Así, un logout iniciado con un handle anterior invalida el ID activo aunque otra petición ya lo haya rotado. Las mutaciones autenticadas con cookie verifican Origin y `x-meeko-csrf`; desde `1.8`, las anónimas verifican Origin (véase [Origin en mutaciones anónimas](#origin-en-mutaciones-anónimas)). Las respuestas SSR y API entregan el token CSRF por meta o cabecera same-origin. La aplicación debe definir verificación de identidad y reglas de autorización; Meeko no guarda secretos de autenticación en el navegador.

`MemorySessionStore` sirve sólo en desarrollo. `SessionManager({ production: true, store })` exige `persistent: true`, `replace` atómico y `revokeFamily`; una aplicación sin `MEEKO_REDIS_URL` ni `sessions` propias no arranca en producción. `RedisSessionStore` acepta un cliente compatible con `get`, `set` con `PX`, `del` y `eval`; usa un índice de familia con el TTL de la sesión activa. Use un prefijo propio por aplicación y entorno. Los registros Redis anteriores sin `familyId` siguen siendo legibles y adquieren una familia en la primera rotación. `SqlSessionStore` acepta un `SqlSessionDriver` con `read`, `write`, `remove`, `replace` transaccional, `revokeFamily`, `close` opcional, desde `1.7`, `rateLimit` opcional (véase [Rate limit en SQL](#rate-limit-en-sql)) y, desde `1.15`, `listBySubject`, `revokeSubject`, `trimSubject` y `touch` opcionales (véase [Sesiones de un usuario en SQL](#sesiones-de-un-usuario-en-sql)). El ejemplo ejecutable en `tests/fixtures/fullstack-consumer/server/runtime.ts` usa SQLite real; el framework no depende de una librería SQL ni de un motor de base de datos concreto. `SessionManager.close()` libera el store cuando el host es propietario del recurso.

Todo `SessionStore` persistente personalizado debe almacenar `familyId` y garantizar que `replace` y `revokeFamily` sean atómicos frente a peticiones concurrentes. Antes de actualizar, migre los registros existentes y los índices necesarios para localizar la sesión activa por familia. No despliegue el nuevo runtime sobre un store antiguo: en producción la construcción falla de forma deliberada cuando no puede garantizar rotación y revocación familiar seguras. Desde `1.2`, un store puede implementar además `rateLimit(key, windowMs)` para los contadores de [`rateLimit`](#límite-de-peticiones-ratelimit) y, desde `1.15`, `listSubject`, `revokeSubject`, `trimSubject` y `touch` para las [sesiones de un usuario](#sesiones-de-un-usuario) y el [cierre por inactividad](#cierre-por-inactividad); todos son opcionales y un store sin ellos sigue siendo válido.

**Migración de drivers SQL existentes:** añada una columna de familia a la tabla (por ejemplo, `family_id`), rellene las filas existentes con `family_id = id` y cree un índice único sobre ella. `read` y `write` deben transferir `SqlSessionRow.familyId`; `replace` debe comprobar la misma familia y sustituir la fila en una transacción; `revokeFamily(familyId)` debe borrar la fila activa por familia. Migre el esquema antes de iniciar la nueva versión. Un driver antiguo sin `revokeFamily` falla al construir `SqlSessionStore`; no se admite silenciosamente en producción.

Sin `server/runtime.ts`, Meeko hace todo esto por usted con `MEEKO_REDIS_URL` (véase la sección siguiente). Para un cliente propio, instale `redis` en la aplicación, cree el cliente con `createClient({ url: process.env.MEEKO_REDIS_URL })`, llame `connect()` antes de servir tráfico y páselo a `RedisSessionStore` con un prefijo propio. El host debe cerrar su cliente con `quit()` al detenerse; `SessionManager.close()` cierra el store, pero no se apropia de clientes externos. La prueba de integración `tests/redis.integration.ts` usa un namespace aleatorio y sólo borra sus propias claves. Se ejecuta contra un Redis real con `MEEKO_REDIS_URL=redis://127.0.0.1:6379 pnpm exec tsx --test tests/redis.integration.ts`; CI dispone de un servicio Redis dedicado. La prueba local requiere un Redis accesible y no usa bases ajenas.

### Sesiones sin configuración

Desde `1.2`, una aplicación no necesita `server/runtime.ts` para tener sesiones seguras. Si el archivo no existe, o su fábrica no devuelve `sessions`, `createServerApp` las crea:

- **Desarrollo** (`meeko dev`) y el prerender de `meeko build`: `MemorySessionStore`.
- **Producción** en Node, Bun y Deno: con `MEEKO_REDIS_URL` (`redis://` o `rediss://`), Meeko importa el paquete `redis` del proyecto, conecta un cliente y un suscriptor dedicado (`client.duplicate()`) **antes de servir tráfico**, crea un `RedisSessionStore` con revocación entre instancias y cierra ambas conexiones al detenerse, después del `close` de la aplicación. Instale el paquete con `npm install redis`: el build sólo lo incluye si está instalado, y sin él el arranque falla con un mensaje que lo pide. Si la primera conexión falla, el arranque falla; si se corta después, el cliente reconecta y, mientras tanto, las peticiones que leen la sesión fallan en el acto en lugar de esperar (_fail closed_). Los mensajes nunca incluyen la URL, que lleva la contraseña.
- **Producción sin `MEEKO_REDIS_URL`**: la aplicación no arranca, como hasta ahora. En Workers no hay TCP, así que `MEEKO_REDIS_URL` también detiene el arranque: declare un `SessionManager` con D1 o con Upstash (véase [Cloudflare Workers](framework-deployment.md#cloudflare-workers)).

Las claves usan el prefijo de `MEEKO_REDIS_PREFIX` o, por defecto, `meeko:<name de package.json>:prod:`. `MEEKO_SESSION_TTL` (`30m`, `12h`, `7d`…; 7 días por defecto), `MEEKO_SESSION_IDLE` (desde `1.15`, el [cierre por inactividad](#cierre-por-inactividad); desactivado por defecto) y `MEEKO_SESSION_SAMESITE` (`Lax` por defecto, o `Strict`) ajustan esas sesiones, también en desarrollo; un valor no válido detiene el arranque. La cookie conserva los valores seguros: `__Host-meeko.sid`, `Secure`, `HttpOnly`, `Path=/` y sin `Domain` (host-only). Con unas `sessions` propias en `server/runtime.ts`, esas variables no se aplican y Meeko lo avisa una vez.

### Duración de cada sesión

`SessionManager({ ttlMs })` fija la duración por defecto (7 días). Desde `1.2`, `context.session.create(data, { ttlMs })` da a una sesión su propia duración, un entero positivo de milisegundos; por ejemplo, 30 días para los propietarios y 12 horas para el personal. Un valor no válido rechaza con `RangeError` sin tocar el store. Esa duración fija el `Max-Age` de la cookie y la caducidad en el store (`expiresAt`, que Redis aplica con `PX` y SQL y D1 guardan en `expires_at`), se guarda en `SessionRecord.ttlMs` y `rotate()` la conserva: cada rotación cuenta de nuevo esa duración desde el momento de rotar.

```ts
const ttlMs = user.role === 'staff' ? 12 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000
await context.session.create({ userId: user.id }, { ttlMs })
```

Las sesiones creadas sin `ttlMs`, y los registros escritos antes de `1.2`, usan la duración del gestor también al rotar. `SqlSessionStore` no necesita una columna nueva: deduce la duración de cada fila como `expiresAt - createdAt`, así que una fila anterior conserva al rotar la duración con la que se creó. Un `SessionStore` propio debe conservar el campo `ttlMs` del registro si quiere que la duración sobreviva a la rotación; si lo pierde, la sesión rota con la duración del gestor.

### Datos que un store puede guardar

Desde `1.15`, `create()` y `rotate()` rechazan con `TypeError`, antes de tocar el store, unos datos (`data`) que un store persistente no podría leer de vuelta: un texto o una clave con un _surrogate_ suelto (Unicode mal formado, como `'\ud800'`) o más de 512 niveles de anidamiento. `JSON.stringify` escribe un surrogate suelto como el escape `"\ud800"`, que el decodificador JSON de Lua en Redis rechaza y que los drivers SQL sustituyen por U+FFFD; Redis rechaza además más de 1000 niveles. Los pares de surrogates (emojis y demás caracteres fuera del plano básico) son Unicode bien formado y se aceptan. El mensaje del error nunca repite el valor. Lo mismo vale para el `subject` (véase [Sesiones de un usuario](#sesiones-de-un-usuario)). Si un texto llega del usuario, normalícelo antes con `String.prototype.toWellFormed()`.

### Sesiones de un usuario

Desde `1.15`, una sesión puede pertenecer a un usuario: `context.session.create(data, { subject })` guarda con ella un texto opaco que lo identifica, como su ID en la base de datos (mejor que el correo, que puede cambiar). Es un texto de 1 a 256 caracteres sin caracteres de control ni _surrogates_ sueltos (Unicode bien formado); otro valor rechaza con `TypeError` sin tocar el store, y el mensaje nunca repite el valor. `rotate()` lo conserva. Con él, Meeko sabe qué sesiones son de cada usuario y puede listarlas y revocarlas todas a la vez:

```ts
// server/api/auth/login.post.ts (fragmento)
await context.session.create({ userId: user.id, role: user.role }, { subject: user.id })
```

En el handle de la petición, para el usuario de la sesión actual:

| Método                    | Resultado                                                                                                                                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `listSessions()`          | `SessionInfo[]` de sus sesiones activas, de la actividad más reciente a la más antigua y como mucho `maxSessionsPerSubject`, con `current: true` en la de la petición.           |
| `revokeOthers()`          | Revoca todas las demás («cerrar sesión en los demás dispositivos») y **rota el ID y el token CSRF de la actual**. Devuelve cuántas revocó.                                       |
| `revokeAll()`             | Revoca todas, también la actual («cerrar sesión en todos los dispositivos»), y vacía la cookie como `revoke()`. Devuelve cuántas revocó.                                         |
| `revokeSession(publicId)` | Revoca una de sus sesiones por su `SessionInfo.id`, sólo si es suya; `false` si no lo es, si ya no existe o si el ID no tiene el formato esperado. Con la actual, es `revoke()`. |

Sin sesión, o con una sesión creada sin `subject`, lanzan un error que lo explica. El `SessionManager` ofrece lo mismo por usuario, para un panel de administración, un webhook del proveedor de identidad o una tarea: `listSessions(subject)` (siempre con `current: false`), `revokeSubject(subject, { except? })`, donde `except` es el `familyId` de una sesión que se conserva, y `revokeSession(subject, publicId)`.

Cada sesión revocada sigue el camino de `revoke()`: se borra del store, se abortan sus peticiones en curso (`context.signal`), se cierran sus sockets con `1008` y, con un store que notifica, también en las demás instancias (véase [Revocación durante una petición](#revocación-durante-una-petición)). La petición que llama nunca se aborta.

`SessionInfo` es lo que se puede enseñar al usuario y devolver desde el navegador:

- `id`: un identificador público de 22 caracteres base64url, estable al rotar. Es un resumen SHA-256 de la familia, no la familia: el `familyId` nunca sale del servidor, porque es la clave de los índices del store y del canal de revocaciones, y conocer el `id` no permite autenticarse ni deducirlo. No muestra el ID de la cookie, el token CSRF ni los datos de la sesión.
- `createdAt` (la emisión del ID actual: el inicio de sesión o la última rotación), `lastSeenAt` (la última actividad registrada; `createdAt` si no hay ninguna) y `expiresAt`.
- `signedInAt`: el inicio de sesión, lo que una pantalla «Dispositivos» muestra como «Inició sesión». Lo fija cada `create()` y lo conservan `rotate()` y `revokeOthers()`, a diferencia de `createdAt`. Una sesión guardada sin él (antes de `1.15`, o por un driver SQL sin la columna `signed_in_at`) toma `createdAt`, y su primera rotación lo guarda así.
- `userAgent`: la cabecera `User-Agent` de la petición que creó la sesión, sin caracteres de control y recortada a 256 caracteres, para reconocer el dispositivo. Sólo se guarda en las sesiones con `subject`. **Meeko no guarda la IP**: es un dato personal más delicado y casi nunca ayuda a reconocer un dispositivo; si la necesita, guárdela en `data` sabiendo que pasa a formar parte de los datos personales que trata la aplicación.

Una pantalla «Dispositivos conectados»:

```ts
// server/api/account/sessions.get.ts
export default defineApiRoute({
	auth: 'required',
	handler: ({ context }) => context.session.listSessions(),
})
```

```ts
// server/api/account/sessions/revoke.post.ts
export default defineApiRoute({
	auth: 'required',
	body: revokeSessionInput, // { id: string }
	handler: async ({ body, context }) => {
		if (!(await context.session.revokeSession(body.id))) throw new ApiError('SESSION_NOT_FOUND', 404)
		return { ok: true as const }
	},
})
```

**Cerrar sesión en todos los dispositivos:**

```ts
// server/api/auth/logout-everywhere.post.ts
export default defineApiRoute({
	auth: 'required',
	status: 204,
	handler: async ({ context }) => {
		await context.session.revokeAll()
	},
})
```

**Tras cambiar la contraseña**, revoque las demás sesiones, que pudo abrir quien conocía la anterior:

```ts
// server/api/account/password.post.ts
export default defineApiRoute({
	auth: 'required',
	body: changePasswordInput,
	rateLimit: { limit: 5, window: '15m' },
	handler: async ({ body, context }) => {
		const userId = context.session.current!.data.userId
		await changePassword(userId, body.currentPassword, body.newPassword)
		const closed = await context.session.revokeOthers()
		return { ok: true as const, closed }
	},
})
```

`revokeOthers()` rota además la sesión actual porque «cerrar sesión en los demás dispositivos» se usa sobre todo cuando se sospecha de un robo: si alguien copió la cookie de este mismo navegador, comparte su familia y conservarla le dejaría dentro. Tras la rotación, el ID anterior deja de valer y la respuesta lleva la cookie y el token CSRF nuevos, como con `rotate()`. Si el cambio de contraseña llega por otro canal (un enlace de recuperación, un panel de administración), use `sessions.revokeSubject(userId)`.

Un `create()` con un `subject` distinto del de la sesión actual (otro usuario inicia sesión en el mismo navegador sin cerrar la anterior) revoca la familia del usuario anterior y empieza una familia nueva, de modo que una familia nunca cambia de usuario y `revokeSession` puede confiar en que una sesión listada sigue siendo de ese usuario. Lo mismo ocurre con un `create()` sin `subject` sobre una sesión que lo tenía. Una sesión anónima (un carrito) que recibe usuario conserva su familia.

#### Límite de sesiones por usuario

Desde `1.15`, cada usuario tiene como mucho `SessionManager({ maxSessionsPerSubject })` sesiones activas: **50 por defecto**, un entero positivo. Cuando un inicio de sesión (`create(data, { subject })` que añade una familia al usuario) supera el límite, Meeko revoca las sesiones de **actividad más antigua** (`lastSeenAt`, o `createdAt` si no hay actividad), nunca la que acaba de crearse, y cada una sigue el camino de `revoke()`: se abortan sus peticiones y se cierran sus sockets, también en las demás instancias si el store notifica. Las rotaciones y `revokeOthers()` conservan la familia y no cuentan. `listSessions()` devuelve como mucho ese número.

El límite acota lo que un bucle de inicios de sesión con una contraseña robada puede acumular: el índice del usuario en el store, el trabajo de cada escritura y el tamaño de la pantalla «Dispositivos conectados». 50 deja margen de sobra para los navegadores, móviles y aplicaciones de una persona; una cuenta de servicio que inicia sesión desde muchas máquinas puede necesitar más.

- **`MemorySessionStore`** y **`RedisSessionStore`** lo aplican con una operación atómica (`trimSubject`; en Redis, un único script Lua), así que dos inicios de sesión simultáneos nunca dejan más del límite. Un registro que el Lua de Redis no puede decodificar se revoca el primero.
- **`SqlSessionStore`** lo aplica con el método opcional `trimSubject` del driver, una sola sentencia (véase [Sesiones de un usuario en SQL](#sesiones-de-un-usuario-en-sql)); `D1SessionDriver` lo implementa con `userSessions: true`.
- **Sin `trimSubject`** (un driver SQL o un `SessionStore` propio anterior), Meeko lo aplica tras el inicio de sesión con `listSubject` y `revokeFamily`. No es atómico: dos inicios de sesión simultáneos pueden dejar brevemente alguna sesión de más, que el siguiente inicio de sesión recorta; `listSessions()` nunca devuelve más del límite.

**Stores y atomicidad.** `revokeSubject` es atómico frente a los inicios de sesión y las rotaciones concurrentes del mismo usuario en la medida que lo permite cada store: una rotación o un inicio de sesión ocurre entero antes de la revocación (y se revoca) o después (y sobrevive); nunca queda una sesión del usuario fuera del índice.

- **`MemorySessionStore`**: un índice por usuario en memoria; cada operación es síncrona dentro del proceso, así que es atómica entre los gestores del mismo proceso que comparten el store, y avisa a todos.
- **`RedisSessionStore`**: un conjunto `<prefix>subject:<SHA-256 del usuario>` con los `familyId` (el resumen evita que un ID o un correo aparezca en los nombres de las claves). Los scripts Lua de creación y rotación lo mantienen en la misma operación que la sesión, alargan su caducidad hasta la de la sesión más larga y quitan los miembros cuya familia ya terminó, de una muestra de 16 como mucho, para que el trabajo de cada escritura esté acotado; `listSubject` y el límite de sesiones recorren el índice entero. `revokeSubject` es un único script que borra cada sesión, su índice de familia y publica cada `familyId` en `<prefix>revoked`, como `revokeFamily`. Un registro que el decodificador JSON de Lua no puede leer (un escape de surrogate suelto o más de 1000 niveles, escrito antes de que Meeko los rechazara) se revoca igualmente (_fail closed_) y `listSubject` lo devuelve para que el servidor lo compruebe, en lugar de quitarlo del índice y dejar una sesión viva fuera del alcance de cualquier revocación. Como los demás scripts del store, usa varias claves sin _hash tags_, así que no admite Redis Cluster. Necesita Redis 5 o posterior (replicación de efectos en los scripts).
- **`SqlSessionStore`**: con los métodos opcionales del driver `listBySubject` y `revokeSubject` (véase [Sesiones de un usuario en SQL](#sesiones-de-un-usuario-en-sql)); la atomicidad es la de la sentencia de `revokeSubject`. No notifica a otras instancias, que detectan la revocación al releer la sesión.
- **D1**: `D1SessionDriver` con `userSessions: true` (véase [Sesiones de un usuario en D1](framework-deployment.md#sesiones-de-un-usuario-en-d1)).

Un store sin esos métodos (un `SessionStore` propio anterior a `1.15`, o un driver SQL sin `listBySubject` y `revokeSubject`) sigue funcionando para todo lo demás, pero `create(data, { subject })`, en desarrollo y en producción, y cualquier otra función de esta sección lanzan un error de configuración antes de tocar el store: nunca se crea una sesión con usuario que `revokeSubject` no pudiera alcanzar. Para que ese error salga al arrancar y no en el primer inicio de sesión, declare `requires: ['subjects']` (véase [Comprobar el store al arrancar](#comprobar-el-store-al-arrancar)). Un `SessionStore` propio los implementa con `listSubject(subject)`, que devuelve los registros activos del usuario, y `revokeSubject(subject, exceptFamilyId?)`, que devuelve los `familyId` revocados, debe ser atómico frente a `set` y `replace` y debe notificar cada familia como `revokeFamily`. Puede implementar también `trimSubject(subject, max, keepFamilyId)`, que revoca de forma atómica las sesiones de actividad más antigua hasta dejar `max` y devuelve sus `familyId`, para el [límite de sesiones por usuario](#límite-de-sesiones-por-usuario).

#### Comprobar el store al arrancar

Desde `1.15`, `SessionManager({ requires })` declara las capacidades del store que usa la aplicación y el constructor las comprueba. Un store que no las tiene detiene el arranque con un error de configuración que nombra los métodos que le faltan y los stores que los tienen, en lugar de fallar en el primer inicio de sesión en producción.

| Capacidad    | Exige del store                 | Para                                                                                     |
| ------------ | ------------------------------- | ---------------------------------------------------------------------------------------- |
| `"subjects"` | `listSubject` y `revokeSubject` | `create(data, { subject })` y el resto de esta sección.                                  |
| `"idle"`     | `touch`                         | `create(data, { idleMs })`. `SessionManager({ idleMs })` ya lo comprueba sin declararlo. |

```ts
// server/runtime.ts (fragmento)
sessions: new SessionManager({ store: new SqlSessionStore(driver), production, requires: ['subjects', 'idle'] }),
```

Un valor desconocido, como `'subject'`, también detiene el arranque. Sin `requires` nada cambia: el primer `create(data, { subject })` o `create(data, { idleMs })` sobre un store sin esos métodos falla igual, antes de tocar el store, con un mensaje que sugiere declararlo. Las sesiones sin configuración (memoria en desarrollo, Redis con `MEEKO_REDIS_URL`) tienen siempre las dos capacidades.

`requires` comprueba que el store tiene los métodos, no que la base de datos tenga las columnas que usan las sentencias del driver: `SqlSessionStore` no puede ver ese esquema. Compruébelo en la fábrica de `server/runtime.ts`, que puede ser asíncrona, antes de devolver el gestor:

```ts
// server/runtime.ts (fragmento), con node-postgres.
const required = ['subject_id', 'last_seen_at', 'idle_ms', 'user_agent']
const { rows } = await pool.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'meeko_sessions'")
const missing = required.filter((column) => !rows.some((row) => row.column_name === column))
if (missing.length) throw new Error(`A meeko_sessions le faltan las columnas ${missing.join(', ')}: aplique la migración antes de arrancar`)
```

`SqlSessionDriver` no tiene un método de comprobación que `SessionManager` llame por usted, a propósito: el constructor es síncrono y el gestor no tiene otro momento de arranque, así que la comprobación acabaría en la primera petición, que es justo el fallo tardío que se quiere evitar. La fábrica de `server/runtime.ts` ya es donde la aplicación abre la conexión y decide cuánto esperar y si una base de datos todavía inaccesible detiene el arranque. El dashboard del repositorio sigue este patrón con `dashboardSessionSchemaProblem()` (`packages/docs-content/src/db/sessions.ts`) y un límite de espera de 15 segundos.

#### Sesiones de un usuario en SQL

`SqlSessionDriver` admite desde `1.15` cuatro métodos opcionales y cinco columnas nuevas, que `SqlSessionRow` transporta como `subjectId`, `lastSeenAt`, `idleMs`, `userAgent` y `signedInAt` (`null` cuando están vacías). `read`, `write`, `replace` y `listBySubject` deben transferirlas; `replace` sólo debe dar un `subject_id` a una fila que no lo tenía. Las filas anteriores, con las columnas vacías, siguen siendo sesiones válidas sin usuario. `signed_in_at` es opcional: un driver que no la lee ni la escribe sigue funcionando, y [`SessionInfo.signedInAt`](#sesiones-de-un-usuario) toma entonces `createdAt`, que cada rotación cambia. Migración en PostgreSQL:

```sql
ALTER TABLE meeko_sessions ADD COLUMN subject_id text;
ALTER TABLE meeko_sessions ADD COLUMN last_seen_at bigint;
ALTER TABLE meeko_sessions ADD COLUMN idle_ms bigint;
ALTER TABLE meeko_sessions ADD COLUMN user_agent text;
ALTER TABLE meeko_sessions ADD COLUMN signed_in_at bigint;
CREATE INDEX meeko_sessions_subject_id ON meeko_sessions (subject_id);

-- listBySubject: $1 = subjectId, $2 = now.
SELECT * FROM meeko_sessions WHERE subject_id = $1 AND expires_at > $2;

-- revokeSubject, una sola sentencia atómica: $1 = subjectId, $2 = la familia que se conserva o NULL.
DELETE FROM meeko_sessions WHERE subject_id = $1 AND family_id IS DISTINCT FROM $2 RETURNING family_id;

-- trimSubject, una sola sentencia: $1 = subjectId, $2 = la familia del inicio de sesión, que nunca se
-- borra, $3 = max, $4 = now. Borra las filas vivas más allá de las $3 de actividad más reciente.
DELETE FROM meeko_sessions WHERE subject_id = $1 AND family_id <> $2 AND family_id IN (
  SELECT family_id FROM meeko_sessions WHERE subject_id = $1 AND expires_at > $4
  ORDER BY (family_id = $2) DESC, COALESCE(last_seen_at, created_at) DESC, created_at DESC OFFSET $3
) RETURNING family_id;

-- touch: $1 = id, $2 = lastSeenAt, $3 = now. La actividad nunca retrocede.
UPDATE meeko_sessions SET last_seen_at = GREATEST(COALESCE(last_seen_at, 0), $2) WHERE id = $1 AND expires_at > $3;

-- replace, en una sola sentencia: la familia conserva su fila y sólo recibe usuario si no tenía.
UPDATE meeko_sessions SET id = $1, csrf_token = $2, data_json = $3, created_at = $4, expires_at = $5,
  subject_id = $6, last_seen_at = $7, idle_ms = $8, user_agent = $9, signed_in_at = $10
WHERE id = $11 AND family_id = $12 AND expires_at > $13 AND (subject_id IS NULL OR subject_id = $6);
```

En SQLite, las mismas columnas con `TEXT` e `INTEGER`; `family_id IS NOT ?` en lugar de `IS DISTINCT FROM`, `MAX(…)` en lugar de `GREATEST(…)` y, en `trimSubject`, `family_id IS ?2` en el `ORDER BY` y `LIMIT -1 OFFSET ?3` (`RETURNING` existe desde SQLite 3.35). `listBySubject` y `revokeSubject` van juntos: un driver con sólo uno de ellos falla al construir `SqlSessionStore`. `trimSubject` es opcional y exige los dos; sin él, el [límite de sesiones por usuario](#límite-de-sesiones-por-usuario) se aplica sin atomicidad. `touch` es independiente y lo exige el [cierre por inactividad](#cierre-por-inactividad). El driver de `tests/fixtures/fullstack-consumer/server/runtime.ts` es un ejemplo ejecutable con SQLite real que migra una tabla anterior.

### Cierre por inactividad

Desde `1.15`, además de su duración absoluta, una sesión puede cerrarse por inactividad: `SessionManager({ idleMs })` fija el tiempo máximo sin actividad para todas, y `context.session.create(data, { idleMs })` lo fija para una, que `rotate()` conserva, como `ttlMs`. Está desactivado por defecto, así que nada cambia sin la opción. En las sesiones sin configuración, `MEEKO_SESSION_IDLE` (`15m`, `30m`, `2h`…, con la sintaxis de `MEEKO_SESSION_TTL`) lo activa; un valor no válido detiene el arranque.

```ts
// server/runtime.ts (fragmento): 12 horas como máximo, y 30 minutos sin actividad.
sessions: new SessionManager({ store, production, ttlMs: 12 * 60 * 60 * 1000, idleMs: 30 * 60 * 1000 }),
```

```ts
// Una sesión de administración más estricta:
await context.session.create({ userId: user.id, role: 'admin' }, { subject: user.id, idleMs: 10 * 60 * 1000 })
```

- **Caducidad.** Cuando `SessionManager.load` lee una sesión que lleva `idleMs` o más sin actividad, la trata como caducada: revoca su familia (se borra del store y se abortan las peticiones en curso y los sockets de esa familia, como con `revoke()`), la petición queda sin sesión y no se escribe ninguna cookie. La duración absoluta sigue mandando: una sesión activa caduca igualmente en `expiresAt`.
- **Actividad.** Cada petición que carga la sesión cuenta como actividad, y también cada evento que el navegador envía por un [Socket](framework.md#websocket). Lo que inicia el servidor no cuenta: las entregas de Socket del servidor al navegador (broadcasts y `emit`) releen la sesión para comprobarla, pero no registran actividad, así que una pestaña abierta que sólo recibe mensajes no mantiene viva una sesión inactiva; al cumplirse `idleMs`, la siguiente entrega revoca la familia y cierra el socket con `1008`. Para no escribir en el store en cada petición, `lastSeenAt` se actualiza como mucho una vez por `min(idleMs / 10, 1 minuto)`; por eso una sesión puede cerrarse tras un 90 % de `idleMs` de inactividad real. Las sesiones con `subject` registran también su actividad sin `idleMs`, una vez por minuto como mucho, para `SessionInfo.lastSeenAt`; el resto no escribe nada nuevo.
- **Fallos.** Si el store falla al registrar la actividad, la petición falla (_fail closed_) en lugar de seguir con una sesión que quizá caducó. Si la sesión ya no existe al registrarla (otra instancia la revocó), la petición queda sin sesión.
- **Stores.** Exige `touch` en el store: `SessionManager({ idleMs })` con un store sin `touch` falla al construirse, y `create(data, { idleMs })` rechaza antes de escribir; si sólo algunas sesiones llevan `idleMs`, declare `requires: ['idle']` para que el fallo llegue también al arrancar (véase [Comprobar el store al arrancar](#comprobar-el-store-al-arrancar)). `MemorySessionStore` lo guarda en memoria. `RedisSessionStore` actualiza `lastSeenAt` con una comparación e intercambio atómica sobre el registro (el script Lua no vuelve a codificar el JSON) y acorta la caducidad de la sesión y de su índice de familia a `min(caducidad absoluta restante, idleMs)`, de modo que Redis borra por sí mismo la sesión inactiva; una sesión con su propio `idleMs` nace ya con esa caducidad. Al caducar en Redis no hay aviso a las demás instancias, pero la sesión ya no existe en la siguiente lectura. `SqlSessionStore` usa el método opcional `touch` del driver (véase [Sesiones de un usuario en SQL](#sesiones-de-un-usuario-en-sql)), y `D1SessionDriver` lo implementa con `userSessions: true`. SQL y D1 no borran filas por sí mismos: una sesión inactiva ocupa su fila hasta que se lee o hasta la limpieza periódica (`deleteExpired(now, idleMs)` en D1).

### Origin en mutaciones anónimas

Desde `1.8`, **toda mutación comprueba `Origin` por defecto**, haya o no cookie de sesión: los `POST`, `PUT`, `PATCH` y `DELETE` de `defineApiRoute`, todas las llamadas de `defineRpc` (siempre son `POST`) y los formularios nativos. Hasta `1.7`, una mutación sin sesión sólo lo comprobaba con `origin: "required"`, de modo que cualquier ruta anónima que aceptara JSON enviado como `text/plain`, o un formulario, quedaba expuesta al CSRF; y un endpoint que crea la sesión, como el inicio de sesión, al _login CSRF_: otra web podía iniciar sesión en el navegador de la víctima con una cuenta del atacante.

La regla es la de las mutaciones autenticadas:

- Se acepta el origen de la petición, que tras `createServerApp` es el `publicOrigin` configurado (o `MEEKO_PUBLIC_ORIGIN`), y los de `SessionManager({ allowedOrigins })`. `MEEKO_TRUST_PROXY` sólo decide qué dirección de `X-Forwarded-For` es la del cliente: ni `X-Forwarded-Host` ni `X-Forwarded-Proto` cambian el origen propio. Detrás de un proxy que termina TLS, configure `MEEKO_PUBLIC_ORIGIN`.
- Un `Origin` ausente, `null` o de otro origen (otro esquema, host o puerto) responde `403 INVALID_ORIGIN` antes de leer o validar la entrada, de `rateLimit` y del handler. `Sec-Fetch-Site` y `Referer` no sustituyen a `Origin`: los navegadores envían `Origin` en toda petición `POST`, `PUT`, `PATCH` y `DELETE`, también en las de su propio origen, así que `Sec-Fetch-Site: same-origin` sin `Origin` también es `403`, como con sesión. Al revés, un origen de `allowedOrigins` pasa aunque el navegador lo marque como `cross-site`. Desde `1.10`, `Sec-Fetch-Site: cross-site` o `same-site` rechaza además una mutación cuyo `Origin` no está en `allowedOrigins` (véase [Fetch Metadata](#fetch-metadata)).
- `GET`, `HEAD` y `OPTIONS` no se comprueban, porque una navegación no lleva `Origin`, y un callback de OAuth o un enlace mágico llegan desde otro sitio. Esos flujos deben validar su propio `state` o token de un solo uso.
- Las llamadas de los clientes `api.*` y `rpc.*` durante el SSR envían el origen de la petición en curso, así que el despacho local sigue funcionando. `createLocalCalls` hace lo mismo desde `1.8`: envía el origen de la aplicación en lugar del `Origin` de la petición original, así que una mutación local funciona aunque la página se pidiera con `GET` (sin `Origin`); con sesión sigue necesitando el token CSRF de la petición original.
- Una llamada desde fuera del navegador (un script, una prueba, una app nativa o un servicio) debe enviar una cabecera `Origin` permitida, o la ruta declarar `origin: "none"`.

`origin: "required"` (desde `1.2`) equivale al valor por defecto y sigue siendo válido para dejarlo explícito, por ejemplo en un inicio de sesión:

```ts
// server/rpc/auth/login.ts
export default defineRpc({
	input: loginInput,
	output: loginOutput,
	origin: 'required',
	handler: async ({ input, context }) => {
		/* … */
	},
})
```

**`origin: "none"` desactiva la comprobación en una ruta.** Es la salida para webhooks, APIs públicas y clientes que no envían `Origin`. Es **inseguro** frente al CSRF y al _login CSRF_: úselo sólo con otra prueba de que la petición no viene de otra web, como la firma de un webhook, un token de API en `authorization` o un secreto de la app que el navegador no tiene. Con `"none"`:

- una petición sin cookie de sesión se atiende con cualquier `Origin`, o sin él, y `session.create()` puede crear la sesión;
- una petición con sesión sigue exigiendo `Origin` y el token CSRF;
- un formulario nativo (`form`) sin sesión tampoco necesita `Origin`, para los webhooks que envían `application/x-www-form-urlencoded` (Twilio, Slack…); con sesión, sigue exigiendo `Origin` y `_csrf`.

```ts
// server/api/webhooks/payments.post.ts
export default defineApiRoute({
	origin: 'none',
	contentType: 'response',
	handler: async ({ context }) => {
		const payload = await context.request.text()
		if (!(await verifySignature(payload, context.request.headers.get('x-signature')))) throw new ApiError('INVALID_SIGNATURE', 401)
		return new Response(null, { status: 204 })
	},
})
```

Un webhook que envía `application/x-www-form-urlencoded` (Twilio, Slack) funciona igual: sin `form`, el handler con `contentType: "response"` lee el cuerpo con `context.request.formData()`; con `form` y `origin: "none"`, el envío sin sesión tampoco necesita `Origin` y el cuerpo se valida con `body` (añada `contentType: "response"` para que la respuesta sea la del handler y no un `303`).

Una API pública que otros orígenes llaman con `fetch` y CORS necesita, además de `origin: "none"`, las cabeceras CORS en su middleware o proxy; Meeko no las añade. Sin cookie de sesión (un token en `authorization`), el navegador del visitante no aporta credenciales que otra web pueda aprovechar.

**`session.create()` protege el inicio de sesión también fuera de las guardas.** Desde `1.2`, en una petición `POST`, `PUT`, `PATCH` o `DELETE`, `context.session.create()` sólo crea la sesión si el `Origin` de esa petición ya se comprobó (por la guarda de la ruta o en una mutación autenticada que superó Origin y CSRF) o si está permitido en ese momento; si no, rechaza con `403 INVALID_ORIGIN` sin tocar el store ni enviar la cookie. Desde `1.8`, la guarda de la ruta rechaza antes esas peticiones, así que esta comprobación cubre sobre todo a un host propio que llama a `SessionManager.load` sin pasar por `executeApiRoute` o `executeRpc`; en desarrollo, su primer rechazo escribe un aviso. Un `SessionHandle` que no cargó `SessionManager.load` (construido a mano) no conoce su petición y crea la sesión como antes.

Ambos son cambios incompatibles publicados en un minor como corrección de seguridad, según la [política de estabilidad](stability.md#excepciones-aprobadas): el de `1.2` para `session.create()` y el de `1.8` para todas las mutaciones. La [guía de `1.8`](migration-1.8.md#origin-en-todas-las-mutaciones) explica qué hacer con webhooks, APIs públicas y clientes de otros orígenes.

### Fetch Metadata

Desde `1.10`, antes de comparar `Origin`, Meeko lee la cabecera `Sec-Fetch-Site` que los navegadores actuales envían en cada petición. Se aplica donde se comprueba `Origin` (los `POST`, `PUT`, `PATCH` y `DELETE` de `defineApiRoute`, toda llamada de `defineRpc`, los formularios nativos y `session.create()`), haya o no sesión de Meeko, así que protege igual a una aplicación que autentica con sus propias cookies:

| `Sec-Fetch-Site`      | Resultado                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------- |
| `same-origin`         | Decide `Origin`, como hasta ahora.                                                                            |
| `none`                | Decide `Origin` (una acción del usuario, como un marcador; los navegadores no la usan en mutaciones).         |
| `same-site`           | `403 INVALID_ORIGIN`, salvo que `Origin` esté en `allowedOrigins` (por ejemplo, `https://admin.example.com`). |
| `cross-site`          | `403 INVALID_ORIGIN`, salvo que `Origin` esté en `allowedOrigins`.                                            |
| ausente (script, SSR) | Decide `Origin`, como hasta ahora.                                                                            |

Es defensa en profundidad: un navegador ya envía un `Origin` que delata otra web, y `Sec-Fetch-Site` añade la palabra del navegador frente a un `Origin` reescrito por un intermediario o un proxy mal configurado. No relaja nada: `Origin` se sigue exigiendo con o sin la cabecera, y `same-site` sólo pasa con un origen que la aplicación declara, porque un subdominio hermano (otra aplicación, contenido de usuarios) no es de confianza por compartir dominio. Las rutas con `origin: "none"` (webhooks, cron, APIs públicas) siguen exentas sin sesión. Los clientes `api.*` y `rpc.*` del SSR, `createLocalCalls`, los scripts y las apps nativas no envían la cabecera y no cambian. En `meeko dev`, los orígenes de `dev.allowedHosts` cuentan como declarados.

### Revocación durante una petición

Revocar una familia también detiene el trabajo que ya había pasado la autenticación:

- **Peticiones en curso.** `SessionHandle.signal` se aborta con `SessionRevokedError` cuando se revoca la familia de su sesión, y `RequestContext.signal` combina esa señal con la de la petición (`AbortSignal.any`, creada al leerla por primera vez). Ambas señales se abortan aunque el código sólo conserve la señal y no el handle ni el contexto. Pase `context.signal` a `fetch`, consultas y otras operaciones cancelables. `SessionRevokedError` es un `ApiError` con código `SESSION_REVOKED` y estado `401`; si escapa del handler, la respuesta es ese `401`. La petición que llama a `revoke()` no se aborta, porque debe enviar la cookie vacía.
- **Sockets abiertos.** Las conexiones Socket cuya sesión de handshake pertenece a la familia revocada se cierran de inmediato con `1008` ("Session revoked"), sin esperar a otro evento.
- **Otras instancias.** Dentro de la misma instancia, `revoke()` aborta siempre. Para alcanzar a otras instancias, el store implementa `subscribeRevocations(listener)`, que devuelve, o promete, un `Unsubscribe`. `RedisSessionStore` la ofrece cuando recibe `subscriber` (una conexión dedicada, por ejemplo `client.duplicate()`). El script de `revokeFamily` publica el `familyId` en `<prefix>revoked` en la misma operación atómica que borra la sesión. `MemorySessionStore` avisa a los `SessionManager` del mismo proceso que lo comparten. `SqlSessionStore` no tiene notificación: sin ella, las demás instancias sólo detectan la revocación al releer el store.
- **Inicio de la suscripción.** `SessionManager` se suscribe en la primera llamada a `load` y espera la confirmación antes de autenticar. Si la suscripción falla, `load` rechaza esa petición y la siguiente lo reintenta. `SessionManager.close()` cancela la suscripción.

La notificación es asíncrona: entre el borrado en el store y la llegada del aviso, otra instancia puede seguir ejecutando código. Antes de un efecto irreversible (un pago, un envío, un borrado), llame `await context.session.verify()`. Relee el store y lanza `SessionRevokedError` si la sesión fue revocada, reemplazada por una rotación o caducó; sin sesión no hace nada.

Límites conocidos de la notificación:

- **Suscriptor Redis desconectado.** Redis pub/sub no guarda mensajes: las revocaciones publicadas mientras el `subscriber` de una instancia está desconectado se pierden para esa instancia, aunque node-redis restablezca la suscripción al reconectar. El borrado en el store sí es atómico, así que esas sesiones dejan de valer en cuanto se releen: cada petición nueva y cada evento de Socket releen la sesión, y una entrega de broadcast la relee si pasó más de `sessionRefreshMs` desde la última lectura. Lo que no se detecta es el trabajo ya autenticado en esa instancia: una petición en curso no se aborta y un socket sin tráfico permanece abierto hasta su siguiente evento o entrega. Use `verify()` antes de efectos irreversibles y vigile los eventos de reconexión del cliente Redis.
- **Ventana de revocaciones recientes.** Cada instancia recuerda las familias revocadas durante 60 segundos, hasta 4096; con más revocaciones en esa ventana olvida primero las más antiguas. Un handle cuyo registro se leyó antes del aviso y se crea después de que su familia salga de esa memoria no se aborta al registrarse, pero `verify()` y la siguiente relectura sí detectan la revocación, porque el registro ya no existe.
- **Avisos falsificables.** Cualquiera con permiso `PUBLISH` sobre el Redis puede publicar un `familyId` en `<prefix>revoked`. El aviso no borra datos ni concede acceso, pero aborta las peticiones en curso y cierra los sockets de esa familia en todas las instancias (denegación de servicio). Restrinja con ACL de Redis quién puede publicar en ese canal.

Un almacenamiento caído propaga error y no concede acceso. No se debe usar un store en memoria en producción. `Secure` requiere HTTPS en despliegue; configure el proxy y `MEEKO_PUBLIC_ORIGIN` acorde al origen público.

## Autenticación externa

Desde `1.10`, una aplicación que autentica con otro proveedor (Supabase Auth, Auth.js, un IdP propio con cookies o tokens) puede prescindir de las sesiones de Meeko. Son tres piezas:

- **`sessions: false`** en `server/runtime.ts`: producción arranca sin `MEEKO_REDIS_URL` ni store. Usar `context.session` (también `session` en el middleware de ruta de servidor y en Socket) lanza un error que lo explica, en lugar de devolver una sesión vacía. `rateLimit` cuenta en la memoria de cada instancia, con un aviso en producción. Las variables `MEEKO_SESSION_*` no se aplican.
- **`services` por petición recibe `cookies`**, las mismas de `context.cookies`: el cliente del proveedor lee y escribe sus cookies durante el inicio de sesión, el cierre y la renovación del token, y lo escrito llega a la respuesta. Al ser los mismos servicios de toda la petición, el middleware, la página y sus llamadas a API y RPC comparten el cliente.
- **`isAuthenticated(context)`** decide `auth: "required"` de API, RPC y Socket; devolver `false` responde `401 UNAUTHENTICATED`. Con `sessions: false` y sin él, `auth: "required"` es un error de configuración (`500`), nunca un `401` silencioso. Para tener el usuario en el handler, use `locals`; para reglas por recurso, `authorize`.

```ts
// server/runtime.ts
import { createServerClient } from '@supabase/ssr'

export default defineServerRuntime(({ env }) => ({
	sessions: false,
	allowedOrigins: ['https://admin.example.com'],
	services: (request, { cookies }) => {
		const supabase = createServerClient(env.SUPABASE_URL!, env.SUPABASE_ANON_KEY!, {
			cookies: {
				getAll: () => cookies.getAll(),
				setAll: (list) => list.forEach(({ name, value, options }) => cookies.set(name, value, options)),
			},
		})
		// Una sola consulta al proveedor por petición, aunque varios sitios pregunten por el usuario.
		let user: ReturnType<typeof supabase.auth.getUser> | undefined
		return { supabase, user: () => (user ??= supabase.auth.getUser()) }
	},
	isAuthenticated: async ({ services }) => (await services.user()).data.user !== null,
}))
```

```ts
// server/rpc/projects/create.ts
export default defineRpc({
	auth: 'required',
	input: projectInput,
	output: projectOutput,
	locals: async ({ services }) => (await services.user()).data.user!,
	handler: async ({ input, locals, context }) => {
		const { data, error } = await context.services.supabase.from('projects').insert({ ...input, owner: locals.id }).select().single()
		if (error) throw new ApiError('PROJECT_NOT_CREATED', 409)
		return data
	},
})
```

Las páginas se protegen con un middleware de ruta de servidor, que también puede renovar la sesión del proveedor antes del `<script server>`:

```ts
// app/middleware/auth.server.ts
export default defineServerRouteMiddleware(
	async ({ services, url }) => {
		const { data } = await services.user()
		if (!data.user) redirect(`/login?next=${encodeURIComponent(url.pathname)}`)
	},
	{ global: false },
)
```

`allowedOrigins` del runtime sólo vale cuando Meeko crea el gestor (sin `sessions` o con `sessions: false`); con un `SessionManager` propio, declárelos en él. Sin sesión de Meeko no hay token CSRF: las mutaciones se protegen con [`Origin`](#origin-en-mutaciones-anónimas), [Fetch Metadata](#fetch-metadata) y `SameSite=Lax`, el valor por defecto de `context.cookies`. No relaje `SameSite` de las cookies de autenticación a `None` salvo que las necesite otro sitio. `isAuthenticated` también vale con sesiones de Meeko, por ejemplo para aceptar una sesión o un token en `authorization`: `({ session, services }) => session.current !== undefined || services.apiToken() !== undefined`.

En Socket, `isAuthenticated` decide el handshake y cada evento entrante; las entregas de un broadcast no lo vuelven a preguntar. El handshake lee cookies, pero no puede escribirlas: no hay respuesta HTTP que las lleve.

### Cookies de la petición

`context.cookies` (desde `1.10`) está en todo el código de servidor que recibe un contexto: `usePage().context` del `<script server>` y del `load`, `defineApiRoute`, `defineRpc` (incluidos `authorize`, `locals` y `rateLimit.key`), `defineServerRouteMiddleware` (`cookies` y `context.cookies`), la función `services` del runtime y, sólo para leer, el handshake de Socket.

```ts
context.cookies.get('locale') // valor decodificado, o undefined
context.cookies.getAll() // [{ name, value }], lo que espera @supabase/ssr
context.cookies.has('sb-access-token')
context.cookies.set('locale', 'es', { maxAge: 365 * 24 * 60 * 60 })
context.cookies.delete('locale')
```

- **Valores seguros por defecto.** `Path=/`, `HttpOnly`, `SameSite=Lax` y `Secure` en producción (y en desarrollo sobre HTTPS); cualquiera se puede cambiar en `options`. Acepta la forma de `CookieSerializeOptions` del paquete `cookie` (`sameSite: "lax"`, `priority: "high"`, `httpOnly: false`), así que las opciones de un SDK pasan tal cual.
- **Validación.** Un nombre que no es un _token_ de RFC 6265, una ruta que no empieza por `/`, un dominio inválido, `SameSite=None` o `Partitioned` sin `Secure`, los prefijos `__Secure-` y `__Host-` sin sus requisitos o una cookie de más de 4096 bytes lanzan un error y no se envía nada. Los valores se codifican con `encodeURIComponent` y se decodifican al leer, como hace el paquete `cookie`.
- **Leer lo escrito.** Una lectura ve lo escrito antes en la misma petición: si un middleware renueva un token, el `load`, el `<script server>` y las llamadas `api.*` y `rpc.*` del SSR leen el nuevo. Borrar o escribir con `maxAge` `0` la quita de las lecturas.
- **Cualquier respuesta.** Las cookies escritas se añaden como `Set-Cookie` a la respuesta que se produzca: JSON, `204`, una redirección de `redirect()` o de un middleware, un error (también uno de la página o de un `ApiError`), el `303` de un formulario nativo, una página o un stream, y el `Response` propio de un handler con `contentType: "response"`, que conserva sus propias `Set-Cookie`. Otra escritura con el mismo nombre, ruta y dominio sustituye a la anterior, así que cada cookie sale una sola vez.
- **La sesión de Meeko** se lee como cualquier cookie, pero sólo se escribe con `context.session`: `set` y `delete` con su nombre lanzan un error. Su cookie y su token CSRF siguen igual.
- **Streaming.** En una página `render: "stream"`, las cabeceras salen con el primer byte. Escribir una cookie o una cabecera después, por ejemplo dentro de un `defer()`, lanza `RESPONSE_LOCKED` (`500`) y sólo falla ese valor diferido, como `SESSION_LOCKED` con la sesión. Escriba en el middleware, en el `load` o en el `<script server>` antes de devolver los valores diferidos.
- **Caché.** Una página con `cache` cuya respuesta escribe una cookie no se guarda ni se sirve como compartida, como cuando crea una sesión. Una página que sólo lee cookies de autenticación sí puede guardarse: no declare `cache` en páginas personalizadas.

`context.responseHeaders` añade cabeceras de la misma forma; véase [Cabeceras de la respuesta](framework-server.md#cabeceras-de-la-respuesta). `defineServerMiddleware` no tiene contexto: lee `request.headers.get("cookie")` y modifica el `Response` que devuelve `next()`.
