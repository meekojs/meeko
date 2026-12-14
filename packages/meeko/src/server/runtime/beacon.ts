import { readBounded } from '../contract-runtime'
import { addressBucket, clientAddressOf } from './env'
import { MemoryRateCounter } from './rate-limit'

const RATE_WINDOW_MS = 60_000

/** Limits of {@link createBeaconEndpoint}. */
export interface BeaconOptions {
	/** Name of its rate counter. */
	readonly name: string
	/** Beacons per minute that one client address may send, or one /64 network of IPv6. */
	readonly perMinute: number
	/** Largest body it reads. */
	readonly maxBytes: number
}

/**
 * The body as text, `''` without one, or `undefined` when it is larger than the limit: it stops
 * reading past the limit, also without `Content-Length`. A beacon sends it as `text/plain`.
 */
async function limitedBody(request: Request, maxBytes: number): Promise<string | undefined> {
	const declared = Number(request.headers.get('content-length'))
	if (declared > maxBytes) return undefined
	try {
		const bytes = await readBounded(request, maxBytes)
		return bytes ? new TextDecoder().decode(bytes) : ''
	} catch {
		return undefined
	}
}

/**
 * The browser of the same origin may send its data; another site may not, so a page cannot fill the
 * records of an application it does not own. `Sec-Fetch-Site` covers a browser that leaves
 * out `Origin`.
 */
function sameOrigin(request: Request): boolean {
	const origin = request.headers.get('origin')
	if (origin !== null) return origin === new URL(request.url).origin
	return request.headers.get('sec-fetch-site') === 'same-origin'
}

const empty = (status: number): Response => new Response(null, { status, headers: { 'cache-control': 'no-store' } })

/**
 * The handler of an endpoint that receives what a page sends with `sendBeacon`: a small JSON object
 * from the same origin and without an answer. `receive` returns `false` for an object that is not
 * what the endpoint expects. It answers `204`, or `405`, `403` from another origin, `429` past the
 * limit per client, `413` past `maxBytes` and `400` for an unexpected body.
 */
export function createBeaconEndpoint(options: BeaconOptions, env: unknown, receive: (body: Record<string, unknown>) => boolean): (request: Request) => Promise<Response> {
	const counter = new MemoryRateCounter()
	return async (request) => {
		if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })
		if (!sameOrigin(request)) return empty(403)
		const address = clientAddressOf(request, env)
		if (counter.hit(`${options.name}:${address === undefined ? 'unknown' : addressBucket(address)}`, RATE_WINDOW_MS).count > options.perMinute) return empty(429)
		const raw = await limitedBody(request, options.maxBytes)
		if (raw === undefined) return empty(413)
		let body: unknown
		try {
			body = JSON.parse(raw)
		} catch {
			return empty(400)
		}
		if (!body || typeof body !== 'object' || Array.isArray(body)) return empty(400)
		return empty(receive(body as Record<string, unknown>) ? 204 : 400)
	}
}
