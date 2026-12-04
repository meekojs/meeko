---
title: verifyRegistration
group: server
since: 1.15.0
description: Verifies a passkey's registration response according to WebAuthn level 3 and returns the credential to store.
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
source-hash: 5e1ccc67aceaf1857b873c355275d3d78930bbeb8d9e484d7bb1708e65b1d4be
---

`verifyRegistration(relyingParty, { response, expectedChallenge })` verifies the response from `registerPasskey` (WebAuthn level 3 §7.1) and returns the credential the application stores. It checks `clientDataJSON` (type `webauthn.create`, constant-time challenge, exact origin, `crossOrigin` and `topOrigin` rules), the `attestationObject` in strict CBOR, `authenticatorData` (`rpIdHash`, UP, UV, BE and BS, credential data, extensions and absence of extra bytes), the credential ID (up to 1023 bytes) and the COSE key: ES256 on P-256, EdDSA on Ed25519 or RS256 of at least 2048 bits, imported with Web Crypto.

Attestation is treated as `none`: its statement is not verified. It is imported from `@meekojs/meeko/auth`, on the server only.

## Usage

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

## Parameters

| Parameter                       | Type                   | Default          | Description                                                                                   |
| ------------------------------- | ---------------------- | ---------------- | --------------------------------------------------------------------------------------------- |
| `relyingParty`                  | `WebAuthnRelyingParty` | required         | The relying party.                                                                            |
| `input.response`                | `unknown`              | required         | The request body: the response from `registerPasskey`, unvalidated.                           |
| `input.expectedChallenge`       | `string`               | required         | The challenge returned by `challenges.consume`.                                               |
| `input.requireUserVerification` | `boolean`              | `true`           | Requires the UV flag. A passkey is a single factor: do not disable it without another factor. |
| `input.algorithms`              | `(-7 \| -8 \| -257)[]` | `[-8, -7, -257]` | Accepted algorithms.                                                                          |

## Return value

A promise of `WebAuthnRegistrationResult`:

- `credential`: the row to store, with `id`, `publicKey` (the COSE bytes in base64url), `algorithm`, `signCount`, `transports`, `aaguid` (UUID), `backupEligible`, `backupState` and `uvInitialized`;
- `userVerified`, `origin` and `attestationFormat` (almost always `"none"`);
- `authenticatorAttachment` and `discoverable` (from `credProps`), if the browser sends them: they are not signed, they are informational.

If anything does not comply, it rejects with a `WebAuthnError` with its stable code (`400`; `401` for `WEBAUTHN_CREDENTIAL_MISMATCH`). An `expectedChallenge` that is not a base64url challenge rejects with `TypeError`: it is a programming error.

## Examples

### Checking the ID before inserting

<!-- no-check -->

```ts
const { credential } = await verifyRegistration(relyingParty, { response: body, expectedChallenge: challenge });
const { rowCount } = await pool.query(
  "INSERT INTO webauthn_credentials (id, user_id, public_key, algorithm, sign_count, transports, aaguid, backup_eligible, backup_state, uv_initialized, name) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (id) DO NOTHING",
  [credential.id, userId, credential.publicKey, credential.algorithm, credential.signCount, credential.transports.join(","), credential.aaguid, credential.backupEligible, credential.backupState, credential.uvInitialized, "Passkey"],
);
if (rowCount === 0) throw new ApiError("PASSKEY_ALREADY_REGISTERED", 409);
```

## Common mistakes

### Verifying without consuming the challenge

```ts bad
const { credential } = await verifyRegistration(relyingParty, { response: body, expectedChallenge: readChallengeFromBody(body) });
```

Taking the challenge from the response itself checks nothing: anyone could send a response with an invented challenge. The challenge must come from the server and be spent once.

<!-- no-check -->

```ts good
const { challenge } = await challenges.consume(context, "registration", body);
const { credential } = await verifyRegistration(relyingParty, { response: body, expectedChallenge: challenge });
```

### An origin that is not in the list

```ts bad
defineWebAuthnRelyingParty({ id: "example.com", name: "Example", origins: ["https://example.com"] }); // la app se sirve en https://www.example.com
```

Every registration from `https://www.example.com` rejects with `WebAuthnError` `WEBAUTHN_ORIGIN_MISMATCH` (`400`).

```ts good
import { defineWebAuthnRelyingParty } from "@meekojs/meeko/auth";

defineWebAuthnRelyingParty({ id: "example.com", name: "Example", origins: ["https://example.com", "https://www.example.com"] });
```

## Notes

- **Security.** Require a recent authentication before registering a passkey and notify the user by email of each addition.
- **Attestation.** `packed`, `tpm` and other statements are accepted without verifying and `aaguid` is not proof of the authenticator's model. Use the AAGUID only to show the passkey manager's name.
- **Limits.** `clientDataJSON` up to 4 KiB, `attestationObject` up to 64 KiB, COSE key up to 2 KiB, CBOR of at most 8 levels and 256 elements per container.
- **Portability.** Web Crypto only: it works on Node, Bun, Deno and Cloudflare Workers.
