# OAuth 2 y OpenID Connect

Esta guía desarrolla [Autenticación y sesiones](framework-auth.md).

Desde `1.15`, `@meekojs/meeko/auth` incluye un cliente OAuth 2 / OpenID Connect para «Entrar con Google», «Entrar con Microsoft», «Entrar con GitHub» o con cualquier proveedor OIDC (Keycloak, Auth0, Okta, Authentik, Zitadel, Cognito…). Implementa el flujo Authorization Code con PKCE y verifica los ID tokens con Web Crypto, sin dependencias: funciona igual en Node, Bun, Deno y Cloudflare Workers. La aplicación escribe dos rutas cortas y decide qué cuenta corresponde a cada identidad; la sesión es la de Meeko (`context.session`).

## Qué hace Meeko por usted

- **PKCE siempre**, con `S256`: el `code_verifier` (32 bytes aleatorios) nunca sale del servidor salvo en la cookie de la transacción, así que un código robado no se puede canjear.
- **`state` y `nonce`** de 32 bytes aleatorios. El `state` se compara en tiempo constante con el guardado y el `nonce` del ID token con el de la transacción.
- **La transacción vive en una cookie** `__Host-meeko.oauth.<id>`: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, sin `Domain` y con `Max-Age` de diez minutos. El callback la exige, la borra antes de comprobar nada más (un callback no se puede repetir) y rechaza las de más de diez minutos.
- **Discovery** (`/.well-known/openid-configuration`) con el `issuer` comparado exactamente, en caché una hora; **JWKS** en caché diez minutos, con una nueva descarga ante un `kid` desconocido (rotación de claves) como mucho cada 30 segundos y compartida entre peticiones simultáneas. Si el proveedor falla al renovarlos, las copias guardadas siguen valiendo hasta 24 horas más (_stale-if-error_), nunca para un `kid` desconocido.
- **Verificación completa del ID token**: sólo JWS compacto; `RS256`, `RS384`, `RS512`, `PS256`, `PS384`, `PS512`, `ES256`, `ES384` y `EdDSA` (Ed25519); `none` y `HS*` se rechazan siempre, y un `alg` debe estar en la lista del proveedor y coincidir con el `kty`, la curva, el `alg` y el `use` de la clave. Después, `iss`, `aud`, `azp`, `exp`, `iat`, `nbf`, `nonce`, `auth_time` con `max_age` y `at_hash`, con 60 segundos de tolerancia entre relojes.
- **Defensa frente a la mezcla de proveedores**: el parámetro `iss` de la respuesta (RFC 9207) se comprueba si llega y se exige si el proveedor lo anuncia; cada transacción recuerda su proveedor y cada proveedor tiene su propia URI de redirección.
- **Peticiones acotadas** al proveedor: límite de tiempo (10 s, combinado con `context.signal`), de tamaño, sin seguir redirecciones y sólo JSON.
- **Errores tipados** (`OAuthError`, un `ApiError`) que nunca contienen tokens, códigos ni secretos.
- **`next` protegido** frente a redirecciones abiertas: sólo rutas de este origen.

## Configuración

### Variables

```sh
# .env (desarrollo; en producción, las del entorno)
MEEKO_PUBLIC_ORIGIN=https://example.com   # el origen exacto tras el proxy HTTPS
GOOGLE_CLIENT_ID=1234-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-…
GITHUB_CLIENT_ID=Iv23li…
GITHUB_CLIENT_SECRET=…
ENTRA_TENANT_ID=0d7c8a4e-1b2f-4c3d-9e8f-7a6b5c4d3e2f
ENTRA_CLIENT_ID=…
ENTRA_CLIENT_SECRET=…
```

La **URI de redirección** que registra en cada proveedor es, por defecto, `<origen>/api/auth/<proveedor>/callback`: `https://example.com/api/auth/google/callback` en producción y `http://localhost:4173/api/auth/google/callback` en desarrollo. El cliente la calcula con el origen de la petición, que tras un proxy es el de `MEEKO_PUBLIC_ORIGIN`; el proveedor la compara carácter a carácter, así que `localhost` y `127.0.0.1` son URIs distintas. `redirectUri` la cambia: una ruta (`"/auth/{provider}/callback"`) o una URL absoluta, con `{provider}` sustituido por el id.

### El cliente

Cree el cliente una vez y reutilícelo: guarda en memoria el discovery y los JWKS.

