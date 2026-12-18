-- The release of the first report of an issue, next to `last_release`: whoever reads an error can tell
-- the deploy where it began. Reports without a release leave it empty, and the first one that has a
-- release fills it; issues already stored keep it empty.
-- Additive: one nullable column.

ALTER TABLE monitoring_issues ADD COLUMN IF NOT EXISTS first_release text;
