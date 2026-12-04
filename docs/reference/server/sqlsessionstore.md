---
title: SqlSessionStore
group: server
since: 1.0.0
description: Store de sesiones persistente sobre cualquier base de datos SQL, con las sentencias de un driver de la aplicación y, desde 1.7, contadores de rateLimit en la base de datos.
symbols:
  - "@meekojs/meeko/server#SqlSessionStore"
types:
  - "@meekojs/meeko/server#SqlSessionDriver"
  - "@meekojs/meeko/server#SqlSessionRow"
  - "@meekojs/meeko/server#SqlRateLimitRow"
  - "@meekojs/meeko/server#SqlSessionStoreOptions"
related:
  - "@meekojs/meeko/server#SessionManager"
  - "@meekojs/meeko/cloudflare#D1SessionDriver"
  - "@meekojs/meeko/server#RedisSessionStore"
  - docs/framework.md#sesiones-y-seguridad
  - docs/framework.md#rate-limit-en-sql
  - docs/framework.md#límite-de-peticiones-ratelimit
  - docs/framework-auth.md#sesiones-de-un-usuario-en-sql
  - docs/framework-auth.md#cierre-por-inactividad
---

`SqlSessionStore` guarda las sesiones en una tabla SQL sin depender de ninguna librería ni motor: la aplicación aporta un `SqlSessionDriver` con sus sentencias y Meeko se ocupa del resto (serializar los datos, comprobar la caducidad, deducir la duración propia de cada sesión como `expiresAt - createdAt`). `replace` y `revokeFamily` deben ser atómicos; el constructor rechaza un driver sin ellos.

Desde `1.7`, si el driver implementa `rateLimit(key, windowMs, now)`, los contadores de `rateLimit` de API y RPC viven en la base de datos y los comparten todas las instancias. `D1SessionDriver` de `@meekojs/meeko/cloudflare` es un driver listo para D1.

## Uso

<!-- no-check -->

```ts
// server/runtime.ts
import { SessionManager, SqlSessionStore } from "@meekojs/meeko/server";

export default defineServerRuntime(({ production, prerendering }) => ({
  sessions: new SessionManager({ store: new SqlSessionStore(sessionDriver(pool)), production: production && !prerendering }),
  close: () => pool.end(),
}));
```

## Parámetros

`new SqlSessionStore(driver, options?)`:

| Parámetro                                               | Tipo                                  | Por defecto | Descripción                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------- | ------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `driver.read(id)`                                       | `Promise<SqlSessionRow \| undefined>` | obligatorio | La fila con ese ID.                                                                                                                                                                                                                                                                           |
| `driver.write(row)`                                     | `Promise<void>`                       | obligatorio | Inserta o actualiza por ID; debe imponer un único ID activo por familia (índice único en `family_id`).                                                                                                                                                                                        |
| `driver.remove(id)`                                     | `Promise<void>`                       | obligatorio | Borra la fila.                                                                                                                                                                                                                                                                                |
| `driver.replace(previousId, row, now)`                  | `Promise<boolean>`                    | obligatorio | En una transacción, sustituye una fila no caducada (`expires_at > now`) de la misma familia; `false` si no existe.                                                                                                                                                                            |
| `driver.revokeFamily(familyId)`                         | `Promise<void>`                       | obligatorio | Borra la fila activa de la familia en una operación atómica.                                                                                                                                                                                                                                  |
| `driver.rateLimit(key, windowMs, now)`                  | `Promise<SqlRateLimitRow>`            | ninguno     | Desde `1.7`. Cuenta una petición en la ventana fija de `key` con una sola sentencia atómica y devuelve `{ count, windowEndsAt }`.                                                                                                                                                             |
| `driver.listBySubject(subjectId, now)`                  | `Promise<SqlSessionRow[]>`            | ninguno     | Desde `1.15`, junto con `revokeSubject`. Las filas no caducadas de un usuario (`subject_id = ? AND expires_at > now`).                                                                                                                                                                        |
| `driver.revokeSubject(subjectId, exceptFamilyId)`       | `Promise<string[]>`                   | ninguno     | Desde `1.15`. Borra en una sola sentencia atómica las filas del usuario, salvo una familia, y devuelve los `family_id` borrados.                                                                                                                                                              |
| `driver.trimSubject(subjectId, max, keepFamilyId, now)` | `Promise<string[]>`                   | ninguno     | Desde `1.15`, con `listBySubject` y `revokeSubject`. Borra en una sola sentencia las filas vivas del usuario más allá de las `max` de actividad más reciente, nunca la familia `keepFamilyId`, y devuelve los `family_id` borrados. Sin él, `maxSessionsPerSubject` se aplica sin atomicidad. |
| `driver.touch(id, lastSeenAt, now)`                     | `Promise<boolean>`                    | ninguno     | Desde `1.15`. Guarda `last_seen_at` sin hacerlo retroceder; `false` si la fila ya no existe o caducó. Lo exige `idleMs`.                                                                                                                                                                      |
| `driver.close()`                                        | `Promise<void>`                       | ninguno     | Cierra la conexión; sólo se llama con `closeDriver`.                                                                                                                                                                                                                                          |
| `options.closeDriver`                                   | `boolean`                             | `false`     | Cierra el driver al cerrar el store.                                                                                                                                                                                                                                                          |

