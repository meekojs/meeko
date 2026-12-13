import type { PairedRatio } from './http-statistics'

export interface PerformanceMetric {
	/** `requests/s` is the only unit where more is better. */
	readonly unit: 'ms' | 'bytes' | 'requests/s'
	readonly samples: number
	readonly median: number
	readonly p95: number
	readonly minimum: number
	readonly maximum: number
}

export interface PerformanceReport {
	readonly schema: 1
	readonly fixture: string
	readonly environment: Readonly<Record<string, string>>
	readonly metrics: Readonly<Record<string, PerformanceMetric>>
}

/** How much a metric may worsen: grow, or drop in `requests/s`. Both limits must be exceeded. */
export interface PerformanceBudget {
	readonly increasePercent: number
	readonly minimumIncrease: number
	/** Reported and compared, but never fails the gate: until its noise is known, a breach is only shown. */
	readonly informational?: boolean
}

export interface PerformanceBudgets {
	readonly defaults: { readonly ms: PerformanceBudget; readonly bytes: PerformanceBudget; readonly 'requests/s'?: PerformanceBudget }
	readonly metrics?: Readonly<Record<string, PerformanceBudget>>
}

export interface PerformanceComparison {
	readonly metric: string
	readonly unit: PerformanceMetric['unit']
	/** `null` for a metric the baseline does not have yet. */
	readonly baseline: number | null
	readonly current: number
	/** Change of the median, negative when it drops. */
	readonly increasePercent: number | null
	readonly status: 'within-budget' | 'regression' | 'different-environment' | 'no-baseline'
	readonly budget: PerformanceBudget
}

const units: readonly unknown[] = ['ms', 'bytes', 'requests/s'] satisfies readonly PerformanceMetric['unit'][]

