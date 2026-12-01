-- When each session of the dashboard signed in (Meeko 1.15, `SessionInfo.signedInAt`): `created_at`
-- is the last issue of the session ID and every rotation moves it, `signed_in_at` is the login and
-- rotations keep it. Additive: one nullable column, no rows rewritten. The sessions open before it
-- (NULL) take `created_at` instead, and their first rotation stores it. Optional for the driver,
-- which checks the column once and works without it, so it can be applied before or after
-- deploying; the previous version of the dashboard ignores it.

ALTER TABLE dashboard_sessions ADD COLUMN IF NOT EXISTS signed_in_at bigint CHECK (signed_in_at IS NULL OR signed_in_at > 0);
