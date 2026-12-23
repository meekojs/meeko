import type { SqlRateLimitRow, SqlSessionDriver, SqlSessionRow } from '@meekojs/meeko/server'

import type { Queryable } from './pool'

interface SessionRow {
	id: string
	family_id: string
	csrf_token: string
	data_json: string
	created_at: string
	expires_at: string
	subject_id: string | null
	last_seen_at: string
	idle_ms: string | null
	user_agent: string | null
	/** Only with migration 008. */
	signed_in_at?: string | null
}

const columns = 'id, family_id, csrf_token, data_json, created_at, expires_at, subject_id, last_seen_at, idle_ms, user_agent'

/** The columns the driver reads, with `signed_in_at` once migration 008 added it. */
function columnsOf(signedIn: boolean): string {
	return signedIn ? `${columns}, signed_in_at` : columns
}

/** The columns that migration 007 adds to the ones of 005: without them the driver cannot work. */
const requiredColumns = ['subject_id', 'idle_ms', 'user_agent'] as const

// bigint columns arrive as text.
function sessionRow(row: SessionRow): SqlSessionRow {
	return {
		id: row.id,
		familyId: row.family_id,
		csrfToken: row.csrf_token,
		dataJson: row.data_json,
		createdAt: Number(row.created_at),
		expiresAt: Number(row.expires_at),
		subjectId: row.subject_id,
		lastSeenAt: Number(row.last_seen_at),
		idleMs: row.idle_ms === null ? null : Number(row.idle_ms),
		userAgent: row.user_agent,
		...(row.signed_in_at === undefined ? {} : { signedInAt: row.signed_in_at === null ? null : Number(row.signed_in_at) }),
	}
}

/** Whether `dashboard_sessions` has the `signed_in_at` column of migration 008. */
async function hasSignedInAt(db: Queryable): Promise<boolean> {
	const result = await db.query(`SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'dashboard_sessions' AND column_name = 'signed_in_at'`)
	return (result.rowCount ?? 0) > 0
}

// One fixed window per key, as Meeko documents for PostgreSQL: both assignments read the previous
// row, so the reset of `count` and of `window_ends_at` coincide.
const rateLimitSql = `INSERT INTO dashboard_rate_limits AS r (key, window_ends_at, count) VALUES ($1, $2::bigint + $3::bigint, 1)
ON CONFLICT (key) DO UPDATE SET
	count = CASE WHEN r.window_ends_at <= $2 THEN 1 ELSE r.count + 1 END,
	window_ends_at = CASE WHEN r.window_ends_at <= $2 THEN EXCLUDED.window_ends_at ELSE r.window_ends_at END
RETURNING count, window_ends_at`

/**
 * The `SqlSessionDriver` of the dashboard's sessions, over `dashboard_sessions` and
 * `dashboard_rate_limits` (migrations 005 and 007, and 008 when applied), for `SqlSessionStore` of
 * `@meekojs/meeko/server`.
 *
 * Migration 008 (`signed_in_at`, the sign-in that rotation keeps) is optional: the driver checks
 * the column on its first query and, without it, neither reads nor writes it, so `SessionInfo`
 * takes `created_at` instead. A failed check is retried by the next query. A process started before
 * the migration keeps working without the column until it restarts.
 *
 * It implements the whole contract of Meeko 1.15: the sessions of a user (`listBySubject`,
 * `revokeSubject`) and the activity (`touch`) that `SessionManager({ idleMs })` needs to close an
 * idle session; the manager applies the inactivity limit, the driver only stores `last_seen_at`.
 * Every statement is atomic on its own, so rotation and revocation hold across instances.
 */
