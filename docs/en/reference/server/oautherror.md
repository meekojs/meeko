---
title: OAuthError
group: server
since: 1.15.0
description: The typed ApiError of an OAuth 2 or OpenID Connect flow, with a code, the ID token rejection reason and the provider's error, without tokens.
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
source-hash: f1bcba2d51d4419c90c032e466905b41359a4130a37f3bf52db87b724c143d0e
---

`OAuthError` is the error thrown by `callback`, `login`, `refresh`, `revoke`, `userInfo`, `verifyIdToken` and `logoutUrl` of the [`createOAuthClient`](createoauthclient.md) client. It is an `ApiError`: if it escapes a handler, the response is its status with `{ code }` and never its message.

No field, not even the internal message, contains tokens, authorization codes, the `code_verifier` or secrets, so it can be logged as is.

## Usage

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

## Parameters

The client creates it; the application only reads it:

| Property                   | Type                            | Description                                                                                                           |
| -------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `code`                     | `OAuthErrorCode`                | What failed, such as `OAUTH_STATE_MISMATCH` or `OAUTH_INVALID_ID_TOKEN`.                                              |
| `status`                   | `number`                        | The code's HTTP status: `400`, `401`, `403`, `404`, `500` or `502`.                                                   |
| `reason`                   | `IdTokenRejection \| undefined` | With `OAUTH_INVALID_ID_TOKEN`, the check that failed: `signature`, `expired`, `nonce`, `tenant`…                      |
| `providerError`            | `string \| undefined`           | The provider's `error` (RFC 6749), such as `access_denied` or `invalid_grant`, only if valid and up to 64 characters. |
| `providerErrorDescription` | `string \| undefined`           | The provider's `error_description`, without control characters and up to 256 characters.                              |
| `message`                  | `string`                        | Internal (`"<code>: <detail>"`); it is not sent to the client.                                                        |
| `name`                     | `"ApiError"`                    | That of its base class, so that Meeko recognizes it even if Vite loads the module in another graph.                   |

## Return value

An `Error` that is also an `ApiError`. Without catching it, `errorResponse` turns it into `{"code":"OAUTH_…","status":…,"requestId":"…"}` with its status.

## Examples

### Telling a user who cancels from a failure

```ts
import { OAuthError } from "@meekojs/meeko/auth";

export function loginErrorMessage(error: OAuthError): string {
  if (error.code === "OAUTH_ACCESS_DENIED") return "Has cancelado el inicio de sesión.";
  if (error.code === "OAUTH_TRANSACTION_EXPIRED" || error.code === "OAUTH_TRANSACTION_MISSING") return "El enlace caducó. Vuelve a intentarlo.";
  if (error.code === "OAUTH_PROVIDER_UNAVAILABLE") return "El proveedor no responde. Inténtalo en unos minutos.";
  return "No se pudo iniciar sesión.";
}
```

### An expired refresh token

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

### Diagnosing a rejected ID token

<!-- no-check -->

```ts
if (error instanceof OAuthError && error.code === "OAUTH_INVALID_ID_TOKEN") {
  // "expired" o "issued_in_future": revise el reloj del servidor (NTP).
  // "algorithm": el proveedor firma con HS256 u otro algoritmo no permitido.
  // "key": un kid nuevo dentro de los 30 s de jwksCooldownMs.
  logger.warn({ code: error.code, reason: error.reason });
}
```

## Common mistakes

### Showing the message to the user

<!-- no-check -->

```ts bad
return new Response(`Error: ${error.message}`, { status: 400 });
```

The message is internal and in English (`OAUTH_STATE_MISMATCH: state does not match the transaction`); `providerErrorDescription` is provider text that must not be inserted as HTML.

<!-- no-check -->

```ts good
return new Response(null, { status: 303, headers: { location: `/login?error=${error.code.toLowerCase()}` } });
```

### Checking `error.name`

<!-- no-check -->

```ts bad
if (error instanceof Error && error.name === "OAuthError") retry();
```

`name` is `"ApiError"`, so the condition is never met.

<!-- no-check -->

```ts good
if (error instanceof OAuthError && error.code === "OAUTH_PROVIDER_UNAVAILABLE") retry();
```

## Notes

- **Server.** It is imported from `@meekojs/meeko/auth`. In the browser, without catching it, it arrives as a `ClientError` with the same `code`.
- **Logs.** `code`, `reason` and `providerError` are enough to diagnose; none contains tokens or the authorization code.
- **Cookie.** An `OAuthError` from the callback leaves the transaction cookie deleted: the user starts again from the login.
- **Abort.** If `context.signal` aborts during the callback, the rejection is the abort reason (for example, `SessionRevokedError`), not an `OAuthError`.
- **Configuration.** Invalid options for `createOAuthClient` and the presets throw `TypeError`, not `OAuthError`.
