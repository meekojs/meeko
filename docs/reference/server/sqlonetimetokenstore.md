---
title: SqlOneTimeTokenStore
group: server
since: 1.15.0
description: Store persistente de tokens de un solo uso en una base de datos SQL a través de un driver de la aplicación, con canje atómico por DELETE … RETURNING.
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
---

`SqlOneTimeTokenStore` guarda los tokens de [`OneTimeTokens`](/docs/reference/onetimetokens) en una tabla SQL. Meeko no depende de ninguna librería SQL: la aplicación escribe un `SqlOneTimeTokenDriver` con su cliente (node-postgres, `node:sqlite`, D1…) y las sentencias de la guía, y el store comprueba y convierte lo que devuelve.

`consume` debe ser una única sentencia atómica, `DELETE … RETURNING`: con dos canjes simultáneos, sólo uno recibe la fila.

## Uso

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

## Parámetros

`new SqlOneTimeTokenStore(driver, options?)`:

| Parámetro             | Tipo                    | Por defecto | Descripción                                                                                      |
| --------------------- | ----------------------- | ----------- | ------------------------------------------------------------------------------------------------ |
| `driver`              | `SqlOneTimeTokenDriver` | obligatorio | Las sentencias de la aplicación. `insert`, `consume`, `find` y `revokeSubject` son obligatorios. |
| `options.closeDriver` | `boolean`               | `false`     | `close()` del store llama a `driver.close()`, cuando el store es dueño de la conexión.           |

Lo que cada método del driver debe hacer:

| Método                                   | Sentencia                                                                                                                        |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `insert(row, maxPending)`                | `INSERT` y, en la misma transacción, borrar las filas más antiguas del mismo `subject` y `purpose` para que queden `maxPending`. |
| `consume(digest, purpose, subject, now)` | `DELETE … WHERE digest, purpose, expires_at > now [y subject] RETURNING …`: una sola sentencia.                                  |
| `find(digest, purpose, subject, now)`    | El mismo `WHERE` con `SELECT`.                                                                                                   |
| `revokeSubject(subject, purpose)`        | `DELETE` de las filas del sujeto (de ese propósito si no es `null`); devuelve cuántas.                                           |
| `deleteExpired(now)` (opcional)          | `DELETE … WHERE expires_at <= now`; devuelve cuántas.                                                                            |
| `close()` (opcional)                     | Cierra la conexión.                                                                                                              |

`subject` y `purpose` llegan como `null` cuando no se exigen. Las filas devueltas usan las claves `digest`, `purpose`, `subject`, `dataJson`, `createdAt` y `expiresAt`; `createdAt` y `expiresAt` pueden llegar como texto (un `bigint` de node-postgres) y el store los convierte con `Number()`.

## Valor devuelto

Un `OneTimeTokenStore` persistente (`persistent: true`) con, además, `deleteExpired(now?)`, que llama a `driver.deleteExpired` y devuelve cuántos tokens borró (0 si el driver no lo implementa).

## Ejemplos

### Limpieza periódica

<!-- no-check -->

```ts
setInterval(() => void tokenStore.deleteExpired().catch((error) => console.error("token cleanup failed", error)), 60 * 60 * 1000);
```

`consume` no borra las filas caducadas: sin limpieza, la tabla crece con los enlaces que nadie abrió. En PostgreSQL, `pg_cron` puede ejecutar el `DELETE` directamente.

### PostgreSQL

La guía trae el esquema y un driver completo con node-postgres, con `$4::text IS NULL OR subject = $4` para el sujeto opcional; véase [PostgreSQL](../../framework-auth-accounts.md#postgresql).

## Errores comunes

### Un driver incompleto

```ts bad
new SqlOneTimeTokenStore({ consume, find, revokeSubject });
```

`TypeError: SqlOneTimeTokenDriver must implement insert`, al construir el store.

<!-- no-check -->

```ts good
new SqlOneTimeTokenStore({ insert, consume, find, revokeSubject, deleteExpired });
```

### Canjear con `SELECT` y después `DELETE`

<!-- no-check -->

```ts bad
consume: async (digest, purpose, subject, now) => {
  const row = await db.get(`SELECT … WHERE ${where}`, digest, purpose, now, subject);
  if (row) await db.run("DELETE FROM meeko_one_time_tokens WHERE digest = ?", digest);
  return row;
},
```

No hay error, pero dos canjes simultáneos leen la fila antes de que ninguno la borre y los dos ganan: el token deja de ser de un solo uso.

<!-- no-check -->

```ts good
consume: async (digest, purpose, subject, now) => db.get(`DELETE FROM meeko_one_time_tokens WHERE ${where} RETURNING ${columns}`, digest, purpose, now, subject),
```

## Notas

- **Fail closed.** Un error del driver rechaza y la ruta responde `500`. Una fila con otro resumen o con fechas que no son números rechaza con `Corrupt one-time token record`.
- **SQLite.** `RETURNING` necesita SQLite 3.35 o posterior. `tests/auth-one-time-tokens.test.ts` ejecuta estas sentencias con `node:sqlite`.
- **D1.** Las mismas sentencias con `env.DB.prepare(…).bind(…)`; el `INSERT` y su recorte en un `env.DB.batch([…])`, que D1 ejecuta en una transacción.
- **Concurrencia del recorte.** Con dos emisiones simultáneas para el mismo sujeto, el recorte puede dejar un token de más hasta la siguiente emisión; el canje sigue siendo de un solo uso.
