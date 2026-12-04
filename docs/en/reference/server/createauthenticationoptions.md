---
title: createAuthenticationOptions
group: server
since: 1.15.0
description: Creates the JSON options for a passkey sign-in, by default for discoverable credentials and the conditional UI.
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
source-hash: d1a905aae9b9f9cd36f72bdeb4b9bb8131610093983d45809802944af3429e98
---

`createAuthenticationOptions(relyingParty, input?)` creates a passkey sign-in's options in the WebAuthn JSON that `PublicKeyCredential.parseRequestOptionsFromJSON` and `authenticateWithPasskey` accept: a new 32-byte challenge, the RP ID, `userVerification: "preferred"` and a 5-minute `timeout`.

Without `allowCredentials` (the default), the authenticator offers the RP ID's discoverable passkeys: this is what allows signing in without typing the user and the conditional UI. It is imported from `@meekojs/meeko/auth`, on the server only.

## Usage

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

## Parameters

| Parameter                | Type                                                | Default       | Description                                            |
| ------------------------ | --------------------------------------------------- | ------------- | ------------------------------------------------------ |
| `relyingParty`           | `WebAuthnRelyingParty`                              | required      | The relying party.                                     |
| `input.allowCredentials` | `{ id, transports? }[]`                             | `[]`          | Accepted credentials. Empty for discoverable passkeys. |
| `input.userVerification` | `"required" \| "preferred" \| "discouraged"`        | `"preferred"` | User verification requested.                           |
| `input.timeout`          | `number`                                            | `300000`      | Milliseconds, between 10 000 and 600 000.              |
| `input.hints`            | `("security-key" \| "client-device" \| "hybrid")[]` | none          | UI hints for the browser.                              |

## Return value

A `WebAuthnRequestOptionsJSON` with `challenge`, `timeout`, `rpId`, `allowCredentials` (always present, `[]` by default), `userVerification` and `hints` if given.

## Examples

### Reauthenticating the session's user

Before a sensitive change, such as adding a passkey, the session already knows the user: restrict the sign-in to their credentials and require verification.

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

## Common mistakes

### `allowCredentials` before knowing who the user is

```ts bad
const options = createAuthenticationOptions(relyingParty, { allowCredentials: await listPasskeysByEmail(body.email) });
```

The response reveals whether the account exists and which passkeys it has (account enumeration), and the conditional UI stops working.

<!-- no-check -->

```ts good
const options = createAuthenticationOptions(relyingParty);
```

### A `timeout` outside the limits

```ts bad
createAuthenticationOptions(relyingParty, { timeout: 1000 });
```

`RangeError: WebAuthn timeout must be an integer between 10000 and 600000 milliseconds`.

<!-- no-check -->

```ts good
createAuthenticationOptions(relyingParty, { timeout: 120_000 });
```

## Notes

- **Conditional UI.** The browser can leave the request pending for a long time: if it exceeds the `ttlMs` of `WebAuthnChallenges` (5 minutes by default), the challenge expires. Increase `ttlMs` or request new options.
- **Method.** Serve the options through `POST`, with `rateLimit`: each call stores a challenge.
