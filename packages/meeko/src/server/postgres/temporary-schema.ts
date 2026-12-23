import type { SqlQueryResult } from '../runtime/sql-drivers'
import type { MigrationFiles, SqlPool } from './migrations'

import { maxIdentifierLength, quotedIdentifier } from './identifiers'
import { migrate } from './migrations'

/**
 * Lo que {@link temporarySchema} necesita de una prueba: dónde registrar la limpieza. Lo cumplen el
 * contexto `t` de `node:test` y, para un esquema compartido por un archivo, `{ after }` de `node:test`.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { TemporarySchemaScope } from "@meekojs/meeko/postgres/testing";
 * import { after } from "node:test";
 *
 * const file: TemporarySchemaScope = { after };
 * ```
 */
export interface TemporarySchemaScope {
	/** Registra una función que se ejecuta al terminar, aunque la prueba falle. */
	after(cleanup: () => Promise<void>): void
}

/**
 * El pool que abre `connect` en {@link temporarySchema}. El `Pool` de `pg` la cumple tal cual.
 *
 * @since 2.0.0
 * @example
 * ```ts
 * import type { TemporarySchemaPool } from "@meekojs/meeko/postgres/testing";
 * import { Pool } from "pg";
 *
 * const open = (connectionString: string): TemporarySchemaPool => new Pool({ connectionString });
 * ```
 */
export interface TemporarySchemaPool extends SqlPool {
	/** Ejecuta una sentencia con sus parámetros en cualquier conexión del pool. */
	query(text: string, params?: unknown[]): Promise<SqlQueryResult>
	/** Cierra el pool. */
	end(): Promise<void>
}

/**
 * Opciones de {@link temporarySchema}.
 *
 * @typeParam P Tipo del pool que abre `connect`.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { TemporarySchemaOptions } from "@meekojs/meeko/postgres/testing";
 * import { readMigrations } from "@meekojs/meeko/postgres";
 * import { Pool } from "pg";
 *
 * const options: TemporarySchemaOptions<Pool> = {
 *   prefix: "crm",
 *   connect: (connectionString) => new Pool({ connectionString }),
 *   hosts: ["db-dev:5432"],
 *   migrations: await readMigrations("server/migrations"),
 * };
 * ```
 */
export interface TemporarySchemaOptions<P extends TemporarySchemaPool> {
	/** Abre un pool con una URL de conexión, con el cliente que use el proyecto. */
	readonly connect: (url: string) => P
	/**
	 * URL de la base de desarrollo.
	 *
	 * @defaultValue `process.env.DATABASE_URL`
	 */
	readonly url?: string
	/**
	 * Servidores de desarrollo admitidos además del propio equipo, como `"db-dev"` o, para un solo
	 * puerto, `"db-dev:5432"`.
	 */
	readonly hosts?: readonly string[]
	/**
	 * Comienzo del nombre del esquema, para reconocerlo en la base.
	 *
	 * @defaultValue `"meeko"`
	 */
	readonly prefix?: string
	/** Migraciones que se aplican al esquema nuevo, como las de `migrate`. Sin ellas, queda vacío. */
	readonly migrations?: MigrationFiles
	/**
	 * Esquema que nombran las migraciones y que debe aplicarse en el temporal, casi siempre
	 * `"public"`. `drizzle-kit generate` escribe `"public"."tabla"` en las claves foráneas y en los
	 * tipos `enum`, y esas sentencias se salen del `search_path` del esquema temporal: fallan o,
	 * peor, apuntan a las tablas reales. Con esta opción, cada `"public".` y `public.` de las
	 * migraciones (fuera de textos entre comillas simples y de comentarios) se aplica como el
	 * esquema temporal; las migraciones que usa producción no cambian. Un cuerpo entre `$$` se
	 * reescribe igual, y un nombre así escrito en una expresión, como `public.users.id`, también.
	 *
	 * @since 2.8.0
	 * @defaultValue Sin reescribir: el SQL se aplica tal cual.
	 */
	readonly rewriteSchema?: string
}

