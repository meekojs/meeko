import type { PerformanceInput } from '../../shared/schemas/monitoring'

/** How good a Web Vital is for its users, by the thresholds of https://web.dev/articles/vitals. */
export type VitalRating = 'good' | 'fair' | 'poor'
export type Vital = 'lcp' | 'inp' | 'cls'

/** The last good value and the last one that only needs improvement; CLS in thousandths. */
const thresholds: Readonly<Record<Vital, readonly [good: number, fair: number]>> = { lcp: [2500, 4000], inp: [200, 500], cls: [100, 250] }

/** Badge tone of each rating. */
export const ratingTones: Readonly<Record<VitalRating, 'danger' | 'success' | 'warning'>> = { good: 'success', fair: 'warning', poor: 'danger' }

export function rateVital(vital: Vital, p75: number): VitalRating {
	const [good, fair] = thresholds[vital]
	return p75 <= good ? 'good' : p75 <= fair ? 'fair' : 'poor'
}

/** The address of the performance of a project, without the filters that keep their default. */
export function performanceHref({ project, environment, days }: PerformanceInput): string {
	const params = new URLSearchParams()
	if (project) params.set('project', project)
	if (environment) params.set('environment', environment)
	if (days !== 7) params.set('days', String(days))
	return `/performance${params.size ? `?${params}` : ''}`
}
