---
title: verifyAuthentication
group: server
since: 1.15.0
description: Verifica un inicio de sesión con passkey, su firma y su contador, y devuelve el contador y el estado de respaldo nuevos.
symbols:
  - "@meekojs/meeko/auth#verifyAuthentication"
types:
  - "@meekojs/meeko/auth#WebAuthnAuthenticationInput"
  - "@meekojs/meeko/auth#WebAuthnStoredCredential"
  - "@meekojs/meeko/auth#WebAuthnAuthenticationResult"
related:
  - "@meekojs/meeko/auth#createAuthenticationOptions"
  - "@meekojs/meeko/auth#readWebAuthnCredentialId"
  - "@meekojs/meeko/auth#WebAuthnChallenges"
  - "@meekojs/meeko/auth#WebAuthnError"
  - "@meekojs/meeko/auth/client#authenticateWithPasskey"
  - docs/framework-auth-passkeys.md#inicio-de-sesión-verificación
---

`verifyAuthentication(relyingParty, input)` verifica la respuesta de `authenticateWithPasskey` (WebAuthn nivel 3 §7.2) contra la credencial guardada:

- el ID de la respuesta es el de la credencial y su `userHandle`, si viene, el del dueño;
- `clientDataJSON` como en el registro, con tipo `webauthn.get`;
- `authenticatorData`: `rpIdHash`, UP, UV, BE y BS coherentes, sin datos de credencial y sin bytes de más;
- la firma sobre `authenticatorData ‖ SHA-256(clientDataJSON)` con Web Crypto: ES256 en DER estricto convertido a `r ‖ s`, RS256 PKCS#1 v1.5 o Ed25519;
- el contador: si el guardado o el recibido no son `0`, el recibido debe ser mayor;
- BE igual que en el registro, si la credencial guardada lo indica.

Se importa de `@meekojs/meeko/auth`, sólo en el servidor.

## Uso

<!-- no-check -->

```ts
// server/api/passkeys/login.post.ts
import { readWebAuthnCredentialId, verifyAuthentication, webAuthnAuthenticationResponse } from "@meekojs/meeko/auth";
import { challenges, relyingParty } from "../../lib/passkeys";
import { findPasskey, touchPasskey } from "../../lib/users";

export default defineApiRoute({
  rateLimit: { limit: 10, window: "5m" },
  body: webAuthnAuthenticationResponse,
  handler: async ({ body, context }) => {
    const { challenge } = await challenges.consume(context, "authentication", body);
    const stored = await findPasskey(readWebAuthnCredentialId(body));
    if (!stored) throw new ApiError("PASSKEY_NOT_FOUND", 401);
    const result = await verifyAuthentication(relyingParty, {
      response: body,
      expectedChallenge: challenge,
      credential: stored.credential,
      userHandle: stored.userHandle,
      requireUserHandle: true,
    });
    await touchPasskey(stored.credential.id, result.signCount, result.backupState);
    await context.session.create({ userId: stored.userId, authenticatedAt: Date.now() });
    return { ok: true as const };
  },
});
```

## Parámetros

| Parámetro                       | Tipo                                            | Por defecto | Descripción                                                                                            |
| ------------------------------- | ----------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------ |
| `relyingParty`                  | `WebAuthnRelyingParty`                          | obligatorio | La parte confiante.                                                                                    |
| `input.response`                | `unknown`                                       | obligatorio | El cuerpo de la petición: la respuesta de `authenticateWithPasskey`, sin validar.                      |
| `input.expectedChallenge`       | `string`                                        | obligatorio | El reto que devuelve `challenges.consume`.                                                             |
| `input.credential`              | `{ id, publicKey, signCount, backupEligible? }` | obligatorio | La fila guardada cuyo ID es el de la respuesta. `signCount` entre 0 y 2^32 - 1.                        |
| `input.userHandle`              | `string`                                        | obligatorio | El _user handle_ del dueño de la credencial.                                                           |
| `input.requireUserVerification` | `boolean`                                       | `true`      | Exige el flag UV.                                                                                      |
| `input.requireUserHandle`       | `boolean`                                       | `false`     | Exige `userHandle` en la respuesta. Póngalo a `true` cuando las opciones no tenían `allowCredentials`. |

