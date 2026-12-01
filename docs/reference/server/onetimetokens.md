---
title: OneTimeTokens
group: server
since: 1.15.0
description: Tokens de un solo uso para restablecer la contraseña, enlaces mágicos, verificación de correo e invitaciones, con canje atómico y sólo su SHA-256 guardado.
symbols:
  - "@meekojs/meeko/auth#OneTimeTokens"
types:
  - "@meekojs/meeko/auth#OneTimeTokensOptions"
  - "@meekojs/meeko/auth#OneTimeTokenIssue"
  - "@meekojs/meeko/auth#IssuedOneTimeToken"
  - "@meekojs/meeko/auth#OneTimeTokenCheck"
  - "@meekojs/meeko/auth#OneTimeTokenGrant"
  - "@meekojs/meeko/auth#OneTimeTokenData"
  - "@meekojs/meeko/auth#OneTimeTokenStore"
  - "@meekojs/meeko/auth#OneTimeTokenRecord"
  - "@meekojs/meeko/auth#OneTimeTokenQuery"
related:
  - "@meekojs/meeko/auth#RedisOneTimeTokenStore"
  - "@meekojs/meeko/auth#SqlOneTimeTokenStore"
  - "@meekojs/meeko/auth#MemoryOneTimeTokenStore"
  - docs/framework-auth-accounts.md#tokens-de-un-solo-uso
  - docs/framework-auth-accounts.md#restablecer-la-contraseña
  - docs/framework-auth-accounts.md#por-qué-no-se-canjea-en-el-get
---

`OneTimeTokens` emite tokens de 256 bits aleatorios ligados a un propósito (`password-reset`, `magic-link`, `email-verification`…) y a un sujeto (el ID del usuario), con datos JSON opcionales y caducidad. El store sólo guarda el SHA-256 de cada token, así que una filtración de la base de datos no permite canjear nada.

`consume` es atómico en todos los stores: de dos canjes simultáneos, en cualquier instancia, sólo uno gana. Un token desconocido, caducado, ya usado, de otro propósito o de otro sujeto devuelve lo mismo, `undefined`, sin pistas del motivo.

## Uso

<!-- no-check -->

```ts
// server/api/auth/password-reset/confirm.post.ts
import { hashPassword } from "@meekojs/meeko/password";
import { ApiError, defineApiRoute } from "@meekojs/meeko/server";
import { newPasswordInput, okResult } from "../../../../shared/schemas/auth.js";
import { setPassword } from "../../../utils/users.js";

export default defineApiRoute({
  body: newPasswordInput,
  response: okResult,
  rateLimit: { limit: 10, window: "15m" },
  handler: async ({ body, context }) => {
    const { tokens } = context.services.auth; // new OneTimeTokens({ store, production }) en server/runtime.ts
    const grant = await tokens.consume(body.token, { purpose: "password-reset" });
    if (!grant) throw new ApiError("INVALID_TOKEN", 400);
    await setPassword(grant.subject, await hashPassword(body.password));
    await tokens.revokeSubject(grant.subject);
    return { ok: true as const };
  },
});
```

## Opciones

`new OneTimeTokens(options)`:

| Opción                 | Tipo                | Por defecto | Descripción                                                                                            |
| ---------------------- | ------------------- | ----------- | ------------------------------------------------------------------------------------------------------ |
| `store`                | `OneTimeTokenStore` | obligatorio | `RedisOneTimeTokenStore`, `SqlOneTimeTokenStore`, `MemoryOneTimeTokenStore` o uno propio.              |
| `production`           | `boolean`           | `false`     | Exige `store.persistent === true`, como `SessionManager`.                                              |
| `ttlMs`                | `number`            | 1 hora      | Duración por defecto de cada token; como mucho 30 días.                                                |
| `maxPendingPerSubject` | `number`            | `10`        | Tokens pendientes por sujeto y propósito, de 1 a 100. Al emitir uno más, el más antiguo deja de valer. |
| `now`                  | `() => number`      | `Date.now`  | Reloj en milisegundos desde la época, para pruebas.                                                    |

`issue({ purpose, subject, data?, ttlMs? })`: `purpose` tiene de 1 a 64 caracteres entre letras ASCII, dígitos y `.`, `_`, `:` y `-`, empezando por letra o dígito; `subject`, de 1 a 256 caracteres; `data`, un objeto JSON simple de como mucho 4096 bytes serializado; `ttlMs`, un entero positivo de como mucho 30 días.

`consume(token, { purpose, subject? })` y `peek(token, { purpose, subject? })`: `subject` exige además que el token sea de ese sujeto.

## Valor devuelto

