-- The clients and grants of the OAuth server of the dashboard's MCP server (`POST /api/mcp`): the tables
-- of `createSqlDrivers(...).mcpOAuth` of @meekojs/meeko/server, as its `sqlAuthSchema` defines them. A
-- grant keeps the SHA-256 of its tokens, never a token. Times are milliseconds since the epoch, as
-- Meeko writes them.
-- Additive: two new tables that nothing else references. `meeko_api_keys` (018) stays, unused.
CREATE TABLE IF NOT EXISTS meeko_mcp_clients (
    id text PRIMARY KEY,
    name text,
    redirect_uris_json text NOT NULL,
    created_at bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS meeko_mcp_grants (
    id text PRIMARY KEY,
    client_id text NOT NULL,
    user_id text NOT NULL,
    scopes_json text NOT NULL,
    resource text NOT NULL,
    digest text NOT NULL,
    expires_at bigint NOT NULL,
    redirect_uri text,
    code_challenge text,
    access_digest text,
    access_expires_at bigint,
    created_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS meeko_mcp_grants_client_id ON meeko_mcp_grants (client_id);
CREATE INDEX IF NOT EXISTS meeko_mcp_grants_expires_at ON meeko_mcp_grants (expires_at);
