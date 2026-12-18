import type * as Http from 'node:http'
import type * as Https from 'node:https'
import type { LookupFunction } from 'node:net'
import type * as Stream from 'node:stream'
import type * as Zlib from 'node:zlib'

import type { PinnedRequest } from './safe-fetch'

/** The same encodings `fetch` asks for and decodes. */
const ACCEPT_ENCODING = 'gzip, deflate, br'
const NULL_BODY_STATUSES = new Set([204, 205, 304])

interface NodeModules {
	readonly http: typeof Http
	readonly https: typeof Https
	readonly stream: typeof Stream
	readonly zlib: typeof Zlib
}

let modules: NodeModules | undefined

/**
 * A Node module through `process.getBuiltinModule` (Node, Bun and Deno), which bundlers for workerd
 * never see; `undefined` where it does not exist.
 */
export function builtinModule<T>(id: string): T | undefined {
	const host = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process
	return host?.getBuiltinModule?.(id) as T | undefined
}

function required<T>(id: string): T {
	const loaded = builtinModule<T>(id)
	if (!loaded) throw new Error(`safeFetch: este runtime no tiene ${id}`)
	return loaded
}

function nodeModules(): NodeModules {
	modules ??= { http: required('node:http'), https: required('node:https'), stream: required('node:stream'), zlib: required('node:zlib') }
	return modules
}

/** A `lookup` that answers every name with the address that was already checked. */
function pinnedLookup(address: string): LookupFunction {
	const family = address.includes(':') ? 6 : 4
	return (_hostname, options, callback) => {
		// With `autoSelectFamily` (Node 20+ default) the socket asks for every address.
		if (options.all) callback(null, [{ address, family }])
		else callback(null, address, family)
	}
}

function decoder(zlib: typeof Zlib, encoding: string | null): Stream.Transform | undefined {
	switch (encoding?.trim().toLowerCase()) {
		case 'gzip':
		case 'x-gzip':
			return zlib.createGunzip()
		case 'deflate':
			return zlib.createInflate()
		case 'br':
			return zlib.createBrotliDecompress()
		default:
			return undefined
	}
}

function toResponse({ stream, zlib }: NodeModules, incoming: Http.IncomingMessage, method: string): Response {
	const headers = new Headers()
	for (let index = 0; index + 1 < incoming.rawHeaders.length; index += 2) headers.append(incoming.rawHeaders[index]!, incoming.rawHeaders[index + 1]!)
	const status = incoming.statusCode ?? 502
	const init = { status, statusText: incoming.statusMessage ?? '', headers }
	if (method === 'HEAD' || NULL_BODY_STATUSES.has(status)) {
		incoming.resume()
		return new Response(null, init)
	}
	let source: Stream.Readable = incoming
	const decode = decoder(zlib, headers.get('content-encoding'))
	if (decode) {
		source = stream.pipeline(incoming, decode, () => {})
		headers.delete('content-encoding')
		headers.delete('content-length')
	}
	return new Response(stream.Readable.toWeb(source) as ReadableStream<Uint8Array>, init)
}

/**
 * Sends one hop with `node:http` or `node:https`, connected to `request.address` while the URL keeps
 * the name for `Host`, SNI and the certificate check. Each call opens its own socket (`agent:
 * false`): a pooled one could have been opened by other code to an address nobody checked.
 */
export function nodeTransport(request: PinnedRequest): Promise<Response> {
	const loaded = nodeModules()
	const client = request.url.protocol === 'https:' ? loaded.https : loaded.http
	const headers: Record<string, string> = Object.fromEntries(request.headers)
	if (!request.headers.has('accept-encoding')) headers['accept-encoding'] = ACCEPT_ENCODING
	if (request.body) headers['content-length'] = String(request.body.byteLength)
	return new Promise((resolve, reject) => {
		const outgoing = client.request(request.url, { method: request.method, headers, signal: request.signal, agent: false, ...(request.address ? { lookup: pinnedLookup(request.address) } : {}) }, (incoming) => {
			try {
				resolve(toResponse(loaded, incoming, request.method))
			} catch (error) {
				incoming.destroy()
				reject(error)
			}
		})
		outgoing.on('error', reject)
		outgoing.end(request.body)
	})
}
