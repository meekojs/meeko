-- Why an issue was resolved, ignored or opened again: the note of its last status change, which the
-- MCP of the errors writes along with the status of several issues at once.
-- Additive: one nullable column.

-- A change without a note clears it. An issue that happens again after being resolved keeps it, so
-- whoever reads it knows what was thought to fix it.
ALTER TABLE monitoring_issues ADD COLUMN IF NOT EXISTS status_note text;
