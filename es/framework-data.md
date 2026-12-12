# PostgreSQL y colecciones

Dos herramientas de datos de la 2.0: migraciones de PostgreSQL con esquemas de prueba, y colecciones de Markdown.

## Migraciones

`@meekojs/meeko/postgres` aplica en orden los archivos `.sql` de una carpeta y recuerda cuáles ya corrieron. `migrate(pool, files)` acepta un `Pool` de `pg` directamente y devuelve las migraciones aplicadas.

```ts
import { migrate } from "@meekojs/meeko/postgres";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const files = import.meta.glob<string>("./migrations/*.sql", { query: "?raw", import: "default", eager: true });
const { applied } = await migrate(pool, files);
console.log(applied.length ? `Aplicadas: ${applied.join(", ")}` : "Nada que aplicar");
```

- `readMigrations("server/migrations")` lee la carpeta desde el disco, para scripts y pruebas.
- `{ table: "billing_migrations" }` cambia la tabla donde se anota lo aplicado.
- Los archivos se llaman `NNN_nombre.sql`. Una migración aplicada no se modifica: cambia el esquema con otra nueva.
- `createSqlDrivers(pool)` también acepta un `Pool` directamente.

## Esquemas de prueba

`temporarySchema`, en `@meekojs/meeko/postgres/testing`, da a cada prueba un esquema propio con las migraciones aplicadas, y lo borra al terminar. Las pruebas no se pisan entre sí ni tocan los datos de la base.

```ts
import { readMigrations } from "@meekojs/meeko/postgres";
import { temporarySchema } from "@meekojs/meeko/postgres/testing";
import assert from "node:assert/strict";
import test from "node:test";
import { Pool } from "pg";

test("el correo es único", async (t) => {
  const { db } = await temporarySchema(t, {
    prefix: "crm",
    connect: (connectionString) => new Pool({ connectionString }),
    migrations: await readMigrations("server/migrations"),
  });
  await db.query("INSERT INTO users (email) VALUES ($1)", ["ada@example.com"]);
  await assert.rejects(db.query("INSERT INTO users (email) VALUES ($1)", ["ada@example.com"]), /duplicate key/);
});
```

Usa siempre la base de desarrollo, nunca la de producción: `hosts` restringe los servidores permitidos. Para cargar `.meeko` en las pruebas de Node, `node --import @meekojs/meeko/test-loader --test`.

## Colecciones de Markdown

`defineCollection` (en `/server`) describe una carpeta de Markdown con su esquema, sus idiomas y su ruta, y da las páginas para `prerenderEntries` y `sitemapEntries`.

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

`guides.list("es")` devuelve las entradas de un idioma, con su `slug` y sus datos ya validados por el esquema.
