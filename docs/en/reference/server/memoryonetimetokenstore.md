---
title: MemoryOneTimeTokenStore
group: server
since: 1.15.0
description: One-time token store in the process's memory, for development and tests; OneTimeTokens rejects it in production.
symbols:
  - "@meekojs/meeko/auth#MemoryOneTimeTokenStore"
types:
  - "@meekojs/meeko/auth#MemoryOneTimeTokenStoreOptions"
related:
  - "@meekojs/meeko/auth#OneTimeTokens"
  - "@meekojs/meeko/auth#RedisOneTimeTokenStore"
  - "@meekojs/meeko/auth#SqlOneTimeTokenStore"
  - docs/framework-auth-accounts.md#memoria
source-hash: 297709557877ef85a7c6833354b7ae11aa73bad7c99f25cacf6913d8352722ad
---

`MemoryOneTimeTokenStore` stores the tokens of [`OneTimeTokens`](/en/docs/reference/onetimetokens) in a process `Map`. It is for development and tests: tokens are lost on restart and each instance has its own, so it is not persistent (`persistent: false`) and `new OneTimeTokens({ store, production: true })` rejects it.

Its operations do not wait between the read and the delete, so `consume` is atomic within the process: of two simultaneous redemptions only one wins.

## Usage

```ts
import { MemoryOneTimeTokenStore, OneTimeTokens } from "@meekojs/meeko/auth";

const tokens = new OneTimeTokens({ store: new MemoryOneTimeTokenStore() });
const { token } = await tokens.issue({ purpose: "magic-link", subject: "user_42" });
const grant = await tokens.consume(token, { purpose: "magic-link" }); // { subject: "user_42", … }
```

## Options

`new MemoryOneTimeTokenStore(options?)`:

| Option       | Type     | Default | Description                                                          |
| ------------ | -------- | ------- | -------------------------------------------------------------------- |
| `maxEntries` | `number` | `10000` | At most this many stored tokens; above it, the oldest are discarded. |

## Return value

A `OneTimeTokenStore` with `persistent: false`. `close()` empties the store.

## Examples

### Tests with your own clock

```ts
import { MemoryOneTimeTokenStore, OneTimeTokens } from "@meekojs/meeko/auth";

let now = Date.UTC(2026, 0, 1);
const tokens = new OneTimeTokens({ store: new MemoryOneTimeTokenStore(), now: () => now, ttlMs: 60_000 });
const { token } = await tokens.issue({ purpose: "magic-link", subject: "user_42" });
now += 60_000;
await tokens.consume(token, { purpose: "magic-link" }); // undefined: caducó
```

### Memory in development, Redis in production

<!-- no-check -->

```ts
const store = redis ? new RedisOneTimeTokenStore(redis, { prefix: "app:prod:" }) : new MemoryOneTimeTokenStore();
const tokens = new OneTimeTokens({ store, production: production && !prerendering });
```

## Common mistakes

### Using it in production

```ts bad
new OneTimeTokens({ store: new MemoryOneTimeTokenStore(), production: true });
```

`Error: Persistent one-time token storage is required in production`.

<!-- no-check -->

```ts good
new OneTimeTokens({ store: new SqlOneTimeTokenStore(driver), production: true });
```

### A limit that is not a positive integer

```ts bad
new MemoryOneTimeTokenStore({ maxEntries: 0 });
```

`RangeError: MemoryOneTimeTokenStore maxEntries must be a positive integer`.

```ts good
import { MemoryOneTimeTokenStore } from "@meekojs/meeko/auth";

new MemoryOneTimeTokenStore({ maxEntries: 1000 });
```

## Notes

- **Limits.** When issuing, it deletes expired tokens and, above `maxPendingPerSubject`, the oldest of the same subject and purpose; above `maxEntries`, the oldest of all.
- **Instances.** Each process or isolate has its own store: a link issued on one instance cannot be redeemed on another.
