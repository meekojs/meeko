import type { ErrorReporter } from './monitoring'

import { CLIENT_ERRORS_PATH, MAX_CLIENT_ERROR_BYTES } from '../../shared/monitoring'
import { createBeaconEndpoint } from './beacon'

/** Errors per minute that one client address may send; a page sends at most 20. */
const CLIENT_ERRORS_PER_MINUTE = 30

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
 * `POST /_meeko/errors`: an error of the browser, `{ name, message, stack?, path? }` as JSON, which
 * the server forwards to its monitoring reporter, so the key of the project never reaches the page.
 * It answers `204`, or `403` from another origin, `413` past 16 KiB, `429` past the limit per client
 * and `400` for a body that is not such an error.
 */
export function createClientErrorsEndpoint(reporter: ErrorReporter, env: unknown): (request: Request) => Promise<Response> {
	return createBeaconEndpoint({ name: 'client-errors', perMinute: CLIENT_ERRORS_PER_MINUTE, maxBytes: MAX_CLIENT_ERROR_BYTES }, env, (fields) => {
		const name = text(fields, 'name', 200)
		const message = text(fields, 'message', 2000)
		const stack = fields.stack === undefined ? undefined : text(fields, 'stack', 16_000)
		const path = fields.path === undefined ? undefined : text(fields, 'path', 2000)
		if (!name || message === undefined || (fields.stack !== undefined && stack === undefined) || (path !== undefined && !path.startsWith('/'))) return false
		reporter.observeClient({ name, message, stack, path })
		return true
	})
}
