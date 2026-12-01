---
title: LoginGuard
group: server
since: 1.15.0
description: Login guard with per-account and per-client limits, exponential waiting that does not lock out the legitimate user and failures that take the same time whatever fails.
symbols:
  - "@meekojs/meeko/auth#LoginGuard"
  - "@meekojs/meeko/auth#normalizeLoginIdentifier"
types:
  - "@meekojs/meeko/auth#LoginGuardOptions"
  - "@meekojs/meeko/auth#LoginGuardCounter"
  - "@meekojs/meeko/auth#LoginAttemptContext"
  - "@meekojs/meeko/auth#LoginVerifier"
related:
  - "@meekojs/meeko/password#verifyPassword"
  - "@meekojs/meeko/password#hashPassword"
  - "@meekojs/meeko/server#SessionManager"
  - "@meekojs/meeko/auth#verifyTotp"
  - docs/framework-auth-accounts.md#guarda-de-inicio-de-sesión
  - docs/framework-auth.md#límite-de-peticiones-ratelimit
source-hash: 23031e245e7009097f6892e86fa9c01496805f96cb4988808768f64309030a3f
---

`LoginGuard` decides a login attempt with any `SessionManager` and `context.clientAddress`. `attempt(context, identifier, verify)` normalizes the identifier, counts the attempt and calls `verify` unless that client is already blocked for that identifier (the `429` already says so, so a hash is not spent on the attacker; outside that case the counters never shorten the password check):

- **per identifier and client**, every attempt: above `limit`, that client receives `429 RATE_LIMITED` with `Retry-After` for that identifier, also with the correct password;
- **per identifier from any IP**, only failures: above `failureLimit`, each failure waits longer (1 s, 2 s, 4 s… up to `maxDelayMs`), but the correct password from another client still gets in;
- with `maxAttempts`, **per identifier from any IP**, every attempt: above it, `429` for everyone. It is for the second factor.

A user that does not exist, a wrong password and a `429` take the same time: at least `minimumFailureMs` plus the extra wait. An account that does not exist receives the same `401 INVALID_CREDENTIALS`.

## Usage

<!-- no-check -->

```ts
// server/api/auth/login.post.ts
import { hashPassword, verifyPassword } from "@meekojs/meeko/password";
import { defineApiRoute } from "@meekojs/meeko/server";
import { loginInput, loginResult } from "../../../shared/schemas/auth.js";
import { findUserByEmail } from "../../utils/users.js";

const dummyHash = hashPassword(crypto.randomUUID()); // una vez por proceso

export default defineApiRoute({
  body: loginInput,
  response: loginResult,
  rateLimit: { limit: 20, window: "15m" }, // por IP, todas las cuentas
  handler: async ({ body, context }) => {
    // context.services.auth.login = new LoginGuard({ counter: sessions }) en server/runtime.ts
    const user = await context.services.auth.login.attempt(context, body.email, async (email) => {
      const found = await findUserByEmail(email);
      const valid = await verifyPassword(body.password, found?.passwordHash ?? (await dummyHash));
      return valid && found ? found : undefined;
    });
    await context.session.create({ user: user.id, stage: "full" });
    return { next: "home" as const };
  },
});
```

## Options

`new LoginGuard(options)`:

| Option                | Type                | Default           | Description                                                                                                                              |
| --------------------- | ------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `counter`             | `LoginGuardCounter` | required          | Where it counts: the `SessionManager` (or a `SessionStore` with `rateLimit`).                                                            |
| `limit`               | `number`            | `5`               | Attempts per identifier and client in each window.                                                                                       |
| `failureLimit`        | `number`            | `limit`           | Failures per identifier from any IP before the extra wait.                                                                               |
| `maxAttempts`         | `number`            | no limit          | Attempts per identifier from any IP before `429` for everyone. For the second factor only.                                               |
| `window`              | `number \| string`  | `"15m"`           | Fixed window of the counters: milliseconds or `"30s"`, `"15m"`, `"1h"`…                                                                  |
| `minimumFailureMs`    | `number`            | `1000`            | Minimum duration of a failure.                                                                                                           |
| `maxDelayMs`          | `number`            | `15000`           | Maximum extra wait of a failure.                                                                                                         |
| `namespace`           | `string`            | `"login"`         | Separates the counters of two guards, such as `"mfa"`.                                                                                   |
| `maxIdentifierLength` | `number`            | `256`             | A normalized identifier longer than this fails without calling `verify`; one received at more than four times it is not even normalized. |
| `now`                 | `() => number`      | `performance.now` | Monotonic clock, for tests.                                                                                                              |

