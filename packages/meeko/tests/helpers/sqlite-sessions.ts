// A complete `SqlSessionDriver` over node:sqlite, with the optional methods of 1.15
// (listBySubject, revokeSubject, trimSubject, touch): the same statements docs/framework-auth.md documents for
// SQLite, so the tests exercise them against a real database.

import type { DatabaseSync } from 'node:sqlite'

import type { SqlSessionDriver, SqlSessionRow } from '../../src/framework-server.ts'

export const sqliteSessionSchema = `CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY NOT NULL,
  family_id TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  data_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  subject_id TEXT,
  last_seen_at INTEGER,
  idle_ms INTEGER,
  user_agent TEXT,
  signed_in_at INTEGER
);
CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS sessions_subject_id ON sessions (subject_id);`

interface Row {
	id: string
	family_id: string
	csrf_token: string
	data_json: string
	created_at: number
	expires_at: number
	subject_id: string | null
	last_seen_at: number | null
	idle_ms: number | null
	user_agent: string | null
	signed_in_at: number | null
}

const columns = 'id, family_id, csrf_token, data_json, created_at, expires_at, subject_id, last_seen_at, idle_ms, user_agent, signed_in_at'

function rowOf(value: unknown): SqlSessionRow | undefined {
	if (!value) return undefined
	const row = value as Row
	return { id: row.id, familyId: row.family_id, csrfToken: row.csrf_token, dataJson: row.data_json, createdAt: row.created_at, expiresAt: row.expires_at, subjectId: row.subject_id, lastSeenAt: row.last_seen_at, idleMs: row.idle_ms, userAgent: row.user_agent, signedInAt: row.signed_in_at }
}

/** Creates the table in `db` and returns its driver. */
export function sqliteSessionDriver(db: DatabaseSync): SqlSessionDriver {
	db.exec(sqliteSessionSchema)
	const insert = db.prepare(`INSERT INTO sessions (${columns}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
	const values = (row: SqlSessionRow) => [row.id, row.familyId, row.csrfToken, row.dataJson, row.createdAt, row.expiresAt, row.subjectId ?? null, row.lastSeenAt ?? null, row.idleMs ?? null, row.userAgent ?? null, row.signedInAt ?? null] as const
	return {
		async read(id) {
			return rowOf(db.prepare(`SELECT ${columns} FROM sessions WHERE id = ?`).get(id))
		},
		async write(row) {
			insert.run(...values(row))
		},
		async remove(id) {
			db.prepare('DELETE FROM sessions WHERE id = ?').run(id)
		},
		async replace(previousId, row, now) {
			// One statement: the family keeps its row, and takes a subject only when it has none.
			const result = db.prepare('UPDATE sessions SET id = ?, csrf_token = ?, data_json = ?, created_at = ?, expires_at = ?, subject_id = ?, last_seen_at = ?, idle_ms = ?, user_agent = ?, signed_in_at = ? WHERE id = ? AND family_id = ? AND expires_at > ? AND (subject_id IS NULL OR subject_id IS ?)').run(row.id, row.csrfToken, row.dataJson, row.createdAt, row.expiresAt, row.subjectId ?? null, row.lastSeenAt ?? null, row.idleMs ?? null, row.userAgent ?? null, row.signedInAt ?? null, previousId, row.familyId, now, row.subjectId ?? null)
			return result.changes === 1
		},
		async revokeFamily(familyId) {
			db.prepare('DELETE FROM sessions WHERE family_id = ?').run(familyId)
		},
		async listBySubject(subjectId, now) {
			return db
				.prepare(`SELECT ${columns} FROM sessions WHERE subject_id = ? AND expires_at > ?`)
				.all(subjectId, now)
				.map((row) => rowOf(row)!)
		},
		async revokeSubject(subjectId, exceptFamilyId) {
			const rows = db.prepare('DELETE FROM sessions WHERE subject_id = ? AND family_id IS NOT ? RETURNING family_id').all(subjectId, exceptFamilyId ?? null) as unknown as Array<{ family_id: string }>
			return rows.map((row) => row.family_id)
		},
		async trimSubject(subjectId, max, keepFamilyId, now) {
			const rows = db.prepare('DELETE FROM sessions WHERE subject_id = ?1 AND family_id IS NOT ?2 AND family_id IN (SELECT family_id FROM sessions WHERE subject_id = ?1 AND expires_at > ?4 ORDER BY family_id IS ?2 DESC, COALESCE(last_seen_at, created_at) DESC, created_at DESC LIMIT -1 OFFSET ?3) RETURNING family_id').all(subjectId, keepFamilyId, max, now) as unknown as Array<{ family_id: string }>
			return rows.map((row) => row.family_id)
		},
		async touch(id, lastSeenAt, now) {
			return db.prepare('UPDATE sessions SET last_seen_at = MAX(COALESCE(last_seen_at, 0), ?) WHERE id = ? AND expires_at > ?').run(lastSeenAt, id, now).changes === 1
		},
	}
}
