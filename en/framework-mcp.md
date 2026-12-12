# MCP server and API keys

Since 2.0, an application exposes its tools to Claude, ChatGPT or any MCP client with `defineMcpServer`, and protects its machine-facing routes with API keys of which only the hash is stored.

## API keys

`createApiKey` creates a 256-bit key with a recognizable prefix and stores only its SHA-256 in the store. The plain key is known at that moment and cannot be recovered: show it once and do not log it.

```ts
import { createApiKey } from "@meekojs/meeko/server";

const { key, record } = await createApiKey(keys, { client: "acme", prefix: "shop", permissions: ["orders:write"] });
```

The stores are `MemoryApiKeyStore` (development and tests) and `createSqlDrivers(pool).apiKeys` (PostgreSQL; it needs the `meeko_api_keys` table from `sqlAuthSchema`). To rotate a key, create another, hand it to the client and revoke the old one with `store.revoke(id)`.

`apiKeyAuth(store, { permissions })` authorizes a route: it only accepts keys that hold all those permissions. The client is available as `context.auth.subject.client`.

```ts
// server/api/payments.post.ts
import { apiKeyAuth, defineApiRoute } from "@meekojs/meeko/server";
import { keys } from "../utils/api-keys";

export default defineApiRoute({
  origin: "none",
  body: payment,
  response: receipt,
  authorize: apiKeyAuth(keys, { permissions: ["payments:write"] }),
  handler: ({ body, context }) => recordPayment(context.auth.subject.client, body),
});
```

`verifyApiKey(request, store)` checks a key by hand and returns its record, or `null`. With a handful of fixed keys in the environment, `parseApiKeys` and `apiKeyAuth(clients)` still work.

## MCP server

`defineMcpServer` returns an API route that speaks the MCP protocol (versions `2026-07-28`, `2025-11-25` and `2025-06-18`). `authorize` is mandatory: use `apiKeyAuth(...)`, `mcpOAuth(...)` or, for a public server, `() => true`. Without it, defining the server throws a `TypeError`.

```ts
// server/api/mcp.post.ts
import { toJsonSchema } from "@valibot/to-json-schema";
import { apiKeyAuth, defineMcpServer, defineMcpTool } from "@meekojs/meeko/server";
import { orderFilter } from "#shared/schemas/orders";
import { keys } from "../utils/api-keys";

export default defineMcpServer({
  name: "shop",
  version: "1.0.0",
  authorize: apiKeyAuth(keys, { permissions: ["mcp"] }),
  toJsonSchema: (schema) => toJsonSchema(schema as never, { target: "draft-2020-12" }),
  tools: {
    list_orders: defineMcpTool({
      description: "Orders, newest first.",
      input: orderFilter,
      annotations: { readOnlyHint: true },
      handler: async ({ input, context }) => JSON.stringify(await context.services.orders.list(input)),
    }),
  },
});
```

- If a tool declares `input`, `toJsonSchema` is required so the client knows its arguments.
- Each tool can carry its own `authorize(subject, context)`: if it returns `false`, the tool does not appear in `tools/list` and cannot be called.
- The `handler` returns text or an `McpToolResult`; an `ApiError` reaches the model as a tool error. Mark read-only tools with `readOnlyHint` and destructive ones with `destructiveHint` in `annotations`.
- A request with an `Origin` header is rejected unless it is in `allowedOrigins`: an MCP client is not a browser.
- The default limit is 120 requests per minute; change it with `rateLimit`.

## Connect Claude and ChatGPT with OAuth

Chat clients do not send a key: they connect with OAuth 2.1. `mcpOAuthServer` is the application's own authorization server, with dynamic client registration, PKCE S256, a consent screen, single-use refresh and revocation. Its data lives in `MemoryMcpOAuthStore` or in `createSqlDrivers(pool).mcpOAuth` (tables `meeko_mcp_clients` and `meeko_mcp_grants`).

```ts
// server/utils/mcp-oauth.ts
import { createSqlDrivers, mcpOAuthServer } from "@meekojs/meeko/server";

export const oauth = mcpOAuthServer({
  resource: "https://example.com/api/mcp",
  store: createSqlDrivers(pool).mcpOAuth,
  scopes: { mcp: "Read your orders" },
  findUser: (id) => users.find(id),
  canUseMcp: (user) => user.active && user.role === "admin",
});

// server/runtime.ts: defineServerRuntime(() => ({ mcpOAuth: oauth, … }))
// server/api/mcp.post.ts: defineMcpServer({ authorize: oauth.authorize, … })
```

The person signs in to the website as usual; consent sends them back to the client with a code. `canUseMcp` decides who may connect a client, in addition to being signed in. In the client, paste the `resource` URL as a connector.

If your `sqlAuthSchema` comes from an earlier version, apply the migration of the three new tables.
