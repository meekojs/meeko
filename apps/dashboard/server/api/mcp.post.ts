import type { RequestContext } from '@meekojs/meeko/server'

import { defineMcpServer } from '@meekojs/meeko/server'

import type { ErrorsServices } from '../dashboard/errors-mcp'

import { errorsMcpJsonSchema } from '../../shared/schemas/errors-mcp'
import { authorizeErrors, errorsTools } from '../dashboard/errors-mcp'
import { mcpIcons } from '../dashboard/mcp-shared'

// `POST /api/mcp`: the MCP server of the errors for Claude Code (README, «Errores desde Claude
// Code»). Like the one of the documentation, it has no session: its keys live in `meeko_api_keys`.
// `defineMcpServer` limits the requests per address and refuses those of a web page.
export default defineMcpServer({
	name: 'meeko-dashboard',
	title: 'Meeko errors',
	version: '1.0.0',
	icons: mcpIcons,
	authorize: (context: RequestContext<ErrorsServices>) => authorizeErrors(context, context.services.dashboard.database()),
	toJsonSchema: errorsMcpJsonSchema,
	tools: errorsTools,
})
