// The statements of `createSqlDrivers` are PostgreSQL. node:sqlite runs them after a small translation
// (`$n` to `?n`, casts removed, `GREATEST` to `MAX`, `OFFSET` with a `LIMIT`), so the tests check what
// each statement does, not only its text. The proof of the dialect itself, against a real server, is
// in packages/docs-content/tests/core-postgres.test.ts. It answers like `pg`: `bigint` columns arrive
// as text.
import { DatabaseSync } from 'node:sqlite'

import { sqlAuthSchema } from '../../src/framework-server.ts'

const BIGINT_COLUMNS = new Set(['created_at', 'expires_at', 'last_seen_at', 'idle_ms', 'signed_in_at', 'window_ends_at', 'last_used_at', 'revoked_at', 'access_expires_at', 'updated_at', 'email_verified_at', 'disabled_at', 'totp_enabled_at', 'totp_last_used_step'])

function translate(text: string): string {
	return text
		.replaceAll(/::\w+/g, '')
		.replaceAll(/\$(\d+)/g, '?$1')
		.replaceAll('GREATEST(', 'MAX(')
		.replaceAll(/ OFFSET (\?\d+)/g, ' LIMIT -1 OFFSET $1')
}

/** Binds the values of the highest `?n` the statement mentions: SQLite refuses extra values. */
function run(database: DatabaseSync, text: string, params: unknown[]): Record<string, unknown>[] {
	const sql = translate(text)
	const used = Math.max(0, ...[...sql.matchAll(/\?(\d+)/g)].map((match) => Number(match[1])))
	return database.prepare(sql).all(...(params.slice(0, used) as never[])) as Record<string, unknown>[]
}

/** An in-memory database with {@link sqlAuthSchema}, its `query` for `createSqlDrivers` and the calls it received. */
export function emulatedPostgres() {
	const database = new DatabaseSync(':memory:')
	database.exec(sqlAuthSchema)
	const calls: { text: string; params: unknown[] }[] = []
	const query = async (text: string, params: unknown[]) => {
		calls.push({ text, params })
		const cte = /^WITH inserted AS \((INSERT [\s\S]*?)\) (DELETE [\s\S]*)$/.exec(text)
		// SQLite has no data-modifying CTE. In PostgreSQL the DELETE sees the table as it was before the INSERT
		// of the same statement, so the emulation runs the DELETE first.
		const rows = cte ? (run(database, cte[2]!, params), run(database, cte[1]!, params)) : run(database, text, params)
		return { rows: rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, BIGINT_COLUMNS.has(key) && value !== null ? String(value) : value]))) }
	}
	return { database, calls, query }
}