/**
 * El esquema que crea {@link temporarySchema}.
 *
 * @typeParam P Tipo del pool que abre `connect`.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { TemporarySchema } from "@meekojs/meeko/postgres/testing";
 * import type { Pool } from "pg";
 *
 * const addUser = ({ db }: TemporarySchema<Pool>) => db.query("INSERT INTO users (id) VALUES ($1)", ["ada"]);
 * ```
 */
export interface TemporarySchema<P extends TemporarySchemaPool> {
	/** Pool cuyas tablas sin esquema son las del esquema temporal. Se cierra solo: no llames a `end`. */
	readonly db: P
	/** URL con el `search_path` del esquema, para lo que abre su propia conexión, como un servidor de prueba. */
	readonly url: string
	/** Nombre del esquema. */
	readonly schema: string
}

/** Connection parameters of a query string that would replace the host or the database of the URL. */
const overridingParameters = ['host', 'hostaddr', 'port', 'dbname', 'database', 'service', 'servicefile'] as const

const loopback = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/
const productionName = /(?:^|[^a-z])prod(?:uction)?(?:[^a-z]|$)/i

/**
 * `value` as a URL of a development database. Denies by default: only this machine and the listed
 * `hosts` pass. No message shows the URL, which holds a password.
 */
function developmentUrl(value: string | undefined, hosts: readonly string[]): URL {
	if (!value?.trim()) throw new Error('temporarySchema needs a database: set DATABASE_URL or the url option')
	if (process.env.NODE_ENV === 'production') throw new Error('temporarySchema does not run with NODE_ENV=production')
	let url: URL
	try {
		url = new URL(value)
	} catch {
		// The error of `URL` keeps its input, password included.
		throw new TypeError('temporarySchema needs a URL such as postgresql://user:password@localhost:5432/app_dev')
	}
	if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') throw new TypeError('temporarySchema needs a postgresql:// URL')
	const host = url.hostname.toLowerCase()
	const database = url.pathname.slice(1)
	const overrides = overridingParameters.filter((name) => url.searchParams.has(name))
	// `postgresql:///app_dev?host=/run/postgresql` is a socket of this machine.
	const socket = host === '' && overrides.length === 1 && url.searchParams.getAll('host').every((path) => path.startsWith('/')) && overrides[0] === 'host'
	if (overrides.length && !socket) throw new Error(`temporarySchema does not accept ${overrides.join(', ')} in the query string of the URL: they replace its host or its database`)
	const allowed = socket || loopback.test(host) || hosts.some((entry) => [host, `${host}:${url.port || '5432'}`].includes(entry.toLowerCase()))
	if (!allowed) throw new Error(`temporarySchema only runs against a development database: if ${host || 'the default host'} is one, add it to hosts`)
	if (productionName.test(host) || productionName.test(database)) throw new Error(`temporarySchema does not run against a database named like production: ${host}/${database}`)
	return url
}

/** `url` with `schema` as the only one of its `search_path`, after the options it already had. */
function urlWithSchema(url: URL, schema: string): string {
	const scoped = new URL(url)
	const options = [...scoped.searchParams.getAll('options'), `-c search_path=${schema}`].join(' ')
	scoped.searchParams.delete('options')
	// `URLSearchParams` writes a space as `+`, which libpq does not decode.
	scoped.search = `${scoped.search ? `${scoped.search}&` : '?'}options=${encodeURIComponent(options)}`
	return scoped.href
}

/**
 * `sql` with the qualifier `from.` (quoted or not) of every identifier replaced by `to`, outside
 * single-quoted text, quoted identifiers and comments.
 */
