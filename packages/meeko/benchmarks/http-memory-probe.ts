// Preload of the server under test (`node --import`): reports its memory to the benchmark over the
// IPC channel and forces a full collection on request. It imports nothing but Node, so Node loads
// it without a TypeScript loader that would change how the server resolves its own modules.
import { getHeapStatistics } from 'node:v8'

/** Message the benchmark sends to force a collection; the next sample is tagged `collected`. */
const collectMessage = 'meeko-benchmark:collect'
const intervalMs = Number(process.env.MEEKO_BENCH_PROBE_MS ?? 250)
/** Fixed for the life of the process: given by --max-old-space-size or derived by V8 from the memory available. */
const heapSizeLimit = getHeapStatistics().heap_size_limit

if (process.send) {
	const sample = (collected: boolean) => {
		const { rss, heapUsed, heapTotal, external } = process.memoryUsage()
		process.send?.({ meekoBenchmarkMemory: { rss, heapUsed, heapTotal, external, heapSizeLimit, collected } })
	}
	sample(false)
	setInterval(sample, intervalMs, false).unref()
	process.on('message', (message) => {
		if (message !== collectMessage) return
		// Twice: the first pass runs the finalizers that release what the second one frees.
		globalThis.gc?.()
		globalThis.gc?.()
		sample(true)
	})
	// The listener above must not keep a server that is shutting down alive.
	process.channel?.unref()
}
