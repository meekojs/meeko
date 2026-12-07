import type { ErrorReporter } from './monitoring'

import { CLIENT_ERRORS_PATH, MAX_CLIENT_ERROR_BYTES } from '../../shared/monitoring'
import { readBounded } from '../contract-runtime'
import { clientAddressOf } from './env'
import { MemoryRateCounter } from './rate-limit'

/** Errors per minute that one client address may send; a page sends at most 20. */
const CLIENT_ERRORS_PER_MINUTE = 30
const RATE_WINDOW_MS = 60_000

/** Whether `pathname` is the endpoint of the browser's errors. */
export function isClientErrorsEndpoint(pathname: string): boolean {
	return pathname === CLIENT_ERRORS_PATH
}

/** A field of the body that is a string of at most `max` characters, or `undefined`. */
function text(body: Record<string, unknown>, key: string, max: number): string | undefined {
	const value = body[key]
	return typeof value === 'string' && value.length <= max ? value : undefined
}

/**
 * The body as text, `''` without one, or `undefined` when it is larger than the limit: it stops
 * reading past the limit, also without `Content-Length`. A beacon sends it as `text/plain`.
 */
async function limitedBody(request: Request): Promise<string | undefined> {
	const declared = Number(request.headers.get('content-length'))
	if (declared > MAX_CLIENT_ERROR_BYTES) return undefined
	try {
		const bytes = await readBounded(request, MAX_CLIENT_ERROR_BYTES)
		return bytes ? new TextDecoder().decode(bytes) : ''
	} catch {
		return undefined
	}
}

/**
 * The browser of the same origin may send its errors; another site may not, so a page cannot fill
 * the monitoring of an application it does not own. `Sec-Fetch-Site` covers a browser that leaves
 * out `Origin`.
 */
function sameOrigin(request: Request): boolean {
	const origin = request.headers.get('origin')
	if (origin !== null) return origin === new URL(request.url).origin
	return request.headers.get('sec-fetch-site') === 'same-origin'
}

const empty = (status: number): Response => new Response(null, { status, headers: { 'cache-control': 'no-store' } })

/**
 * `POST /_meeko/errors`: an error of the browser, `{ name, message, stack?, path? }` as JSON, which
 * the server forwards to its monitoring reporter, so the key of the project never reaches the page.
 * It answers `204`, or `403` from another origin, `413` past 16 KiB, `429` past the limit per client
 * and `400` for a body that is not such an error.
 */
export function createClientErrorsEndpoint(reporter: ErrorReporter, env: unknown): (request: Request) => Promise<Response> {
	const counter = new MemoryRateCounter()
	return async (request) => {
		if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })
		if (!sameOrigin(request)) return empty(403)
		if (counter.hit(`client-errors:${clientAddressOf(request, env) ?? 'unknown'}`, RATE_WINDOW_MS).count > CLIENT_ERRORS_PER_MINUTE) return empty(429)
		const raw = await limitedBody(request)
		if (raw === undefined) return empty(413)
		let body: unknown
		try {
			body = JSON.parse(raw)
		} catch {
			return empty(400)
		}
		if (!body || typeof body !== 'object' || Array.isArray(body)) return empty(400)
		const fields = body as Record<string, unknown>
		const name = text(fields, 'name', 200)
		const message = text(fields, 'message', 2000)
		const stack = fields.stack === undefined ? undefined : text(fields, 'stack', 16_000)
		const path = fields.path === undefined ? undefined : text(fields, 'path', 2000)
		if (!name || message === undefined || (fields.stack !== undefined && stack === undefined) || (path !== undefined && !path.startsWith('/'))) return empty(400)
		reporter.observeClient({ name, message, stack, path })
		return empty(204)
	}
}
