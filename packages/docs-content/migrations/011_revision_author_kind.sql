-- Who wrote a revision: a person (`human`, from the dashboard) or an agent. `author` stays the name
-- shown; this column is what tells them apart. Additive: every existing revision stays `human`
-- through the default, and nothing is rewritten.
ALTER TABLE docs_revisions ADD COLUMN IF NOT EXISTS author_kind text NOT NULL DEFAULT 'human' CHECK (author_kind IN ('human', 'agent'));
