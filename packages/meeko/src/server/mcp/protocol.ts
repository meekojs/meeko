// The wire format of MCP over Streamable HTTP: revision 2026-07-28 (stateless, the protocol version
// and the client capabilities in the `_meta` of each request) and, for the clients that still open
// with `initialize`, 2025-11-25 and 2025-06-18. Both are served without sessions.
// https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http

import { decodeUtf8 } from '../../auth/webauthn/bytes'

/** Revision that declares the version in each request. */
export const modernVersion = '2026-07-28'
/** Revisions that start with `initialize`, the latest first. */
export const legacyVersions: readonly string[] = ['2025-11-25', '2025-06-18']
export const supportedVersions: readonly string[] = [modernVersion, ...legacyVersions]

const metaPrefix = 'io.modelcontextprotocol/'
export const serverInfoKey = `${metaPrefix}serverInfo`

export const rpcErrors = {
	parse: -32700,
	invalidRequest: -32600,
	methodNotFound: -32601,
	invalidParams: -32602,
	internal: -32603,
	headerMismatch: -32020,
	unsupportedVersion: -32022,
	/** Before 2026-07-28, which uses `invalidParams`. */
	legacyResourceNotFound: -32002,
} as const

/** Methods whose `Mcp-Name` header repeats what they ask for. */
const namedMethods = new Set(['tools/call', 'resources/read', 'prompts/get'])

export type RequestId = string | number
export type JsonObject = Record<string, unknown>

/** A request read from the body, with the era its client speaks. */
export interface McpRequest {
	readonly id: RequestId
	readonly method: string
	readonly params: JsonObject
	/** Whether the request is self-contained (2026-07-28) or belongs to an `initialize` client. */
	readonly modern: boolean
}

/** A message the server refuses: its HTTP status and JSON-RPC error. */
export class McpProtocolError extends Error {
	constructor(
		readonly status: number,
		readonly code: number,
		message: string,
		readonly id?: RequestId,
		readonly data?: JsonObject,
	) {
		super(message)
		this.name = 'McpProtocolError'
	}
}

export function isObject(value: unknown): value is JsonObject {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A JSON-RPC answer; `no-store` because a POST result is only for its client. */
export function rpcResponse(status: number, body: JsonObject, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify({ jsonrpc: '2.0', ...body }), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } })
}

export function rpcErrorResponse(error: McpProtocolError, headers?: Record<string, string>): Response {
	return rpcResponse(error.status, { ...(error.id === undefined ? {} : { id: error.id }), error: { code: error.code, message: error.message, ...(error.data ? { data: error.data } : {}) } }, headers)
}

/** The value of a mirrored header, decoded from its `=?base64?…?=` form; `undefined` when malformed. */
function mirroredHeader(headers: Headers, name: string): string | undefined {
	const value = headers.get(name)
	if (value === null) return undefined
	const encoded = /^=\?base64\?(.*)\?=$/.exec(value)
	if (!encoded) return value
	try {
		return decodeUtf8(Uint8Array.from(atob(encoded[1]!), (character) => character.charCodeAt(0)))
	} catch {
		return undefined
	}
}

/**
 * Reads the JSON-RPC message of a POST and checks its metadata, or returns `undefined` for a
 * notification, which has no answer. A proxy may route by the mirrored headers, so one that does not
 * match the body is refused.
 * @throws {McpProtocolError} When the message or its headers are not valid.
 */
export function readMessage(message: unknown, headers: Headers): McpRequest | undefined {
	if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') throw new McpProtocolError(400, rpcErrors.invalidRequest, 'The body must be one JSON-RPC 2.0 request or notification')
	const { id, method } = message
	if (id === undefined) return undefined
	if (typeof id !== 'string' && !Number.isSafeInteger(id)) throw new McpProtocolError(400, rpcErrors.invalidRequest, 'The request id must be a string or an integer')
	const requestId = id as RequestId
	const fail = (code: number, text: string, data?: JsonObject): never => {
		throw new McpProtocolError(400, code, text, requestId, data)
	}
	if (message.params !== undefined && !isObject(message.params)) fail(rpcErrors.invalidParams, 'params must be an object')
	const params = (message.params ?? {}) as JsonObject
	const meta = isObject(params._meta) ? params._meta : {}
	const declared = meta[`${metaPrefix}protocolVersion`]
	const version = headers.get('mcp-protocol-version') ?? undefined
	const unsupported = (requested: unknown): never => fail(rpcErrors.unsupportedVersion, 'Unsupported protocol version', { supported: supportedVersions, requested })

	if (declared === undefined) {
		if (version === modernVersion) fail(rpcErrors.invalidParams, `params._meta needs ${metaPrefix}protocolVersion and ${metaPrefix}clientCapabilities`)
		// `initialize` negotiates in its body; a client that lost the header after it is served as legacy.
		if (method !== 'initialize' && version !== undefined && !legacyVersions.includes(version)) unsupported(version)
		return { id: requestId, method, params, modern: false }
	}
	if (version !== declared) fail(rpcErrors.headerMismatch, 'Header mismatch: MCP-Protocol-Version is missing or differs from the body')
	if (declared !== modernVersion) unsupported(declared)
	if (!isObject(meta[`${metaPrefix}clientCapabilities`])) fail(rpcErrors.invalidParams, `params._meta needs ${metaPrefix}clientCapabilities`)
	if (mirroredHeader(headers, 'mcp-method') !== method) fail(rpcErrors.headerMismatch, 'Header mismatch: Mcp-Method is missing or differs from the body')
	const named = method === 'resources/read' ? params.uri : params.name
	if (namedMethods.has(method) && mirroredHeader(headers, 'mcp-name') !== named) fail(rpcErrors.headerMismatch, 'Header mismatch: Mcp-Name is missing or differs from the body')
	return { id: requestId, method, params, modern: true }
}
