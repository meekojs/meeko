---
title: SqlOneTimeTokenStore
group: server
since: 1.15.0
description: Persistent one-time token store in a SQL database through an application driver, with atomic redemption by DELETE … RETURNING.
symbols:
  - "@meekojs/meeko/auth#SqlOneTimeTokenStore"
types:
  - "@meekojs/meeko/auth#SqlOneTimeTokenDriver"
  - "@meekojs/meeko/auth#SqlOneTimeTokenRow"
  - "@meekojs/meeko/auth#SqlOneTimeTokenStoreOptions"
related:
  - "@meekojs/meeko/auth#OneTimeTokens"
  - "@meekojs/meeko/auth#RedisOneTimeTokenStore"
  - "@meekojs/meeko/server#SqlSessionStore"
  - docs/framework-auth-accounts.md#postgresql
  - docs/framework-auth-accounts.md#sqlite
source-hash: 95c3712f1f751253a625beb95042f4004832b817dd51be58dbef4cec84530699
---

`SqlOneTimeTokenStore` stores the [`OneTimeTokens`](/en/docs/reference/onetimetokens) tokens in a SQL table. Meeko depends on no SQL library: the application writes a `SqlOneTimeTokenDriver` with its client (node-postgres, `node:sqlite`, D1…) and the guide's statements, and the store checks and converts what it returns.

`consume` must be a single atomic statement, `DELETE … RETURNING`: with two simultaneous redemptions, only one receives the row.

## Usage

<!-- no-check -->

```ts
// server/utils/tokens.ts
import { DatabaseSync } from "node:sqlite";
import { OneTimeTokens, SqlOneTimeTokenStore } from "@meekojs/meeko/auth";
import type { SqlOneTimeTokenDriver, SqlOneTimeTokenRow } from "@meekojs/meeko/auth";

const db = new DatabaseSync("app.db");
db.exec(`CREATE TABLE IF NOT EXISTS meeko_one_time_tokens (
  digest TEXT PRIMARY KEY, purpose TEXT NOT NULL, subject TEXT NOT NULL, data_json TEXT,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL) WITHOUT ROWID`);
const columns = "digest, purpose, subject, data_json AS dataJson, created_at AS createdAt, expires_at AS expiresAt";
const where = "digest = ?1 AND purpose = ?2 AND expires_at > ?3 AND (?4 IS NULL OR subject = ?4)";

const driver: SqlOneTimeTokenDriver = {
  async insert(row, maxPending) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT INTO meeko_one_time_tokens VALUES (?, ?, ?, ?, ?, ?)").run(row.digest, row.purpose, row.subject, row.dataJson, row.createdAt, row.expiresAt);
      db.prepare("DELETE FROM meeko_one_time_tokens WHERE subject = ?1 AND purpose = ?2 AND digest NOT IN (SELECT digest FROM meeko_one_time_tokens WHERE subject = ?1 AND purpose = ?2 ORDER BY created_at DESC, digest DESC LIMIT ?3)").run(row.subject, row.purpose, maxPending);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },
  consume: async (digest, purpose, subject, now) => db.prepare(`DELETE FROM meeko_one_time_tokens WHERE ${where} RETURNING ${columns}`).get(digest, purpose, now, subject) as SqlOneTimeTokenRow | undefined,
  find: async (digest, purpose, subject, now) => db.prepare(`SELECT ${columns} FROM meeko_one_time_tokens WHERE ${where}`).get(digest, purpose, now, subject) as SqlOneTimeTokenRow | undefined,
  revokeSubject: async (subject, purpose) => Number(db.prepare("DELETE FROM meeko_one_time_tokens WHERE subject = ?1 AND (?2 IS NULL OR purpose = ?2)").run(subject, purpose).changes),
  deleteExpired: async (now) => Number(db.prepare("DELETE FROM meeko_one_time_tokens WHERE expires_at <= ?").run(now).changes),
  close: async () => db.close(),
};

export const tokenStore = new SqlOneTimeTokenStore(driver, { closeDriver: true });
export const tokens = new OneTimeTokens({ store: tokenStore, production: true });
```

## Parameters

