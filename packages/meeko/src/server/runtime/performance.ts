import type { RouteRecord } from '../../app/runtime/router'
import type { ServerManifest } from './discovery'
import type { ErrorReporter } from './monitoring'

import { matchRoute } from '../../app/runtime/router'
import { CLIENT_VITALS_PATH } from '../../shared/monitoring'
import { createBeaconEndpoint } from './beacon'
import { createEndpointMatcher } from './discovery'
import { envString } from './env'
import { MONITORING_URL_ENV } from './monitoring'

/** Share of the requests and page loads that are measured: `0.1` is one in ten. Without it, none. */
export const MONITORING_SAMPLE_ENV = 'MEEKO_MONITORING_SAMPLE'

/** Page loads per minute that one client address may report. */
const CLIENT_VITALS_PER_MINUTE = 30
const MAX_CLIENT_VITALS_BYTES = 1024
const MAX_ROUTE_LENGTH = 500

/**
 * The share of `MEEKO_MONITORING_SAMPLE`, or `0` without it.
 * @throws {TypeError} When it is not a number from 0 to 1, or there is no monitoring to send to.
 */
function sampleFromEnv(env: unknown, reporter: ErrorReporter | undefined): number {
	const raw = envString(env, MONITORING_SAMPLE_ENV)
	if (raw === undefined) return 0
	const sample = Number(raw)
	if (!(sample >= 0 && sample <= 1)) throw new TypeError(`${MONITORING_SAMPLE_ENV} must be a number from 0 to 1, not ${JSON.stringify(raw)}`)
	if (sample > 0 && !reporter) throw new TypeError(`${MONITORING_SAMPLE_ENV} needs ${MONITORING_URL_ENV} to send what it measures`)
	return sample
}

/** What the application measures when `MEEKO_MONITORING_SAMPLE` asks for it. */
export interface PerformanceMonitor {
	/** Share of the page loads whose browser measures its Web Vitals. */
	readonly sample: number
	/** Answers the request with `next` and, when the sample takes it, records how long it took. */
	measure(request: Request, next: () => Promise<Response>): Promise<Response>
	/** `POST /_meeko/vitals`: the Web Vitals of a page load of the same origin. */
	vitals(request: Request): Promise<Response>
}

/**
 * The monitor of `MEEKO_MONITORING_SAMPLE`, which records in the reporter of the errors, or
 * `undefined` when nothing is measured. A request that no route answers is not recorded.
 */
export function performanceMonitorFromEnv(env: unknown, reporter: ErrorReporter | undefined, manifest: { readonly routes: readonly RouteRecord[]; readonly server: Pick<ServerManifest, 'api' | 'rpc'> }, random: () => number = Math.random): PerformanceMonitor | undefined {
	const sample = sampleFromEnv(env, reporter)
	if (!reporter || !sample) return undefined
	const endpoint = createEndpointMatcher(manifest.server)
	const pages = new Set(manifest.routes.map((route) => route.id))
	const routeOf = ({ method, url }: Request): string | undefined => {
		const { pathname } = new URL(url)
		const name = endpoint(method, pathname)
		if (name !== undefined || pathname.startsWith('/api/') || pathname.startsWith('/_meeko/')) return name
		const page = matchRoute(manifest.routes, pathname)?.route.id
		if (page === undefined || method === 'GET' || method === 'HEAD') return page
		// A native form posts to its page: it does other work than rendering it. Nothing else is measured,
		// because the client chooses the method and each one would add a route.
		return method === 'POST' ? `POST ${page}` : undefined
	}
	return {
		sample,
		async measure(request, next) {
			const route = random() < sample ? routeOf(request) : undefined
			if (route === undefined) return next()
			const start = performance.now()
			try {
				return await next()
			} finally {
				reporter.measure('server', route, performance.now() - start)
			}
		},
		vitals: createBeaconEndpoint({ name: 'client-vitals', perMinute: CLIENT_VITALS_PER_MINUTE, maxBytes: MAX_CLIENT_VITALS_BYTES }, env, ({ route, lcp, inp, cls }) => {
			// Only a pattern of the manifest: what the page sends never adds a route or a URL.
			if (typeof route !== 'string' || route.length > MAX_ROUTE_LENGTH || !pages.has(route)) return false
			const values = [
				['lcp', lcp],
				['inp', inp],
				['cls', typeof cls === 'number' ? cls * 1000 : cls],
			] as const
			const given = values.filter(([, value]) => value !== undefined)
			if (!given.length || given.some(([, value]) => typeof value !== 'number' || !(value >= 0))) return false
			for (const [metric, value] of given) reporter.measure(metric, route, value as number)
			return true
		}),
	}
}

/** Whether `pathname` is the endpoint of the Web Vitals. */
export function isClientVitalsEndpoint(pathname: string): boolean {
	return pathname === CLIENT_VITALS_PATH
}
