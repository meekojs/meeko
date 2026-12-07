import type { ComponentErrorHandler } from './component-errors'

import { logClientError } from '../../core/error-observer'
import { CLIENT_ERRORS_PATH, describeError, MONITORING_META_NAME } from '../../shared/monitoring'

/** Errors one page load sends at most: a loop that fails cannot flood the server. */
export const MAX_CLIENT_ERRORS_PER_PAGE = 20

/**
 * The observer that sends the page's errors to the server when its document carries the meta of
 * monitoring (`MEEKO_MONITORING_URL` on the server), or `undefined`. It sends with `sendBeacon`, which
 * survives the page being closed, and falls back to a `keepalive` fetch. When it is the only
 * observer of the application, the error is still written to the console, as without monitoring.
 */
export function monitoringObserver(browser: Window, alone: boolean): ComponentErrorHandler | undefined {
	const content = browser.document?.querySelector?.(`meta[name="${MONITORING_META_NAME}"]`)?.getAttribute('content')
	if (content !== CLIENT_ERRORS_PATH) return undefined
	let sent = 0
	return (error, source) => {
		if (alone) logClientError(`Meeko ${source} error`, error)
		if (sent >= MAX_CLIENT_ERRORS_PER_PAGE) return
		sent++
		// Only the path: the query and the fragment may carry tokens or personal data.
		const body = JSON.stringify({ ...describeError(error), path: browser.location.pathname })
		try {
			// `text/plain` keeps the beacon a simple request.
			if (browser.navigator?.sendBeacon?.(CLIENT_ERRORS_PATH, new Blob([body], { type: 'text/plain;charset=UTF-8' }))) return
			void browser.fetch(CLIENT_ERRORS_PATH, { method: 'POST', body, keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'text/plain;charset=UTF-8' } }).catch(() => {})
		} catch {
			/* Reporting an error can never raise another one. */
		}
	}
}
