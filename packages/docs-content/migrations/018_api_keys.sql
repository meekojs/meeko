-- The keys of the documentation MCP server of the dashboard (`POST /api/docs/mcp`): the table of
-- `createSqlDrivers(...).apiKeys` of @meekojs/meeko/server, as its `sqlAuthSchema` defines it. It keeps
-- the SHA-256 of each key, never the key. Times are milliseconds since the epoch, as Meeko writes them.
-- Additive: a new table that nothing else references.
CREATE TABLE IF NOT EXISTS meeko_api_keys (
    id text PRIMARY KEY,
    client text NOT NULL,
    digest text NOT NULL UNIQUE,
    permissions_json text NOT NULL,
    created_at bigint NOT NULL,
    expires_at bigint,
    last_used_at bigint,
    revoked_at bigint
);

CREATE INDEX IF NOT EXISTS meeko_api_keys_client ON meeko_api_keys (client, created_at);
