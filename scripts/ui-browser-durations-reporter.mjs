// Reporter de `node --test` que mide cuánto tarda cada archivo de `*.e2e.mjs`. Lo activa
// `ui-browser-shards.mjs --durations <archivo>`; al terminar escribe en su destino un JSON `{ archivo: segundos }`
// con la suma de las pruebas de primer nivel de cada archivo, que `ui-browser-shards.mjs --update-weights` promedia.
import { relative } from 'node:path'

const MILLISECONDS_PER_SECOND = 1000

/**
 * @param {AsyncIterable<{ type: string, data: { file?: string, nesting?: number, details?: { duration_ms?: number } } }>} source
 */
export default async function* durationsReporter(source) {
	/** @type {Record<string, number>} */
	const seconds = {}
	for await (const { type, data } of source) {
		if ((type !== 'test:pass' && type !== 'test:fail') || data.nesting !== 0 || !data.file) continue
		const file = relative(process.cwd(), data.file).replaceAll('\\', '/')
		seconds[file] = (seconds[file] ?? 0) + (data.details?.duration_ms ?? 0) / MILLISECONDS_PER_SECOND
	}
	const rounded = Object.fromEntries(
		Object.entries(seconds)
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([file, value]) => [file, Math.round(value * 10) / 10]),
	)
	yield `${JSON.stringify(rounded, null, '\t')}\n`
}