## Valor devuelto

Una promesa con `WebAuthnAuthenticationResult`: `credentialId`, `signCount` y `backupState` (guárdelos antes de crear la sesión), `backupEligible`, `userVerified`, `origin` y `authenticatorAttachment` si el navegador lo envía.

Rechaza con `WebAuthnError`: `400` para una respuesta mal formada o un fallo de `clientDataJSON`, `authenticatorData` o flags, y `401` para `WEBAUTHN_CREDENTIAL_MISMATCH`, `WEBAUTHN_INVALID_SIGNATURE`, `WEBAUTHN_COUNTER_REGRESSION`, `WEBAUTHN_USER_HANDLE_MISMATCH` y `WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED`. Una credencial guardada o un `userHandle` no válidos rechazan con `TypeError`.

## Ejemplos

### Marcar un posible autenticador clonado

`WEBAUTHN_COUNTER_REGRESSION` y `WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED` se lanzan sólo después de comprobar la firma: la credencial es auténtica, pero puede estar copiada.

<!-- no-check -->

```ts
import { verifyAuthentication, WebAuthnError } from "@meekojs/meeko/auth";

try {
  result = await verifyAuthentication(relyingParty, { response: body, expectedChallenge: challenge, credential, userHandle });
} catch (error) {
  if (error instanceof WebAuthnError && (error.code === "WEBAUTHN_COUNTER_REGRESSION" || error.code === "WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED")) {
    await pool.query("UPDATE webauthn_credentials SET flagged_at = now() WHERE id = $1", [credential.id]);
  }
  throw error;
}
```

## Errores comunes

### No guardar el contador nuevo

```ts bad
await verifyAuthentication(relyingParty, { response: body, expectedChallenge: challenge, credential, userHandle });
await context.session.create({ userId });
```

Con un autenticador que cuenta firmas, el siguiente inicio de sesión compara con el contador antiguo y nunca detecta una copia; si el guardado se queda atrás, tampoco.

<!-- no-check -->

```ts good
const result = await verifyAuthentication(relyingParty, { response: body, expectedChallenge: challenge, credential, userHandle });
await touchPasskey(credential.id, result.signCount, result.backupState);
await context.session.create({ userId });
```

### El ID interno del usuario como `userHandle`

```ts bad
await verifyAuthentication(relyingParty, { response: body, expectedChallenge: challenge, credential, userHandle: String(user.id) });
```

El autenticador devuelve el _user handle_ de las opciones de registro, no el ID interno. Si el texto no es base64url canónico, rechaza con `TypeError: The WebAuthn userHandle of the credential owner must be base64url of 1 to 64 bytes`; si lo es, la respuesta no coincide y rechaza con `WEBAUTHN_USER_HANDLE_MISMATCH` (`401`).

<!-- no-check -->

```ts good
await verifyAuthentication(relyingParty, { response: body, expectedChallenge: challenge, credential, userHandle: user.webauthnUserHandle });
```

## Notas

- **Orden.** Consuma el reto antes de buscar la credencial: una respuesta repetida falla sin consultar la base de datos.
- **Enumeración.** Una credencial desconocida y una firma inválida deberían verse igual desde fuera; `PASSKEY_NOT_FOUND` permite al cliente llamar a `signalUnknownCredential`.
- **Passkeys sincronizadas.** Suelen enviar siempre `0` como contador; eso se acepta y no ofrece detección de clones.
- **Portabilidad.** Sólo Web Crypto: funciona en Node, Bun, Deno y Cloudflare Workers.
