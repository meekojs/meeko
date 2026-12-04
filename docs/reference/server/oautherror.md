---
title: OAuthError
group: server
since: 1.15.0
description: El ApiError tipado de un flujo OAuth 2 u OpenID Connect, con código, motivo del rechazo del ID token y error del proveedor, sin tokens.
symbols:
  - "@meekojs/meeko/auth#OAuthError"
types:
  - "@meekojs/meeko/auth#OAuthErrorCode"
  - "@meekojs/meeko/auth#IdTokenRejection"
related:
  - "@meekojs/meeko/auth#createOAuthClient"
  - "@meekojs/meeko/server#ApiError"
  - docs/framework-auth-oauth.md#errores
  - docs/framework-auth-oauth.md#solución-de-problemas
---

`OAuthError` es el error que lanzan `callback`, `login`, `refresh`, `revoke`, `userInfo`, `verifyIdToken` y `logoutUrl` del cliente de [`createOAuthClient`](createoauthclient.md). Es un `ApiError`: si escapa de un handler, la respuesta es su estado con `{ code }` y nunca su mensaje.

Ningún campo, ni el mensaje interno, contiene tokens, códigos de autorización, el `code_verifier` ni secretos, así que se puede registrar tal cual.

## Uso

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
      console.warn("oauth", error.code, error.reason ?? error.providerError ?? "", context.requestId);
      return new Response(null, { status: 303, headers: { location: `/login?error=${error.code.toLowerCase()}` } });
    }
  },
});
```

## Parámetros

El cliente lo crea; la aplicación sólo lo lee:

| Propiedad                  | Tipo                            | Descripción                                                                                                              |
| -------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `code`                     | `OAuthErrorCode`                | Qué falló, como `OAUTH_STATE_MISMATCH` o `OAUTH_INVALID_ID_TOKEN`.                                                       |
| `status`                   | `number`                        | Estado HTTP del código: `400`, `401`, `403`, `404`, `500` o `502`.                                                       |
| `reason`                   | `IdTokenRejection \| undefined` | Con `OAUTH_INVALID_ID_TOKEN`, la comprobación que falló: `signature`, `expired`, `nonce`, `tenant`…                      |
| `providerError`            | `string \| undefined`           | El `error` del proveedor (RFC 6749), como `access_denied` o `invalid_grant`, sólo si es válido y de hasta 64 caracteres. |
| `providerErrorDescription` | `string \| undefined`           | El `error_description` del proveedor, sin caracteres de control y de hasta 256 caracteres.                               |
| `message`                  | `string`                        | Interno (`"<code>: <detalle>"`); no se envía al cliente.                                                                 |
| `name`                     | `"ApiError"`                    | El de su clase base, para que Meeko lo reconozca aunque Vite cargue el módulo en otro grafo.                             |

## Valor devuelto

Un `Error` que es también `ApiError`. Sin capturarlo, `errorResponse` lo convierte en `{"code":"OAUTH_…","status":…,"requestId":"…"}` con su estado.

## Ejemplos

### Distinguir un usuario que cancela de un fallo

```ts
import { OAuthError } from "@meekojs/meeko/auth";

export function loginErrorMessage(error: OAuthError): string {
  if (error.code === "OAUTH_ACCESS_DENIED") return "Has cancelado el inicio de sesión.";
  if (error.code === "OAUTH_TRANSACTION_EXPIRED" || error.code === "OAUTH_TRANSACTION_MISSING") return "El enlace caducó. Vuelve a intentarlo.";
  if (error.code === "OAUTH_PROVIDER_UNAVAILABLE") return "El proveedor no responde. Inténtalo en unos minutos.";
  return "No se pudo iniciar sesión.";
}
```

### Un refresh token caducado

<!-- no-check -->

```ts
try {
  tokens = await oauth.refresh("google", account.refreshToken);
} catch (error) {
  if (error instanceof OAuthError && error.providerError === "invalid_grant") {
    await accounts.forgetRefreshToken(account.id); // revocado o caducado: hay que volver a iniciar sesión
  }
  throw error;
}
```

### Diagnosticar un ID token rechazado

<!-- no-check -->

```ts
if (error instanceof OAuthError && error.code === "OAUTH_INVALID_ID_TOKEN") {
  // "expired" o "issued_in_future": revise el reloj del servidor (NTP).
  // "algorithm": el proveedor firma con HS256 u otro algoritmo no permitido.
  // "key": un kid nuevo dentro de los 30 s de jwksCooldownMs.
  logger.warn({ code: error.code, reason: error.reason });
}
```

## Errores comunes

### Mostrar el mensaje al usuario

<!-- no-check -->

```ts bad
return new Response(`Error: ${error.message}`, { status: 400 });
```

El mensaje es interno y en inglés (`OAUTH_STATE_MISMATCH: state does not match the transaction`); `providerErrorDescription` es texto del proveedor que no debe insertarse como HTML.

<!-- no-check -->

```ts good
return new Response(null, { status: 303, headers: { location: `/login?error=${error.code.toLowerCase()}` } });
```

### Comprobar `error.name`

<!-- no-check -->

```ts bad
if (error instanceof Error && error.name === "OAuthError") retry();
```

`name` es `"ApiError"`, así que la condición nunca se cumple.

<!-- no-check -->

```ts good
if (error instanceof OAuthError && error.code === "OAUTH_PROVIDER_UNAVAILABLE") retry();
```

## Notas

- **Servidor.** Se importa de `@meekojs/meeko/auth`. En el navegador, sin capturarlo, llega como un `ClientError` con el mismo `code`.
- **Registros.** `code`, `reason` y `providerError` bastan para diagnosticar; ninguno contiene tokens ni el código de autorización.
- **Cookie.** Un `OAuthError` del callback deja borrada la cookie de la transacción: el usuario vuelve a empezar desde el login.
- **Aborto.** Si `context.signal` se aborta durante el callback, el rechazo es el motivo del aborto (por ejemplo, `SessionRevokedError`), no un `OAuthError`.
- **Configuración.** Las opciones no válidas de `createOAuthClient` y de los presets lanzan `TypeError`, no `OAuthError`.