```ts
// server/utils/oauth.ts
import { createOAuthClient, github, google, microsoftEntraId } from '@meekojs/meeko/auth'

export const oauth = createOAuthClient({
	providers: {
		google: google({ clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET }),
		microsoft: microsoftEntraId({ tenant: process.env.ENTRA_TENANT_ID!, clientId: process.env.ENTRA_CLIENT_ID!, clientSecret: process.env.ENTRA_CLIENT_SECRET }),
		github: github({ clientId: process.env.GITHUB_CLIENT_ID!, clientSecret: process.env.GITHUB_CLIENT_SECRET }),
	},
})
```

El id de cada proveedor (letras, dígitos, `-` y `_`, hasta 32) es el segmento `[provider]` de las rutas. Las opciones de `createOAuthClient`:

| Opción           | Por defecto                     | Descripción                                                                                                       |
| ---------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `providers`      | —                               | Proveedores por id, creados con `oidc`, `google`, `microsoftEntraId`, `github` u `oauth2`.                        |
| `redirectUri`    | `/api/auth/{provider}/callback` | Ruta o URL absoluta registrada en los proveedores.                                                                |
| `defaultNext`    | `/`                             | Destino tras el login si no llegó un `next` válido.                                                               |
| `clockSkewMs`    | `60000`                         | Tolerancia entre relojes para `exp`, `iat`, `nbf` y `auth_time` (como mucho diez minutos).                        |
| `timeoutMs`      | `10000`                         | Límite de cada petición al proveedor.                                                                             |
| `discoveryTtlMs` | una hora                        | Cuánto se reutiliza un discovery.                                                                                 |
| `jwksTtlMs`      | diez minutos                    | Cuánto se reutiliza un JWKS.                                                                                      |
| `jwksCooldownMs` | `30000`                         | Tiempo mínimo entre dos descargas del mismo JWKS, también ante un `kid` desconocido.                              |
| `staleIfErrorMs` | 24 horas                        | Cuánto más allá de su caducidad se usan el discovery y el JWKS guardados si el proveedor falla; `0` lo desactiva. |
| `secureCookies`  | la petición es `https:`         | Cookie `__Host-…` con `Secure`; en `http://localhost` se llama `meeko.oauth.*` sin `Secure`.                      |
| `fetch`, `now`   | los globales                    | Para pruebas.                                                                                                     |

Todos los proveedores aceptan `clientId`, `clientSecret`, `clientAuthentication` (`client_secret_basic` por defecto con secreto, `client_secret_post` o `none` para un cliente público sin secreto), `scopes` y `authorizationParams` (parámetros extra, como `{ prompt: "select_account" }`; los que gestiona el cliente, como `state` o `redirect_uri`, lanzan `TypeError`).

### Google

1. En Google Cloud Console, **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**, tipo «Aplicación web».
2. En «URI de redireccionamiento autorizados», `https://example.com/api/auth/google/callback` y, para desarrollo, `http://localhost:4173/api/auth/google/callback`.
3. Copie el ID y el secreto en `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`.

```ts
google({ clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET })
// Sólo cuentas de un dominio de Google Workspace, con refresh token:
google({ clientId, clientSecret, hostedDomain: 'example.com', offline: true })
```

- Pide `openid email profile`. Google firma con `RS256` y emite `iss` como `https://accounts.google.com` o `accounts.google.com`: ambos valen y el perfil usa siempre `https://accounts.google.com`, así que la clave de la cuenta no cambia.
- `hostedDomain` envía `hd` y exige que el ID token lleve ese `hd`: el parámetro sólo filtra la pantalla de Google, el claim es la comprobación. Sin la opción, entra cualquier cuenta de Google.
- `offline: true` añade `access_type=offline` y `prompt=consent`; sin ellos, Google no emite refresh token.

### Microsoft Entra ID

1. En el centro de administración de Microsoft Entra, **Registros de aplicaciones → Nuevo registro**. Elija los tipos de cuenta: un inquilino, cualquier organización o también cuentas personales.
2. En **Autenticación → Agregar una plataforma → Web**, la URI `https://example.com/api/auth/microsoft/callback`.
3. En **Certificados y secretos**, un secreto de cliente; el «Id. de aplicación (cliente)» es `ENTRA_CLIENT_ID` y el «Id. de directorio (inquilino)» es `ENTRA_TENANT_ID`.

```ts
// Un inquilino: iss y tid deben ser exactamente los suyos.
microsoftEntraId({ tenant: process.env.ENTRA_TENANT_ID!, clientId, clientSecret })
// Varias organizaciones, sólo las que usted admite:
microsoftEntraId({ tenant: 'organizations', clientId, clientSecret, allowedTenants: ['0d7c8a4e-…', '6f1e2d3c-…'] })
```

