import type { SqlQueryResult } from '../runtime/sql-drivers'

import { quotedIdentifier } from './identifiers'

/**
 * Una conexión de PostgreSQL: todas sus consultas van por la misma, como exige una transacción. Un
 * `PoolClient` de `pg` la cumple.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { SqlConnection } from "@meekojs/meeko/postgres";
 *
 * async function tables(connection: SqlConnection): Promise<number> {
 *   const { rows } = await connection.query("SELECT 1 FROM pg_tables WHERE schemaname = $1", ["public"]);
 *   return rows.length;
 * }
 * ```
 */
export interface SqlConnection {
	/**
	 * Ejecuta `text` con sus parámetros posicionales (`$1`, `$2`…). Sin `params`, `text` puede tener
	 * varias sentencias separadas por `;`, como una migración.
	 */
	query(text: string, params?: unknown[]): Promise<SqlQueryResult>
	/** Devuelve la conexión al pool; con `true`, el pool la cierra en vez de reutilizarla. */
	release?(discard?: boolean): void
}

/**
 * De dónde salen las conexiones de {@link migrate}. El `Pool` de `pg` la cumple tal cual. Una
 * transacción no puede repartirse entre varias conexiones, así que no basta con `pool.query`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { SqlPool } from "@meekojs/meeko/postgres";
 * import { Client } from "pg";
 *
 * // Una sola conexión, ya abierta, en vez de un pool.
 * const client = new Client({ connectionString: process.env.DATABASE_URL });
 * await client.connect();
 * const single: SqlPool = { connect: async () => ({ query: (text, params) => client.query(text, params) }) };
 * ```
 */
export interface SqlPool {
	/** Entrega una conexión abierta, que se libera con su `release`. */
	connect(): Promise<SqlConnection>
}

/**
 * Migraciones por ruta de archivo, con su SQL. Es lo que devuelven `import.meta.glob` con
 * `{ query: "?raw", import: "default", eager: true }` y {@link readMigrations}. Sólo cuenta el nombre
 * del archivo: `NNN_nombre.sql`, con un número de al menos tres cifras que fija el orden.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { MigrationFiles } from "@meekojs/meeko/postgres";
 *
 * const files: MigrationFiles = { "001_users.sql": "CREATE TABLE users (id text PRIMARY KEY);" };
 * ```
 */
export type MigrationFiles = Readonly<Record<string, string>>

/**
 * Opciones de {@link migrate}.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { MigrateOptions } from "@meekojs/meeko/postgres";
 *
 * const options: MigrateOptions = { table: "billing_migrations" };
 * ```
 */
export interface MigrateOptions {
	/**
	 * Tabla donde se anotan las migraciones aplicadas, en el esquema actual. Cámbiala si dos conjuntos
	 * de migraciones comparten esquema.
	 *
	 * @defaultValue `"meeko_migrations"`
	 */
	readonly table?: string
	/**
	 * Acepta migraciones aplicadas con un número mayor que el del último archivo: las que dejó una
	 * versión más nueva de la aplicación, para que la anterior arranque al volver a ella tras un
	 * despliegue fallido. No las deshace: usa la opción si tus migraciones sólo añaden. Sigue fallando
	 * si falta el archivo de una intermedia, si cambió su suma o si una pendiente es anterior a la
	 * última aplicada.
	 *
	 * @defaultValue `false`
	 */
	readonly allowNewer?: boolean
}

/**
 * Lo que hizo {@link migrate}, con los nombres de las migraciones como `"002_orders"`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { MigrationResult } from "@meekojs/meeko/postgres";
 *
 * const summary = ({ applied }: MigrationResult) => (applied.length ? `Aplicadas: ${applied.join(", ")}` : "Nada que aplicar");
 * ```
 */
export interface MigrationResult {
	/** Migraciones aplicadas por esta llamada, en orden. */
	readonly applied: readonly string[]
	/** Migraciones que ya estaban aplicadas, o que aplicó otro proceso a la vez. */
	readonly current: readonly string[]
}

interface Migration {
	readonly version: number
	/** File name without `.sql`, such as `002_orders`. */
	readonly name: string
	readonly sql: string
	/** SHA-256 of the SQL with `\n` line endings, so a checkout with CRLF has the same one. */
	readonly checksum: string
}

