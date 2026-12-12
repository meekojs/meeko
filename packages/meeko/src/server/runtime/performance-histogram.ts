// The histograms of the performance monitoring: what a batch carries of each route and how it is read.

/** Each bucket ends 10 % above the previous one, so a percentile is exact within 5 %. */
const BUCKET_GROWTH = 1.1
/** The last bucket, which also takes every larger value: from 90 seconds. */
const MAX_BUCKET = 120

/**
 * Lo que se mide por ruta: `"server"`, los milisegundos que tarda el servidor en empezar a
 * responder, y las Web Vitals del navegador `"lcp"` e `"inp"` (milisegundos) y `"cls"` (milésimas:
 * `100` es un CLS de `0.1`).
 * @since 2.0.0
 * @example
 * ```ts
 * import type { PerformanceMetric } from "@meekojs/meeko/server";
 *
 * const isBrowserMetric = (metric: PerformanceMetric) => metric !== "server";
 * ```
 */
export type PerformanceMetric = 'server' | 'lcp' | 'inp' | 'cls'

/**
 * Las medidas de una ruta en un lote, como un histograma: `buckets` son pares de tramo y número de
 * medidas, que se suman entre lotes e instancias. {@link performancePercentile} los lee.
 * @since 2.0.0
 * @example
 * ```ts
 * import type { PerformanceReport } from "@meekojs/meeko/server";
 *
 * const samples = (report: PerformanceReport) => report.buckets.reduce((total, [, count]) => total + count, 0);
 * ```
 */
export interface PerformanceReport {
	/** Qué se mide. */
	readonly metric: PerformanceMetric
	/** Patrón de la ruta, nunca su URL: `"/products/[id]"`, `"GET /api/users/[id]"` o `"rpc users.get"`. */
	readonly route: string
	/** Pares `[tramo, medidas]`, sólo de los tramos con medidas y en orden. */
	readonly buckets: readonly (readonly [bucket: number, count: number])[]
}

/**
 * Tramo del histograma de {@link PerformanceReport} al que pertenece un valor.
 * @param value Milisegundos, o milésimas de CLS. Uno negativo cuenta como cero.
 * @returns Un entero de `0` a `120`; el último recoge todo lo que pase de 90 segundos.
 * @since 2.0.0
 * @example
 * ```ts
 * import { performanceBucket } from "@meekojs/meeko/server";
 *
 * performanceBucket(0.4); // 0
 * performanceBucket(250) < performanceBucket(300); // true
 * ```
 */
export function performanceBucket(value: number): number {
	return value > 1 ? Math.min(Math.ceil(Math.log(value) / Math.log(BUCKET_GROWTH)), MAX_BUCKET) : 0
}

/**
 * Percentil de un histograma de {@link PerformanceReport}, con un error máximo del 5 %.
 * @param buckets Pares `[tramo, medidas]` en cualquier orden; los de varios lotes pueden ir juntos.
 * @param quantile Entre `0` y `1`: `0.75` es el percentil 75, el que se usa para las Web Vitals.
 * @returns Milisegundos, o milésimas de CLS; `undefined` sin medidas.
 * @since 2.0.0
 * @example
 * ```ts
 * import { performanceBucket, performancePercentile } from "@meekojs/meeko/server";
 *
 * const buckets = [[performanceBucket(120), 9], [performanceBucket(800), 1]] as const;
 * performancePercentile(buckets, 0.5); // alrededor de 120
 * ```
 */
export function performancePercentile(buckets: Iterable<readonly [bucket: number, count: number]>, quantile: number): number | undefined {
	const ordered = [...buckets].filter(([, count]) => count > 0).sort(([a], [b]) => a - b)
	const total = ordered.reduce((sum, [, count]) => sum + count, 0)
	if (!total) return undefined
	let remaining = Math.max(Math.ceil(total * quantile), 1)
	const found = ordered.find(([, count]) => (remaining -= count) <= 0) ?? ordered.at(-1)!
	// The middle of the bucket; the first one holds what takes a millisecond or less.
	return found[0] === 0 ? 1 : Math.round(BUCKET_GROWTH ** (found[0] - 0.5))
}