| Método                             | Devuelve                                                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `issue(…)`                         | `{ token, expiresAt }`: el token, 43 caracteres base64url, y su caducidad. El token no vuelve a estar disponible. |
| `consume(token, check)`            | `{ subject, data, expiresAt }` si el token valía (y ya no vale), o `undefined`.                                   |
| `peek(token, check)`               | Lo mismo sin gastar el token.                                                                                     |
| `revokeSubject(subject, purpose?)` | Cuántos tokens pendientes borró.                                                                                  |

## Ejemplos

### Un enlace nuevo invalida los anteriores

```ts
import { MemoryOneTimeTokenStore, OneTimeTokens } from "@meekojs/meeko/auth";

const tokens = new OneTimeTokens({ store: new MemoryOneTimeTokenStore() });
await tokens.revokeSubject("user_42", "password-reset");
const { token } = await tokens.issue({ purpose: "password-reset", subject: "user_42", ttlMs: 30 * 60 * 1000 });
```

### Datos en el token: un cambio de correo

```ts
import { MemoryOneTimeTokenStore, OneTimeTokens } from "@meekojs/meeko/auth";

const tokens = new OneTimeTokens({ store: new MemoryOneTimeTokenStore() });
const { token } = await tokens.issue({ purpose: "email-change", subject: "user_42", data: { email: "nuevo@example.com" } });
const grant = await tokens.consume(token, { purpose: "email-change", subject: "user_42" });
const email = grant?.data?.email; // "nuevo@example.com"
```

Los datos viajan al store, nunca en el enlace.

### Avisar en la página del enlace sin gastarlo

<!-- no-check -->

```html
<!-- app/pages/reset-password.meeko -->
<script server lang="ts">
const { search, context } = usePage();
context.responseHeaders.set("referrer-policy", "same-origin");
const candidate = typeof search.token === "string" ? search.token : "";
const grant = candidate ? await context.services.auth.tokens.peek(candidate, { purpose: "password-reset" }) : undefined;
export const token = grant ? candidate : "";
</script>
```

## Errores comunes

### El store en memoria en producción

```ts bad
new OneTimeTokens({ store: new MemoryOneTimeTokenStore(), production: true });
```

`Error: Persistent one-time token storage is required in production`. Los tokens se perderían al reiniciar y cada instancia tendría los suyos.

<!-- no-check -->

```ts good
new OneTimeTokens({ store: new RedisOneTimeTokenStore(redis, { prefix: "app:prod:ott:" }), production: true });
```

### Un propósito con espacios

```ts bad
await tokens.issue({ purpose: "password reset", subject: "user_42" });
```

`TypeError: One-time token purpose must be 1 to 64 ASCII letters, digits, ".", "_", ":" or "-", starting with a letter or digit`.

<!-- no-check -->

```ts good
await tokens.issue({ purpose: "password-reset", subject: "user_42" });
```

### Canjear en el GET del enlace

<!-- no-check -->

```html bad
<script server lang="ts">
const { search, context } = usePage();
const grant = await context.services.auth.tokens.consume(String(search.token), { purpose: "magic-link" });
if (grant) await context.session.create({ user: grant.subject, stage: "full" });
</script>
```

No hay error, pero los escáneres de correo abren el enlace antes que el usuario: gastan el token o inician sesión en su propio navegador. El `GET` debe mostrar un formulario y el `POST` canjear.

<!-- no-check -->

```ts good
// server/api/auth/magic-link.post.ts: el formulario de la página envía el token aquí.
const grant = await context.services.auth.tokens.consume(body.token, { purpose: "magic-link" });
```

### Un `Date` en los datos

```ts bad
await tokens.issue({ purpose: "invitation", subject: "team_7", data: { sentAt: new Date() } });
```

`TypeError: One-time token data must be a plain JSON object: strings, finite numbers, booleans, null, arrays and plain objects, at most 16 levels deep`.

<!-- no-check -->

```ts good
await tokens.issue({ purpose: "invitation", subject: "team_7", data: { sentAt: Date.now() } });
```

## Notas

- **Servidor.** `@meekojs/meeko/auth` es portable (Web APIs y Web Crypto): Node, Bun, Deno y Workers.
- **Seguridad.** Construya los enlaces con `MEEKO_PUBLIC_ORIGIN`, nunca con `Host`; sirva la página del enlace con `Referrer-Policy: same-origin` y `cache-control: no-store`, y no escriba el token en registros.
- **Fail closed.** Un fallo del store rechaza; un registro alterado rechaza con `Corrupt one-time token record`. Ningún mensaje incluye el token, su resumen ni el sujeto.
- **Forma del token.** Un texto que no son 43 caracteres base64url devuelve `undefined` sin consultar el store.
- **Store propio.** Debe hacer `consume` atómico, comprobar propósito, sujeto y caducidad, y acotar los pendientes con `maxPending`; `OneTimeTokens` vuelve a comprobar lo que devuelve y descarta un registro que no cumple.