interface AppliedMigration {
	readonly version: number
	readonly name: string
	readonly checksum: string
}

const migrationFile = /^(\d{3,9})_[a-z0-9][a-z0-9_-]*\.sql$/

/** First key of the advisory lock, so it never matches a lock of the application by chance. */
const lockNamespace = 1_296_385_355

async function sha256(text: string): Promise<string> {
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
	return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** The migrations of `files` sorted by version. Throws for a wrong name, a repeated version or content that is not text. */
async function parseMigrations(files: MigrationFiles): Promise<Migration[]> {
	const migrations = await Promise.all(
		Object.entries(files).map(async ([path, content]): Promise<Migration> => {
			const file = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
			const match = migrationFile.exec(file)
			if (!match) throw new TypeError(`Migration file names are NNN_name.sql, in lowercase: ${path}`)
			const version = Number(match[1])
			if (version < 1) throw new TypeError(`Migration versions start at 1: ${path}`)
			if (typeof content !== 'string') throw new TypeError(`Migration ${path} is not text: import.meta.glob needs { query: "?raw", import: "default", eager: true }`)
			const sql = content.replace(/\r\n?/g, '\n')
			return { version, name: file.slice(0, -'.sql'.length), sql, checksum: await sha256(sql) }
		}),
	)
	// Without this, a glob that matches nothing would start the application on an empty database.
	if (!migrations.length) throw new TypeError('There are no migrations: check the glob or the folder')
	migrations.sort((left, right) => left.version - right.version)
	for (const [index, migration] of migrations.entries()) {
		if (migrations[index + 1]?.version === migration.version) throw new TypeError(`Two migrations have version ${migration.version}: ${migration.name} and ${migrations[index + 1]!.name}`)
	}
	return migrations
}

/**
 * The migrations still to apply, in order. Throws when the database does not match the files: an
 * applied migration whose file changed or no longer exists, or a pending one older than the last
 * applied (a branch that added a migration below one already deployed). With `allowNewer`, an applied
 * one above the last file needs none: it belongs to a newer version of the application.
 */
function pendingMigrations(available: readonly Migration[], applied: readonly AppliedMigration[], allowNewer: boolean): Migration[] {
	// `available` is sorted and never empty.
	const newest = allowNewer ? available.at(-1)!.version : Infinity
	const byVersion = new Map(available.map((migration) => [migration.version, migration]))
	for (const record of applied) {
		if (record.version > newest) continue
		const migration = byVersion.get(record.version)
		if (!migration) throw new Error(`Migration ${record.name} is applied but its file does not exist`)
		if (migration.checksum !== record.checksum) throw new Error(`Migration ${record.name} changed after it was applied; add a new migration instead`)
	}
	const done = new Set(applied.map((record) => record.version))
	const last = Math.max(0, ...done)
	const pending = available.filter((migration) => !done.has(migration.version))
	const late = pending.find((migration) => migration.version < last)
	if (late) throw new Error(`Migration ${late.name} is older than the last applied one (${last}); renumber it`)
	return pending
}

/** Runs `task` in a transaction of `connection`: committed when it resolves, rolled back when it throws. */
async function transaction<T>(connection: SqlConnection, task: () => Promise<T>): Promise<T> {
	await connection.query('BEGIN')
	try {
		const result = await task()
		await connection.query('COMMIT')
		return result
	} catch (error) {
		// A broken connection cannot roll back, and its server already did: the first error is the useful one.
		await connection.query('ROLLBACK').catch(() => undefined)
		throw error
	}
}

/**
 * Aplica las migraciones pendientes de PostgreSQL, en orden y cada una en su transacción: si una
 * falla, se deshace entera y las anteriores quedan aplicadas. Un bloqueo consultivo pone en fila a
 * los procesos que migran el mismo esquema, así que varias instancias pueden llamarla al arrancar.
 * Repetirla no aplica nada.
 *
 * Cada migración aplicada se anota con la suma SHA-256 de su SQL. Una migración aplicada no se
 * cambia ni se borra: añade otra. Con `allowNewer` se aceptan además las que aplicó una versión más
 * nueva de la aplicación. Como va en una transacción, no puede llevar `BEGIN`, `COMMIT` ni
 * `CREATE INDEX CONCURRENTLY`.
 *
 * @param pool De dónde sale la conexión, como un `Pool` de `pg`. Usa un rol con permiso para crear tablas.
 * @param files Las migraciones, por ruta de archivo.
 * @param options La tabla de control y si se admiten migraciones más nuevas que los archivos.
 * @returns Las migraciones aplicadas y las que ya lo estaban.
 * @throws {TypeError} Si no hay migraciones, un nombre no es `NNN_nombre.sql`, se repite un número o la tabla no es un identificador.
 * @throws {Error} Si una migración falla, cambió o desapareció después de aplicarse, o es anterior a la última aplicada.
 * @since 2.0.0
 * @example
 * ```ts
 * import { migrate } from "@meekojs/meeko/postgres";
 * import { Pool } from "pg";
 *
 * const pool = new Pool({ connectionString: process.env.DATABASE_URL });
 * const files = import.meta.glob<string>("./migrations/*.sql", { query: "?raw", import: "default", eager: true });
 * const { applied } = await migrate(pool, files);
 * console.log(applied.length ? `Aplicadas: ${applied.join(", ")}` : "Nada que aplicar");
 * ```
 */
export async function migrate(pool: SqlPool, files: MigrationFiles, options: MigrateOptions = {}): Promise<MigrationResult> {
	const tableName = options.table ?? 'meeko_migrations'
	const table = quotedIdentifier(tableName, 'The table of migrations')
	const migrations = await parseMigrations(files)
	const applied: string[] = []
	const connection = await pool.connect()

	/** Applies the first pending migration. Returns every migration applied so far once none is left. */
	const step = async (): Promise<readonly AppliedMigration[] | undefined> => {
		// One lock per schema and table: advisory locks belong to the whole database. The transaction frees it.
		await connection.query("SELECT pg_advisory_xact_lock($1::integer, hashtext(coalesce(current_schema(), '') || '.' || $2::text))", [lockNamespace, tableName])
		await connection.query(`CREATE TABLE IF NOT EXISTS ${table} (version integer PRIMARY KEY, name text NOT NULL, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP)`)
		const { rows } = await connection.query(`SELECT version, name, checksum FROM ${table} ORDER BY version`)
		const records = rows.map((row): AppliedMigration => ({ version: Number(row.version), name: String(row.name), checksum: String(row.checksum) }))
		const [next] = pendingMigrations(migrations, records, options.allowNewer === true)
		if (!next) return records
		try {
			await connection.query(next.sql)
		} catch (error) {
			throw new Error(`Migration ${next.name} failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
		}
		await connection.query(`INSERT INTO ${table} (version, name, checksum) VALUES ($1, $2, $3)`, [next.version, next.name, next.checksum])
		applied.push(next.name)
		return undefined
	}

	let completed = false
	try {
		let records: readonly AppliedMigration[] | undefined
		while (!records) records = await transaction(connection, step)
		completed = true
		const mine = new Set(applied)
		return { applied, current: records.map((record) => record.name).filter((name) => !mine.has(name)) }
	} finally {
		connection.release?.(!completed)
	}
}

/**
 * Lee los archivos `.sql` de una carpeta, para {@link migrate} en un script o en una prueba, donde no
 * hay `import.meta.glob`. Necesita el sistema de archivos de Node, Bun o Deno.
 *
 * @param folder La carpeta, como ruta o como URL `file:`.
 * @returns El SQL de cada archivo, por nombre. Ignora los archivos que no terminan en `.sql`.
 * @since 2.0.0
 * @example
 * ```ts
 * // scripts/migrate.ts
 * import { migrate, readMigrations } from "@meekojs/meeko/postgres";
 * import { Pool } from "pg";
 *
 * const pool = new Pool({ connectionString: process.env.DATABASE_URL });
 * await migrate(pool, await readMigrations(new URL("../server/migrations/", import.meta.url)));
 * await pool.end();
 * ```
 */
export async function readMigrations(folder: string | URL): Promise<MigrationFiles> {
	// Loaded on use: the rest of the entry runs on any platform.
	const [{ readdir, readFile }, { join }, { fileURLToPath }] = await Promise.all([import('node:fs/promises'), import('node:path'), import('node:url')])
	const directory = typeof folder === 'string' ? folder : fileURLToPath(folder)
	const names = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort()
	return Object.fromEntries(await Promise.all(names.map(async (name) => [name, await readFile(join(directory, name), 'utf8')] as const)))
}
