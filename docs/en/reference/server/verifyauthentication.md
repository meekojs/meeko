---
title: verifyAuthentication
group: server
since: 1.15.0
description: Verifies a passkey sign-in, its signature and its counter, and returns the new counter and backup state.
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
source-hash: 257269e48d8f2b6ffef64bc4e82c7b8767b9e3946115d46f102ea81995c71207
---

`verifyAuthentication(relyingParty, input)` verifies the response from `authenticateWithPasskey` (WebAuthn level 3 §7.2) against the stored credential:

- the response's ID is the credential's and its `userHandle`, if present, is the owner's;
- `clientDataJSON` as in registration, with type `webauthn.get`;
- `authenticatorData`: `rpIdHash`, UP, UV, consistent BE and BS, no credential data and no extra bytes;
- the signature over `authenticatorData ‖ SHA-256(clientDataJSON)` with Web Crypto: ES256 in strict DER converted to `r ‖ s`, RS256 PKCS#1 v1.5 or Ed25519;
- the counter: if the stored or the received one is not `0`, the received one must be greater;
- BE the same as at registration, if the stored credential records it.

It is imported from `@meekojs/meeko/auth`, on the server only.

## Usage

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

## Parameters

| Parameter                       | Type                                            | Default  | Description                                                                                         |
| ------------------------------- | ----------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------- |
| `relyingParty`                  | `WebAuthnRelyingParty`                          | required | The relying party.                                                                                  |
| `input.response`                | `unknown`                                       | required | The request body: the response from `authenticateWithPasskey`, unvalidated.                         |
| `input.expectedChallenge`       | `string`                                        | required | The challenge returned by `challenges.consume`.                                                     |
| `input.credential`              | `{ id, publicKey, signCount, backupEligible? }` | required | The stored row whose ID is the response's. `signCount` between 0 and 2^32 - 1.                      |
| `input.userHandle`              | `string`                                        | required | The credential owner's _user handle_.                                                               |
| `input.requireUserVerification` | `boolean`                                       | `true`   | Requires the UV flag.                                                                               |
| `input.requireUserHandle`       | `boolean`                                       | `false`  | Requires `userHandle` in the response. Set it to `true` when the options had no `allowCredentials`. |

## Return value

A promise of `WebAuthnAuthenticationResult`: `credentialId`, `signCount` and `backupState` (store them before creating the session), `backupEligible`, `userVerified`, `origin` and `authenticatorAttachment` if the browser sends it.

It rejects with `WebAuthnError`: `400` for a malformed response or a failure in `clientDataJSON`, `authenticatorData` or flags, and `401` for `WEBAUTHN_CREDENTIAL_MISMATCH`, `WEBAUTHN_INVALID_SIGNATURE`, `WEBAUTHN_COUNTER_REGRESSION`, `WEBAUTHN_USER_HANDLE_MISMATCH` and `WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED`. An invalid stored credential or `userHandle` rejects with `TypeError`.

## Examples

### Flagging a possibly cloned authenticator

`WEBAUTHN_COUNTER_REGRESSION` and `WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED` are thrown only after checking the signature: the credential is authentic, but it may be copied.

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

## Common mistakes

### Not storing the new counter

```ts bad
await verifyAuthentication(relyingParty, { response: body, expectedChallenge: challenge, credential, userHandle });
await context.session.create({ userId });
```

With an authenticator that counts signatures, the next sign-in compares against the old counter and never detects a copy; if the stored one falls behind, neither does it.

<!-- no-check -->

```ts good
const result = await verifyAuthentication(relyingParty, { response: body, expectedChallenge: challenge, credential, userHandle });
await touchPasskey(credential.id, result.signCount, result.backupState);
await context.session.create({ userId });
```

### The user's internal ID as the `userHandle`

```ts bad
await verifyAuthentication(relyingParty, { response: body, expectedChallenge: challenge, credential, userHandle: String(user.id) });
```

The authenticator returns the _user handle_ from the registration options, not the internal ID. If the text is not canonical base64url, it rejects with `TypeError: The WebAuthn userHandle of the credential owner must be base64url of 1 to 64 bytes`; if it is, the response does not match and rejects with `WEBAUTHN_USER_HANDLE_MISMATCH` (`401`).

<!-- no-check -->

```ts good
await verifyAuthentication(relyingParty, { response: body, expectedChallenge: challenge, credential, userHandle: user.webauthnUserHandle });
```

## Notes

- **Order.** Consume the challenge before looking up the credential: a repeated response fails without querying the database.
- **Enumeration.** An unknown credential and an invalid signature should look the same from outside; `PASSKEY_NOT_FOUND` lets the client call `signalUnknownCredential`.
- **Synced passkeys.** They usually always send `0` as the counter; that is accepted and offers no clone detection.
- **Portability.** Web Crypto only: it works on Node, Bun, Deno and Cloudflare Workers.
