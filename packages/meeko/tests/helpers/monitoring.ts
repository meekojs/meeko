import type { AppManifest, ErrorReportBatch } from '../../src/framework-server.ts'

import { createServerApp } from '../../src/framework-server.ts'
import { createDetachedPlatform } from '../../src/server/runtime/platform.ts'

/** The endpoint of the monitoring in the tests; nothing is ever sent to it. */
export const monitoringEndpoint = 'https://monitor.example/api/ingest'

/** The variables that turn the monitoring on. */
export const monitoringEnv = { MEEKO_MONITORING_URL: monitoringEndpoint, MEEKO_MONITORING_KEY: 'secret-key' }

export interface SentBatch {
	readonly url: string
	readonly authorization: string | null
	readonly batch: ErrorReportBatch
}

/** A fetch that records each batch and answers `status`, or rejects with `failure`. */
export function recordingFetch(options: { status?: number; failure?: Error } = {}): { fetch: typeof fetch; sent: SentBatch[] } {
	const sent: SentBatch[] = []
	const fake = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		if (options.failure) throw options.failure
		sent.push({ url: String(input), authorization: new Headers(init?.headers).get('authorization'), batch: JSON.parse(String(init?.body)) as ErrorReportBatch })
		return new Response(null, { status: options.status ?? 202 })
	}
	return { fetch: fake as typeof fetch, sent }
}

/** A development application named `shop` with the given environment, manifest and modules. */
export function monitoredApp(env: Record<string, string>, manifest: AppManifest, modules: Record<string, unknown>) {
	return createServerApp({ manifest, production: false, appName: 'shop', platform: createDetachedPlatform(env, 'node'), load: async (key) => modules[key], runtime: () => ({ onError: () => {} }) })
}

/** A browser's POST to an endpoint of the app, as `sendBeacon` sends it, from `origin`. */
export const beacon = (path: string, body: string, origin = 'http://localhost') => new Request(`http://localhost${path}`, { method: 'POST', headers: { origin, 'content-type': 'text/plain;charset=UTF-8' }, body })