Una fila (`SqlSessionRow`) tiene `id`, `familyId`, `csrfToken`, `dataJson`, `createdAt` y `expiresAt` (milisegundos desde la época) y, desde `1.15`, `subjectId`, `lastSeenAt`, `idleMs`, `userAgent` y `signedInAt`, `null` cuando están vacías. Un driver con `listBySubject` o `touch` debe leerlas y escribirlas en `read`, `write` y `replace`. `signedInAt` (columna `signed_in_at`, el inicio de sesión que la rotación conserva) es opcional: sin ella, `SessionInfo.signedInAt` toma `createdAt`.

## Valor devuelto

Un `SessionStore` persistente (`persistent: true`) con `replace` y `revokeFamily`, `rateLimit` sólo si el driver lo implementa y, desde `1.15`, `listSubject` y `revokeSubject` sólo si el driver implementa `listBySubject` y `revokeSubject`, `trimSubject` sólo si implementa además `trimSubject`, y `touch` sólo si implementa `touch`. Sin ellos, `create(data, { subject })` y `SessionManager({ idleMs })` fallan con un error de configuración; `SessionManager({ requires: ["subjects", "idle"] })` lo comprueba al arrancar. No tiene `subscribeRevocations`: SQL no notifica revocaciones a otras instancias.

## Ejemplos

### Un driver con node-postgres

```sql
-- Migración, una vez.
CREATE TABLE IF NOT EXISTS meeko_sessions (
  id text PRIMARY KEY,
  family_id text NOT NULL UNIQUE,
  csrf_token text NOT NULL,
  data_json text NOT NULL,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS meeko_sessions_expires_at ON meeko_sessions (expires_at);
```

<!-- no-check -->

```ts
// server/utils/database.ts
import pg from "pg";
import type { SqlSessionDriver, SqlSessionRow } from "@meekojs/meeko/server";

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

const row = (r: Record<string, string>): SqlSessionRow => ({
  id: r.id!, familyId: r.family_id!, csrfToken: r.csrf_token!, dataJson: r.data_json!,
  createdAt: Number(r.created_at), expiresAt: Number(r.expires_at),
});

export const sessionDriver = (db: pg.Pool): SqlSessionDriver => ({
  async read(id) {
    const { rows } = await db.query("SELECT * FROM meeko_sessions WHERE id = $1", [id]);
    return rows[0] ? row(rows[0]) : undefined;
  },
  async write(r) {
    await db.query(
      `INSERT INTO meeko_sessions VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET csrf_token = $3, data_json = $4, expires_at = $6 WHERE meeko_sessions.family_id = $2`,
      [r.id, r.familyId, r.csrfToken, r.dataJson, r.createdAt, r.expiresAt],
    );
  },
  async remove(id) { await db.query("DELETE FROM meeko_sessions WHERE id = $1", [id]); },
  async replace(previousId, r, now) {
    const { rowCount } = await db.query(
      `UPDATE meeko_sessions SET id = $1, csrf_token = $2, data_json = $3, created_at = $4, expires_at = $5
       WHERE id = $6 AND family_id = $7 AND expires_at > $8`,
      [r.id, r.csrfToken, r.dataJson, r.createdAt, r.expiresAt, previousId, r.familyId, now],
    );
    return rowCount === 1;
  },
  async revokeFamily(familyId) { await db.query("DELETE FROM meeko_sessions WHERE family_id = $1", [familyId]); },
});
```

