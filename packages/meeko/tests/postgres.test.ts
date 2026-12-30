import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import type { TemporarySchemaPool } from '../src/postgres-testing.ts'

import { migrateAnalytics } from '../src/analytics-server.ts'
import { temporarySchema } from '../src/postgres-testing.ts'
import { migrate, readMigrations } from '../src/postgres.ts'
import { tempProject } from './helpers/temp-project.ts'

// node:sqlite stands in for PostgreSQL: its DDL is transactional too, so a rollback is a real one. The
// same behavior against a real server is in packages/docs-content/tests/core-postgres.test.ts.

/** A pool of one connection over SQLite that answers like `pg` and records its statements. */
function fakePool() {
	const database = new DatabaseSync(':memory:')
	database.function('pg_advisory_xact_lock', { varargs: true }, () => null)
	database.function('hashtext', { varargs: true }, () => 1)
	database.function('current_schema', () => 'public')
	const calls: { text: string; params: unknown[] | undefined }[] = []
	const released: (boolean | undefined)[] = []
	const query = async (text: string, params?: unknown[]) => {
		calls.push({ text, params })
		if (!params) {
			// SQLite writes an identity column as its INTEGER PRIMARY KEY and does not parse this clause.
			if (!text.startsWith('SELECT')) return (database.exec(text.replace('GENERATED ALWAYS AS IDENTITY ', '')), { rows: [] })
			return { rows: database.prepare(text).all() as Record<string, unknown>[] }
		}
		return { rows: database.prepare(text.replaceAll(/::\w+/g, '').replaceAll(/\$(\d+)/g, '?$1')).all(...(params as never[])) as Record<string, unknown>[] }
	}
	const tables = () => (database.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(({ name }) => name)
	return { calls, released, tables, pool: { connect: async () => ({ query, release: (discard?: boolean) => void released.push(discard) }) } }
}

const users = 'CREATE TABLE users (id text PRIMARY KEY);\n'
const orders = 'CREATE TABLE orders (id text PRIMARY KEY);\nCREATE TABLE lines (id text PRIMARY KEY);\n'

test('migrate applies the pending files in order, once, and records them', async () => {
	const { pool, tables, released } = fakePool()
	// The keys of import.meta.glob, out of order.
	assert.deepEqual(await migrate(pool, { './migrations/010_orders.sql': orders, './migrations/002_users.sql': users }), { applied: ['002_users', '010_orders'], current: [] })
	assert.deepEqual(tables(), ['lines', 'meeko_migrations', 'orders', 'users'])
	// A Windows checkout has the same checksum, and only the file name counts.
	assert.deepEqual(await migrate(pool, { '002_users.sql': users.replaceAll('\n', '\r\n'), '010_orders.sql': orders, '011_more.sql': 'CREATE TABLE more (id text);' }), { applied: ['011_more'], current: ['002_users', '010_orders'] })
	assert.deepEqual(released, [false, false])
})

test('a migration that fails is rolled back whole, keeps the previous ones and discards the connection', async () => {
	const { pool, tables, released } = fakePool()
	const broken = { '001_users.sql': users, '002_orders.sql': 'CREATE TABLE orders (id text);\nCREATE TABLE users (id text);' }
	await assert.rejects(migrate(pool, broken), /Migration 002_orders failed: .*users/)
	assert.deepEqual(tables(), ['meeko_migrations', 'users'])
	assert.deepEqual(released, [true])
	assert.deepEqual((await migrate(pool, { ...broken, '002_orders.sql': orders })).applied, ['002_orders'], 'the fixed migration continues where it stopped')
})

test('migrate refuses a database that does not match the files', async () => {
	const { pool } = fakePool()
	await migrate(pool, { '001_users.sql': users, '003_orders.sql': orders })
	for (const [files, message] of [
		[{ '001_users.sql': `${users}-- edited`, '003_orders.sql': orders }, /001_users changed after it was applied/],
		[{ '001_users.sql': users }, /003_orders is applied but its file does not exist/],
		[{ '001_users.sql': users, '002_late.sql': 'SELECT 1', '003_orders.sql': orders }, /002_late is older than the last applied one \(3\)/],
	] as const) {
		await assert.rejects(migrate(pool, files), message)
	}
})

test('allowNewer accepts applied migrations newer than the last file, and nothing else that does not match', async () => {
	const { pool, tables } = fakePool()
	const invoices = 'CREATE TABLE invoices (id text PRIMARY KEY);'
	// The database that a newer version of the application left behind.
	await migrate(pool, { '001_users.sql': users, '003_orders.sql': orders, '004_invoices.sql': invoices, '005_more.sql': 'CREATE TABLE more (id text);' })
	const previous = { '001_users.sql': users, '003_orders.sql': orders }
	for (const options of [{}, { allowNewer: false }]) {
		await assert.rejects(migrate(pool, previous, options), /004_invoices is applied but its file does not exist/, 'by default nothing changes')
	}
	assert.deepEqual(await migrate(pool, previous, { allowNewer: true }), { applied: [], current: ['001_users', '003_orders', '004_invoices', '005_more'] })
	for (const [name, files, message] of [
		['a missing intermediate file', { '001_users.sql': users, '004_invoices.sql': invoices }, /003_orders is applied but its file does not exist/],
		['a missing first file', { '003_orders.sql': orders }, /001_users is applied but its file does not exist/],
		['a changed checksum', { '001_users.sql': `${users}-- edited`, '003_orders.sql': orders }, /001_users changed after it was applied/],
		['a pending one below the newer ones', { ...previous, '002_late.sql': 'SELECT 1' }, /002_late is older than the last applied one \(5\)/],
	] as const) {
		await assert.rejects(migrate(pool, files, { allowNewer: true }), message, name)
	}
	assert.deepEqual(tables(), ['invoices', 'lines', 'meeko_migrations', 'more', 'orders', 'users'])
})

test('migrateAnalytics starts on the tables that a newer version of Meeko migrated', async () => {
	const { pool } = fakePool()
	assert.deepEqual((await migrateAnalytics(pool)).applied, ['001_analytics'])
	const connection = await pool.connect()
	await connection.query("INSERT INTO meeko_analytics_migrations (version, name, checksum) VALUES (2, '002_later', 'newer')")
	assert.deepEqual(await migrateAnalytics(pool), { applied: [], current: ['001_analytics', '002_later'] })
})

test('allowNewer still applies what is pending', async () => {
	const { pool } = fakePool()
	await migrate(pool, { '001_users.sql': users })
	assert.deepEqual(await migrate(pool, { '001_users.sql': users, '002_orders.sql': orders }, { allowNewer: true }), { applied: ['002_orders'], current: ['001_users'] })
})

test('invalid migrations and table names fail before the first statement', async () => {
	const { pool, calls } = fakePool()
	for (const [files, message] of [
		[{}, /no migrations/],
		[{ '1_users.sql': users }, /NNN_name\.sql/],
		[{ "001_a'); DROP TABLE users; --.sql": users }, /NNN_name\.sql/],
		[{ '000_users.sql': users }, /start at 1/],
		[{ 'a/001_users.sql': users, 'b/001_orders.sql': orders }, /Two migrations have version 1/],
		[{ '001_users.sql': (() => Promise.resolve(users)) as never }, /eager: true/],
	] as const) {
		await assert.rejects(migrate(pool, files), message)
	}
	for (const table of ['Users', 'a"; DROP TABLE users; --', 'public.migrations', '', 'a'.repeat(64)]) {
		await assert.rejects(migrate(pool, { '001_users.sql': users }, { table }), /lowercase identifier/, table)
	}
	assert.deepEqual(calls, [])
})

test('readMigrations reads the .sql files of a folder, for migrate', async (t) => {
	const folder = await tempProject(t, 'postgres-migrations')
	await writeFile(join(folder, '001_users.sql'), users)
	await writeFile(join(folder, 'README.md'), 'Not a migration.')
	assert.deepEqual(await readMigrations(folder), { '001_users.sql': users })
})

/** A `connect` for temporarySchema that records, in order, what each pool does. */
function recordedPools(failing?: RegExp) {
	const log: string[] = []
	const connect = (url: string): TemporarySchemaPool => {
		const name = url.includes('search_path') ? 'schema' : 'base'
		const query = async (text: string) => {
			log.push(`${name}: ${text}`)
			if (failing?.test(text)) throw new Error('refused')
			return { rows: [] }
		}
		return { query, connect: async () => ({ query }), end: async () => void log.push(`${name}: end`) }
	}
	return { log, connect }
}

test('temporarySchema creates a schema of its own and drops it at the end, even when its migrations fail', async () => {
	const cleanups: (() => Promise<void>)[] = []
	const scope = { after: (cleanup: () => Promise<void>) => void cleanups.push(cleanup) }
	const url = 'postgresql://app:secret@localhost:5432/app_dev?sslmode=disable&options=-c%20lock_timeout%3D5s'
	const { log, connect } = recordedPools()
	const first = await temporarySchema(scope, { url, connect, prefix: 'crm' })
	assert.match(first.schema, /^crm_test_[0-9a-f]{12}$/)
	assert.equal(first.url, `postgresql://app:secret@localhost:5432/app_dev?sslmode=disable&options=${encodeURIComponent(`-c lock_timeout=5s -c search_path=${first.schema}`)}`)
	await cleanups.pop()!()
	assert.deepEqual(log, [`base: CREATE SCHEMA "${first.schema}"`, 'base: end', 'schema: end', `base: DROP SCHEMA IF EXISTS "${first.schema}" CASCADE`, 'base: end'])

	const broken = recordedPools(/CREATE TABLE users/)
	await assert.rejects(temporarySchema(scope, { url, connect: broken.connect, migrations: { '001_users.sql': users } }), /001_users failed/)
	await cleanups.pop()!()
	assert.ok(broken.log.some((entry) => entry.startsWith('base: DROP SCHEMA IF EXISTS "meeko_test_')))
})

test('temporarySchema rewrites the schema the migrations name, outside text and comments, and only when asked', async () => {
	const cleanups: (() => Promise<void>)[] = []
	const scope = { after: (cleanup: () => Promise<void>) => void cleanups.push(cleanup) }
	const url = 'postgresql://app:secret@localhost:5432/app_dev'
	const sql = [
		'CREATE TYPE "public"."role" AS ENUM (\'admin\');',
		'ALTER TABLE "posts" ADD CONSTRAINT "fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id");',
		'CREATE INDEX i ON public.posts (id); -- "public"."users" in a comment',
		'INSERT INTO notes VALUES (\'see "public"."users" and public.users\');',
		'CREATE TABLE "mypublic"."x" (id int); /* public.users */ CREATE TABLE "other_public".y (id int);',
	].join('\n')
	const recorded = async (rewriteSchema?: string) => {
		const statements: string[] = []
		const connect = (target: string): TemporarySchemaPool => {
			const records: Record<string, unknown>[] = []
			const query = async (text: string, params?: unknown[]) => {
				if (target.includes('search_path')) statements.push(text)
				if (text.startsWith('INSERT INTO')) records.push({ version: params![0], name: params![1], checksum: params![2] })
				return { rows: text.startsWith('SELECT version') ? [...records] : [] }
			}
			return { query, connect: async () => ({ query, release: () => {} }), end: async () => {} }
		}
		const { schema } = await temporarySchema(scope, { url, connect, migrations: { '001_init.sql': sql }, ...(rewriteSchema ? { rewriteSchema } : {}) })
		return { schema, applied: statements.filter((text) => text.includes('CREATE TYPE')) }
	}
	const plain = await recorded()
	assert.ok(
		plain.applied.some((text) => text.includes(sql)),
		'without the option, the SQL goes as it is',
	)
	const rewritten = await recorded('public')
	const expected = sql.replace('CREATE TYPE "public"."role"', `CREATE TYPE "${rewritten.schema}"."role"`).replace('REFERENCES "public"."users"', `REFERENCES "${rewritten.schema}"."users"`).replace('ON public.posts', `ON "${rewritten.schema}".posts`)
	assert.ok(
		rewritten.applied.some((text) => text.includes(expected)),
		rewritten.applied.join('\n'),
	)
	await assert.rejects(temporarySchema(scope, { url, connect: recordedPools().connect, migrations: { '001_init.sql': sql }, rewriteSchema: 'Public"' }), /rewriteSchema must be a lowercase identifier/)
	while (cleanups.length) await cleanups.pop()!()
})

test('temporarySchema only connects to a development database, and its errors do not show the password', async () => {
	const { log, connect } = recordedPools()
	const cleanups: (() => Promise<void>)[] = []
	const scope = { after: (cleanup: () => Promise<void>) => void cleanups.push(cleanup) }
	const open = (url: string, hosts?: readonly string[]) => temporarySchema(scope, { url, connect, ...(hosts ? { hosts } : {}) })
	for (const [url, hosts] of [
		['postgresql://app:secret@db.example.com/app'],
		['postgresql://app:secret@localhost.example.com/app'],
		['postgresql://app:secret@127.0.0.1.example.com/app'],
		// The same machine, another port: production next to development.
		['postgresql://app:secret@db-dev:5433/app', ['db-dev:5432']],
		// `pg` and libpq read the host and the database from the query string too.
		['postgresql://app:secret@localhost/app?host=db.example.com'],
		['postgresql://app:secret@localhost/app?hostaddr=203.0.113.7'],
		['postgresql://app:secret@db-dev/app?port=5433', ['db-dev:5432']],
		['postgresql://app:secret@localhost/app?dbname=other'],
		['postgresql:///app?host=db.example.com'],
		['postgresql:///app'],
		['postgresql://app:secret@localhost/app_prod'],
		['postgresql://app:secret@production-db/app', ['production-db']],
		['mysql://app:secret@localhost/app'],
		['app:secret@localhost/app'],
		[''],
	] as const) {
		await assert.rejects(
			open(url, hosts),
			(error: Error) => {
				assert.match(error.message, /temporarySchema/)
				assert.doesNotMatch(JSON.stringify(error, Object.getOwnPropertyNames(error)), /secret/)
				return true
			},
			url,
		)
	}
	await assert.rejects(temporarySchema(scope, { url: 'postgresql://localhost/app', connect, prefix: 'x"; DROP SCHEMA public; --' }), /lowercase identifier/)
	assert.deepEqual(log, [], 'nothing reached a database')

	for (const [url, hosts] of [['postgresql://[::1]/products_dev'], ['postgres://127.0.0.1:5999/app'], ['postgresql:///app?host=/run/postgresql'], ['postgresql://app@DB-dev/app', ['db-dev:5432']]] as const) await open(url, hosts)
	assert.equal(cleanups.length, 4)
})
