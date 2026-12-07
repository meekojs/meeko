-- Error monitoring of the Meeko applications: the projects that may report (one key each), the
-- issues (errors grouped by the fingerprint of @meekojs/meeko) and how often each happened per day.
-- Additive: new tables only.

-- An application that reports errors. Only the SHA-256 of its key is stored.
CREATE TABLE IF NOT EXISTS monitoring_projects (
	id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
	name text NOT NULL UNIQUE CHECK (name ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
	key_hash bytea NOT NULL UNIQUE,
	created_at timestamptz NOT NULL DEFAULT now(),
	last_report_at timestamptz
);

-- One error of a project in one environment: the latest sample and its counters. A new occurrence
-- of a resolved issue opens it again (a regression); an ignored one stays ignored.
CREATE TABLE IF NOT EXISTS monitoring_issues (
	id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
	project_id bigint NOT NULL REFERENCES monitoring_projects (id) ON DELETE CASCADE,
	environment text NOT NULL,
	fingerprint text NOT NULL,
	kind text NOT NULL CHECK (kind IN ('request', 'unhandledRejection', 'uncaughtException', 'client')),
	name text NOT NULL,
	message text NOT NULL,
	stack text,
	status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'ignored')),
	occurrences bigint NOT NULL CHECK (occurrences > 0),
	first_seen timestamptz NOT NULL,
	last_seen timestamptz NOT NULL,
	last_release text,
	last_platform text,
	last_request_id text,
	-- The page path of a browser error, without query.
	last_path text,
	resolved_at timestamptz,
	UNIQUE (project_id, environment, fingerprint)
);

-- The list of the dashboard: the issues of a project by status, most recent first.
CREATE INDEX IF NOT EXISTS monitoring_issues_recent ON monitoring_issues (project_id, status, last_seen DESC);

-- Occurrences of an issue per UTC day, for its trend.
CREATE TABLE IF NOT EXISTS monitoring_issue_days (
	issue_id bigint NOT NULL REFERENCES monitoring_issues (id) ON DELETE CASCADE,
	day date NOT NULL,
	occurrences bigint NOT NULL CHECK (occurrences > 0),
	PRIMARY KEY (issue_id, day)
);
