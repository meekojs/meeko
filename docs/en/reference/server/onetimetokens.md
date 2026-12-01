---
title: OneTimeTokens
group: server
since: 1.15.0
description: One-time tokens for password reset, magic links, email verification and invitations, with atomic redemption and only their SHA-256 stored.
symbols:
  - "@meekojs/meeko/auth#OneTimeTokens"
types:
  - "@meekojs/meeko/auth#OneTimeTokensOptions"
  - "@meekojs/meeko/auth#OneTimeTokenIssue"
  - "@meekojs/meeko/auth#IssuedOneTimeToken"
  - "@meekojs/meeko/auth#OneTimeTokenCheck"
  - "@meekojs/meeko/auth#OneTimeTokenGrant"
  - "@meekojs/meeko/auth#OneTimeTokenData"
  - "@meekojs/meeko/auth#OneTimeTokenStore"
  - "@meekojs/meeko/auth#OneTimeTokenRecord"
  - "@meekojs/meeko/auth#OneTimeTokenQuery"
related:
  - "@meekojs/meeko/auth#RedisOneTimeTokenStore"
  - "@meekojs/meeko/auth#SqlOneTimeTokenStore"
  - "@meekojs/meeko/auth#MemoryOneTimeTokenStore"
  - docs/framework-auth-accounts.md#tokens-de-un-solo-uso
  - docs/framework-auth-accounts.md#restablecer-la-contraseña
  - docs/framework-auth-accounts.md#por-qué-no-se-canjea-en-el-get
source-hash: 5db528237d2756c0ac3964dedfd0ca5498d15bd98311b0f12e0dac47c4cf5a50
---

