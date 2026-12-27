// What the browser and the server share of the error monitoring: where the browser sends its
// errors, how the page says that monitoring is on, and how an error is described.

/** Same-origin endpoint that receives the browser's errors when monitoring is on. */
export const CLIENT_ERRORS_PATH = '/_meeko/errors'

/** `<meta name>` whose content is {@link CLIENT_ERRORS_PATH} when the server reports errors. */
export const MONITORING_META_NAME = 'meeko-monitoring'

/** Same-origin endpoint that receives the Web Vitals of a page load when the server measures. */
export const CLIENT_VITALS_PATH = '/_meeko/vitals'

/** `<meta name>` whose content is the share of page loads (0–1] that send their Web Vitals. */
export const VITALS_META_NAME = 'meeko-vitals'

/**
 * The Web Vitals of one page load: LCP and INP in milliseconds, CLS without a unit, and the
 * pattern of the route that loaded, never its URL.
 */
export interface ClientVitals {
	readonly route: string
	readonly lcp?: number
	readonly inp?: number
	readonly cls?: number
}

/** Largest body the endpoint of the errors reads. */
export const MAX_CLIENT_ERROR_BYTES = 16 * 1024

export const MAX_ERROR_NAME_LENGTH = 200
export const MAX_ERROR_MESSAGE_LENGTH = 1000
export const MAX_ERROR_STACK_LENGTH = 8000

/** Whether `status` refuses an access, as an expired session does: an expected answer, not a failure to report. */
export const isAccessRefusal = (status: unknown): boolean => status === 401 || status === 403

/** An error reduced to what is reported: its name, message and stack, cut to their limits. */
export interface ErrorDescription {
	readonly name: string
	readonly message: string
	readonly stack?: string | undefined
}

export function truncate(value: string, length: number): string {
	return value.length > length ? `${value.slice(0, length)}…` : value
}

/** Describes any thrown value: an `Error` by its fields, anything else by its type and JSON. */
export function describeError(error: unknown): ErrorDescription {
	if (error instanceof Error) {
		return { name: truncate(error.name || 'Error', MAX_ERROR_NAME_LENGTH), message: truncate(String(error.message), MAX_ERROR_MESSAGE_LENGTH), stack: typeof error.stack === 'string' ? truncate(error.stack, MAX_ERROR_STACK_LENGTH) : undefined }
	}
	let message: string
	try {
		message = typeof error === 'string' ? error : (JSON.stringify(error) ?? String(error))
	} catch {
		message = Object.prototype.toString.call(error)
	}
	return { name: error === null ? 'null' : typeof error, message: truncate(message, MAX_ERROR_MESSAGE_LENGTH), stack: undefined }
}
