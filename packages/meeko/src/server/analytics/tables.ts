import type { MigrationFiles, MigrationResult, SqlPool } from '../postgres/migrations'

import { migrate } from '../postgres/migrations'

/**
 * The tables: totals per day, the same totals per month once the days expire, and the comments. No
 * row is a visit: nothing says who, when inside the day, or from where.
 *
 * A new migration only adds: an older Meeko, after a deploy is undone, runs on these tables.
 */
const migrations: MigrationFiles = {
	'001_analytics.sql': `
CREATE TABLE meeko_analytics_days (
	day date NOT NULL,
	kind text NOT NULL CHECK (kind IN ('view', 'event', 'helpful', 'unhelpful')),
	-- The page, or the name of the event.
	name text NOT NULL,
	-- The parameters of an event as JSON with its keys in order; empty for the rest.
	params text NOT NULL DEFAULT '',
	total bigint NOT NULL CHECK (total > 0),
	PRIMARY KEY (day, kind, name, params)
);
CREATE TABLE meeko_analytics_months (
	month date NOT NULL,
	kind text NOT NULL CHECK (kind IN ('view', 'event', 'helpful', 'unhelpful')),
	name text NOT NULL,
	params text NOT NULL DEFAULT '',
	total bigint NOT NULL CHECK (total > 0),
	PRIMARY KEY (month, kind, name, params)
);
CREATE TABLE meeko_analytics_comments (
	id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
	day date NOT NULL,
	page text NOT NULL,
	helpful boolean NOT NULL,
	comment text NOT NULL
);
CREATE INDEX meeko_analytics_comments_day ON meeko_analytics_comments (day);
`,
}

/**
 * Crea o actualiza las tablas de la analítica (`meeko_analytics_*`) con `migrate`, anotadas en
 * `meeko_analytics_migrations`. Varias instancias pueden llamarla a la vez al arrancar, y volver a
 * una versión anterior de Meeko no la hace fallar.
 *
 * @param pool De dónde sale la conexión, como un `Pool` de `pg`, con permiso para crear tablas.
 * @returns Las migraciones aplicadas y las que ya lo estaban.
 * @since 2.0.0
 * @example
 * ```ts
 * // scripts/migrate.ts
 * import { migrateAnalytics } from "@meekojs/meeko/analytics/server";
 * import { Pool } from "pg";
 *
 * const pool = new Pool({ connectionString: process.env.DATABASE_URL });
 * await migrateAnalytics(pool);
 * await pool.end();
 * ```
 */
export function migrateAnalytics(pool: SqlPool): Promise<MigrationResult> {
	return migrate(pool, migrations, { table: 'meeko_analytics_migrations', allowNewer: true })
}
