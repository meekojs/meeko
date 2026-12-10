-- Runs of the maintainer agent that a person requested from the dashboard. The dashboard of
-- production has no key of the Claude API, so it never runs the agent: it stores a request here, and
-- the job that holds the key (the `docs:agent` cron) takes it, runs the agent and records how it went.
-- A request is `pending`, then `running` while a job serves it, and ends `completed` or `failed`.
-- Additive: a new table that nothing else references.
CREATE TABLE IF NOT EXISTS docs_agent_run_requests (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- The user of the session that requested it.
    requested_by text NOT NULL CHECK (btrim(requested_by) <> '' AND length(requested_by) <= 200),
    requested_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed')),
    -- When a job took it; NULL while it waits.
    started_at timestamptz,
    finished_at timestamptz,
    -- The run that served it. No foreign key, as for the snapshot of a run: the history is kept as it is.
    run_id bigint,
    -- Why it failed, without secrets.
    error text CHECK (length(error) <= 2000),
    CONSTRAINT docs_agent_run_requests_started CHECK ((status = 'pending') = (started_at IS NULL)),
    CONSTRAINT docs_agent_run_requests_finished CHECK ((status IN ('completed', 'failed')) = (finished_at IS NOT NULL))
);

-- At most one open request: requesting again while one waits or runs gives that one back.
CREATE UNIQUE INDEX IF NOT EXISTS docs_agent_run_requests_one_open ON docs_agent_run_requests ((true)) WHERE status IN ('pending', 'running');

-- The last request, for the dashboard.
CREATE INDEX IF NOT EXISTS docs_agent_run_requests_requested ON docs_agent_run_requests (requested_at DESC, id DESC);
