---
title: createOAuthClient
group: server
since: 1.15.0
description: Cliente OAuth 2 y OpenID Connect con PKCE, state y nonce para las rutas de login y callback, con presets para Google, Entra ID y GitHub.
symbols:
  - "@meekojs/meeko/auth#createOAuthClient"
types:
  - "@meekojs/meeko/auth#OAuthClientOptions"
  - "@meekojs/meeko/auth#OAuthClient"
  - "@meekojs/meeko/auth#OAuthLoginOptions"
  - "@meekojs/meeko/auth#OAuthCallbackResult"
  - "@meekojs/meeko/auth#OAuthProfile"
related:
  - "@meekojs/meeko/auth#oidc"
  - "@meekojs/meeko/auth#google"
  - "@meekojs/meeko/auth#microsoftEntraId"
  - "@meekojs/meeko/auth#github"
  - "@meekojs/meeko/auth#oauth2"
  - "@meekojs/meeko/auth#OAuthError"
  - "@meekojs/meeko/server#SessionHandle"
  - docs/framework-auth-oauth.md#las-dos-rutas
  - docs/framework-auth-oauth.md#enlazar-cuentas
  - docs/framework-auth-oauth.md#modelo-de-amenazas
---

`createOAuthClient` crea el cliente que usan las dos rutas de un inicio de sesión con un proveedor externo: `login` guarda la transacción (`state`, `code_verifier` de PKCE, `nonce` y `next`) en una cookie `HttpOnly` de diez minutos y redirige al proveedor; `callback` la exige y la borra, comprueba `state` en tiempo constante y el `iss` de RFC 9207, canjea el código y verifica el ID token con el JWKS del proveedor, o lee el perfil en OAuth 2.

El resultado es un perfil normalizado (`issuer`, `subject`, `email`, `emailVerified`, `name`, `picture`) con el que la aplicación busca la cuenta y crea la sesión de Meeko. Sólo usa `fetch` y Web Crypto, así que funciona en Node, Bun, Deno y Cloudflare Workers.

## Uso

<!-- no-check -->

```ts
// server/utils/oauth.ts
import { createOAuthClient, github, google } from "@meekojs/meeko/auth";

export const oauth = createOAuthClient({
  providers: {
    google: google({ clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET }),
    github: github({ clientId: process.env.GITHUB_CLIENT_ID!, clientSecret: process.env.GITHUB_CLIENT_SECRET }),
  },
});
```

<!-- no-check -->

```ts
// server/api/auth/[provider]/login.get.ts
import { providerParams } from "../../../../shared/schemas/auth.js";
import { oauth } from "../../../utils/oauth.js";

export default defineApiRoute({
  params: providerParams,
  contentType: "response",
  handler: ({ params, context }) => oauth.login(context, params.provider),
});
```

<!-- no-check -->

```ts
// server/api/auth/[provider]/callback.get.ts
import { providerParams } from "../../../../shared/schemas/auth.js";
import { findOrCreateUser } from "../../../utils/accounts.js";
import { oauth } from "../../../utils/oauth.js";

export default defineApiRoute({
  params: providerParams,
  contentType: "response",
  handler: async ({ params, context }) => {
    const result = await oauth.callback(context, params.provider);
    const user = await findOrCreateUser(result.profile); // por (issuer, subject)
    await context.session.create({ userId: user.id });
    return result.redirect(); // 303 a next
  },
});
```

## Opciones

