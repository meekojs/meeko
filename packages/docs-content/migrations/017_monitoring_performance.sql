-- Performance of the monitored applications: what each route of a project took per UTC day, as the
-- histogram that @meekojs/meeko sends with MEEKO_MONITORING_SAMPLE.
-- Additive: new table only.

-- `route` is a pattern (`/products/[id]`, `GET /api/users/[id]`), never a URL. `buckets[n + 1]` counts
-- the measures of bucket `n`, so the days, the batches and the instances add up.
CREATE TABLE IF NOT EXISTS monitoring_performance_days (
	project_id bigint NOT NULL REFERENCES monitoring_projects (id) ON DELETE CASCADE,
	day date NOT NULL,
	environment text NOT NULL,
	metric text NOT NULL CHECK (metric IN ('server', 'lcp', 'inp', 'cls')),
	route text NOT NULL,
	buckets bigint[] NOT NULL,
	PRIMARY KEY (project_id, day, environment, metric, route)
);
