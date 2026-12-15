-- What a run of the maintainer agent leaves for the next one, so that a limit never loses a text.
-- Additive: a new table that nothing else references and three columns that may be NULL.

-- The text of a page that does not exist yet and that the agent could not publish: it did not pass
-- the gate, or the run had already published as much as it may. A draft of `docs_revisions` needs a
-- source, and this page has none. At most one per file; creating the page deletes it.
CREATE TABLE IF NOT EXISTS docs_document_drafts (
    -- Where the page goes, from the repository root, such as docs/reference/forms/useform.md.
    file text PRIMARY KEY CHECK (length(file) BETWEEN 1 AND 400),
    markdown text NOT NULL CHECK (btrim(markdown) <> ''),
    author text NOT NULL CHECK (btrim(author) <> '' AND length(author) <= 200),
    -- Why it was written, and what stopped it, one sentence each.
    note text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
    problems text[] NOT NULL DEFAULT '{}',
    -- `created_at` says how long it has waited; saving it again moves only `updated_at`.
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- The content hash of the text that the site showed when the agent wrote a draft that its next run
-- takes up again, while the site still shows that text. NULL: the draft waits for a person.
ALTER TABLE docs_revisions ADD COLUMN IF NOT EXISTS resume_hash text CHECK (resume_hash ~ '^[0-9a-f]{64}$');

-- A run requested by a release that changed the public API: what it may spend, in tokens weighted by
-- their price, and the hash of the code facts of that release, which is requested once. NULL in the
-- requests of a person, which have the limits of any run.
ALTER TABLE docs_agent_run_requests ADD COLUMN IF NOT EXISTS token_budget integer CHECK (token_budget > 0);
ALTER TABLE docs_agent_run_requests ADD COLUMN IF NOT EXISTS facts_hash text CHECK (facts_hash ~ '^[0-9a-f]{64}$');
