// The alert that starts the scheduled task of Claude that fixes the errors: a POST to its `/fire`
// endpoint (https://platform.claude.com/docs/en/api/claude-code/routines-fire) when a batch opens an
// error or opens a resolved one again.

/** The time between two alerts: each one starts a session, and a visitor can make errors up. */
export const alertInterval = 10 * 60_000
const requestTimeout = 10_000

/** Announces that `count` errors of `project` opened. It never throws and nobody waits for it. */
export type ErrorAlert = (project: string, count: number) => void

/** What a test replaces. */
export interface ErrorAlertOptions {
	readonly fetch?: typeof fetch
	readonly now?: () => number
	readonly warn?: (message: string) => void
}

/**
 * Creates the alert of `DASHBOARD_ALERT_URL` and `DASHBOARD_ALERT_TOKEN`; without both, it does
 * nothing. An error that opens less than {@link alertInterval} after the last alert sends none: the
 * session that is running, or the next one of its schedule, reads it from the list.
 */
export function createErrorAlert(env: Readonly<Record<string, string | undefined>>, options: ErrorAlertOptions = {}): ErrorAlert {
	const address = env.DASHBOARD_ALERT_URL?.trim()
	const token = env.DASHBOARD_ALERT_TOKEN?.trim()
	if (!address && !token) return () => {}
	if (!address || !token) throw new TypeError('DASHBOARD_ALERT_URL and DASHBOARD_ALERT_TOKEN go together')
	if (!URL.canParse(address) || new URL(address).protocol !== 'https:') throw new TypeError('DASHBOARD_ALERT_URL is not an https URL')
	const { fetch: send = fetch, now = Date.now, warn = (message) => console.warn(message) } = options
	let last = -Infinity
	return (project, count) => {
		if (count === 0 || now() - last < alertInterval) return
		last = now()
		// Never the texts of the errors: a visitor may have written them. The task reads them as data.
		const text = `${count} new or reopened error(s) in ${project}. Read them with list_errors.`
		void send(address, {
			method: 'POST',
			headers: { authorization: `Bearer ${token}`, 'anthropic-version': '2026-10-21', 'content-type': 'application/json' },
			body: JSON.stringify({ text }),
			redirect: 'error',
			signal: AbortSignal.timeout(requestTimeout),
		}).then(
			async (response) => {
				await response.body?.cancel()
				if (!response.ok) warn(`[dashboard] the error alert was refused: HTTP ${response.status}`)
			},
			(error: unknown) => warn(`[dashboard] the error alert failed: ${error instanceof Error ? error.name : 'unknown error'}`),
		)
	}
}