`OneTimeTokens` issues random 256-bit tokens bound to a purpose (`password-reset`, `magic-link`, `email-verification`…) and to a subject (the user's ID), with optional JSON data and an expiration. The store only saves each token's SHA-256, so a database leak does not allow redeeming anything.

`consume` is atomic in every store: of two simultaneous redemptions, on any instance, only one wins. An unknown, expired, already used, other-purpose or other-subject token returns the same thing, `undefined`, with no hint of the reason.

## Usage

<!-- no-check -->

```ts
// server/api/auth/password-reset/confirm.post.ts
import { hashPassword } from "@meekojs/meeko/password";
import { ApiError, defineApiRoute } from "@meekojs/meeko/server";
import { newPasswordInput, okResult } from "../../../../shared/schemas/auth.js";
import { setPassword } from "../../../utils/users.js";

export default defineApiRoute({
  body: newPasswordInput,
  response: okResult,
  rateLimit: { limit: 10, window: "15m" },
  handler: async ({ body, context }) => {
    const { tokens } = context.services.auth; // new OneTimeTokens({ store, production }) en server/runtime.ts
    const grant = await tokens.consume(body.token, { purpose: "password-reset" });
    if (!grant) throw new ApiError("INVALID_TOKEN", 400);
    await setPassword(grant.subject, await hashPassword(body.password));
    await tokens.revokeSubject(grant.subject);
    return { ok: true as const };
  },
});
```

## Options

`new OneTimeTokens(options)`:

| Option                 | Type                | Default    | Description                                                                                                |
| ---------------------- | ------------------- | ---------- | ---------------------------------------------------------------------------------------------------------- |
| `store`                | `OneTimeTokenStore` | required   | `RedisOneTimeTokenStore`, `SqlOneTimeTokenStore`, `MemoryOneTimeTokenStore` or your own.                   |
| `production`           | `boolean`           | `false`    | Requires `store.persistent === true`, like `SessionManager`.                                               |
| `ttlMs`                | `number`            | 1 hour     | Default lifetime of each token; at most 30 days.                                                           |
| `maxPendingPerSubject` | `number`            | `10`       | Pending tokens per subject and purpose, from 1 to 100. Issuing one more makes the oldest stop being valid. |
| `now`                  | `() => number`      | `Date.now` | Clock in milliseconds since the epoch, for tests.                                                          |

`issue({ purpose, subject, data?, ttlMs? })`: `purpose` is 1 to 64 characters among ASCII letters, digits and `.`, `_`, `:` and `-`, starting with a letter or digit; `subject`, 1 to 256 characters; `data`, a plain JSON object of at most 4096 serialized bytes; `ttlMs`, a positive integer of at most 30 days.

`consume(token, { purpose, subject? })` and `peek(token, { purpose, subject? })`: `subject` also requires the token to belong to that subject.

## Return value

| Method                             | Returns                                                                                                           |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `issue(…)`                         | `{ token, expiresAt }`: the token, 43 base64url characters, and its expiration. The token is not available again. |
| `consume(token, check)`            | `{ subject, data, expiresAt }` if the token was valid (and no longer is), or `undefined`.                         |
| `peek(token, check)`               | The same without spending the token.                                                                              |
| `revokeSubject(subject, purpose?)` | How many pending tokens it deleted.                                                                               |

## Examples

### A new link invalidates the previous ones

```ts
import { MemoryOneTimeTokenStore, OneTimeTokens } from "@meekojs/meeko/auth";

const tokens = new OneTimeTokens({ store: new MemoryOneTimeTokenStore() });
await tokens.revokeSubject("user_42", "password-reset");
const { token } = await tokens.issue({ purpose: "password-reset", subject: "user_42", ttlMs: 30 * 60 * 1000 });
```

### Data in the token: an email change

```ts
import { MemoryOneTimeTokenStore, OneTimeTokens } from "@meekojs/meeko/auth";

const tokens = new OneTimeTokens({ store: new MemoryOneTimeTokenStore() });
const { token } = await tokens.issue({ purpose: "email-change", subject: "user_42", data: { email: "nuevo@example.com" } });
const grant = await tokens.consume(token, { purpose: "email-change", subject: "user_42" });
const email = grant?.data?.email; // "nuevo@example.com"
```

The data goes to the store, never in the link.

### Warning on the link page without spending it

<!-- no-check -->

```html
<!-- app/pages/reset-password.meeko -->
<script server lang="ts">
const { search, context } = usePage();
context.responseHeaders.set("referrer-policy", "same-origin");
const candidate = typeof search.token === "string" ? search.token : "";
const grant = candidate ? await context.services.auth.tokens.peek(candidate, { purpose: "password-reset" }) : undefined;
export const token = grant ? candidate : "";
</script>
```

## Common mistakes

### The in-memory store in production

```ts bad
new OneTimeTokens({ store: new MemoryOneTimeTokenStore(), production: true });
```

`Error: Persistent one-time token storage is required in production`. Tokens would be lost on restart and each instance would have its own.

<!-- no-check -->

```ts good
new OneTimeTokens({ store: new RedisOneTimeTokenStore(redis, { prefix: "app:prod:" }), production: true });
```

### A purpose with spaces

```ts bad
await tokens.issue({ purpose: "password reset", subject: "user_42" });
```

`TypeError: One-time token purpose must be 1 to 64 ASCII letters, digits, ".", "_", ":" or "-", starting with a letter or digit`.

<!-- no-check -->

```ts good
await tokens.issue({ purpose: "password-reset", subject: "user_42" });
```

### Redeeming on the link's GET

<!-- no-check -->

```html bad
<script server lang="ts">
const { search, context } = usePage();
const grant = await context.services.auth.tokens.consume(String(search.token), { purpose: "magic-link" });
if (grant) await context.session.create({ user: grant.subject, stage: "full" });
</script>
```

There is no error, but email scanners open the link before the user: they spend the token or sign in in their own browser. The `GET` must show a form and the `POST` must redeem.

<!-- no-check -->

```ts good
// server/api/auth/magic-link.post.ts: el formulario de la página envía el token aquí.
const grant = await context.services.auth.tokens.consume(body.token, { purpose: "magic-link" });
```

### A `Date` in the data

```ts bad
await tokens.issue({ purpose: "invitation", subject: "team_7", data: { sentAt: new Date() } });
```

`TypeError: One-time token data must be a plain JSON object: strings, finite numbers, booleans, null, arrays and plain objects, at most 16 levels deep`.

<!-- no-check -->

```ts good
await tokens.issue({ purpose: "invitation", subject: "team_7", data: { sentAt: Date.now() } });
```

## Notes

- **Server.** `@meekojs/meeko/auth` is portable (Web APIs and Web Crypto): Node, Bun, Deno and Workers.
- **Security.** Build links with `MEEKO_PUBLIC_ORIGIN`, never with `Host`; serve the link page with `Referrer-Policy: same-origin` and `cache-control: no-store`, and do not write the token to logs.
- **Fail closed.** A store failure rejects; a tampered record rejects with `Corrupt one-time token record`. No message includes the token, its digest or the subject.
- **Token shape.** A string that is not 43 base64url characters returns `undefined` without querying the store.
- **Your own store.** It must make `consume` atomic, check purpose, subject and expiration, and bound the pending ones with `maxPending`; `OneTimeTokens` checks again what it returns and discards a record that does not comply.
