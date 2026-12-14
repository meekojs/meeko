import type { RequestContext } from '@meekojs/meeko/server'

import { defineMcpServer } from '@meekojs/meeko/server'

import type { DocsServices } from '../../dashboard/docs-mcp'

import { docsMcpJsonSchema } from '../../../shared/schemas/docs-mcp'
import { authorizeDocs, docsInstructions, docsTools } from '../../dashboard/docs-mcp'

// `POST /api/docs/mcp`: the documentation MCP server for Claude Code (README, «Documentación desde
// Claude Code»). It has no session: each key of `meeko_api_keys` says what it may do.
// `defineMcpServer` limits the requests per address and refuses those of a web page.
export default defineMcpServer({
	name: 'meeko-docs-admin',
	title: 'Meeko documentation (maintenance)',
	version: '1.0.0',
	instructions: docsInstructions,
	icons: [{ src: 'https://meekojs.com/brand/favicon-64.png', mimeType: 'image/png', sizes: ['64x64'] }],
	authorize: (context: RequestContext<DocsServices>) => authorizeDocs(context, context.services.dashboard.database()),
	toJsonSchema: docsMcpJsonSchema,
	tools: docsTools,
})