`new SqlOneTimeTokenStore(driver, options?)`:

| Parameter             | Type                    | Default  | Description                                                                                 |
| --------------------- | ----------------------- | -------- | ------------------------------------------------------------------------------------------- |
| `driver`              | `SqlOneTimeTokenDriver` | required | The application's statements. `insert`, `consume`, `find` and `revokeSubject` are required. |
| `options.closeDriver` | `boolean`               | `false`  | The store's `close()` calls `driver.close()`, when the store owns the connection.           |

What each driver method must do:

| Method                                   | Statement                                                                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `insert(row, maxPending)`                | `INSERT` and, in the same transaction, delete the oldest rows of the same `subject` and `purpose` so that `maxPending` remain. |
| `consume(digest, purpose, subject, now)` | `DELETE … WHERE digest, purpose, expires_at > now [and subject] RETURNING …`: a single statement.                              |
| `find(digest, purpose, subject, now)`    | The same `WHERE` with `SELECT`.                                                                                                |
| `revokeSubject(subject, purpose)`        | `DELETE` of the subject's rows (of that purpose if it is not `null`); returns how many.                                        |
| `deleteExpired(now)` (optional)          | `DELETE … WHERE expires_at <= now`; returns how many.                                                                          |
| `close()` (optional)                     | Closes the connection.                                                                                                         |

`subject` and `purpose` arrive as `null` when they are not required. The returned rows use the keys `digest`, `purpose`, `subject`, `dataJson`, `createdAt` and `expiresAt`; `createdAt` and `expiresAt` may arrive as text (a node-postgres `bigint`) and the store converts them with `Number()`.

## Return value

A persistent `OneTimeTokenStore` (`persistent: true`) with, in addition, `deleteExpired(now?)`, which calls `driver.deleteExpired` and returns how many tokens it deleted (0 if the driver does not implement it).

## Examples

### Periodic cleanup

<!-- no-check -->

```ts
setInterval(() => void tokenStore.deleteExpired().catch((error) => console.error("token cleanup failed", error)), 60 * 60 * 1000);
```

`consume` does not delete expired rows: without cleanup, the table grows with links nobody opened. In PostgreSQL, `pg_cron` can run the `DELETE` directly.

### PostgreSQL

The guide brings the schema and a complete node-postgres driver, with `$4::text IS NULL OR subject = $4` for the optional subject; see [PostgreSQL](../../framework-auth-accounts.md#postgresql).

## Common mistakes

### An incomplete driver

```ts bad
new SqlOneTimeTokenStore({ consume, find, revokeSubject });
```

`TypeError: SqlOneTimeTokenDriver must implement insert`, when constructing the store.

<!-- no-check -->

```ts good
new SqlOneTimeTokenStore({ insert, consume, find, revokeSubject, deleteExpired });
```

### Redeeming with `SELECT` and then `DELETE`

<!-- no-check -->

```ts bad
consume: async (digest, purpose, subject, now) => {
  const row = await db.get(`SELECT … WHERE ${where}`, digest, purpose, now, subject);
  if (row) await db.run("DELETE FROM meeko_one_time_tokens WHERE digest = ?", digest);
  return row;
},
```

There is no error, but two simultaneous redemptions read the row before either deletes it and both win: the token stops being one-time.

<!-- no-check -->

```ts good
consume: async (digest, purpose, subject, now) => db.get(`DELETE FROM meeko_one_time_tokens WHERE ${where} RETURNING ${columns}`, digest, purpose, now, subject),
```

## Notes

- **Fail closed.** A driver error rejects and the route answers `500`. A row with another digest or with dates that are not numbers rejects with `Corrupt one-time token record`.
- **SQLite.** `RETURNING` needs SQLite 3.35 or later. `tests/auth-one-time-tokens.test.ts` runs these statements with `node:sqlite`.
- **D1.** The same statements with `env.DB.prepare(…).bind(…)`; the `INSERT` and its trim in an `env.DB.batch([…])`, which D1 runs in a transaction.
- **Trim concurrency.** With two simultaneous issues for the same subject, the trim can leave one extra token until the next issue; redemption stays one-time.
