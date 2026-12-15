import type { RequestContext } from '@meekojs/meeko/server'

import { defineMcpServer } from '@meekojs/meeko/server'

import type { DocsServices } from '../../dashboard/docs-mcp'

import { docsMcpJsonSchema } from '../../../shared/schemas/docs-mcp'
import { docsInstructions, docsPermissions, docsTools } from '../../dashboard/docs-mcp'
import { authorizeKey, mcpIcons } from '../../dashboard/mcp-shared'

// `POST /api/docs/mcp`: the documentation MCP server for Claude Code (README, «Documentación desde
// Claude Code»). It has no session: each key of `meeko_api_keys` says what it may do.
// `defineMcpServer` limits the requests per address and refuses those of a web page.
export default defineMcpServer({
	name: 'meeko-docs-admin',
	title: 'Meeko documentation (maintenance)',
	version: '1.0.0',
	instructions: docsInstructions,
	icons: mcpIcons,
	authorize: (context: RequestContext<DocsServices>) => authorizeKey(context, context.services.dashboard.database(), docsPermissions.read),
	toJsonSchema: docsMcpJsonSchema,
	tools: docsTools,
})