Un único `UPDATE … WHERE id AND family_id AND expires_at > now` ya es atómico: no necesita una transacción explícita.

### Sesiones de un usuario e inactividad en PostgreSQL (desde 1.15)

```sql
ALTER TABLE meeko_sessions ADD COLUMN subject_id text;
ALTER TABLE meeko_sessions ADD COLUMN last_seen_at bigint;
ALTER TABLE meeko_sessions ADD COLUMN idle_ms bigint;
ALTER TABLE meeko_sessions ADD COLUMN user_agent text;
CREATE INDEX meeko_sessions_subject_id ON meeko_sessions (subject_id);
```

<!-- no-check -->

```ts
const driver: SqlSessionDriver = {
  ...sessionDriver(pool), // read, write y replace transfieren también subjectId, lastSeenAt, idleMs, userAgent y signedInAt
  async listBySubject(subjectId, now) {
    const { rows } = await pool.query("SELECT * FROM meeko_sessions WHERE subject_id = $1 AND expires_at > $2", [subjectId, now]);
    return rows.map(row);
  },
  async revokeSubject(subjectId, exceptFamilyId) {
    const { rows } = await pool.query<{ family_id: string }>(
      "DELETE FROM meeko_sessions WHERE subject_id = $1 AND family_id IS DISTINCT FROM $2 RETURNING family_id",
      [subjectId, exceptFamilyId ?? null],
    );
    return rows.map((r) => r.family_id);
  },
  async trimSubject(subjectId, max, keepFamilyId, now) {
    const { rows } = await pool.query<{ family_id: string }>(
      `DELETE FROM meeko_sessions WHERE subject_id = $1 AND family_id <> $2 AND family_id IN (
         SELECT family_id FROM meeko_sessions WHERE subject_id = $1 AND expires_at > $4
         ORDER BY (family_id = $2) DESC, COALESCE(last_seen_at, created_at) DESC, created_at DESC OFFSET $3
       ) RETURNING family_id`,
      [subjectId, keepFamilyId, max, now],
    );
    return rows.map((r) => r.family_id);
  },
  async touch(id, lastSeenAt, now) {
    const { rowCount } = await pool.query(
      "UPDATE meeko_sessions SET last_seen_at = GREATEST(COALESCE(last_seen_at, 0), $2) WHERE id = $1 AND expires_at > $3",
      [id, lastSeenAt, now],
    );
    return rowCount === 1;
  },
};
```

Cada método es una sola sentencia atómica: un inicio de sesión o una rotación del usuario ocurre entero antes de `revokeSubject` (y se borra) o después. `replace` debe dar un `subject_id` sólo a una fila que no lo tenía (`AND (subject_id IS NULL OR subject_id = $6)`). SQL no notifica revocaciones: las demás instancias las detectan al releer la sesión.

### Contadores de `rateLimit` en PostgreSQL (desde 1.7)

```sql
CREATE UNLOGGED TABLE IF NOT EXISTS meeko_rate_limits (
  key bytea PRIMARY KEY,
  window_ends_at bigint NOT NULL,
  count integer NOT NULL
);
CREATE INDEX IF NOT EXISTS meeko_rate_limits_window_ends_at ON meeko_rate_limits (window_ends_at);
```

<!-- no-check -->

```ts
const rateLimitSql = `INSERT INTO meeko_rate_limits AS r (key, window_ends_at, count) VALUES ($1, $2::bigint + $3::bigint, 1)
ON CONFLICT (key) DO UPDATE SET
  count = CASE WHEN r.window_ends_at <= $2 THEN 1 ELSE r.count + 1 END,
  window_ends_at = CASE WHEN r.window_ends_at <= $2 THEN EXCLUDED.window_ends_at ELSE r.window_ends_at END
