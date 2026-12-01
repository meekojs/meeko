-- The sessions of one user of the dashboard (Meeko 1.15): who owns each session, its own inactivity
-- limit and the device that opened it, which `SqlSessionStore` reads and writes through the optional
-- methods of its driver (`listBySubject`, `revokeSubject`, `touch`). Additive: three nullable columns
-- and one index. `last_seen_at` already exists (migration 005) and now carries the activity that
-- `SessionManager({ idleMs })` reads, so the sessions open before this migration stay valid, with
-- the user empty, and end by inactivity as before. The previous version of the dashboard keeps
-- working on a database that has it, so it can be applied before deploying.

ALTER TABLE dashboard_sessions ADD COLUMN IF NOT EXISTS subject_id text CHECK (subject_id IS NULL OR (length(subject_id) BETWEEN 1 AND 256));
ALTER TABLE dashboard_sessions ADD COLUMN IF NOT EXISTS idle_ms bigint CHECK (idle_ms IS NULL OR idle_ms > 0);
ALTER TABLE dashboard_sessions ADD COLUMN IF NOT EXISTS user_agent text CHECK (user_agent IS NULL OR length(user_agent) <= 256);

CREATE INDEX IF NOT EXISTS dashboard_sessions_subject_id ON dashboard_sessions (subject_id) WHERE subject_id IS NOT NULL;