- `tenant` es el GUID del inquilino, `organizations` (cuentas profesionales o educativas), `consumers` (cuentas personales de Microsoft) o `common` (ambas). Un dominio como `contoso.onmicrosoft.com` lanza `TypeError`: use el GUID, que es el que aparece en `iss`.
- Con `common` y `organizations`, el discovery publica el emisor como plantilla, `https://login.microsoftonline.com/{tenantid}/v2.0`. El cliente toma el `tid` del token ya verificado (debe ser un GUID) y exige que `iss` sea la plantilla con ese `tid`; nunca rellena la plantilla con otro valor. `organizations` rechaza además las cuentas personales. **Sin `allowedTenants`, entra cualquier organización de Microsoft**: si la aplicación no es pública, decida quién tiene acceso.
- El emisor del perfil es el del inquilino (`https://login.microsoftonline.com/<tid>/v2.0`), así que `(issuer, subject)` identifica la cuenta. `sub` es distinto por aplicación; si necesita el id del usuario en el directorio, léalo de `claims.oid`.
- **El correo de Entra ID no prueba la propiedad del buzón**: el administrador de cualquier inquilino puede escribir cualquier `email` (el ataque conocido como _nOAuth_). `emailVerified` sólo es `true` con el claim opcional `xms_edov` (actívelo en **Configuración de tokens → Agregar notificación opcional**) o con `email_verified`.
- Para un refresh token, añada el scope `offline_access`: `scopes: ["openid", "email", "profile", "offline_access"]`.

### GitHub

1. En **Settings → Developer settings → OAuth Apps → New OAuth App** (o una GitHub App con «Request user authorization»).
2. «Authorization callback URL»: `https://example.com/api/auth/github/callback`. Una OAuth App admite una sola URL: cree otra para desarrollo.

```ts
github({ clientId: process.env.GITHUB_CLIENT_ID!, clientSecret: process.env.GITHUB_CLIENT_SECRET })
github({ clientId, clientSecret, enterpriseUrl: 'https://github.example.com' }) // GitHub Enterprise Server
```

- GitHub es OAuth 2 sin OpenID Connect: no hay ID token ni discovery. El perfil sale de `GET /user` y el correo de `GET /user/emails`, con `X-GitHub-Api-Version: 2022-11-28`.
- `subject` es el **id numérico** del usuario, que no cambia; el `login` sí puede cambiar y va en `name` si no hay nombre.
- `email` es el **principal verificado** de `/user/emails`. Sin el scope `user:email` o sin un principal verificado, `email` es `undefined`: el correo público de `/user` no se usa, porque no tiene por qué estar verificado.
- Pide `read:user user:email` y se autentica con `client_secret_post`. GitHub responde sus errores de token con `200` y `{ "error": … }`: el cliente los convierte en `OAUTH_TOKEN_ERROR`.
- GitHub no tiene revocación RFC 7009 (`revoke` lanza `OAUTH_UNSUPPORTED`) ni cierre de sesión (`logoutUrl` devuelve `undefined`).

### Otros proveedores OpenID Connect

`oidc` configura cualquier proveedor con discovery:

```ts
oidc({ issuer: 'https://sso.example.com/realms/main', clientId: 'web', clientSecret: process.env.KEYCLOAK_SECRET })
oidc({ issuer: 'https://tenant.eu.auth0.com/', clientId, clientSecret }) // Auth0: con la barra final
```

- `issuer` se compara **exactamente** con el del discovery y con el `iss` de los tokens, con o sin `/` final tal como lo escriba el proveedor. Copie el valor de `issuer` de su `/.well-known/openid-configuration`.
- Los algoritmos permitidos son los de `id_token_signing_alg_values_supported` que el cliente sabe verificar (o `RS256` si el proveedor no los lista); `algorithms: ["ES256"]` los restringe.
- `additionalAudiences` acepta otras audiencias además del client id; sin ella, un `aud` con varias se rechaza. Con varias, `azp` debe ser el client id.
- `userInfo: true` pide UserInfo tras el callback y completa los campos que falten del perfil, comprobando que su `sub` es el del ID token.

### Otros proveedores OAuth 2

Para un proveedor sin OpenID Connect, `oauth2` recibe los endpoints y una función `profile` que lee el usuario con el access token. `fetchJson` hace un `GET` a una URL `https:` con `Authorization: Bearer`, el mismo límite de tiempo y tamaño y sin seguir redirecciones:

