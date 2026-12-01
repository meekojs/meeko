---
title: createAuthenticationOptions
group: server
since: 1.15.0
description: Crea las opciones JSON de un inicio de sesión con passkey, por defecto para credenciales descubribles y la interfaz condicional.
symbols:
  - "@meekojs/meeko/auth#createAuthenticationOptions"
types:
  - "@meekojs/meeko/auth#WebAuthnAuthenticationOptionsInput"
  - "@meekojs/meeko/auth#WebAuthnRequestOptionsJSON"
related:
  - "@meekojs/meeko/auth#WebAuthnChallenges"
  - "@meekojs/meeko/auth#verifyAuthentication"
  - "@meekojs/meeko/auth/client#authenticateWithPasskey"
  - docs/framework-auth-passkeys.md#inicio-de-sesión-opciones
---

`createAuthenticationOptions(relyingParty, input?)` crea las opciones de un inicio de sesión con passkey en el JSON de WebAuthn que aceptan `PublicKeyCredential.parseRequestOptionsFromJSON` y `authenticateWithPasskey`: un reto nuevo de 32 bytes, el RP ID, `userVerification: "preferred"` y un `timeout` de 5 minutos.

Sin `allowCredentials` (por defecto), el autenticador ofrece las passkeys descubribles del RP ID: es lo que permite iniciar sesión sin escribir el usuario y la interfaz condicional. Se importa de `@meekojs/meeko/auth`, sólo en el servidor.

## Uso

<!-- no-check -->

```ts
// server/api/passkeys/login-options.post.ts
import { createAuthenticationOptions } from "@meekojs/meeko/auth";
import { challenges, relyingParty } from "../../lib/passkeys";

export default defineApiRoute({
  rateLimit: { limit: 30, window: "5m" },
  handler: async ({ context }) => {
    const options = createAuthenticationOptions(relyingParty);
    await challenges.save(context, "authentication", options.challenge);
    return options;
  },
});
```

## Parámetros

| Parámetro                | Tipo                                                | Por defecto   | Descripción                                               |
| ------------------------ | --------------------------------------------------- | ------------- | --------------------------------------------------------- |
| `relyingParty`           | `WebAuthnRelyingParty`                              | obligatorio   | La parte confiante.                                       |
| `input.allowCredentials` | `{ id, transports? }[]`                             | `[]`          | Credenciales aceptadas. Vacía para passkeys descubribles. |
| `input.userVerification` | `"required" \| "preferred" \| "discouraged"`        | `"preferred"` | Verificación del usuario que se pide.                     |
| `input.timeout`          | `number`                                            | `300000`      | Milisegundos, entre 10 000 y 600 000.                     |
| `input.hints`            | `("security-key" \| "client-device" \| "hybrid")[]` | ninguna       | Pistas de interfaz para el navegador.                     |

## Valor devuelto

Un `WebAuthnRequestOptionsJSON` con `challenge`, `timeout`, `rpId`, `allowCredentials` (siempre presente, `[]` por defecto), `userVerification` y `hints` si se indicaron.

## Ejemplos

### Reautenticar al usuario de la sesión

Antes de un cambio delicado, como añadir una passkey, la sesión ya conoce al usuario: limite el inicio de sesión a sus credenciales y exija verificación.

<!-- no-check -->

```ts
// server/api/account/reauth-options.post.ts
export default defineApiRoute({
  auth: "required",
  handler: async ({ context }) => {
    const { userId } = context.session.current!.data;
    const options = createAuthenticationOptions(relyingParty, {
      allowCredentials: await listPasskeys(userId),
      userVerification: "required",
    });
    await challenges.save(context, "authentication", options.challenge, { userHandle: await userHandleOf(userId) });
    return options;
  },
});
```

## Errores comunes

### `allowCredentials` antes de saber quién es el usuario

```ts bad
const options = createAuthenticationOptions(relyingParty, { allowCredentials: await listPasskeysByEmail(body.email) });
```

La respuesta revela si la cuenta existe y qué passkeys tiene (enumeración de cuentas), y la interfaz condicional deja de funcionar.

<!-- no-check -->

```ts good
const options = createAuthenticationOptions(relyingParty);
```

### Un `timeout` fuera de los límites

```ts bad
createAuthenticationOptions(relyingParty, { timeout: 1000 });
```

`RangeError: WebAuthn timeout must be an integer between 10000 and 600000 milliseconds`.

<!-- no-check -->

```ts good
createAuthenticationOptions(relyingParty, { timeout: 120_000 });
```

## Notas

- **Interfaz condicional.** El navegador puede dejar la petición pendiente mucho tiempo: si supera el `ttlMs` de `WebAuthnChallenges` (5 minutos por defecto), el reto caduca. Aumente `ttlMs` o pida opciones nuevas.
- **Método.** Sirva las opciones por `POST`, con `rateLimit`: cada llamada guarda un reto.
