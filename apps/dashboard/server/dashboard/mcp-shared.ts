// What the two MCP servers of the dashboard share: the keys of `meeko_api_keys`, the check of their
// permissions and the logo. A key opens only the server whose permission it has.
import type { McpIcon, RequestContext, StoredApiKeySubject } from '@meekojs/meeko/server'
import type { Queryable } from 'meeko-docs-content/db'

import { apiKeyAuth, createSqlDrivers } from '@meekojs/meeko/server'

import { databaseTask } from './errors'

/** The favicon of the public site as PNG: not every MCP client accepts SVG. */
export const mcpIcons: readonly McpIcon[] = [{ src: 'https://meekojs.com/brand/favicon-64.png', mimeType: 'image/png', sizes: ['64x64'] }]

/** The keys of the MCP servers, in the documentation database. */
export const mcpKeys = (db: Queryable) => createSqlDrivers({ query: (text, params) => db.query(text, params as unknown[]) }).apiKeys

/** The key of the request: `401` without an active one and `403` when it lacks `permission`. */
export function authorizeKey(context: RequestContext<unknown>, db: Queryable, permission: string): Promise<{ readonly subject: StoredApiKeySubject }> {
	return databaseTask(() => apiKeyAuth(mcpKeys(db), { permissions: [permission] })(context))
}
