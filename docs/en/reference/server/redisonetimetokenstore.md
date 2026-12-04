---
title: RedisOneTimeTokenStore
group: server
since: 1.15.0
description: Persistent one-time token store in Redis, with Redis expiration, atomic redemption in Lua and a per-subject index that does not store the subject in the clear.
symbols:
  - "@meekojs/meeko/auth#RedisOneTimeTokenStore"
types:
  - "@meekojs/meeko/auth#RedisOneTimeTokenStoreOptions"
  - "@meekojs/meeko/server#RedisSessionClient"
related:
  - "@meekojs/meeko/auth#OneTimeTokens"
  - "@meekojs/meeko/auth#SqlOneTimeTokenStore"
  - "@meekojs/meeko/server#RedisSessionStore"
  - docs/framework-auth-accounts.md#redis
source-hash: e042a3a6a8df5f7a02cc2c51b7e9b865035fb5348c600ecf4cf9fb1013b90b6d
---

`RedisOneTimeTokenStore` stores each [`OneTimeTokens`](/en/docs/reference/onetimetokens) token in Redis with its expiration (`PX`) and a per-subject index to revoke and bound the pending ones. Issuing, redeeming and revoking are atomic Lua scripts, so of two simultaneous redemptions on any instance only one wins.

It accepts the same client as `RedisSessionStore`: `get`, `set` with `PX`, `del` and `eval`. node-redis 4 or later satisfies it as is, and so does the Upstash REST API adapter.

## Usage

<!-- no-check -->

```ts
// server/runtime.ts
import { createClient } from "redis";
import { OneTimeTokens, RedisOneTimeTokenStore } from "@meekojs/meeko/auth";
import { defineServerRuntime, RedisSessionStore, SessionManager } from "@meekojs/meeko/server";

export default defineServerRuntime(async ({ env, production, prerendering }) => {
  const redis = createClient({ url: env.MEEKO_REDIS_URL });
  await redis.connect();
  const live = production && !prerendering;
  const tokens = new OneTimeTokens({ store: new RedisOneTimeTokenStore(redis, { prefix: "app:prod:" }), production: live });
  return {
    sessions: new SessionManager({ store: new RedisSessionStore(redis, { prefix: "app:prod:session:" }), production: live }),
    services: { auth: { tokens } },
    close: async () => { await redis.quit(); },
  };
});
```

## Parameters

`new RedisOneTimeTokenStore(client, options)`:

| Parameter        | Type                 | Default  | Description                                                                                                                                                                  |
| ---------------- | -------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client`         | `RedisSessionClient` | required | A connected client; the store uses `get` and `eval`. It never closes it.                                                                                                     |
| `options.prefix` | `string`             | required | Prefix of all keys, unique per application and environment: nonempty, without spaces and ending in `:`. It can be the sessions' one: the token keys go under `<prefix>ott:`. |

## Return value

A persistent `OneTimeTokenStore` (`persistent: true`). The keys it writes:

| Key                                        | Contents                                                                                                                                  |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `<prefix>ott:token:<digest>`               | The record as JSON (purpose, subject, data, creation and expiration), with `PX` equal to its duration. `<digest>` is the token's SHA-256. |
| `<prefix>ott:subject:<SHA-256 of subject>` | Sorted set of `<digest> <purpose>` by creation, with the duration of the subject's longest token.                                         |

The scripts are named `meeko:ott:insert`, `meeko:ott:consume` and `meeko:ott:revoke` on their first line, to recognize them in `MONITOR` or `SLOWLOG`.

## Examples

### Redis Cluster

<!-- no-check -->

```ts
new RedisOneTimeTokenStore(cluster, { prefix: "{app}:prod:" });
```

The scripts delete tokens from the index that they do not declare in `KEYS`. With a _hash tag_ in the prefix, all keys live in the same slot.

### Upstash on Cloudflare Workers

<!-- no-check -->

```ts
import { OneTimeTokens, RedisOneTimeTokenStore } from "@meekojs/meeko/auth";

const tokens = new OneTimeTokens({ store: new RedisOneTimeTokenStore(upstashClient(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN), { prefix: "app:prod:" }), production: true });
```

`upstashClient` is the adapter from [`RedisSessionStore`](/en/docs/reference/redissessionstore#upstash-through-its-rest-api-on-cloudflare-workers).

## Common mistakes

### A prefix without a trailing `:`

```ts bad
new RedisOneTimeTokenStore(redis, { prefix: "app-ott" });
```

`TypeError: One-time token Redis prefix must be nonempty, contain no whitespace, and end with ':'`.

<!-- no-check -->

```ts good
new RedisOneTimeTokenStore(redis, { prefix: "app:prod:" });
```

### Deleting tokens by prefix when it is shared with the sessions

```text bad
SCAN app:prod:* y DEL, para vaciar sólo los tokens
```

With the same prefix as `RedisSessionStore`, the pattern also reaches the sessions. Token keys never collide with session keys (the same user's indexes are `<prefix>subject:…` for sessions and `<prefix>ott:subject:…` for tokens), but a delete by prefix must bound the namespace:

```text good
SCAN app:prod:ott:* y DEL
```

## Notes

- **Fail closed.** If Redis fails, the operation rejects and the route answers `500`; a tampered record rejects with `Corrupt one-time token record`.
- **Subject.** It must be well-formed Unicode: `issue` rejects with `TypeError` a subject with a lone _surrogate_, whose JSON escape Lua's decoder does not accept and which would leave the token impossible to redeem.
- **Privacy.** Key names only carry SHA-256 digests: neither the token nor the subject (which may be an email) appear in `KEYS` or `SCAN`.
- **Pending ones.** When issuing, the script removes from the index the tokens that no longer exist and discards the oldest of the same subject and purpose above `maxPendingPerSubject`. Redeeming does not touch the index: the next issue or revocation cleans it, and its `PX` deletes it when the last token expires.
- **Tests.** `tests/auth-redis.integration.ts` runs the scripts against a real Redis with `MEEKO_REDIS_URL`.