```ts
oauth2({
	issuer: 'https://discord.com',
	clientId: process.env.DISCORD_CLIENT_ID!,
	clientSecret: process.env.DISCORD_CLIENT_SECRET,
	authorizationEndpoint: 'https://discord.com/oauth2/authorize',
	tokenEndpoint: 'https://discord.com/api/oauth2/token',
	revocationEndpoint: 'https://discord.com/api/oauth2/token/revoke',
	scopes: ['identify', 'email'],
	profile: async ({ fetchJson }) => {
		const user = (await fetchJson('https://discord.com/api/users/@me')) as { id: string; email?: string; verified?: boolean; global_name?: string }
		return { subject: user.id, email: user.email, emailVerified: user.verified === true, name: user.global_name }
	},
})
```

`issuer` es el identificador del proveedor en `OAuthProfile.issuer`: forma la clave de la cuenta, así que no lo cambie después. `subject` debe ser un id estable, nunca el correo ni un nombre de usuario que pueda cambiar. Si `profile` lanza otro error, el callback lanza `OAUTH_INVALID_PROVIDER_RESPONSE` con el original en `cause`. Si el proveedor ofrece OIDC, use `oidc`: verifica la identidad con una firma en lugar de confiar en una llamada a la API.

## Las dos rutas

El parámetro de ruta, en `shared/`:

```ts
// shared/schemas/auth.ts
import * as v from 'valibot'
export const providerParams = v.object({ provider: v.string() })
```

El login responde una redirección al proveedor:

```ts
// server/api/auth/[provider]/login.get.ts
import { providerParams } from '../../../../shared/schemas/auth.js'
import { oauth } from '../../../utils/oauth.js'

export default defineApiRoute({
	params: providerParams,
	contentType: 'response',
	rateLimit: { limit: 20, window: '1m' },
	handler: ({ params, context }) => oauth.login(context, params.provider),
})
```

El callback verifica, busca o crea la cuenta, inicia la sesión y vuelve a `next`:

```ts
// server/api/auth/[provider]/callback.get.ts
import { OAuthError } from '@meekojs/meeko/auth'
import { providerParams } from '../../../../shared/schemas/auth.js'
import { findOrCreateUser } from '../../../utils/accounts.js'
import { oauth } from '../../../utils/oauth.js'

export default defineApiRoute({
	params: providerParams,
	contentType: 'response',
	rateLimit: { limit: 20, window: '1m' },
	handler: async ({ params, context }) => {
		try {
			const result = await oauth.callback(context, params.provider)
			const user = await findOrCreateUser(result.profile)
			await context.session.create({ userId: user.id }, { subject: user.id })
			return result.redirect()
		} catch (error) {
			if (!(error instanceof OAuthError)) throw error
			console.warn('oauth', params.provider, error.code, error.reason ?? error.providerError ?? '', context.requestId)
			return new Response(null, { status: 303, headers: { location: `/login?error=${error.code.toLowerCase()}` } })
		}
	},
})
```

Y el enlace, una navegación normal (no `api.*`, porque la respuesta es una redirección):

```html
<a href="/api/auth/google/login?next=%2Fdashboard">Entrar con Google</a>
```