| Opción           | Tipo                                 | Por defecto                     | Descripción                                                                                                                                                                          |
| ---------------- | ------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `providers`      | `Record<string, OAuthProvider>`      | —                               | Proveedores por id (letras, dígitos, `-` y `_`, hasta 32), creados con `oidc`, `google`, `microsoftEntraId`, `github` u `oauth2`.                                                    |
| `redirectUri`    | `string`                             | `/api/auth/{provider}/callback` | Ruta de este origen o URL absoluta registrada en el proveedor; `{provider}` se sustituye por el id.                                                                                  |
| `defaultNext`    | `string`                             | `/`                             | Destino tras el callback si el login no recibió un `next` válido.                                                                                                                    |
| `clockSkewMs`    | `number`                             | `60000`                         | Tolerancia entre relojes para `exp`, `iat`, `nbf` y `auth_time`; como mucho `600000`.                                                                                                |
| `timeoutMs`      | `number`                             | `10000`                         | Límite de cada petición al proveedor, combinado con `context.signal`.                                                                                                                |
| `discoveryTtlMs` | `number`                             | `3600000`                       | Cuánto se reutiliza un documento de discovery.                                                                                                                                       |
| `jwksTtlMs`      | `number`                             | `600000`                        | Cuánto se reutiliza un JWKS.                                                                                                                                                         |
| `jwksCooldownMs` | `number`                             | `30000`                         | Tiempo mínimo entre dos descargas del mismo JWKS, también ante un `kid` desconocido; no supera `jwksTtlMs`.                                                                          |
| `staleIfErrorMs` | `number`                             | `86400000` (24 horas)           | Desde `1.15`. Cuánto más allá de su caducidad se usan el discovery y el JWKS guardados si el proveedor falla al renovarlos; `0` lo desactiva. Nunca sirve para un `kid` desconocido. |
| `secureCookies`  | `boolean`                            | la petición es `https:`         | Cookie `__Host-meeko.oauth.*` con `Secure`; si no, `meeko.oauth.*` sin `Secure` (desarrollo en `http:`).                                                                             |
| `fetch`          | `(input, init) => Promise<Response>` | el global                       | `fetch` para hablar con los proveedores; útil en pruebas.                                                                                                                            |
| `now`            | `() => number`                       | `Date.now`                      | Reloj en milisegundos; útil en pruebas.                                                                                                                                              |

## Valor devuelto

Un `OAuthClient` inmutable:

| Miembro                                         | Devuelve                           | Qué hace                                                                                       |
| ----------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------- |
| `providers`                                     | `readonly string[]`                | Los ids configurados.                                                                          |
| `login(context, provider, options?)`            | `Promise<Response>`                | Escribe la cookie de la transacción y responde `302` al proveedor, sin caché ni `Referer`.     |
| `authorizationUrl(context, provider, options?)` | `Promise<URL>`                     | Lo mismo, pero devuelve la URL de autorización.                                                |
| `callback(context, provider)`                   | `Promise<OAuthCallbackResult>`     | `{ provider, profile, tokens, claims, next, redirect() }`, tras todas las comprobaciones.      |
| `refresh(provider, refreshToken, options?)`     | `Promise<OAuthTokens>`             | Canjea un refresh token; conserva el anterior si el proveedor no lo rota.                      |
| `revoke(provider, token, options?)`             | `Promise<void>`                    | Revocación RFC 7009.                                                                           |
| `userInfo(provider, accessToken, { subject })`  | `Promise<Record<string, unknown>>` | Lee UserInfo y exige que su `sub` sea `subject`.                                               |
| `verifyIdToken(provider, idToken, options?)`    | `Promise<IdTokenClaims>`           | Verifica un ID token recibido por otra vía.                                                    |
| `logoutUrl(provider, options?)`                 | `Promise<URL \| undefined>`        | URL de `end_session_endpoint` con `id_token_hint` y `post_logout_redirect_uri`, o `undefined`. |

`login` y `authorizationUrl` aceptan `{ next, scopes, prompt, loginHint, maxAgeSeconds, authorizationParams }`. Sin `next`, se lee el parámetro `?next=` de la petición; cualquier valor que no sea una ruta de este origen se sustituye por `defaultNext`.

## Ejemplos

### Un botón de inicio de sesión

```html
<a href="/api/auth/google/login?next=%2Fdashboard">Entrar con Google</a>
```

Es una navegación normal: la ruta responde una redirección, así que no se llama con `api.*`.

### Errores del proveedor como una página

<!-- no-check -->

```ts
// server/api/auth/[provider]/callback.get.ts
import { OAuthError } from "@meekojs/meeko/auth";

export default defineApiRoute({
  params: providerParams,
  contentType: "response",
  handler: async ({ params, context }) => {
    try {
      const result = await oauth.callback(context, params.provider);
      await context.session.create({ userId: (await findOrCreateUser(result.profile)).id });
      return result.redirect();
    } catch (error) {
      if (!(error instanceof OAuthError)) throw error;
      return new Response(null, { status: 303, headers: { location: `/login?error=${error.code.toLowerCase()}` } });
    }
  },
});
```

Si el usuario cancela en el proveedor, `error.code` es `OAUTH_ACCESS_DENIED`; la cookie de la transacción queda borrada igualmente.

### Pedir las credenciales de nuevo antes de una acción sensible

<!-- no-check -->

```ts
// server/api/auth/[provider]/reauth.get.ts
export default defineApiRoute({
  params: providerParams,
  contentType: "response",
  handler: ({ params, context }) => oauth.login(context, params.provider, { prompt: "login", maxAgeSeconds: 300, next: "/settings/security" }),
});
```