function requalified(sql: string, from: string, to: string): string {
	const qualifier = new RegExp(`"${from}"\\.|(?<![\\w."$])${from}\\.`, 'g')
	// Code, or one of the spans that keep their text: a string, a quoted identifier, a line or a block comment.
	const spans = /'(?:[^']|'')*'|"(?:[^"]|"")*"|--[^\n]*|\/\*[\s\S]*?\*\//g
	let result = ''
	let last = 0
	const code = (end: number): void => {
		result += sql.slice(last, end).replaceAll(qualifier, `${to}.`)
	}
	for (const span of sql.matchAll(spans)) {
		// A quoted `"public".` is code, not a span to keep: it is the identifier this replaces.
		if (span[0].startsWith('"') && sql.startsWith('.', span.index + span[0].length) && span[0] === `"${from}"`) continue
		code(span.index)
		result += span[0]
		last = span.index + span[0].length
	}
	code(sql.length)
	return result
}

/**
 * Crea un esquema de PostgreSQL de nombre único para una prueba, le aplica las migraciones y lo borra
 * al terminar, aunque la prueba falle. Así se prueban transacciones y restricciones reales sin tocar
 * las tablas de la base ni las de otra prueba que corra a la vez.
 *
 * Sólo se conecta a una base de desarrollo: el propio equipo o un servidor de `hosts`. Con
 * `NODE_ENV=production`, o si el servidor o la base se llaman como producción (`app_prod`), falla
 * antes de conectarse.
 *
 * @typeParam P Tipo del pool que abre `connect`.
 * @param t El contexto de la prueba, o `{ after }` de `node:test` para todo el archivo.
 * @param options Cómo conectarse, los servidores admitidos, el prefijo y las migraciones.
 * @returns El pool del esquema, su URL y su nombre.
 * @throws {Error} Si la URL no es la de una base de desarrollo.
 * @throws {TypeError} Si la URL o el prefijo no son válidos.
 * @since 2.0.0
 * @example
 * ```ts
 * import { readMigrations } from "@meekojs/meeko/postgres";
 * import { temporarySchema } from "@meekojs/meeko/postgres/testing";
 * import assert from "node:assert/strict";
 * import test from "node:test";
 * import { Pool } from "pg";
 *
 * test("el correo es único", async (t) => {
 *   const { db } = await temporarySchema(t, {
 *     prefix: "crm",
 *     connect: (connectionString) => new Pool({ connectionString }),
 *     migrations: await readMigrations("server/migrations"),
 *   });
 *   await db.query("INSERT INTO users (email) VALUES ($1)", ["ada@example.com"]);
 *   await assert.rejects(db.query("INSERT INTO users (email) VALUES ($1)", ["ada@example.com"]), /duplicate key/);
 * });
 * ```
 */
export async function temporarySchema<P extends TemporarySchemaPool>(t: TemporarySchemaScope, options: TemporarySchemaOptions<P>): Promise<TemporarySchema<P>> {
	const base = developmentUrl(options.url ?? process.env.DATABASE_URL, options.hosts ?? [])
	const random = Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => byte.toString(16).padStart(2, '0')).join('')
	const suffix = `_test_${random}`
	const prefix = options.prefix ?? 'meeko'
	if (prefix.length + suffix.length > maxIdentifierLength) throw new TypeError(`The prefix of a temporary schema has at most ${maxIdentifierLength - suffix.length} characters`)
	const schema = `${prefix}${suffix}`
	const quoted = quotedIdentifier(schema, 'The prefix of a temporary schema')

	const run = async (statement: string): Promise<void> => {
		const pool = options.connect(base.href)
		try {
			await pool.query(statement)
		} finally {
			await pool.end()
		}
	}

	await run(`CREATE SCHEMA ${quoted}`)
	let db: P | undefined
	// Registered before the migrations, so a failed one leaves nothing behind either.
	t.after(async () => {
		try {
			await db?.end()
		} finally {
			await run(`DROP SCHEMA IF EXISTS ${quoted} CASCADE`)
		}
	})
	const url = urlWithSchema(base, schema)
	db = options.connect(url)
	if (options.migrations) {
		let files = options.migrations
		if (options.rewriteSchema !== undefined) {
			const from = options.rewriteSchema
			quotedIdentifier(from, 'rewriteSchema')
			files = Object.fromEntries(Object.entries(files).map(([name, sql]) => [name, requalified(sql, from, quoted)]))
		}
		await migrate(db, files)
	}
	return { db, url, schema }
}
