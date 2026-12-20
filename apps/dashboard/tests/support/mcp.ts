// What the tests of the MCP server share: the official client of @modelcontextprotocol/sdk over
// an in-process fetch, so the protocol and the guards of the route are real and nothing listens on a port.
import { ApiError, createRequestContext, dispatchApiRoute, MemorySessionStore, SessionManager } from '@meekojs/meeko/server'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

import type { DashboardMcpOAuth, McpUser } from '../../server/dashboard/mcp'
import type { Dashboard } from '../../server/dashboard/services'

const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })

/** The token of the harness, and the administrator it stands for. The OAuth flow itself is tested over HTTP in auth.test.ts. */
export const testToken = 'test-token'
export const testUser: McpUser = { user: 'admin' }

/** The OAuth server of the route, reduced to its check: only {@link testToken} passes. */
const mcpOAuth = {
	authorize: async ({ request }: { request: Request }) => {
		if (request.headers.get('authorization') !== `Bearer ${testToken}`) throw new ApiError('UNAUTHENTICATED', 401)
		return { subject: testUser }
	},
} as unknown as DashboardMcpOAuth

export interface McpHarness {
	/** The status and the text of `tools/list` with those headers. */
	listTools(headers: Record<string, string>): Promise<{ readonly status: number; readonly body: string }>
	/** Runs `task` with a client connected with {@link testToken}. */
	withClient<T>(task: (client: Client) => Promise<T>): Promise<T>
}

type Route = Parameters<typeof dispatchApiRoute>[0]

/** Serves `route` at `path` over the services of `dashboard` and a check of {@link testToken}. Its type depends on the services it reads, which are the ones of `dashboard`. */
export function serveMcp(route: unknown, path: string, dashboard: Dashboard): McpHarness {
	const url = new URL(path, 'http://127.0.0.1')
	const serve = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(input, init)
		return request.method === 'POST' ? dispatchApiRoute(route as Route, createRequestContext(request, { dashboard, mcpOAuth } as never, await sessions.load(request)), sessions as never) : new Response(null, { status: 405 })
	}) as typeof fetch
	return {
		async listTools(headers) {
			const response = await serve(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
			return { status: response.status, body: await response.text() }
		},
		async withClient(task) {
			const client = new Client({ name: 'test', version: '1.0.0' })
			await client.connect(new StreamableHTTPClientTransport(url, { fetch: serve, requestInit: { headers: { authorization: `Bearer ${testToken}` } } }) as never)
			try {
				return await task(client)
			} finally {
				await client.close()
			}
		},
	}
}

/** The text of the first block of a tool result. */
export const textOf = (result: unknown) => (result as { content: [{ text: string }] }).content[0].text
