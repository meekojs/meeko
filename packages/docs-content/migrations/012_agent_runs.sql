-- The runs of the maintainer agent, the one that proposes changes to the documents. A row is a run:
-- it starts `running` and ends `completed` or `failed`. The agent compares the code facts of its last
-- completed run with the current ones to know what changed since, so a run stores them in `facts` (a
-- flat object, fact id -> hash). Additive: a new table that nothing else references.
CREATE TABLE IF NOT EXISTS docs_agent_runs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- What started it: `manual`, `schedule`, `release`…; free text of up to 64 characters.
    trigger text NOT NULL CHECK (length(trigger) BETWEEN 1 AND 64),
    status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed')),
    model text NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    -- A run that is still going has no end; one that ended always has it.
    finished_at timestamptz,
    summary text,
    error text,
    -- What the run did with each proposal, and what it suggests to a person.
    report jsonb NOT NULL DEFAULT '{}',
    -- The code-facts fingerprint of a completed run; NULL while it runs and for a failed run.
    facts jsonb,
    -- Tokens and requests of the run.
    usage jsonb NOT NULL DEFAULT '{}',
    -- The snapshot the run published, if any. No foreign key: old snapshots are pruned and the run
    -- is kept as history.
    snapshot_id bigint,
    CONSTRAINT docs_agent_runs_finished CHECK ((status = 'running') = (finished_at IS NULL))
);

-- At most one run at a time: two agents proposing over the same documents would only collide.
-- A second `running` row violates this index, which is how a run finds out that another is going.
CREATE UNIQUE INDEX IF NOT EXISTS docs_agent_runs_one_running ON docs_agent_runs ((true)) WHERE status = 'running';

-- The history, newest first.
CREATE INDEX IF NOT EXISTS docs_agent_runs_started ON docs_agent_runs (started_at DESC, id DESC);

-- From this version the repository no longer carries `docs/**`: the database is the only source of
-- the guides, the reference and their translations. Adopting them is no longer a manual step, so a
-- source of `docs/` that is still `repository` becomes `database` here, and an import never marks
-- these rows removed because their files are gone from Git. Idempotent: a row already `database` is
-- left as it is, and the README and CHANGELOG, outside `docs/`, stay with Git.
UPDATE docs_sources SET origin = 'database' WHERE site = 'site' AND removed_at IS NULL AND starts_with(source_file, 'docs/') AND origin <> 'database';