Con `maxAgeSeconds`, el callback exige un `auth_time` de hace como mucho cinco minutos (más la tolerancia de reloj) y lo rechaza con `reason: "auth_time"` si no.

### Pruebas sin red

```ts
import { createOAuthClient, oidc } from "@meekojs/meeko/auth";

const responses: Record<string, unknown> = {
  "https://idp.test/.well-known/openid-configuration": {
    issuer: "https://idp.test",
    authorization_endpoint: "https://idp.test/authorize",
    token_endpoint: "https://idp.test/token",
    jwks_uri: "https://idp.test/jwks",
  },
};

export const oauth = createOAuthClient({
  providers: { idp: oidc({ issuer: "https://idp.test", clientId: "test" }) },
  fetch: async (url) => new Response(JSON.stringify(responses[url] ?? {}), { headers: { "content-type": "application/json" } }),
});
```

El `fetch` inyectado sirve el discovery, el JWKS y el endpoint de tokens de un proveedor falso; las pruebas del paquete firman los ID tokens con claves de Web Crypto.

## Errores comunes

### Pasar un objeto en lugar de un preset

```ts bad
createOAuthClient({ providers: { google: { type: "oidc", issuer: "https://accounts.google.com", clientId: "x" } } });
```

Lanza `TypeError: createOAuthClient(): provider google was not created with oidc(), google(), microsoftEntraId(), github() or oauth2()`. Los presets validan la configuración y guardan reglas propias de cada proveedor, como los dos `iss` de Google.

<!-- no-check -->

```ts good
createOAuthClient({ providers: { google: google({ clientId: process.env.GOOGLE_CLIENT_ID!, clientSecret: process.env.GOOGLE_CLIENT_SECRET }) } });
```

### Fijar a mano un parámetro que gestiona el cliente

```ts bad
google({ clientId, clientSecret, authorizationParams: { redirect_uri: "https://app.example/cb" } });
```

Lanza `TypeError: google(): redirect_uri is set by the OAuth client and cannot be in authorizationParams`. Lo mismo con `state`, `nonce`, `code_challenge`, `scope` o `client_id`.

<!-- no-check -->

```ts good
createOAuthClient({ providers: { google: google({ clientId, clientSecret }) }, redirectUri: "https://app.example/cb/{provider}" });
```

### Identificar la cuenta por el correo

<!-- no-check -->

```ts bad
const user = await db.users.findByEmail(result.profile.email);
```

No hay error, y es una apropiación de cuentas: en Entra ID el administrador de cualquier inquilino puede escribir cualquier `email`, y otros proveedores no siempre lo verifican.

<!-- no-check -->

```ts good
const user = (await db.accounts.find(result.profile.issuer, result.profile.subject)) ?? (result.profile.emailVerified ? await db.users.findByEmail(result.profile.email!) : undefined);
```

### Redirigir a `next` sin validarlo

<!-- no-check -->

```ts bad
return Response.redirect(new URL(context.request.url).searchParams.get("next")!, 303);
```

Una redirección abierta: `?next=https://evil.example` lleva a otra web tras iniciar sesión. Además, en el callback el `next` original no está en la URL, sino en la transacción.

<!-- no-check -->

```ts good
return result.redirect(); // next ya validado: una ruta de este origen, o defaultNext
```

## Notas

- **Servidor.** Se importa de `@meekojs/meeko/auth`; sólo usa Web APIs, `fetch` y Web Crypto. En Workers, créelo en la fábrica de `server/runtime.ts` con los bindings y páselo en `services`.
- **Una instancia.** Cree el cliente una vez por proceso o aislado: guarda en memoria el discovery (una hora) y los JWKS (diez minutos).
- **CSRF.** El callback es un `GET` y Meeko no comprueba `Origin` en un `GET`: el `state` ligado a la cookie `__Host-` de ese navegador es la protección. `context.session.create()` funciona en un `GET` y rota el ID de la sesión.
- **Varias pestañas.** Cada login tiene su propia cookie (por los primeros 16 caracteres del `state`); como mucho quedan cinco por navegador.
- **Seguridad.** PKCE `S256` siempre; `none` y `HS*` nunca se aceptan; el `iss` de RFC 9207 se exige si el proveedor lo anuncia; los errores nunca incluyen tokens ni secretos.
- **Tokens.** `result.tokens` son credenciales: no los registre ni los envíe al navegador; si guarda el refresh token, cífrelo en reposo.
