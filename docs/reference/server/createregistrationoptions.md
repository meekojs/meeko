---
title: createRegistrationOptions
group: server
since: 1.15.0
description: Crea las opciones JSON para registrar una passkey, con un reto aleatorio y valores por defecto para credenciales descubribles.
symbols:
  - "@meekojs/meeko/auth#createRegistrationOptions"
types:
  - "@meekojs/meeko/auth#WebAuthnRegistrationOptionsInput"
  - "@meekojs/meeko/auth#WebAuthnCredentialReference"
  - "@meekojs/meeko/auth#WebAuthnCreationOptionsJSON"
related:
  - "@meekojs/meeko/auth#createWebAuthnUserHandle"
  - "@meekojs/meeko/auth#defineWebAuthnRelyingParty"
  - "@meekojs/meeko/auth#WebAuthnChallenges"
  - "@meekojs/meeko/auth#verifyRegistration"
  - "@meekojs/meeko/auth/client#registerPasskey"
  - docs/framework-auth-passkeys.md#registro-opciones
---

`createRegistrationOptions(relyingParty, input)` crea las opciones de registro de una passkey en el JSON de WebAuthn que aceptan `PublicKeyCredential.parseCreationOptionsFromJSON` y `registerPasskey`. Cada llamada genera un reto nuevo de 32 bytes aleatorios.

Los valores por defecto son los de una passkey: `residentKey: "required"` (credencial descubrible), `userVerification: "preferred"`, `attestation: "none"`, los algoritmos EdDSA, ES256 y RS256, un `timeout` de 5 minutos y la extensión `credProps`. Se importa de `@meekojs/meeko/auth`, sólo en el servidor.

## Uso

<!-- no-check -->

```ts
// server/api/passkeys/register-options.post.ts
import { createRegistrationOptions } from "@meekojs/meeko/auth";
import { challenges, relyingParty } from "../../lib/passkeys";
import { findUser, listPasskeys } from "../../lib/users";

export default defineApiRoute({
  auth: "required",
  rateLimit: { limit: 10, window: "5m" },
  handler: async ({ context }) => {
    const user = await findUser(context.session.current!.data.userId);
    const options = createRegistrationOptions(relyingParty, {
      user: { id: user.webauthnUserHandle, name: user.email, displayName: user.name },
      excludeCredentials: await listPasskeys(user.id),
    });
    await challenges.save(context, "registration", options.challenge, { userHandle: user.webauthnUserHandle });
    return options;
  },
});
```

## Parámetros

| Parámetro                       | Tipo                                                | Por defecto      | Descripción                                                                                                     |
| ------------------------------- | --------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------- |
| `relyingParty`                  | `WebAuthnRelyingParty`                              | obligatorio      | La parte confiante de `defineWebAuthnRelyingParty`.                                                             |
| `input.user.id`                 | `string`                                            | obligatorio      | El _user handle_: base64url de 1 a 64 bytes, de `createWebAuthnUserHandle()`. Nunca el correo ni el ID interno. |
| `input.user.name`               | `string`                                            | obligatorio      | Lo que ve el usuario para elegir la cuenta, como su correo. De 1 a 256 caracteres.                              |
| `input.user.displayName`        | `string`                                            | obligatorio      | Su nombre visible; puede ser `""`.                                                                              |
| `input.excludeCredentials`      | `{ id, transports? }[]`                             | `[]`             | Sus passkeys, para no registrar otra en el mismo autenticador. Los transportes desconocidos se ignoran.         |
| `input.residentKey`             | `"required" \| "preferred" \| "discouraged"`        | `"required"`     | Si la credencial debe ser descubrible.                                                                          |
| `input.userVerification`        | `"required" \| "preferred" \| "discouraged"`        | `"preferred"`    | Verificación del usuario que se pide al autenticador.                                                           |
| `input.authenticatorAttachment` | `"platform" \| "cross-platform"`                    | cualquiera       | Limita el tipo de autenticador.                                                                                 |
| `input.algorithms`              | `(-7 \| -8 \| -257)[]`                              | `[-8, -7, -257]` | Algoritmos COSE aceptados, por preferencia.                                                                     |
| `input.timeout`                 | `number`                                            | `300000`         | Milisegundos, entre 10 000 y 600 000.                                                                           |
| `input.hints`                   | `("security-key" \| "client-device" \| "hybrid")[]` | ninguna          | Pistas de interfaz para el navegador.                                                                           |

## Valor devuelto

Un `WebAuthnCreationOptionsJSON`: objeto JSON plano con `rp`, `user`, `challenge` (43 caracteres base64url), `pubKeyCredParams`, `timeout`, `excludeCredentials`, `authenticatorSelection` (con `requireResidentKey` coherente con `residentKey`), `hints` si se indicaron, `attestation: "none"` y `extensions: { credProps: true }`. Devuélvalo tal cual desde la ruta.

## Ejemplos

### El _user handle_ de un usuario nuevo

```ts
import { createWebAuthnUserHandle } from "@meekojs/meeko/auth";

// Una vez por usuario, al crearlo o al registrar su primera passkey: users.webauthn_user_handle
const userHandle = createWebAuthnUserHandle();
console.log(userHandle.length); // 43
```

### Sólo una llave física

<!-- no-check -->

```ts
const options = createRegistrationOptions(relyingParty, {
  user: { id: user.webauthnUserHandle, name: user.email, displayName: user.name },
  authenticatorAttachment: "cross-platform",
  residentKey: "preferred",
  userVerification: "required",
  hints: ["security-key"],
});
```

## Errores comunes

### El correo como _user handle_

```ts bad
createRegistrationOptions(relyingParty, { user: { id: "ada@example.com", name: "ada@example.com", displayName: "Ada" } });
```

`TypeError: WebAuthn user id must be a base64url user handle of 1 to 64 bytes`. El autenticador guarda el _user handle_ y lo devuelve en cada inicio de sesión: debe ser opaco.

<!-- no-check -->

```ts good
createRegistrationOptions(relyingParty, { user: { id: user.webauthnUserHandle, name: "ada@example.com", displayName: "Ada" } });
```

### Olvidar guardar el reto

```ts bad
return createRegistrationOptions(relyingParty, { user });
```

La verificación no tiene reto que consumir: `challenges.consume` lanza `WebAuthnError` con `WEBAUTHN_CHALLENGE_NOT_FOUND` (`400`).

<!-- no-check -->

```ts good
const options = createRegistrationOptions(relyingParty, { user });
await challenges.save(context, "registration", options.challenge, { userHandle: user.id });
return options;
```

## Notas

- **Seguridad.** Exija una autenticación reciente antes de crear opciones de registro para una cuenta: con una sesión robada, añadir una passkey da acceso persistente.
- **Método.** Sirva las opciones por `POST`: escriben la cookie de los retos y no deben guardarse en caché.
- **Atestación.** Siempre `"none"`: `verifyRegistration` no verifica declaraciones de atestación.