RETURNING count, window_ends_at`;

const driver: SqlSessionDriver = {
  ...sessionDriver(pool),
  async rateLimit(key, windowMs, now) {
    const { rows } = await pool.query<{ count: number; window_ends_at: string }>(rateLimitSql, [Buffer.from(key), now, windowMs]);
    return { count: rows[0]!.count, windowEndsAt: Number(rows[0]!.window_ends_at) }; // bigint llega como texto
  },
};
```

`key` son los 32 bytes del SHA-256 de la clave del contador: la tabla nunca guarda una IP. Borre las ventanas terminadas con una tarea periódica: `DELETE FROM meeko_rate_limits WHERE window_ends_at <= $1`.

### Limitar el inicio de sesión con esos contadores

<!-- no-check -->

```ts
// server/api/auth/login.post.ts
export default defineApiRoute({
  body: loginInput,
  response: okResult,
  origin: "required",
  rateLimit: { limit: 5, window: "5m" }, // 5 intentos por IP y ventana, en todas las instancias
  handler: async ({ body, context }) => { /* … */ },
});
```

## Errores comunes

### Un driver sin `replace` o `revokeFamily`

```ts bad
new SqlSessionStore({ read, write, remove });
```

`TypeError: SQL session driver requires atomic replace and family revocation`. Un driver anterior a la revocación por familia debe migrar su esquema: añada `family_id`, rellénelo con `family_id = id`, cree un índice único y añada las dos operaciones.

<!-- no-check -->

```ts good
new SqlSessionStore({ read, write, remove, replace, revokeFamily });
```

### Una fila sin `family_id`

```ts bad
read: async (id) => db.get("SELECT id, csrf_token, data_json, created_at, expires_at FROM sessions WHERE id = ?", id),
```

Cada lectura de una sesión falla con `Error: Session SQL schema requires a nonempty family_id column` y la petición responde `500`.

<!-- no-check -->

```ts good
read: async (id) => toRow(await db.get("SELECT * FROM sessions WHERE id = ?", id)),
```

### `rateLimit` que devuelve las columnas sin convertir

```ts bad
async rateLimit(key, windowMs, now) {
  const { rows } = await pool.query(rateLimitSql, [Buffer.from(key), now, windowMs]);
  return rows[0]; // { count, window_ends_at }
},
```

La petición limitada responde `500`: Meeko espera `{ count, windowEndsAt }` y rechaza con `TypeError: SqlSessionDriver.rateLimit must resolve { count, windowEndsAt }` (_fail closed_).

<!-- no-check -->

```ts good
async rateLimit(key, windowMs, now) {
  const { rows } = await pool.query(rateLimitSql, [Buffer.from(key), now, windowMs]);
  return { count: rows[0].count, windowEndsAt: Number(rows[0].window_ends_at) };
},
```

### Varias instancias sin `rateLimit` en el driver

```text bad
SqlSessionStore sin driver.rateLimit en 3 réplicas: rateLimit { limit: 5, window: "5m" }
```

Cada réplica cuenta en su memoria: el límite real es 15. En producción Meeko lo avisa una vez: `[meeko] El store de sesiones no implementa rateLimit: los límites de rateLimit se cuentan en la memoria de cada instancia. Con SqlSessionStore, implemente SqlSessionDriver.rateLimit para compartirlos.`

```text good
driver.rateLimit con INSERT … ON CONFLICT DO UPDATE … RETURNING (desde 1.7)
```

## Notas

- **Atomicidad.** `replace` y `revokeFamily` deben serlo frente a peticiones concurrentes de todas las instancias: así un logout desde un handle anterior invalida el ID activo aunque otra petición ya lo rotara.
- **Revocación entre instancias.** No hay notificación: una petición en curso en otra instancia sigue hasta que relee la sesión. Llame a `session.verify()` antes de un efecto irreversible.
- **Caducidad.** Las filas caducadas se borran al leerlas; borre el resto con una tarea periódica (`DELETE … WHERE expires_at <= now`).
- **Duración por sesión.** No hace falta una columna para `ttlMs`: se deduce de `expires_at - created_at`, también en las filas anteriores a `1.2`.
- **Fail closed.** Un error del driver propaga el error y nunca concede acceso; un error de `rateLimit` rechaza la petición limitada.
