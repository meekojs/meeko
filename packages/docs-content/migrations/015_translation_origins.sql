-- The texts of an original of the database that its translations were made from, when the database
-- does not have them. A translation adopted from Git carries as `source-hash` the hash of the Spanish
-- original it was translated from, often a version older than the base text the original was adopted
-- with, so neither that base text nor the revisions have it, and the agent compared the whole texts.
-- `recordTranslationOrigins` finds that version in the history of Git, from a checkout that has it
-- (the images of the agent and the dashboard carry no history), and stores it here. Additive: a new
-- table; its rows go with their original.
CREATE TABLE IF NOT EXISTS docs_translation_origins (
    source_id bigint NOT NULL REFERENCES docs_sources (id) ON DELETE CASCADE,
    -- The `source-hash` of the translation: the content hash of `markdown`.
    hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
    markdown text NOT NULL,
    -- The commit of Git where it was found.
    commit_sha text NOT NULL CHECK (commit_sha ~ '^[0-9a-f]{40}$'),
    found_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (source_id, hash)
);