`attempt(context, identifier, verify)`: `context` is the route's `RequestContext` (it uses `clientAddress` and `responseHeaders`); `verify` receives the normalized identifier and returns the account, or `undefined`, `null` or `false`.

## Return value

`attempt` resolves with what `verify` returned if the credentials are correct and nothing blocks. Otherwise, it rejects, after the minimum duration, with:

| Error                                  | When                                                                                                                                                     |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ApiError("INVALID_CREDENTIALS", 401)` | Wrong credentials or nonexistent account, without `details`.                                                                                             |
| `ApiError("RATE_LIMITED", 429)`        | The client exceeded `limit` for that identifier, or the identifier exceeded `maxAttempts`. It carries `Retry-After` and `details.retryAfter` in seconds. |
| The error from `verify` or the counter | Rethrown as is (_fail closed_, `500`), without counting the attempt as a failure (it does count as an attempt of the identifier + client pair).          |

`normalizeLoginIdentifier(text)` returns the text in NFKC, in language-independent lowercase and without surrounding spaces.

## Examples

### The second factor, with another guard

<!-- no-check -->

```ts
// server/runtime.ts (fragmento)
const mfa = new LoginGuard({ counter: sessions, namespace: "mfa", limit: 5, maxAttempts: 10, window: "1h" });
```

<!-- no-check -->

```ts
// server/api/auth/mfa.post.ts (fragmento)
await context.services.auth.mfa.attempt(context, userId, async () => {
  const match = await verifyTotp(body.code, totp.secret, { lastUsedStep: totp.lastStep ?? undefined });
  return match !== undefined && (await advanceTotpStep(userId, match.step));
});
```

Without `maxAttempts`, a network of thousands of IPs would guess the 6-digit code despite the wait, which slows each request but not those that arrive in parallel.

### Normalize when registering the account

```ts
import { normalizeLoginIdentifier } from "@meekojs/meeko/auth";

normalizeLoginIdentifier("  Ada@Example.COM "); // "ada@example.com"
normalizeLoginIdentifier("ａｄａ@example.com"); // "ada@example.com"
```

Store the normalized email (or a normalized column with a unique index), so that `verify`'s lookup finds it.

## Common mistakes

### Exiting early if the user does not exist

<!-- no-check -->

```ts bad
const user = await guard.attempt(context, body.email, async (email) => {
  const found = await findUserByEmail(email);
  if (!found) return undefined;
  return (await verifyPassword(body.password, found.passwordHash)) ? found : undefined;
});
```

There is no error, but a nonexistent user answers without computing scrypt: with the server loaded, the difference shows above the minimum and gives away which accounts exist.

<!-- no-check -->

```ts good
const user = await guard.attempt(context, body.email, async (email) => {
  const found = await findUserByEmail(email);
  const valid = await verifyPassword(body.password, found?.passwordHash ?? (await dummyHash));
  return valid && found ? found : undefined;
});
```

### Constructing it without a counter

```ts bad
new LoginGuard({ limit: 5 });
```

`TypeError: LoginGuard needs a counter with rateLimit, such as the SessionManager`. `context` does not expose the manager: create it in `server/runtime.ts` and pass it in `services`.

<!-- no-check -->

```ts good
new LoginGuard({ counter: sessions, limit: 5 });
```

### `maxAttempts` on password login

<!-- no-check -->

```ts bad
new LoginGuard({ counter: sessions, maxAttempts: 10 });
```

There is no error, but anyone blocks any account by sending 10 fake passwords from anywhere. With the password, the failure counter only slows things down.

<!-- no-check -->

```ts good
new LoginGuard({ counter: sessions });
```

## Notes

- **Client IP.** `context.clientAddress`, with the `MEEKO_TRUST_PROXY` policy; IPv6 addresses count by their /64 network. Without an IP, all clients share the counter.
- **Storage.** Counters go to `SessionManager.rateLimit`: Redis, SQL or memory, shared across instances, with SHA-256 keys of the namespace, the identifier and the IP, never in the clear.
- **Fail closed.** A down counter rejects the attempt after the same wait.
- **Open requests.** A failure keeps the request open until `minimumFailureMs + maxDelayMs`; the route's `rateLimit` bounds how many each IP opens.
- **Portability.** Web APIs and Web Crypto: Node, Bun, Deno and Workers.