- **`next`** sale de `?next=` (o de `login(context, provider, { next })`) y debe ser una ruta de este origen: empieza por una sola `/`, sin `\` ni caracteres de control, y sigue en el mismo origen al resolverla, como mucho 512 caracteres. Una URL absoluta (también una de este origen), `//otro.example`, `/\otro.example` o `/.//otro.example` se sustituyen por `defaultNext`. Se valida en el login y otra vez en el callback.
- **`{ subject: user.id }`** asocia la sesión al usuario (el ID de su cuenta, no el `sub` del proveedor, que sólo identifica la identidad externa): sin él no hay «Dispositivos conectados» ni `revokeAll()`, `revokeOthers()` o `SessionManager.revokeSubject` (véase [Sesiones de un usuario](framework-auth.md#sesiones-de-un-usuario)). Con [`useAuth()`](framework-auth-composable.md), `logout()` cierra la sesión de Meeko y `logout({ everywhere: true })` todas las del usuario.
- **El callback es un `GET`.** Meeko no comprueba `Origin` en un `GET` (la navegación desde el proveedor no lo lleva); el `state` ligado a la cookie es la protección frente al CSRF y al _login CSRF_. `context.session.create()` funciona en un `GET` y rota el ID de la sesión.
- **La cookie se borra en cualquier caso**, también si el callback falla, y la respuesta lleva `Cache-Control: no-store` y `Referrer-Policy: no-referrer`, también la de error.
- **Sin `try/catch`**, un `OAuthError` responde su estado con `{ code }`, como cualquier `ApiError`; con él, la aplicación elige la página de error. Registre `code`, `reason` y `providerError`: no contienen tokens.
- `login` acepta `{ next, scopes, prompt, loginHint, maxAgeSeconds, authorizationParams }`. `maxAgeSeconds` envía `max_age` y hace que el callback exija un `auth_time` reciente: úselo para pedir de nuevo las credenciales antes de una acción sensible.
- `authorizationUrl(context, provider, options)` hace lo mismo que `login` pero devuelve la URL, para redirigir con `redirect()` desde una página.

### Varias pestañas a la vez

Cada login escribe su propia cookie, cuyo nombre lleva los primeros 16 caracteres (96 bits) de su `state`, así que dos pestañas pueden iniciar sesión a la vez sin pisarse y el callback encuentra la suya sin probar las demás. Como mucho quedan cinco: un login nuevo borra las más antiguas, para que los logins abandonados no hagan crecer la cabecera `Cookie` (cada una ocupa unos 300 bytes). La alternativa, una sola cookie con una lista, perdería transacciones cuando dos pestañas la reescriben a la vez.

La cookie no está cifrada ni firmada, a propósito: es `HttpOnly` y `__Host-` (ningún subdominio puede escribirla ni leerla), y lo único que contiene que un tercero no debe ver, el `code_verifier`, sólo sirve con un código emitido para ese mismo navegador. Así no hay ninguna clave que gestionar ni rotar.

## Enlazar cuentas

Identifique cada cuenta externa por **`(profile.issuer, profile.subject)`** y nunca por el correo:

```sql
CREATE TABLE oauth_accounts (
  issuer text NOT NULL,
  subject text NOT NULL,
  user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (issuer, subject)
);
```

```ts
// server/utils/accounts.ts
import type { OAuthProfile } from '@meekojs/meeko/auth'

export async function findOrCreateUser(profile: OAuthProfile): Promise<{ id: number }> {
	const linked = await db.oneOrNone('SELECT user_id AS id FROM oauth_accounts WHERE issuer = $1 AND subject = $2', [profile.issuer, profile.subject])
	if (linked) return linked
	// Sólo un correo verificado por el proveedor puede unir esta identidad a una cuenta existente.
	const existing = profile.emailVerified && profile.email ? await db.oneOrNone('SELECT id FROM users WHERE email = lower($1)', [profile.email]) : null
	const user = existing ?? (await db.one('INSERT INTO users (email, name) VALUES (lower($1), $2) RETURNING id', [profile.emailVerified ? profile.email : null, profile.name]))
	await db.none('INSERT INTO oauth_accounts (issuer, subject, user_id) VALUES ($1, $2, $3)', [profile.issuer, profile.subject, user.id])
	return user
}
```

- `subject` es estable y único dentro de su emisor; un correo cambia de dueño, se repite entre proveedores y algunos proveedores no lo verifican.
- **Use `email` para enlazar sólo si `emailVerified` es `true`**. Si no, quien escriba el correo de otra persona en su cuenta del proveedor entraría en la cuenta de la víctima. Ante la duda, `emailVerified` es `false`: Entra ID sin `xms_edov`, GitHub sin un principal verificado, un `email_verified` que no es el booleano `true`.
- Más seguro todavía: no enlace automáticamente. Si el correo verificado ya tiene una cuenta, pida al usuario que inicie sesión con su método anterior y enlace el proveedor desde su perfil, con su sesión ya abierta.
- Para Google con `hostedDomain` o Entra ID con un inquilino, `profile.issuer` ya restringe la organización; con varias, compruebe `claims.tid` o `claims.hd` si la autorización depende de ellas.

## Renovar, revocar y cerrar sesión

La sesión de Meeko es independiente de los tokens del proveedor: para iniciar sesión no hace falta guardarlos. Guárdelos sólo si la aplicación llama a la API del proveedor (Google Drive, la API de GitHub) y, entonces, **cifre el refresh token en reposo** y nunca lo envíe al navegador.

```ts
const tokens = await oauth.refresh('google', storedRefreshToken, { subject: account.subject })
// tokens.refreshToken es el nuevo si el proveedor lo rotó, o el mismo si no.
```

- `refresh` lanza `OAUTH_TOKEN_ERROR` con `providerError: "invalid_grant"` si el refresh token caducó o se revocó: borre el guardado y pida al usuario que inicie sesión de nuevo. Un ID token nuevo se verifica (sin `nonce`) y, con `subject`, debe ser del mismo usuario.
- `revoke(provider, token, { tokenTypeHint })` revoca en el proveedor (RFC 7009). Un token ya inválido no es un error; un proveedor sin `revocation_endpoint` lanza `OAUTH_UNSUPPORTED`.
- `userInfo(provider, accessToken, { subject })` lee UserInfo y lanza `OAUTH_USERINFO_MISMATCH` si su `sub` no es `subject`.
- `verifyIdToken(provider, idToken, { nonce, maxAgeSeconds, accessToken })` verifica un ID token recibido por otra vía. Sin `nonce`, el claim no se comprueba: páselo siempre que lo haya enviado.

Para cerrar también la sesión del proveedor (RP-Initiated Logout), revoque primero la de Meeko y devuelva la URL de `logoutUrl`, que el navegador abre:

```ts
// server/api/auth/logout.post.ts
import { logoutResult } from '../../../shared/schemas/auth.js'
import { oauth } from '../../utils/oauth.js'

export default defineApiRoute({
	auth: 'required',
	response: logoutResult, // v.object({ url: v.nullable(v.string()) })
	handler: async ({ context }) => {
		const { provider, idToken } = context.session.current!.data
		await context.session.revoke()
		const url = await oauth.logoutUrl(provider, { idTokenHint: idToken, postLogoutRedirectUri: 'https://example.com/' })
		return { url: url?.href ?? null }
	},
})
```

```ts
const { url } = await api.auth.logout.post()
location.assign(url ?? '/')
```

`logoutUrl` añade `client_id`, `id_token_hint`, `post_logout_redirect_uri` (una URL absoluta registrada en el proveedor) y `state`, conservando la consulta del `end_session_endpoint`; devuelve `undefined` si el proveedor no lo tiene (GitHub y `oauth2`). Para usar `id_token_hint`, guarde `result.tokens.idToken` en la sesión al iniciarla; sin él, el proveedor suele preguntar qué cuenta cerrar.

## Cloudflare Workers y otros runtimes

El cliente sólo usa `fetch`, Web Crypto (`crypto.subtle`, también Ed25519), `AbortSignal.timeout` y `AbortSignal.any`, que existen en Node 24, Bun, Deno y Workers; las peticiones usan `redirect: "manual"` y rechazan cualquier `3xx`, que todos los runtimes admiten. En Workers no hay `process.env` sin `nodejs_compat`: cree el cliente en la fábrica de `server/runtime.ts`, que recibe los bindings y se ejecuta una vez por aislado, y páselo como servicio:

```ts
// server/runtime.ts
import { createOAuthClient, google } from '@meekojs/meeko/auth'
import { defineServerRuntime } from '@meekojs/meeko/server'

export default defineServerRuntime(({ env }) => {
	const oauth = createOAuthClient({ providers: { google: google({ clientId: env.GOOGLE_CLIENT_ID!, clientSecret: env.GOOGLE_CLIENT_SECRET }) } })
	return {
		// sessions: su SessionManager con D1 o Upstash, como en framework-deployment.md.
		services: { oauth },
	}
})
```

```ts
// server/api/auth/[provider]/login.get.ts
export default defineApiRoute({
	params: providerParams,
	contentType: 'response',
	handler: ({ params, context }) => context.services.oauth.login(context, params.provider),
})
```

La caché de discovery y JWKS vive en la memoria de cada aislado: la primera petición de un aislado nuevo los descarga. Los secretos van en `wrangler secret put`, nunca en `wrangler.toml`.

## Errores

`OAuthError` es un `ApiError` con `code`, `status`, `reason` (con `OAUTH_INVALID_ID_TOKEN`), `providerError` (el `error` del proveedor, sólo con caracteres válidos y como mucho 64) y `providerErrorDescription` (sin caracteres de control, como mucho 256; texto del proveedor, no lo muestre como HTML). Su mensaje interno nunca incluye tokens, códigos, el `code_verifier` ni secretos.

| `code`                            | Estado | Cuándo                                                                                                      |
| --------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------- |
| `OAUTH_UNKNOWN_PROVIDER`          | 404    | El `[provider]` de la ruta no está configurado.                                                             |
| `OAUTH_INVALID_CALLBACK`          | 400    | Faltan `code` o `state`, se repiten, tienen otra forma o la URL es demasiado larga.                         |
| `OAUTH_TRANSACTION_MISSING`       | 400    | No hay cookie para ese `state`: otro navegador, un callback repetido o una cookie caducada.                 |
| `OAUTH_TRANSACTION_INVALID`       | 400    | La cookie no se puede leer.                                                                                 |
| `OAUTH_TRANSACTION_EXPIRED`       | 400    | Pasaron más de diez minutos desde el login.                                                                 |
| `OAUTH_STATE_MISMATCH`            | 400    | El `state` no es el de la transacción.                                                                      |
| `OAUTH_PROVIDER_MISMATCH`         | 400    | La transacción se inició con otro proveedor.                                                                |
| `OAUTH_ISSUER_MISMATCH`           | 400    | El `iss` de la respuesta (RFC 9207) falta cuando el proveedor lo anuncia, o es de otro emisor.              |
| `OAUTH_ACCESS_DENIED`             | 403    | El usuario rechazó el permiso (`error=access_denied`).                                                      |
| `OAUTH_AUTHORIZATION_ERROR`       | 400    | Otro `error=` del proveedor en el callback.                                                                 |
| `OAUTH_TOKEN_ERROR`               | 400    | El endpoint de tokens o de revocación respondió un error OAuth, como `invalid_grant`.                       |
| `OAUTH_INVALID_ID_TOKEN`          | 401    | El ID token no supera la verificación; `reason` dice cuál.                                                  |
| `OAUTH_USERINFO_MISMATCH`         | 401    | El `sub` de UserInfo no es el del ID token.                                                                 |
| `OAUTH_PROVIDER_UNAVAILABLE`      | 502    | Sin respuesta a tiempo, un `5xx`, una redirección, otro tipo de contenido o una respuesta demasiado grande. |
| `OAUTH_INVALID_PROVIDER_RESPONSE` | 502    | Discovery, JWKS, tokens o perfil con otra forma, o un discovery con otro `issuer`.                          |
| `OAUTH_UNSUPPORTED`               | 500    | La operación no existe para ese proveedor, como `revoke` sin `revocation_endpoint`.                         |

Los `reason` de `OAUTH_INVALID_ID_TOKEN` son `malformed`, `type`, `algorithm`, `key`, `signature`, `issuer`, `audience`, `azp`, `expired`, `issued_in_future`, `not_yet_valid`, `nonce`, `auth_time`, `subject`, `at_hash`, `tenant` y `hosted_domain`. Si `context.signal` se aborta (el cliente se fue o se revocó la sesión), el callback rechaza con el motivo del aborto, no con un `OAuthError`. Los errores de configuración (`createOAuthClient`, los presets, un `authorizationParams` reservado) son `TypeError` al arrancar o al llamar.

## Solución de problemas

- **`redirect_uri_mismatch` en el proveedor.** Registre exactamente la URI que envía el cliente: el esquema, el host (`localhost` no es `127.0.0.1`), el puerto y la ruta. Tras un proxy, configure `MEEKO_PUBLIC_ORIGIN`; sin él, el origen sería el interno.
- **`OAUTH_TRANSACTION_MISSING` en el primer intento.** El login y el callback deben tener el mismo origen: una cookie `__Host-` de `https://` no llega a un callback en `http://`, ni la de `localhost` a `127.0.0.1`. Compruebe que el navegador acepta cookies y que nada entre medias (un CDN) las quita. El cliente no admite `response_mode=form_post`: con un `POST` entre sitios, el navegador no envía una cookie `SameSite=Lax`.
- **`OAUTH_INVALID_PROVIDER_RESPONSE` al iniciar.** Casi siempre, el `issuer` configurado no es exactamente el del discovery (la `/` final de Auth0, `http` frente a `https`, un realm de Keycloak) o un endpoint no es `https:`.
- **`expired` o `issued_in_future`.** El reloj del servidor está desajustado: sincronícelo con NTP. `clockSkewMs` amplía la tolerancia, como mucho a diez minutos.
- **`algorithm`.** El proveedor firma con un algoritmo que no está en la lista: `HS256` (en Auth0, cámbielo a `RS256` en la configuración avanzada de la aplicación) o uno que excluye `algorithms`.
- **`key` tras una rotación de claves.** El JWKS se vuelve a descargar ante un `kid` desconocido como mucho cada `jwksCooldownMs` (30 s): los logins de esos segundos fallan y los siguientes funcionan.
- **`tenant` con Entra ID.** El inquilino del usuario no está en `allowedTenants`, o con `organizations` entró una cuenta personal.
- **GitHub sin correo.** Falta el scope `user:email` o el usuario no tiene un correo principal verificado.
- **`OAUTH_PROVIDER_UNAVAILABLE`.** El proveedor no respondió en `timeoutMs` o respondió un error; en Workers, compruebe que la salida a Internet no está restringida. Desde `1.15`, si el discovery y el JWKS ya se descargaron una vez, un fallo al renovarlos no corta los logins durante `staleIfErrorMs` (24 horas): se siguen usando las copias guardadas y se reintenta como mucho cada `jwksCooldownMs`. Un token firmado con un `kid` que la copia guardada no tiene sigue necesitando una descarga correcta, y una clave que el proveedor retiró en una descarga correcta no vuelve.

## Modelo de amenazas

| Amenaza                                                                                     | Defensa                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CSRF en el callback y _login CSRF_ (iniciar sesión a la víctima con la cuenta del atacante) | El `state` aleatorio debe coincidir, en tiempo constante, con el de una cookie `HttpOnly` y `__Host-` de ese navegador; otro navegador no la tiene.                                                                                                                                                   |
| Inyección o robo del código de autorización                                                 | PKCE `S256`: el código sólo se canjea con el `code_verifier` de la cookie de ese navegador. La URI de redirección se envía igual en ambos pasos.                                                                                                                                                      |
| Repetición de un callback o de un ID token                                                  | La cookie se borra antes de cualquier otra comprobación y caduca a los diez minutos; el `nonce` liga el ID token a la transacción; el proveedor sólo canjea cada código una vez.                                                                                                                      |
| Mezcla de proveedores (_mix-up_)                                                            | Cada transacción recuerda su proveedor; el `iss` de RFC 9207 se comprueba y se exige si el proveedor lo anuncia; el discovery debe nombrar exactamente su `issuer`; una URI de redirección por proveedor.                                                                                             |
| Redirección abierta con `next`                                                              | Sólo rutas de este origen, validadas en el login y en el callback; cualquier otra cosa es `defaultNext`.                                                                                                                                                                                              |
| Tokens en registros o en `Referer`                                                          | Los errores nunca incluyen tokens, códigos ni secretos; el callback responde con una redirección, sin caché y con `Referrer-Policy: no-referrer`, así que la URL con el código no llega a otra web.                                                                                                   |
| Falsificación del ID token                                                                  | Firma verificada con el JWKS del discovery (nunca con claves de la cabecera: `jwk`, `jku`, `x5u`); `none` y `HS*` rechazados; `alg` en la lista y coherente con la clave; RSA de al menos 2048 bits.                                                                                                  |
| Rotación de claves y JWKS comprometido                                                      | Nueva descarga ante un `kid` desconocido, limitada a una cada 30 s y compartida entre peticiones; el JWKS caduca a los diez minutos, así que una clave retirada deja de valer en la siguiente descarga correcta (si el proveedor está caído, la copia guardada vale como mucho `staleIfErrorMs` más). |
| Desajuste de relojes                                                                        | 60 s de tolerancia configurable para `exp`, `iat`, `nbf` y `auth_time`; la transacción también caduca por tiempo.                                                                                                                                                                                     |
| Proveedor lento, caído o malicioso                                                          | Límite de tiempo, de tamaño (64 KiB de discovery, 256 KiB de JWKS y tokens), sin redirecciones y sólo JSON; un fallo nunca concede acceso.                                                                                                                                                            |
| Apropiación de cuentas por correo                                                           | `(issuer, subject)` como clave; `emailVerified` estricto (Entra ID sólo con `xms_edov`, GitHub sólo el principal verificado).                                                                                                                                                                         |
| Cabecera `Cookie` inflada por logins abandonados                                            | Como mucho cinco transacciones por navegador. Una web ajena puede iniciar logins en el navegador de la víctima y descartar así uno en curso: el usuario sólo tiene que repetirlo.                                                                                                                     |

## Lista de comprobación de seguridad

- [ ] `MEEKO_PUBLIC_ORIGIN` es el origen público `https://` y las URIs de redirección registradas son exactamente `https://<origen>/api/auth/<proveedor>/callback`.
- [ ] Los secretos de cliente viven en el entorno (o en `wrangler secret`), nunca en el código ni en `shared/`.
- [ ] Las cuentas se buscan por `(profile.issuer, profile.subject)`; el correo sólo enlaza si `emailVerified` es `true`.
- [ ] Con Entra ID multiinquilino, `allowedTenants` limita las organizaciones; con Google Workspace, `hostedDomain`.
- [ ] El callback crea la sesión con `context.session.create(data, { subject: user.id })` (que rota el ID) y vuelve con `result.redirect()`.
- [ ] Los errores se registran por `code`, `reason` y `providerError`, nunca con los tokens.
- [ ] Si guarda refresh tokens, están cifrados en reposo y se revocan al desvincular la cuenta.
- [ ] Las rutas de login y callback tienen `rateLimit`.
- [ ] El reloj del servidor está sincronizado (NTP).
- [ ] El cliente se crea una vez por proceso o aislado, no en cada petición.
