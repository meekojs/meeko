import type { ComponentErrorHandler } from './component-errors'

import { logClientError } from '../../core/error-observer'
import { ClientError } from '../../shared/clients'
import { CLIENT_ERRORS_PATH, CLIENT_VITALS_PATH, describeError, isAccessRefusal, MONITORING_META_NAME, VITALS_META_NAME } from '../../shared/monitoring'
import { SocketTransportError } from './socket-error'

/** Errors one page load sends at most: a loop that fails cannot flood the server. */
export const MAX_CLIENT_ERRORS_PER_PAGE = 20

/** The content of the document's `<meta name>`, or `undefined` without it. */
function metaContent(browser: Window, name: string): string | undefined {
	return browser.document?.querySelector?.(`meta[name="${name}"]`)?.getAttribute('content') ?? undefined
}

/**
 * Sends `body` to an endpoint of the application with `sendBeacon`, which survives the page being
 * closed, or else with a `keepalive` fetch. It never throws: it only reports.
 */
export function sendBeacon(browser: Window, path: string, body: unknown): void {
	try {
		const text = JSON.stringify(body)
		// `text/plain` keeps the beacon a simple request.
		if (browser.navigator?.sendBeacon?.(path, new Blob([text], { type: 'text/plain;charset=UTF-8' }))) return
		void browser.fetch(path, { method: 'POST', body: text, keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'text/plain;charset=UTF-8' } }).catch(() => {})
	} catch {
		/* Reporting can never break the page. */
	}
}

/**
 * Measures the Web Vitals of this page load when its document carries their meta
 * (`MEEKO_MONITORING_SAMPLE` on the server) and its sample takes the load. The code that measures
 * is a module of its own, which a page that does not measure never downloads.
 */
export async function observeVitals(browser: Window, route: string | undefined, random: () => number = Math.random): Promise<void> {
	const sample = Number(metaContent(browser, VITALS_META_NAME))
	if (!(sample > 0) || route === undefined || random() >= sample) return
	try {
		const { measureVitals } = await import('./vitals')
		measureVitals(browser, (vitals) => sendBeacon(browser, CLIENT_VITALS_PATH, { route, ...vitals }))
	} catch {
		/* The page works the same without its measures, such as when a deploy replaced the module. */
	}
}

/** The schemes of the scripts that a browser extension or the in-app browser of an Android app injects. */
const INJECTED_SCHEME = /^(?:iabjs|webkit-masked-url|(?:chrome|moz|safari|safari-web|ms-browser)-extension):$/

/**
 * Whether `error` comes from code that the browser injects, which the application cannot fix: every
 * script of its stack is injected, or it names the `__firefox__` object of Firefox for iOS, whose
 * scripts run as if they were the document's.
 */
function isInjectedError(error: unknown): boolean {
	if (!(error instanceof Error)) return false
	if (/\b__firefox__\b/.test(error.message)) return true
	const schemes = error.stack?.match(/\b[a-z][a-z-]*:(?=\/\/)/g)
	return schemes?.every((scheme) => INJECTED_SCHEME.test(scheme)) === true
}

/** Whether `error` is the cancellation of a request that nobody awaited: a rejection named `AbortError`, which is not a failure. */
function isUnattendedAbort(error: unknown, source: string): boolean {
	return source === 'rejection' && typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError'
}

/** Whether a failure of a Socket needs nobody's attention: the server refused the session, or the client is still reconnecting. */
function isExpectedSocketFailure(error: unknown, source: string): boolean {
	if (source !== 'socket') return false
	return error instanceof SocketTransportError ? !error.startsOutage : error instanceof ClientError && isAccessRefusal(error.status)
}

/**
 * The observer that sends the page's errors to the server when its document carries the meta of
 * monitoring (`MEEKO_MONITORING_URL` on the server), or `undefined`. It does not send the errors of
 * injected code, an unattended `AbortError`, a Socket that the server refuses or
 * one that loses its connection and recovers it. When it is the only observer of the application, the error is still
 * written to the console, as without monitoring.
 */
export function monitoringObserver(browser: Window, alone: boolean): ComponentErrorHandler | undefined {
	if (metaContent(browser, MONITORING_META_NAME) !== CLIENT_ERRORS_PATH) return undefined
	let sent = 0
	return (error, source) => {
		if (alone) logClientError(`Meeko ${source} error`, error)
		if (sent >= MAX_CLIENT_ERRORS_PER_PAGE || isInjectedError(error) || isUnattendedAbort(error, source) || isExpectedSocketFailure(error, source)) return
		sent++
		// Only the path: the query and the fragment may carry tokens or personal data.
		sendBeacon(browser, CLIENT_ERRORS_PATH, { ...describeError(error), path: browser.location.pathname })
	}
}
