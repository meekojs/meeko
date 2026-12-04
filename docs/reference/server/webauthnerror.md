---
title: WebAuthnError
group: server
since: 1.15.0
description: El ApiError de un fallo de una ceremonia WebAuthn, con un código estable y sin material de la credencial en el mensaje.
symbols:
  - "@meekojs/meeko/auth#WebAuthnError"
types:
  - "@meekojs/meeko/auth#WebAuthnErrorCode"
related:
  - "@meekojs/meeko/auth#verifyRegistration"
  - "@meekojs/meeko/auth#verifyAuthentication"
  - "@meekojs/meeko/auth#WebAuthnChallenges"
  - "@meekojs/meeko/server#ApiError"
  - "@meekojs/meeko/framework#isClientError"
  - docs/framework-auth-passkeys.md#qué-comprueba-meeko
---

`WebAuthnError` es el error que lanzan `verifyRegistration`, `verifyAuthentication`, `readWebAuthnCredentialId` y `WebAuthnChallenges.consume` cuando una ceremonia no cumple. Es un `ApiError`: si escapa de un handler de API o RPC, la respuesta es `400` o `401` con su `code`, y el navegador lo recibe como un `ClientError` con ese código.

El mensaje es interno (no se envía al cliente) y nunca incluye claves, firmas, retos ni IDs de credencial. Se importa de `@meekojs/meeko/auth`.

## Uso

<!-- no-check -->

```ts
import { verifyAuthentication, WebAuthnError } from "@meekojs/meeko/auth";

try {
  await verifyAuthentication(relyingParty, { response: body, expectedChallenge: challenge, credential, userHandle });
} catch (error) {
  if (error instanceof WebAuthnError && error.code === "WEBAUTHN_COUNTER_REGRESSION") await flagPasskey(credential.id);
  throw error; // 401 {"code":"WEBAUTHN_COUNTER_REGRESSION", …}
}
```

## Parámetros

`new WebAuthnError(code, message?)`:

| Parámetro | Tipo                | Por defecto | Descripción                                     |
| --------- | ------------------- | ----------- | ----------------------------------------------- |
| `code`    | `WebAuthnErrorCode` | obligatorio | Código estable.                                 |
| `message` | `string`            | el código   | Mensaje interno, sin material de la credencial. |

## Valor devuelto

Un `ApiError` con `name` `"WebAuthnError"`, su `code` y `status`:

| Código                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Estado |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| `WEBAUTHN_INVALID_RESPONSE`, `WEBAUTHN_INVALID_CLIENT_DATA`, `WEBAUTHN_TYPE_MISMATCH`, `WEBAUTHN_CHALLENGE_MISMATCH`, `WEBAUTHN_CHALLENGE_NOT_FOUND`, `WEBAUTHN_ORIGIN_MISMATCH`, `WEBAUTHN_CROSS_ORIGIN`, `WEBAUTHN_RP_ID_MISMATCH`, `WEBAUTHN_USER_PRESENCE_REQUIRED`, `WEBAUTHN_USER_VERIFICATION_REQUIRED`, `WEBAUTHN_INVALID_AUTHENTICATOR_DATA`, `WEBAUTHN_INVALID_ATTESTATION`, `WEBAUTHN_UNSUPPORTED_ALGORITHM`, `WEBAUTHN_INVALID_PUBLIC_KEY` | `400`  |
| `WEBAUTHN_CREDENTIAL_MISMATCH`, `WEBAUTHN_INVALID_SIGNATURE`, `WEBAUTHN_COUNTER_REGRESSION`, `WEBAUTHN_USER_HANDLE_MISMATCH`, `WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED`                                                                                                                                                                                                                                                                                    | `401`  |

## Ejemplos

### Un mensaje para el usuario en el navegador

<!-- no-check -->

```ts
import { isClientError } from "@meekojs/meeko/framework";

try {
  await api.passkeys.login.post({ body: response });
} catch (error) {
  if (isClientError(error, "WEBAUTHN_CHALLENGE_NOT_FOUND")) message.value = "La página caducó. Vuelva a intentarlo.";
  else if (isClientError(error)) message.value = "No se pudo iniciar sesión con esa passkey.";
  else throw error;
}
```

## Errores comunes

### Comparar el mensaje en lugar del código

```ts bad
if (error instanceof WebAuthnError && error.message.includes("counter")) await flagPasskey(id);
```

El mensaje es interno y puede cambiar; sólo el código es estable.

<!-- no-check -->

```ts good
if (error instanceof WebAuthnError && error.code === "WEBAUTHN_COUNTER_REGRESSION") await flagPasskey(id);
```

## Notas

- **Seguridad.** Los códigos dicen qué comprobación falló, nunca qué credenciales existen ni sus datos.
- **Clones.** `WEBAUTHN_COUNTER_REGRESSION` y `WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED` sólo se lanzan con una firma válida: marque la credencial en lugar de limitarse a rechazar.
- **Copias de Meeko.** Es un `ApiError` de la misma copia de Meeko que `@meekojs/meeko/server`, así que `errorResponse` conserva su código y estado.