/** Resume todas las muestras, sin descartar extremos ni mezclar unidades. */
export function summarizePerformance(values: readonly number[], unit: PerformanceMetric['unit'] = 'ms'): PerformanceMetric {
	if (!values.length || values.some((value) => !Number.isFinite(value) || value < 0)) throw new TypeError('Performance samples must be finite non-negative numbers')
	const sorted = [...values].sort((a, b) => a - b)
	const percentile = (p: number) => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!
	const middle = Math.floor(sorted.length / 2)
	const median = sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
	return { unit, samples: values.length, median, p95: percentile(0.95), minimum: sorted[0]!, maximum: sorted.at(-1)! }
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Rechaza informes truncados, NaN, unidades mezcladas y muestras sin escenario identificable. */
export function performanceReport(value: unknown): PerformanceReport {
	if (!record(value) || value.schema !== 1 || typeof value.fixture !== 'string' || !value.fixture || !record(value.environment) || !record(value.metrics)) throw new TypeError('Invalid performance report')
	for (const key of ['node', 'platform', 'arch', 'cpu', 'browser']) if (typeof value.environment[key] !== 'string') throw new TypeError(`Missing performance environment ${key}`)
	if (!Object.keys(value.metrics).length) throw new TypeError('Missing performance metrics')
	for (const [name, metric] of Object.entries(value.metrics)) {
		if (!record(metric) || !units.includes(metric.unit) || !Number.isSafeInteger(metric.samples) || Number(metric.samples) < 1) throw new TypeError(`Invalid performance metric ${name}`)
		for (const key of ['median', 'p95', 'minimum', 'maximum']) if (typeof metric[key] !== 'number' || !Number.isFinite(metric[key]) || metric[key] < 0) throw new TypeError(`Invalid performance metric ${name}.${key}`)
		if (Number(metric.minimum) > Number(metric.median) || Number(metric.median) > Number(metric.p95) || Number(metric.p95) > Number(metric.maximum)) throw new TypeError(`Unordered performance metric ${name}`)
	}
	return value as unknown as PerformanceReport
}

export function performanceBudgets(value: unknown): PerformanceBudgets {
	if (!record(value) || !record(value.defaults) || !record(value.defaults.ms) || !record(value.defaults.bytes) || (value.metrics !== undefined && !record(value.metrics))) throw new TypeError('Invalid performance budgets')
	const entries = [...Object.entries(value.defaults), ...Object.entries(value.metrics ?? {})]
	for (const [name, budget] of entries) {
		if (!record(budget) || typeof budget.increasePercent !== 'number' || !Number.isFinite(budget.increasePercent) || budget.increasePercent < 0 || typeof budget.minimumIncrease !== 'number' || !Number.isFinite(budget.minimumIncrease) || budget.minimumIncrease < 0 || (budget.informational !== undefined && typeof budget.informational !== 'boolean')) throw new TypeError(`Invalid performance budget ${name}`)
	}
	return value as unknown as PerformanceBudgets
}

function budgetOf(budgets: PerformanceBudgets, name: string, unit: PerformanceMetric['unit']): PerformanceBudget {
	const budget = budgets.metrics?.[name] ?? budgets.defaults[unit]
	if (!budget) throw new TypeError(`Missing performance budget for ${name} (${unit})`)
	return budget
}

/**
 * Compara bytes siempre; los tiempos y las peticiones por segundo sólo entre el mismo motor y
 * máquina, y las segundas, además, con la misma aplicación y carga (`environment.http`). Mediana y p95 deben empeorar más que el presupuesto: crecer o, en `requests/s`, bajar.
 * Una métrica que la línea base aún no tiene se informa como `no-baseline`.
 */
export function comparePerformance(baseline: PerformanceReport, current: PerformanceReport, budgets: PerformanceBudgets): PerformanceComparison[] {
	if (baseline.fixture !== current.fixture) throw new TypeError('Performance fixtures differ; capture a matching baseline instead of comparing different work')
	const sameEnvironment = ['node', 'platform', 'arch', 'cpu', 'browser'].every((key) => baseline.environment[key] === current.environment[key])
	// `http` says which application was served and with what load: other work, other rates.
	const sameLoad = baseline.environment.http === current.environment.http
	const compared = Object.entries(baseline.metrics).map(([name, previous]): PerformanceComparison => {
		const next = current.metrics[name]
		if (!next || previous.unit !== next.unit) throw new TypeError(`Missing or changed performance metric ${name}`)
		const budget = budgetOf(budgets, name, previous.unit)
		const increase = (old: number, now: number) => (old === 0 ? (now === 0 ? 0 : Number.POSITIVE_INFINITY) : ((now - old) / old) * 100)
		// Worse is higher, except for a rate, where it is lower.
		const direction = previous.unit === 'requests/s' ? -1 : 1
		const worse = (old: number, now: number) => direction * (now - old) > budget.minimumIncrease && direction * increase(old, now) > budget.increasePercent
		const percent = increase(previous.median, next.median)
		const exceeded = worse(previous.median, next.median) && worse(previous.p95, next.p95)
		return {
			metric: name,
			unit: previous.unit,
			baseline: previous.median,
			current: next.median,
			increasePercent: Number.isFinite(percent) ? percent : null,
			budget,
			status: (previous.unit !== 'bytes' && !sameEnvironment) || (previous.unit === 'requests/s' && !sameLoad) ? 'different-environment' : exceeded ? 'regression' : 'within-budget',
		}
	})
	const added = Object.entries(current.metrics)
		.filter(([name]) => !Object.hasOwn(baseline.metrics, name))
		.map(([name, metric]): PerformanceComparison => ({ metric: name, unit: metric.unit, baseline: null, current: metric.median, increasePercent: null, budget: budgetOf(budgets, name, metric.unit), status: 'no-baseline' }))
	return [...compared, ...added]
}

/** The comparisons that fail the gate: regressions whose budget is not informational. */
export function enforcedRegressions<Result extends Pick<PerformanceComparison, 'status' | 'budget'>>(results: readonly Result[]): Result[] {
	return results.filter((result) => result.status === 'regression' && !result.budget.informational)
}

/** A scenario of benchmarks/http.ts measured on a target and, in the same rounds, on the first one. */
export interface PairedRates {
	readonly name: string
	/** Requests per second of the target, median of its rounds. */
	readonly requestsPerSecond: number
	readonly relativeToFirst: PairedRatio
}

export interface PairedComparison {
	readonly metric: string
	readonly ratio: PairedRatio
	readonly budget: PerformanceBudget
	readonly status: 'within-budget' | 'regression'
}

/**
 * Aplica el presupuesto de `requests/s` a dos builds medidos en rondas alternas en la misma máquina,
 * sin línea base. Como con la mediana y el p95 de una métrica, no basta una ronda mala: la mediana del cociente
 * cae más que el presupuesto y ninguna ronda iguala al primer build.
 */
export function comparePairedRates(scenarios: readonly PairedRates[], budgets: PerformanceBudgets): PairedComparison[] {
	return scenarios.map(({ name, requestsPerSecond, relativeToFirst: ratio }) => {
		const metric = `http.requests.${name}`
		const budget = budgetOf(budgets, metric, 'requests/s')
		const drop = requestsPerSecond / ratio.median - requestsPerSecond
		const regression = (1 - ratio.median) * 100 > budget.increasePercent && drop > budget.minimumIncrease && ratio.maximum < 1
		return { metric, ratio, budget, status: regression ? 'regression' : 'within-budget' }
	})
}
