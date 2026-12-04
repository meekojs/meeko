---
title: WebAuthnChallenges
group: server
since: 1.15.0
description: One-time WebAuthn challenges, stored in a store with an atomic take and bound to the browser with a __Host- cookie.
symbols:
  - "@meekojs/meeko/auth#WebAuthnChallenges"
types:
  - "@meekojs/meeko/auth#WebAuthnChallengesOptions"
  - "@meekojs/meeko/auth#WebAuthnChallengeStore"
  - "@meekojs/meeko/auth#ConsumedWebAuthnChallenge"
related:
  - "@meekojs/meeko/auth#MemoryWebAuthnChallengeStore"
  - "@meekojs/meeko/auth#RedisWebAuthnChallengeStore"
  - "@meekojs/meeko/auth#createRegistrationOptions"
  - "@meekojs/meeko/auth#createAuthenticationOptions"
  - docs/framework-auth-passkeys.md#retos-de-un-solo-uso
source-hash: d76f5202d7f77c1c5a31ee9842de5edcbaa451724adc1edc81e1654dd1e7e80b
---

`WebAuthnChallenges` stores each WebAuthn ceremony's challenge and consumes it only once:

- `save(context, ceremony, challenge, { userHandle? })` stores in the store, keyed by the challenge's SHA-256, the ceremony (`"registration"` or `"authentication"`), the expiration and the digest of a random `__Host-meeko.webauthn` cookie (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, no `Domain`) that binds the challenge to the browser. The cookie does not contain the challenge and is reused across ceremonies.
- `consume(context, ceremony, response)` reads the challenge from the response's `clientDataJSON`, takes it out of the store with an atomic operation **before** verifying anything and checks ceremony, expiration and cookie.

A challenge is spent even if verification fails, and a second request with the same response, on any instance that shares the store, rejects with `WEBAUTHN_CHALLENGE_NOT_FOUND`. It is imported from `@meekojs/meeko/auth`, on the server only.

## Usage

```ts
// server/lib/passkeys.ts
import { MemoryWebAuthnChallengeStore, WebAuthnChallenges } from "@meekojs/meeko/auth";

export const challenges = new WebAuthnChallenges({ store: new MemoryWebAuthnChallengeStore() });
```

<!-- no-check -->

```ts
// En la ruta de opciones:
await challenges.save(context, "authentication", options.challenge);
// En la ruta de verificación:
const { challenge } = await challenges.consume(context, "authentication", body);
```

## Options

| Option       | Type                     | Default                   | Description                                                                        |
| ------------ | ------------------------ | ------------------------- | ---------------------------------------------------------------------------------- |
| `store`      | `WebAuthnChallengeStore` | required                  | Where pending challenges live: `set(key, value, ttlMs)` and an atomic `take(key)`. |
| `ttlMs`      | `number`                 | `300000`                  | Lifetime of a challenge, between 10 seconds and 1 hour.                            |
| `cookieName` | `string`                 | `"__Host-meeko.webauthn"` | Cookie name; it must start with `__Host-`.                                         |

## Return value

`save` resolves with no value and writes the cookie with `context.cookies`. `consume` resolves `{ challenge, userHandle? }`: the challenge for `expectedChallenge` and the _user handle_ that was stored with it. `consume` rejects with `WebAuthnError`:

- `WEBAUTHN_CHALLENGE_NOT_FOUND` (`400`) if the challenge does not exist, expired, was already used, is from another ceremony or was issued to another browser;
- `WEBAUTHN_INVALID_RESPONSE` or `WEBAUTHN_INVALID_CLIENT_DATA` (`400`) if the response does not carry a readable `clientDataJSON`.

## Examples

### Redis with several instances

<!-- no-check -->

```ts
// server/lib/passkeys.ts
import { createClient } from "redis";
import { RedisWebAuthnChallengeStore, WebAuthnChallenges } from "@meekojs/meeko/auth";

const redis = createClient({ url: process.env.MEEKO_REDIS_URL });
await redis.connect();
export const challenges = new WebAuthnChallenges({ store: new RedisWebAuthnChallengeStore(redis, { prefix: "example:prod:" }) });
```

### A SQL store

```ts
import type { WebAuthnChallengeStore } from "@meekojs/meeko/auth";

interface Pool {
  query(sql: string, values: unknown[]): Promise<{ rows: Array<{ value: string }> }>;
}

export function sqlChallengeStore(pool: Pool): WebAuthnChallengeStore {
  return {
    async set(key, value, ttlMs) {
      await pool.query("INSERT INTO webauthn_challenges (key, value, expires_at) VALUES ($1, $2, $3)", [key, value, Date.now() + ttlMs]);
    },
    async take(key) {
      const { rows } = await pool.query("DELETE FROM webauthn_challenges WHERE key = $1 AND expires_at > $2 RETURNING value", [key, Date.now()]);
      return rows[0]?.value;
    },
  };
}
```

`DELETE … RETURNING` reads and deletes in a single statement: two requests with the same challenge never both see it.

## Common mistakes

### A `take` that reads and then deletes

```ts bad
async take(key) {
  const value = await redis.get(key);
  await redis.del(key);
  return value ?? undefined;
}
```

Two simultaneous requests with the same response both read before deleting: the challenge is used twice.

<!-- no-check -->

```ts good
const store = new RedisWebAuthnChallengeStore(redis, { prefix: "example:prod:" }); // GET y DEL en un script Lua
```

### A cookie without the `__Host-` prefix

```ts bad
new WebAuthnChallenges({ store, cookieName: "webauthn" });
```

`TypeError: The WebAuthn challenge cookie name must start with __Host-`. The prefix forces the browser to accept the cookie only with `Secure`, `Path=/` and no `Domain`, so a subdomain cannot set it.

<!-- no-check -->

```ts good
new WebAuthnChallenges({ store, cookieName: "__Host-app.passkey" });
```

## Notes

- **Why a store.** A challenge stored only in a cookie, even signed, can be resent with the same response until it expires. The store with an atomic `take` makes reuse impossible; the cookie only binds the challenge to the browser.
- **Why not the session.** Sign-in happens without a Meeko session, and its data is not modified without creating another one.
- **Several tabs.** Each challenge has its own entry: one tab's conditional request and another's dialog coexist.
- **Development.** The cookie is `Secure`: Chrome and Firefox accept it on `http://localhost`; Safari needs HTTPS.
- **`MemoryWebAuthnChallengeStore`.** For a single instance only; it stores at most 10 000 challenges (`maxEntries`) and, when full, forgets the oldest. Limit the options route with `rateLimit`.
