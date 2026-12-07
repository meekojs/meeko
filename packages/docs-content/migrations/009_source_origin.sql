-- Who owns the text of a source. `repository`: the import from Git keeps its base text up to date
-- (the README and CHANGELOG, and every source until it is adopted). `database`: the database is its
-- only source and the import neither updates, removes nor restores it. Additive: every existing row
-- stays `repository` through the default, and nothing is rewritten.
ALTER TABLE docs_sources ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'repository' CHECK (origin IN ('repository', 'database'));