export function dashboardSessionDriver(db: Queryable): SqlSessionDriver {
	let probe: Promise<boolean> | undefined
	const signedIn = (): Promise<boolean> =>
		(probe ??= hasSignedInAt(db).catch((error: unknown) => {
			probe = undefined
			throw error
		}))
	return {
		async read(id) {
			const result = await db.query<SessionRow>(`SELECT ${columnsOf(await signedIn())} FROM dashboard_sessions WHERE id = $1`, [id])
			const row = result.rows[0]
			return row ? sessionRow(row) : undefined
		},
		async write(row) {
			const signed = await signedIn()
			await db.query(
				`INSERT INTO dashboard_sessions (${columnsOf(signed)}) VALUES ($1, $2, $3, $4, $5, $6, $7::text, COALESCE($8::bigint, $5::bigint), $9::bigint, $10::text${signed ? ', $11::bigint' : ''})
				ON CONFLICT (id) DO UPDATE SET csrf_token = EXCLUDED.csrf_token, data_json = EXCLUDED.data_json, expires_at = EXCLUDED.expires_at, subject_id = EXCLUDED.subject_id,
					last_seen_at = EXCLUDED.last_seen_at, idle_ms = EXCLUDED.idle_ms, user_agent = EXCLUDED.user_agent${signed ? ', signed_in_at = EXCLUDED.signed_in_at' : ''}
				WHERE dashboard_sessions.family_id = EXCLUDED.family_id AND (dashboard_sessions.subject_id IS NULL OR dashboard_sessions.subject_id = EXCLUDED.subject_id)`,
				[row.id, row.familyId, row.csrfToken, row.dataJson, row.createdAt, row.expiresAt, row.subjectId ?? null, row.lastSeenAt ?? null, row.idleMs ?? null, row.userAgent ?? null, ...(signed ? [row.signedInAt ?? null] : [])],
			)
		},
		async remove(id) {
			await db.query('DELETE FROM dashboard_sessions WHERE id = $1', [id])
		},
		async replace(previousId, row, now) {
			// A family keeps its row and takes a user only when it had none. A session without activity
			// recorded (opened before migration 007) keeps the creation as its last activity.
			const signed = await signedIn()
			const result = await db.query(
				`UPDATE dashboard_sessions SET id = $1, csrf_token = $2, data_json = $3, created_at = $4, expires_at = $5,
					subject_id = $6::text, last_seen_at = COALESCE($7::bigint, $4::bigint), idle_ms = $8::bigint, user_agent = $9::text${signed ? ', signed_in_at = $13::bigint' : ''}
				WHERE id = $10 AND family_id = $11 AND expires_at > $12 AND (subject_id IS NULL OR subject_id = $6::text)`,
				[row.id, row.csrfToken, row.dataJson, row.createdAt, row.expiresAt, row.subjectId ?? null, row.lastSeenAt ?? null, row.idleMs ?? null, row.userAgent ?? null, previousId, row.familyId, now, ...(signed ? [row.signedInAt ?? null] : [])],
			)
			return result.rowCount === 1
		},
		async revokeFamily(familyId) {
			await db.query('DELETE FROM dashboard_sessions WHERE family_id = $1', [familyId])
		},
		async rateLimit(key, windowMs, now): Promise<SqlRateLimitRow> {
			const result = await db.query<{ count: number; window_ends_at: string }>(rateLimitSql, [Buffer.from(key), now, windowMs])
			const row = result.rows[0]!
			// bigint columns arrive as text.
			return { count: row.count, windowEndsAt: Number(row.window_ends_at) }
		},
		async listBySubject(subjectId, now) {
			const result = await db.query<SessionRow>(`SELECT ${columnsOf(await signedIn())} FROM dashboard_sessions WHERE subject_id = $1 AND expires_at > $2`, [subjectId, now])
			return result.rows.map(sessionRow)
		},
		async revokeSubject(subjectId, exceptFamilyId) {
			const result = await db.query<{ family_id: string }>('DELETE FROM dashboard_sessions WHERE subject_id = $1 AND family_id IS DISTINCT FROM $2::text RETURNING family_id', [subjectId, exceptFamilyId ?? null])
			return result.rows.map((row) => row.family_id)
		},
		async touch(id, lastSeenAt, now) {
			// The activity never goes back, whatever the order in which two instances write it.
			const result = await db.query('UPDATE dashboard_sessions SET last_seen_at = GREATEST(last_seen_at, $2::bigint) WHERE id = $1 AND expires_at > $3', [id, lastSeenAt, now])
			return result.rowCount === 1
		},
	}
}

/**
 * What is missing from `dashboard_sessions` for the driver to work, as a message that says which
 * migration to apply, or `undefined` when the table has the columns of migrations 005 and 007.
 * Migration 008 (`signed_in_at`) is optional and not checked: the driver works without it.
 * Without them every login would fail with an obscure database error, so a server that needs the
 * sessions checks it at the start and refuses to run. Rejects, like any query, if the database
 * cannot be reached.
 */
export async function dashboardSessionSchemaProblem(db: Queryable): Promise<string | undefined> {
	const result = await db.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'dashboard_sessions'`)
	const present = new Set(result.rows.map((row) => row.column_name))
	if (present.size === 0) return 'Falta la tabla dashboard_sessions: aplica las migraciones del paquete meeko-docs-content (005_dashboard_auth y 007_dashboard_session_users) con `bun run --filter meeko-site db:migrate`.'
	const missing = requiredColumns.filter((column) => !present.has(column))
	if (missing.length) return `A dashboard_sessions le faltan las columnas ${missing.join(', ')}: aplica la migración 007_dashboard_session_users con \`bun run --filter meeko-site db:migrate\` antes de arrancar esta versión del dashboard.`
	return undefined
}

/**
 * Deletes the sessions that expired or went idle for `idleMs`, and the rate limit windows that
 * ended, as of `now`. Returns how many rows of each it deleted. `SessionManager` ends an idle
 * session when it reads it; this removes the rows nobody reads again.
 */
export async function pruneDashboardSessions(db: Queryable, idleMs: number, now: number = Date.now()): Promise<{ readonly sessions: number; readonly rateLimits: number }> {
	if (!Number.isSafeInteger(idleMs) || idleMs <= 0) throw new RangeError('The inactivity limit is a positive integer of milliseconds')
	const sessions = await db.query('DELETE FROM dashboard_sessions WHERE expires_at <= $1 OR last_seen_at <= $1::bigint - $2::bigint', [now, idleMs])
	const rateLimits = await db.query('DELETE FROM dashboard_rate_limits WHERE window_ends_at <= $1', [now])
	return { sessions: sessions.rowCount ?? 0, rateLimits: rateLimits.rowCount ?? 0 }
}
