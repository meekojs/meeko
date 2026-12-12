# PostgreSQL and collections

Two data tools of 2.0: PostgreSQL migrations with test schemas, and Markdown collections.

## Migrations

`@meekojs/meeko/postgres` applies the `.sql` files of a folder in order and remembers which ones already ran. `migrate(pool, files)` accepts a `pg` `Pool` directly and returns the migrations it applied.

```ts
import { migrate } from "@meekojs/meeko/postgres";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const files = import.meta.glob<string>("./migrations/*.sql", { query: "?raw", import: "default", eager: true });
const { applied } = await migrate(pool, files);
console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Nothing to apply");
```

- `readMigrations("server/migrations")` reads the folder from disk, for scripts and tests.
- `{ table: "billing_migrations" }` changes the table where applied migrations are recorded.
- Files are named `NNN_name.sql`. An applied migration is never edited: change the schema with a new one.
- `createSqlDrivers(pool)` also accepts a `Pool` directly.

## Test schemas

`temporarySchema`, in `@meekojs/meeko/postgres/testing`, gives each test its own schema with the migrations applied, and drops it when the test ends. Tests do not step on each other or touch the data of the database.

```ts
import { readMigrations } from "@meekojs/meeko/postgres";
import { temporarySchema } from "@meekojs/meeko/postgres/testing";
import assert from "node:assert/strict";
import test from "node:test";
import { Pool } from "pg";

test("the email is unique", async (t) => {
  const { db } = await temporarySchema(t, {
    prefix: "crm",
    connect: (connectionString) => new Pool({ connectionString }),
    migrations: await readMigrations("server/migrations"),
  });
  await db.query("INSERT INTO users (email) VALUES ($1)", ["ada@example.com"]);
  await assert.rejects(db.query("INSERT INTO users (email) VALUES ($1)", ["ada@example.com"]), /duplicate key/);
});
```

Always use the development database, never production: `hosts` restricts the allowed servers. To load `.meeko` files in Node tests, use `node --import @meekojs/meeko/test-loader --test`.

## Markdown collections

`defineCollection` (in `/server`) describes a folder of Markdown with its schema, its locales and its route, and provides the pages for `prerenderEntries` and `sitemapEntries`.

```ts
// server/content/guides.ts
import * as v from "valibot";
import { defineCollection } from "@meekojs/meeko/server";

export const guides = defineCollection({
  dir: "./guides",
  files: import.meta.glob("./guides/*.md", { query: "?raw", import: "default" }),
  schema: v.object({ title: v.pipe(v.string(), v.maxLength(60)), updated: v.string() }),
  locales: ["es", "en"],
  route: "/guides/[slug]",
  lastmod: ({ data }) => data.updated,
});
```

```ts
// app/pages/guides/[slug].route.ts
export const route = definePage({
  render: "prerender",
  prerenderEntries: guides.prerenderEntries,
  sitemapEntries: guides.sitemapEntries,
  load: ({ params }) => guides.get(params.slug, "es"),
});
```

`guides.list("es")` returns the entries of a locale, with their `slug` and their data already validated by the schema.
