import type { RequestContext } from '@meekojs/meeko/server'

import { defineMcpServer } from '@meekojs/meeko/server'

import type { DocsServices } from '../dashboard/docs-mcp'
import type { ErrorsServices } from '../dashboard/errors-mcp'
import type { DashboardMcpOAuth } from '../dashboard/mcp'

import { docsJsonSchemas } from '../../shared/schemas/docs-mcp'
import { errorsJsonSchemas } from '../../shared/schemas/errors-mcp'
import { jsonSchemaOf } from '../../shared/schemas/mcp-json-schema'
import { docsInstructions, docsTools } from '../dashboard/docs-mcp'
import { errorsInstructions, errorsTools } from '../dashboard/errors-mcp'
import { mcpIcons } from '../dashboard/mcp'

type Services = ErrorsServices & DocsServices & { readonly mcpOAuth: DashboardMcpOAuth }

// `POST /api/mcp`: the MCP server of the dashboard (README, «Claude y el dashboard»). It has no
// session: the administrator connects a client once with OAuth, and each request brings its token.
// `defineMcpServer` limits the requests per address and refuses those of a web page.
export default defineMcpServer({
	name: 'meeko-dashboard',
	title: 'Meeko dashboard',
	version: '2.0.0',
	instructions: `${errorsInstructions}\n\n${docsInstructions}`,
	icons: mcpIcons,
	authorize: (context: RequestContext<Services>) => context.services.mcpOAuth.authorize(context),
	toJsonSchema: jsonSchemaOf(new Map([...errorsJsonSchemas, ...docsJsonSchemas])),
	tools: { ...errorsTools, ...docsTools },
})
