import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { defineServerRuntime, MemorySessionStore, SessionManager, SqlSessionStore } from "@meekojs/meeko/server";
import type { SqlSessionDriver, SqlSessionRow } from "@meekojs/meeko/server";

const columns = "id, familyId, csrfToken, dataJson, createdAt, expiresAt, subjectId, lastSeenAt, idleMs, userAgent, signedInAt";
// Sessions per user and per-session idle timeouts: checked when the manager is created, not at the first login.
const requires = ["subjects", "idle"] as const;

function createSessionManager(production: boolean) {
  if (!production) return new SessionManager({ store: new MemorySessionStore<{ user: string }>(), production: false, secure: false, requires });
  const directory = resolve(".meeko/output");
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(resolve(directory, "sessions.sqlite"));
  db.exec("CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, familyId TEXT, csrfToken TEXT NOT NULL, dataJson TEXT NOT NULL, createdAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL)");
  const existing = new Set((db.prepare("PRAGMA table_info(sessions)").all() as { name: string }[]).map((column) => column.name));
  if (!existing.has("familyId")) db.exec("ALTER TABLE sessions ADD COLUMN familyId TEXT");
  db.exec("UPDATE sessions SET familyId = id WHERE familyId IS NULL");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS sessions_family ON sessions(familyId)");
  // Since 1.15: the user of each session, its activity, its own idle timeout, its device and when it signed in.
  for (const [name, type] of [["subjectId", "TEXT"], ["lastSeenAt", "INTEGER"], ["idleMs", "INTEGER"], ["userAgent", "TEXT"], ["signedInAt", "INTEGER"]] as const) {
    if (!existing.has(name)) db.exec(`ALTER TABLE sessions ADD COLUMN ${name} ${type}`);
  }
  db.exec("CREATE INDEX IF NOT EXISTS sessions_subject ON sessions(subjectId)");
  const read = db.prepare(`SELECT ${columns} FROM sessions WHERE id = ?`);
  const write = db.prepare(`INSERT OR REPLACE INTO sessions (${columns}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const remove = db.prepare("DELETE FROM sessions WHERE id = ?");
  const revokeFamily = db.prepare("DELETE FROM sessions WHERE familyId = ?");
  const listBySubject = db.prepare(`SELECT ${columns} FROM sessions WHERE subjectId = ? AND expiresAt > ?`);
  const revokeSubject = db.prepare("DELETE FROM sessions WHERE subjectId = ? AND familyId IS NOT ? RETURNING familyId");
  const touch = db.prepare("UPDATE sessions SET lastSeenAt = MAX(COALESCE(lastSeenAt, 0), ?) WHERE id = ? AND expiresAt > ?");
  const values = (row: SqlSessionRow) => [row.id, row.familyId, row.csrfToken, row.dataJson, row.createdAt, row.expiresAt, row.subjectId ?? null, row.lastSeenAt ?? null, row.idleMs ?? null, row.userAgent ?? null, row.signedInAt ?? null] as const;
  const driver: SqlSessionDriver = {
    async read(id) { return read.get(id) as unknown as SqlSessionRow | undefined; },
    async write(row) { write.run(...values(row)); },
    async remove(id) { remove.run(id); },
    async replace(previousId, row, now) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const previous = read.get(previousId) as unknown as SqlSessionRow | undefined;
        // A family takes a subject only when it has none.
        if (!previous || previous.expiresAt <= now || previous.familyId !== row.familyId || (previous.subjectId != null && previous.subjectId !== row.subjectId)) { db.exec("ROLLBACK"); return false; }
        remove.run(previousId);
        write.run(...values(row));
        db.exec("COMMIT");
        return true;
      } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
    async revokeFamily(familyId) { revokeFamily.run(familyId); },
    async listBySubject(subjectId, now) { return listBySubject.all(subjectId, now) as unknown as SqlSessionRow[]; },
    async revokeSubject(subjectId, exceptFamilyId) { return (revokeSubject.all(subjectId, exceptFamilyId ?? null) as { familyId: string }[]).map((row) => row.familyId); },
    async touch(id, lastSeenAt, now) { return touch.run(lastSeenAt, id, now).changes === 1; },
    async close() { db.close(); },
  };
  return new SessionManager({ store: new SqlSessionStore<{ user: string }>(driver, { closeDriver: true }), production: true, requires });
}

// Prerendering runs during `meeko build` without client traffic, so it keeps
// the memory store instead of opening the production database.
export default defineServerRuntime(({ production, prerendering }) => ({
  sessions: createSessionManager(production && !prerendering),
}));
