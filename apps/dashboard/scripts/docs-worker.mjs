// The worker of the documentation MCP server (server/dashboard/docs-mcp.ts): the tools and the
// publication gate of the maintainer agent, for one request at a time (meeko-docs-content/agent/remote).
import { serveWorker } from './worker.mjs'

await serveWorker(async ({ load, openDatabase }) => {
	const { createRemoteDocs } = await load('meeko-docs-content/agent/remote')
	const serve = createRemoteDocs(await openDatabase())
	return ({ request }) => serve(request)
})
