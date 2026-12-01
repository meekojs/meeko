---
title: WebAuthnError
group: server
since: 1.15.0
description: The ApiError of a WebAuthn ceremony failure, with a stable code and no credential material in the message.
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
source-hash: 699b8bb7afaa8769d0b3aabcd720c5c150b51662602ff771dc852a6c1480bb5f
---

`WebAuthnError` is the error thrown by `verifyRegistration`, `verifyAuthentication`, `readWebAuthnCredentialId` and `WebAuthnChallenges.consume` when a ceremony does not comply. It is an `ApiError`: if it escapes an API or RPC handler, the response is `400` or `401` with its `code`, and the browser receives it as a `ClientError` with that code.

The message is internal (it is not sent to the client) and never includes keys, signatures, challenges or credential IDs. It is imported from `@meekojs/meeko/auth`.

## Usage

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

## Parameters

`new WebAuthnError(code, message?)`:

| Parameter | Type                | Default  | Description                                    |
| --------- | ------------------- | -------- | ---------------------------------------------- |
| `code`    | `WebAuthnErrorCode` | required | Stable code.                                   |
| `message` | `string`            | the code | Internal message, without credential material. |

## Return value

An `ApiError` with `name` `"WebAuthnError"`, its `code` and `status`:

| Code                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Status |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| `WEBAUTHN_INVALID_RESPONSE`, `WEBAUTHN_INVALID_CLIENT_DATA`, `WEBAUTHN_TYPE_MISMATCH`, `WEBAUTHN_CHALLENGE_MISMATCH`, `WEBAUTHN_CHALLENGE_NOT_FOUND`, `WEBAUTHN_ORIGIN_MISMATCH`, `WEBAUTHN_CROSS_ORIGIN`, `WEBAUTHN_RP_ID_MISMATCH`, `WEBAUTHN_USER_PRESENCE_REQUIRED`, `WEBAUTHN_USER_VERIFICATION_REQUIRED`, `WEBAUTHN_INVALID_AUTHENTICATOR_DATA`, `WEBAUTHN_INVALID_ATTESTATION`, `WEBAUTHN_UNSUPPORTED_ALGORITHM`, `WEBAUTHN_INVALID_PUBLIC_KEY` | `400`  |
| `WEBAUTHN_CREDENTIAL_MISMATCH`, `WEBAUTHN_INVALID_SIGNATURE`, `WEBAUTHN_COUNTER_REGRESSION`, `WEBAUTHN_USER_HANDLE_MISMATCH`, `WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED`                                                                                                                                                                                                                                                                                    | `401`  |

## Examples

### A message for the user in the browser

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

## Common mistakes

### Comparing the message instead of the code

```ts bad
if (error instanceof WebAuthnError && error.message.includes("counter")) await flagPasskey(id);
```

The message is internal and may change; only the code is stable.

<!-- no-check -->

```ts good
if (error instanceof WebAuthnError && error.code === "WEBAUTHN_COUNTER_REGRESSION") await flagPasskey(id);
```

## Notes

- **Security.** The codes say which check failed, never which credentials exist or their data.
- **Clones.** `WEBAUTHN_COUNTER_REGRESSION` and `WEBAUTHN_BACKUP_ELIGIBILITY_CHANGED` are thrown only with a valid signature: flag the credential instead of just rejecting.
- **Meeko copies.** It is an `ApiError` from the same Meeko copy as `@meekojs/meeko/server`, so `errorResponse` keeps its code and status.
