---
title: verifyRegistration
group: server
since: 1.15.0
description: Verifica la respuesta de registro de una passkey según WebAuthn nivel 3 y devuelve la credencial que hay que guardar.
symbols:
  - "@meekojs/meeko/auth#verifyRegistration"
types:
  - "@meekojs/meeko/auth#WebAuthnRegistrationInput"
  - "@meekojs/meeko/auth#WebAuthnRegistrationResult"
  - "@meekojs/meeko/auth#WebAuthnCredential"
related:
  - "@meekojs/meeko/auth#createRegistrationOptions"
  - "@meekojs/meeko/auth#WebAuthnChallenges"
  - "@meekojs/meeko/auth#webAuthnRegistrationResponse"
  - "@meekojs/meeko/auth#WebAuthnError"
  - "@meekojs/meeko/auth/client#registerPasskey"
  - docs/framework-auth-passkeys.md#qué-comprueba-meeko
---

`verifyRegistration(relyingParty, { response, expectedChallenge })` verifica la respuesta de `registerPasskey` (WebAuthn nivel 3 §7.1) y devuelve la credencial que la aplicación guarda. Comprueba `clientDataJSON` (tipo `webauthn.create`, reto en tiempo constante, origen exacto, reglas de `crossOrigin` y `topOrigin`), el `attestationObject` en CBOR estricto, `authenticatorData` (`rpIdHash`, UP, UV, BE y BS, datos de la credencial, extensiones y ausencia de bytes de más), el ID de la credencial (hasta 1023 bytes) y la clave COSE: ES256 en P-256, EdDSA en Ed25519 o RS256 de al menos 2048 bits, importada con Web Crypto.

La atestación se trata como `none`: su declaración no se verifica. Se importa de `@meekojs/meeko/auth`, sólo en el servidor.

## Uso

<!-- no-check -->

```ts
// server/api/passkeys/register.post.ts
import { verifyRegistration, webAuthnRegistrationResponse } from "@meekojs/meeko/auth";
import { challenges, relyingParty } from "../../lib/passkeys";
import { insertPasskey, userHandleOf } from "../../lib/users";

export default defineApiRoute({
  auth: "required",
  body: webAuthnRegistrationResponse,
  status: 201,
  handler: async ({ body, context }) => {
    const { challenge, userHandle } = await challenges.consume(context, "registration", body);
    const userId = context.session.current!.data.userId;
    if (userHandle !== (await userHandleOf(userId))) throw new ApiError("PASSKEY_USER_CHANGED", 409);
    const { credential } = await verifyRegistration(relyingParty, { response: body, expectedChallenge: challenge });
    if (!(await insertPasskey(userId, credential))) throw new ApiError("PASSKEY_ALREADY_REGISTERED", 409);
    return { id: credential.id };
  },
});
```

## Parámetros

| Parámetro                       | Tipo                   | Por defecto      | Descripción                                                                        |
| ------------------------------- | ---------------------- | ---------------- | ---------------------------------------------------------------------------------- |
| `relyingParty`                  | `WebAuthnRelyingParty` | obligatorio      | La parte confiante.                                                                |
| `input.response`                | `unknown`              | obligatorio      | El cuerpo de la petición: la respuesta de `registerPasskey`, sin validar.          |
| `input.expectedChallenge`       | `string`               | obligatorio      | El reto que devuelve `challenges.consume`.                                         |
| `input.requireUserVerification` | `boolean`              | `true`           | Exige el flag UV. Una passkey es un único factor: no lo desactive sin otro factor. |
| `input.algorithms`              | `(-7 \| -8 \| -257)[]` | `[-8, -7, -257]` | Algoritmos aceptados.                                                              |

## Valor devuelto

Una promesa con `WebAuthnRegistrationResult`:

- `credential`: la fila que se guarda, con `id`, `publicKey` (los bytes COSE en base64url), `algorithm`, `signCount`, `transports`, `aaguid` (UUID), `backupEligible`, `backupState` y `uvInitialized`;
- `userVerified`, `origin` y `attestationFormat` (`"none"` casi siempre);
- `authenticatorAttachment` y `discoverable` (de `credProps`), si el navegador los envía: no van firmados, son informativos.

Si algo no cumple, rechaza con un `WebAuthnError` con su código estable (`400`; `401` para `WEBAUTHN_CREDENTIAL_MISMATCH`). Un `expectedChallenge` que no es un reto en base64url rechaza con `TypeError`: es un error de programación.

## Ejemplos

### Comprobar el ID antes de insertar

<!-- no-check -->

```ts
const { credential } = await verifyRegistration(relyingParty, { response: body, expectedChallenge: challenge });
const { rowCount } = await pool.query(
  "INSERT INTO webauthn_credentials (id, user_id, public_key, algorithm, sign_count, transports, aaguid, backup_eligible, backup_state, uv_initialized, name) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (id) DO NOTHING",
  [credential.id, userId, credential.publicKey, credential.algorithm, credential.signCount, credential.transports.join(","), credential.aaguid, credential.backupEligible, credential.backupState, credential.uvInitialized, "Passkey"],
);
if (rowCount === 0) throw new ApiError("PASSKEY_ALREADY_REGISTERED", 409);
```

## Errores comunes

### Verificar sin consumir el reto

```ts bad
const { credential } = await verifyRegistration(relyingParty, { response: body, expectedChallenge: readChallengeFromBody(body) });
```

Tomar el reto de la propia respuesta no comprueba nada: cualquiera podría enviar una respuesta con un reto inventado. El reto debe venir del servidor y gastarse una vez.

<!-- no-check -->

```ts good
const { challenge } = await challenges.consume(context, "registration", body);
const { credential } = await verifyRegistration(relyingParty, { response: body, expectedChallenge: challenge });
```

### Un origen que no está en la lista

```ts bad
defineWebAuthnRelyingParty({ id: "example.com", name: "Example", origins: ["https://example.com"] }); // la app se sirve en https://www.example.com
```

Cada registro desde `https://www.example.com` rechaza con `WebAuthnError` `WEBAUTHN_ORIGIN_MISMATCH` (`400`).

```ts good
import { defineWebAuthnRelyingParty } from "@meekojs/meeko/auth";

defineWebAuthnRelyingParty({ id: "example.com", name: "Example", origins: ["https://example.com", "https://www.example.com"] });
```

## Notas

- **Seguridad.** Exija una autenticación reciente antes de registrar una passkey y avise al usuario por correo de cada alta.
- **Atestación.** Las declaraciones `packed`, `tpm` y demás se aceptan sin verificar y `aaguid` no es una prueba del modelo del autenticador. Use el AAGUID sólo para mostrar el nombre del gestor de passkeys.
- **Límites.** `clientDataJSON` hasta 4 KiB, `attestationObject` hasta 64 KiB, clave COSE hasta 2 KiB, CBOR de como mucho 8 niveles y 256 elementos por contenedor.
- **Portabilidad.** Sólo Web Crypto: funciona en Node, Bun, Deno y Cloudflare Workers.
