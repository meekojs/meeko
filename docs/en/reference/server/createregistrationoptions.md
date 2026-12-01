---
title: createRegistrationOptions
group: server
since: 1.15.0
description: Creates the JSON options to register a passkey, with a random challenge and defaults for discoverable credentials.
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
source-hash: f464232c9a0243ac9daa9c050f8a6ac55571ac4f1c8d4c1fab2dc3c4ff68b8f1
---

`createRegistrationOptions(relyingParty, input)` creates a passkey's registration options in the WebAuthn JSON that `PublicKeyCredential.parseCreationOptionsFromJSON` and `registerPasskey` accept. Each call generates a new challenge of 32 random bytes.

The defaults are those of a passkey: `residentKey: "required"` (discoverable credential), `userVerification: "preferred"`, `attestation: "none"`, the EdDSA, ES256 and RS256 algorithms, a 5-minute `timeout` and the `credProps` extension. It is imported from `@meekojs/meeko/auth`, on the server only.

## Usage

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

## Parameters

| Parameter                       | Type                                                | Default          | Description                                                                                                       |
| ------------------------------- | --------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------- |
| `relyingParty`                  | `WebAuthnRelyingParty`                              | required         | The relying party from `defineWebAuthnRelyingParty`.                                                              |
| `input.user.id`                 | `string`                                            | required         | The _user handle_: base64url of 1 to 64 bytes, from `createWebAuthnUserHandle()`. Never the email or internal ID. |
| `input.user.name`               | `string`                                            | required         | What the user sees to choose the account, such as their email. 1 to 256 characters.                               |
| `input.user.displayName`        | `string`                                            | required         | Their display name; it can be `""`.                                                                               |
| `input.excludeCredentials`      | `{ id, transports? }[]`                             | `[]`             | Their passkeys, to avoid registering another one on the same authenticator. Unknown transports are ignored.       |
| `input.residentKey`             | `"required" \| "preferred" \| "discouraged"`        | `"required"`     | Whether the credential must be discoverable.                                                                      |
| `input.userVerification`        | `"required" \| "preferred" \| "discouraged"`        | `"preferred"`    | User verification requested from the authenticator.                                                               |
| `input.authenticatorAttachment` | `"platform" \| "cross-platform"`                    | any              | Limits the authenticator type.                                                                                    |
| `input.algorithms`              | `(-7 \| -8 \| -257)[]`                              | `[-8, -7, -257]` | Accepted COSE algorithms, by preference.                                                                          |
| `input.timeout`                 | `number`                                            | `300000`         | Milliseconds, between 10 000 and 600 000.                                                                         |
| `input.hints`                   | `("security-key" \| "client-device" \| "hybrid")[]` | none             | UI hints for the browser.                                                                                         |

## Return value

A `WebAuthnCreationOptionsJSON`: a plain JSON object with `rp`, `user`, `challenge` (43 base64url characters), `pubKeyCredParams`, `timeout`, `excludeCredentials`, `authenticatorSelection` (with `requireResidentKey` consistent with `residentKey`), `hints` if given, `attestation: "none"` and `extensions: { credProps: true }`. Return it as is from the route.

## Examples

### A new user's _user handle_

```ts
import { createWebAuthnUserHandle } from "@meekojs/meeko/auth";

// Una vez por usuario, al crearlo o al registrar su primera passkey: users.webauthn_user_handle
const userHandle = createWebAuthnUserHandle();
console.log(userHandle.length); // 43
```

### A physical key only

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

## Common mistakes

### The email as the _user handle_

```ts bad
createRegistrationOptions(relyingParty, { user: { id: "ada@example.com", name: "ada@example.com", displayName: "Ada" } });
```

`TypeError: WebAuthn user id must be a base64url user handle of 1 to 64 bytes`. The authenticator stores the _user handle_ and returns it on each sign-in: it must be opaque.

<!-- no-check -->

```ts good
createRegistrationOptions(relyingParty, { user: { id: user.webauthnUserHandle, name: "ada@example.com", displayName: "Ada" } });
```

### Forgetting to save the challenge

```ts bad
return createRegistrationOptions(relyingParty, { user });
```

Verification has no challenge to consume: `challenges.consume` throws `WebAuthnError` with `WEBAUTHN_CHALLENGE_NOT_FOUND` (`400`).

<!-- no-check -->

```ts good
const options = createRegistrationOptions(relyingParty, { user });
await challenges.save(context, "registration", options.challenge, { userHandle: user.id });
return options;
```

## Notes

- **Security.** Require a recent authentication before creating registration options for an account: with a stolen session, adding a passkey gives persistent access.
- **Method.** Serve the options through `POST`: they write the challenge cookie and must not be cached.
- **Attestation.** Always `"none"`: `verifyRegistration` does not verify attestation statements.
