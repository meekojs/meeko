// The MCP server of the dashboard (`POST /api/mcp`): the tools of the errors and of the documentation
// for the administrator. A client connects once with OAuth (`mcpOAuthServer` of Meeko): the consent
// runs over the session of the dashboard, so there are no keys to create or copy.
import type { McpIcon, McpOAuthServer } from '@meekojs/meeko/server'
import type { Database } from 'meeko-docs-content/db'

import { createSqlDrivers, mcpOAuthServer, MemoryMcpOAuthStore } from '@meekojs/meeko/server'

import type { AuthConfig } from './auth'

/** The path of the MCP server, the one a client is given after the origin. */
export const mcpPath = '/api/mcp'

/** The favicon of the public site as PNG: not every MCP client accepts SVG. */
export const mcpIcons: readonly McpIcon[] = [{ src: 'https://meekojs.com/brand/favicon-64.png', mimeType: 'image/png', sizes: ['64x64'] }]

/** Who calls the MCP server: the administrator who gave the consent. */
export interface McpUser {
	readonly user: string
}

/** The OAuth server of the MCP server, as the tools and `server/runtime.ts` read it. */
export type DashboardMcpOAuth = McpOAuthServer<McpUser>

type Env = Readonly<Record<string, string | undefined>>

/**
 * The public URL of the MCP server, the audience of its tokens: `MEEKO_PUBLIC_ORIGIN` or, in
 * development without it, the loopback address of `MEEKO_PORT` or `PORT`. Production does not start without it,
 * because tokens for another address would never be accepted.
 */
export function mcpResource(env: Env, production: boolean): string {
	const origin = env.MEEKO_PUBLIC_ORIGIN?.trim()
	if (!origin && production) throw new Error('El dashboard no arranca en producción sin MEEKO_PUBLIC_ORIGIN: es la dirección pública de su servidor MCP. Véase apps/dashboard/README.md, «Claude y el dashboard».')
	return new URL(mcpPath, origin || `http://127.0.0.1:${env.MEEKO_PORT?.trim() || env.PORT?.trim() || '4310'}`).href
}

/**
 * The OAuth server of `POST /api/mcp`. Only the administrator of `auth` may connect, and a grant
 * stops working at once when `ADMIN_USERNAME` changes. The clients and grants live in PostgreSQL
 * (migration 023), or in memory in development without a database.
 */
export function createMcpOAuth(auth: AuthConfig, database: Database | null, resource: string): DashboardMcpOAuth {
	return mcpOAuthServer<McpUser>({
		resource,
		store: database ? createSqlDrivers({ query: (text, params) => database.query(text, params as unknown[]) }).mcpOAuth : new MemoryMcpOAuthStore(),
		// The session of the login has the user name of the administrator as its subject.
		findUser: (id) => (auth.admin && id === auth.admin.username ? { user: id } : null),
		canUseMcp: () => true,
	})
}
