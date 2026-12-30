import type { AuthorizeResult, McpServerOptions } from '../../src/framework-server.ts'

import { createRequestContext, defineMcpServer, dispatchApiRoute, MemorySessionStore, SessionManager } from '../../src/framework-server.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON read by path in the assertions
export type Json = Record<string, any>
export const version = '2026-07-28'
const sessions = new SessionManager({ store: new MemorySessionStore(), secure: false })

export interface Sent {
	readonly status: number
	readonly headers: Headers
	readonly body: Json | undefined
	readonly errors: unknown[]
}

/** Sends a body to the server as its route would receive it. */
export async function post<A extends AuthorizeResult>(options: McpServerOptions<unknown, A>, body: unknown, headers: Record<string, string> = {}): Promise<Sent> {
	const request = new Request('http://localhost/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
	const errors: unknown[] = []
	const response = await dispatchApiRoute(defineMcpServer(options), createRequestContext(request, {}, await sessions.load(request)), sessions, {}, (error) => void errors.push(error))
	const text = await response.text()
	return { status: response.status, headers: response.headers, body: text ? (JSON.parse(text) as Json) : undefined, errors }
}

/** A well-formed 2026-07-28 request, with its mirrored headers. */
export function call<A extends AuthorizeResult>(options: McpServerOptions<unknown, A>, method: string, params: Json = {}, headers: Record<string, string> = {}): Promise<Sent> {
	const named = (params.name ?? params.uri) as string | undefined
	const meta = { 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {} }
	return post(options, { jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: meta } }, { 'mcp-protocol-version': version, 'mcp-method': method, ...(named === undefined ? {} : { 'mcp-name': named }), ...headers })
}
